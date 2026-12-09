# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from base64 import b64decode
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4

import pytest

from plane.bgtasks.copy_s3_object import copy_s3_objects_of_description_and_assets
from plane.db.models import FileAsset, Page, PageTemplate, Project, ProjectMember, ProjectPage
from rest_framework.exceptions import ValidationError

from plane.settings.storage import S3Storage
from plane.utils.page_templates import template_assets

from .test_workspace_wiki_app import page_url, wiki_member


def templates_url(workspace, project=None):
    project_path = f"projects/{project.id}/" if project else ""
    return f"/api/workspaces/{workspace.slug}/{project_path}page-templates/"


def project_pages_url(workspace, project):
    return f"/api/workspaces/{workspace.slug}/projects/{project.id}/pages/"


def project_membership(workspace, identifier, **users):
    project = Project.objects.create(workspace=workspace, name=identifier, identifier=identifier)
    for role, user in users.items():
        ProjectMember.objects.create(
            workspace=workspace, project=project, member=user, role=20 if role == "admin" else 15
        )
    return project


def application(template_id, access=Page.PUBLIC_ACCESS):
    return {"template_id": str(template_id), "request_id": str(uuid4()), "access": access}


@pytest.mark.unit
@pytest.mark.django_db
def test_template_assets_must_belong_to_that_template(workspace):
    template = PageTemplate.objects.create(workspace=workspace, name="Template")
    other_template = PageTemplate.objects.create(workspace=workspace, name="Other")
    asset = FileAsset.objects.create(workspace=workspace, page_template=other_template, is_uploaded=True, asset="other")
    with pytest.raises(ValidationError):
        template_assets(template, f'<image-component src="{asset.id}"></image-component>')


@pytest.mark.contract
@pytest.mark.django_db
def test_apply_workspace_and_project_templates_in_allowed_destinations(session_client, create_user, workspace):
    member, collaborator = wiki_member(workspace)
    current = project_membership(workspace, "CUR", admin=create_user, member=member.member)
    other = project_membership(workspace, "OTH", admin=create_user, member=member.member)
    workspace_url = templates_url(workspace)
    workspace_template = session_client.post(workspace_url, {"name": "Workspace outline"}, format="json").json()["id"]
    current_url = templates_url(workspace, current)
    project_template = session_client.post(current_url, {"name": "Current outline"}, format="json").json()["id"]
    other_template = session_client.post(
        templates_url(workspace, other), {"name": "Other outline"}, format="json"
    ).json()["id"]
    source_url = f"{workspace_url}{workspace_template}/"
    assert (
        session_client.patch(source_url, {"description_html": "<p>Original outline</p>"}, format="json").status_code
        == 200
    )
    assert collaborator.post(workspace_url, {"name": "Forbidden"}, format="json").status_code == 403
    assert (
        collaborator.patch(f"{current_url}{project_template}/", {"name": "Forbidden"}, format="json").status_code == 403
    )
    assert {item["id"] for item in collaborator.get(current_url).json()} == {workspace_template, project_template}
    wiki_response = collaborator.post(page_url(workspace), application(workspace_template), format="json")
    assert wiki_response.status_code == 201, wiki_response.data
    wiki_page = wiki_response.json()
    assert wiki_page["owned_by"] == str(member.member_id)
    assert wiki_page["description_html"] == "<p>Original outline</p>"
    assert collaborator.post(page_url(workspace), application(project_template), format="json").status_code == 404
    for template in (workspace_template, project_template):
        project_response = collaborator.post(
            project_pages_url(workspace, current), application(template), format="json"
        )
        assert project_response.status_code == 201, project_response.data
        assert ProjectPage.objects.filter(page_id=project_response.json()["id"], project=current).exists()
    assert (
        collaborator.post(project_pages_url(workspace, current), application(other_template), format="json").status_code
        == 404
    )
    assert (
        session_client.patch(source_url, {"description_html": "<p>Changed template</p>"}, format="json").status_code
        == 200
    )
    assert (
        collaborator.get(page_url(workspace, wiki_page["id"])).json()["description_html"] == "<p>Original outline</p>"
    )
    assert (
        collaborator.patch(
            page_url(workspace, wiki_page["id"]) + "description/",
            {"description_html": "<p>Changed Wiki page</p>"},
            format="json",
        ).status_code
        == 200
    )
    assert session_client.get(source_url).json()["description_html"] == "<p>Changed template</p>"


