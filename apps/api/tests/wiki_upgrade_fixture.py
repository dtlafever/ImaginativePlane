# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.


"""Fixture used by apps/api/tests/rehearse-wiki-upgrade.sh inside a disposable Django database."""

import json
import os
from io import BytesIO
from pathlib import Path

from django.test import override_settings
from rest_framework.test import APIClient

from plane.db.models import (
    FileAsset,
    Page,
    PageVersion,
    Project,
    ProjectMember,
    ProjectPage,
    User,
    Workspace,
    WorkspaceMember,
)
from plane.settings.storage import S3Storage

FIXTURES = Path("/wiki-rehearsal")
MODE = os.environ["WIKI_REHEARSAL_MODE"]
SOURCE = os.environ["WIKI_REHEARSAL_SOURCE"]


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def seed():
    admin, member, guest = (
        User.objects.create(email=f"{role}@example.test", username=role) for role in ("admin", "member", "guest")
    )
    workspace = Workspace.objects.create(name="Upgrade fixture", slug="upgrade-fixture", owner=admin)
    for user, role in ((admin, 20), (member, 15), (guest, 5)):
        WorkspaceMember.objects.create(workspace=workspace, member=user, role=role)
    project = Project.objects.create(workspace=workspace, name="Legacy project", identifier="LEG")
    ProjectMember.objects.create(workspace=workspace, project=project, member=admin, role=20)
    ProjectMember.objects.create(workspace=workspace, project=project, member=member, role=15)
    project_page = Page.objects.create(
        workspace=workspace,
        owned_by=admin,
        name="Legacy project page",
        is_global=True,
        description_html="<p>Legacy project content</p>",
    )
    ProjectPage.objects.create(project=project, page=project_page, workspace=workspace)
    pages = {"project": project_page}
    if SOURCE == "wiki":
        for name, access in (("shared", Page.PUBLIC_ACCESS), ("private", Page.PRIVATE_ACCESS)):
            pages[name] = Page.objects.create(
                workspace=workspace,
                owned_by=admin,
                name=f"{name} Wiki",
                access=access,
                is_workspace_wiki=True,
                description_html=f"<p>{name.title()} Wiki content</p>",
            )
    storage = S3Storage()
    metadata = {}
    for kind, page in pages.items():
        version = PageVersion.objects.create(
            page=page, workspace=workspace, owned_by=admin, description_html=f"<p>{kind} history</p>"
        )
        file_name = f"{kind}.png"
        object_key = f"{workspace.id}/{file_name}"
        payload = f"Attachment bytes for {kind}".encode()
        assert storage.upload_file(BytesIO(payload), object_key, "image/png")
        asset = FileAsset.objects.create(
            workspace=workspace,
            project=project if kind == "project" else None,
            page=page,
            asset=object_key,
            is_uploaded=True,
            entity_type=FileAsset.EntityTypeContext.PAGE_DESCRIPTION,
            attributes={"name": file_name, "type": "image/png"},
        )
        captured = storage.s3_client.get_object(Bucket=storage.aws_storage_bucket_name, Key=object_key)
        (FIXTURES / f"{SOURCE}-{file_name}").write_bytes(captured["Body"].read())
        metadata[kind] = {
            "page": str(page.id),
            "version": str(version.id),
            "asset": str(asset.id),
            "file": file_name,
            "key": object_key,
        }
    (FIXTURES / f"{SOURCE}.json").write_text(json.dumps(metadata))
    print(f"Seeded and captured database reference data and {len(metadata)} matching uploads from {SOURCE}.")


def restore_uploads():
    metadata = json.loads((FIXTURES / f"{SOURCE}.json").read_text())
    storage = S3Storage()
    storage.s3_client.create_bucket(Bucket=storage.aws_storage_bucket_name)
    for entry in metadata.values():
        saved = (FIXTURES / f"{SOURCE}-{entry['file']}").read_bytes()
        assert storage.upload_file(BytesIO(saved), entry["key"], "image/png")


@override_settings(ALLOWED_HOSTS=["testserver"])
def verify():
    from plane.db.models import WikiCollection

    metadata = json.loads((FIXTURES / f"{SOURCE}.json").read_text())
    workspace = Workspace.objects.get(slug="upgrade-fixture")
    project = Project.objects.get(workspace=workspace, identifier="LEG")
    admin, member, guest = (client_for(User.objects.get(username=role)) for role in ("admin", "member", "guest"))
    storage = S3Storage()
    base = f"/api/workspaces/{workspace.slug}"
    for kind, entry in metadata.items():
        page = Page.objects.get(pk=entry["page"])
        asset = FileAsset.objects.get(pk=entry["asset"])
        saved = (FIXTURES / f"{SOURCE}-{entry['file']}").read_bytes()
        restored = storage.s3_client.get_object(Bucket=storage.aws_storage_bucket_name, Key=asset.asset.name)
        assert restored["Body"].read() == saved
        if kind == "project":
            assert not page.is_workspace_wiki
            assert page.is_global
            assert ProjectPage.objects.filter(page=page, project=project).exists()
            detail_url = f"{base}/projects/{project.id}/pages/{page.id}/"
        else:
            assert page.is_workspace_wiki
            detail_url = f"{base}/wiki/pages/{page.id}/"
        version_url = f"{detail_url}versions/{entry['version']}/"
        live_url = f"{base}/pages/{page.id}/live-access/?action=view"
        assert admin.get(detail_url).json()["description_html"] == page.description_html
        assert admin.get(version_url).json()["description_html"] == f"<p>{kind} history</p>"
        assert admin.get(asset.asset_url).status_code == 302
        assert admin.get(live_url).status_code == 200
        assert guest.get(live_url).status_code == 404
        if kind == "private":
            assert page.wiki_collection_id is None
            assert member.get(detail_url).status_code == 404
            assert member.get(version_url).status_code == 404
            assert member.get(asset.asset_url).status_code in (403, 404)
        else:
            assert member.get(detail_url).status_code == 200
            assert member.get(version_url).status_code == 200
            assert member.get(asset.asset_url).status_code == 302

    if SOURCE == "wiki":
        general = WikiCollection.objects.get(workspace=workspace, is_general=True)
        shared = Page.objects.get(pk=metadata["shared"]["page"])
        assert shared.wiki_collection_id == general.id
        collections_url = f"{base}/wiki/collections/"
        collection = admin.post(collections_url, {"name": "Rehearsal"}, format="json").json()
        assert (
            admin.put(
                f"{base}/wiki/pages/{shared.id}/collection/", {"collection_id": collection["id"]}, format="json"
            ).status_code
            == 204
        )
        assert admin.delete(f"{collections_url}{collection['id']}/").status_code == 204
        shared.refresh_from_db()
        assert shared.wiki_collection_id == general.id and shared.description_html == "<p>Shared Wiki content</p>"

    template = admin.post(f"{base}/page-templates/", {"name": "Rehearsal template"}, format="json").json()
    response = member.post(
        f"{base}/wiki/pages/", {"template_id": template["id"], "request_id": str(workspace.id)}, format="json"
    )
    assert response.status_code == 201, response.data
    print(f"Verified the restored {SOURCE} fixture, upgraded page and attachment access, and template creation.")


if MODE == "seed":
    seed()
elif MODE == "restore":
    restore_uploads()
elif MODE == "verify":
    verify()
else:
    raise ValueError(f"Unknown rehearsal mode: {MODE}")
