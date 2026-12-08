# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import FileAsset, Page, ProjectPage, User, Workspace, WorkspaceMember
from plane.utils.workspace_wiki import can_manage_wiki_page


def wiki_member(workspace, role=15):
    key = uuid4().hex
    user = User.objects.create(username=key, email=f"{key}@example.test")
    member = WorkspaceMember.objects.create(workspace=workspace, member=user, role=role)
    client = APIClient()
    client.force_authenticate(user=user)
    return member, client


def page_url(workspace, page_id=None):
    base = f"/api/workspaces/{workspace.slug}/wiki/pages/"
    return f"{base}{page_id}/" if page_id else base


def access_url(workspace, page_id, action="view"):
    return f"/api/workspaces/{workspace.slug}/pages/{page_id}/live-access/?action={action}"


@pytest.mark.unit
@pytest.mark.parametrize(
    "access,role,is_owner,can_manage",
    [(0, 15, False, False), (0, 20, False, True), (1, 20, False, False), (1, 15, True, True)],
)
def test_wiki_management_policy(access, role, is_owner, can_manage):
    owner_id = uuid4()
    member = WorkspaceMember(member_id=owner_id if is_owner else uuid4(), role=role)
    assert can_manage_wiki_page(Page(owned_by_id=owner_id, access=access), member) == can_manage


@pytest.mark.contract
@pytest.mark.django_db
def test_shared_wiki_rest_and_live_access(session_client, workspace):
    member, collaborator = wiki_member(workspace)
    created = collaborator.post(page_url(workspace), {"name": "Shared Wiki page"}, format="json")
    assert created.status_code == 201, created.data
    page_id = str(created.data["id"])
    assert str(created.data["owned_by"]) == str(member.member_id)
    assert not ProjectPage.objects.filter(page_id=page_id).exists()
    assert session_client.get(access_url(workspace, page_id)).json() == {
        "scope": "workspace",
        "project_id": None,
        "read_only": False,
    }
    assert collaborator.get(access_url(workspace, page_id, "edit")).status_code == 200
    description_url = page_url(workspace, page_id) + "description/"
    for editor, html in ((collaborator, "<p>First edit</p>"), (session_client, "<p>Second edit</p>")):
        response = editor.patch(description_url, {"description_html": html}, format="json")
        assert response.status_code == 200, response.data
    versions_url = page_url(workspace, page_id) + "versions/"
    versions = collaborator.get(versions_url).json()
    assert len(versions) == 2
    assert collaborator.get(f"{versions_url}{versions[-1]['id']}/").json()["description_html"] == "<p>First edit</p>"
    assert collaborator.get(page_url(workspace, page_id)).json()["description_html"] == "<p>Second edit</p>"
    member.is_active = False
    member.save()
    assert collaborator.get(access_url(workspace, page_id)).status_code == 404
    assert collaborator.patch(description_url, {"description_html": "<p>Denied</p>"}, format="json").status_code == 404


@pytest.mark.contract
@pytest.mark.django_db
def test_private_wiki_history_search_and_signed_asset(session_client, workspace, create_user, mocker):
    created = session_client.post(page_url(workspace), {"name": "Private marker", "access": 1}, format="json")
    assert created.status_code == 201
    page_id = str(created.data["id"])
    _, member = wiki_member(workspace)
    _, guest = wiki_member(workspace, role=5)
    _, another_admin = wiki_member(workspace, role=20)
    other_workspace = Workspace.objects.create(slug="wiki-other", name="Other", owner=create_user)
    _, external = wiki_member(other_workspace)
    asset = FileAsset.objects.create(
        page_id=page_id,
        workspace=workspace,
        is_uploaded=True,
        entity_type="PAGE_DESCRIPTION",
        asset=f"{workspace.id}/wiki.png",
        attributes={"name": "wiki.png", "type": "image/png"},
    )
    presign = mocker.patch(
        "plane.app.views.asset.v2.S3Storage.generate_presigned_url", return_value="https://storage.example/wiki.png"
    )
    asset_url = f"/api/assets/v2/workspaces/{workspace.slug}/{asset.id}/"
    assert session_client.get(asset_url).status_code == 302
    assert session_client.get(access_url(workspace, page_id)).status_code == 200
    for client in (member, guest, another_admin, external):
        assert client.get(page_url(workspace, page_id)).status_code == 404
        assert client.get(page_url(workspace, page_id) + "versions/").status_code == 404
        assert client.get(access_url(workspace, page_id)).status_code == 404
        assert client.get(asset_url).status_code in (403, 404)
        for url in (
            f"/api/workspaces/{workspace.slug}/search/?entities=page&search=Private",
            f"/api/workspaces/{workspace.slug}/entity-search/?query_type=page&query=Private",
        ):
            assert page_id not in client.get(url).content.decode()
    assert presign.call_count == 1
    assert (
        page_id
        in session_client.get(f"/api/workspaces/{workspace.slug}/search/?entities=page&search=Private").content.decode()
    )