@pytest.mark.contract
@pytest.mark.django_db
def test_failed_copy_can_retry_and_assets_follow_private_destination(session_client, workspace, create_user):
    member, collaborator = wiki_member(workspace)
    template = PageTemplate.objects.create(workspace=workspace, name="Media")
    original = FileAsset.objects.create(
        workspace=workspace,
        page_template=template,
        entity_type=FileAsset.EntityTypeContext.PAGE_TEMPLATE,
        asset=f"{workspace.id}/template.png",
        attributes={"name": "template.png", "type": "image/png"},
        is_uploaded=True,
    )
    template.description_html = f'<image-component src="{original.id}"></image-component>'
    template.save()
    storage = S3Storage()
    png = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2kAAAAASUVORK5CYII=")
    assert storage.upload_file(BytesIO(png), original.asset.name, "image/png")
    payload = application(template.id, Page.PRIVATE_ACCESS)
    with patch("plane.utils.page_templates.S3Storage.copy_object", return_value=None):
        failure = collaborator.post(page_url(workspace), payload, format="json")
    assert failure.status_code == 503, failure.data
    assert not Page.objects.filter(created_from_template=template).exists()
    response = collaborator.post(page_url(workspace), payload, format="json")
    assert response.status_code == 201, response.data
    repeated = collaborator.post(page_url(workspace), payload, format="json")
    assert repeated.status_code == 200, repeated.data
    page_id = response.json()["id"]
    assert repeated.json()["id"] == page_id
    assert Page.objects.filter(created_from_template=template, owned_by_id=member.member_id).count() == 1
    copied = FileAsset.objects.get(page_id=page_id, is_uploaded=True)
    assert str(copied.id) in response.json()["description_html"]
    assert str(original.id) not in response.json()["description_html"]
    assert copied.asset.name != original.asset.name
    assert (
        storage.s3_client.get_object(Bucket=storage.aws_storage_bucket_name, Key=copied.asset.name)["Body"].read()
        == png
    )
    assert collaborator.get(copied.asset_url).status_code == 302
    assert session_client.get(copied.asset_url).status_code == 403

    project = project_membership(workspace, "MED", admin=create_user, member=member.member)
    project_page = collaborator.post(
        project_pages_url(workspace, project), application(template.id, Page.PRIVATE_ACCESS), format="json"
    )
    assert project_page.status_code == 201, project_page.data
    project_asset = FileAsset.objects.get(page_id=project_page.json()["id"], is_uploaded=True)
    assert project_asset.project_id == project.id
    assert str(project_asset.id) in project_page.json()["description_html"]
    assert project_asset.asset.name not in (original.asset.name, copied.asset.name)
    assert collaborator.get(project_asset.asset_url).status_code == 302
    assert session_client.get(project_asset.asset_url).status_code == 403

    duplicate_url = f"{project_pages_url(workspace, project)}{project_page.json()['id']}/duplicate/"
    with (
        patch("plane.app.views.page.base.page_transaction.delay"),
        patch(
            "plane.app.views.page.base.copy_s3_objects_of_description_and_assets.delay",
            side_effect=copy_s3_objects_of_description_and_assets,
        ),
        patch("plane.bgtasks.copy_s3_object.sync_with_external_service", return_value={}),
    ):
        duplicate = collaborator.post(duplicate_url, {}, format="json")
    assert duplicate.status_code == 201, duplicate.data
    duplicate_asset = FileAsset.objects.get(page_id=duplicate.json()["id"], is_uploaded=True)
    assert str(duplicate_asset.id) in duplicate.json()["description_html"]
    assert str(project_asset.id) not in duplicate.json()["description_html"]
    assert duplicate_asset.asset.name != project_asset.asset.name
    copied_object = storage.s3_client.get_object(Bucket=storage.aws_storage_bucket_name, Key=duplicate_asset.asset.name)
    assert copied_object["Body"].read() == png
