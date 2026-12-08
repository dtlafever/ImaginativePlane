# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from concurrent.futures import ThreadPoolExecutor

import pytest
from django.db import close_old_connections

from plane.db.models import Page, WikiCollection, Workspace
from plane.utils.workspace_wiki import general_wiki_collection
from .test_workspace_wiki_app import page_url, wiki_member


def collections_url(workspace):
    return f"/api/workspaces/{workspace.slug}/wiki/collections/"


@pytest.mark.django_db(transaction=True)
@pytest.mark.unit
def test_general_provisioning_is_unique_under_concurrency(workspace):
    workspace_id = workspace.id

    def provision():
        close_old_connections()
        try:
            return general_wiki_collection(workspace_id).id
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=4) as threads:
        ids = list(threads.map(lambda _: provision(), range(8)))

    assert len(set(ids)) == 1
    assert WikiCollection.objects.filter(workspace=workspace, is_general=True).count() == 1


@pytest.mark.contract
@pytest.mark.django_db
def test_collection_move_and_delete_preserve_page(session_client, workspace):
    _, member = wiki_member(workspace)
    url = collections_url(workspace)
    general = member.get(url).json()[0]
    assert general["is_general"]
    assert member.post(url, {"name": "Member collection"}).status_code == 403
    assert session_client.delete(f"{url}{general['id']}/").status_code == 400
    handbook = session_client.post(url, {"name": "Handbook"}, format="json").json()
    product = session_client.post(url, {"name": "Product"}, format="json").json()
    assert (
        session_client.put(url, {"collection_ids": [product["id"], handbook["id"]]}, format="json").status_code == 204
    )
    assert [item["id"] for item in member.get(url).json()] == [general["id"], product["id"], handbook["id"]]
    assert session_client.patch(f"{url}{handbook['id']}/", {"name": "Manual"}, format="json").status_code == 200
    created = member.post(page_url(workspace), {"name": "Welcome"}, format="json").json()
    assert created["collection_id"] == general["id"]
    page_id = created["id"]
    assert (
        member.patch(
            page_url(workspace, page_id) + "description/",
            {"description_html": "<p>Existing content</p>"},
            format="json",
        ).status_code
        == 200
    )
    assert (
        member.put(
            page_url(workspace, page_id) + "collection/", {"collection_id": handbook["id"]}, format="json"
        ).status_code
        == 204
    )
    assert member.get(page_url(workspace)).json()[0]["collection_id"] == handbook["id"]
    assert session_client.delete(f"{url}{handbook['id']}/").status_code == 204
    detail = member.get(page_url(workspace, page_id)).json()
    assert detail["collection_id"] == general["id"]
    assert detail["description_html"] == "<p>Existing content</p>"


@pytest.mark.contract
@pytest.mark.django_db
def test_collection_ids_cannot_cross_scope_or_reveal_private_pages(workspace, session_client, create_user):
    _, client = wiki_member(workspace)
    _, other_member = wiki_member(workspace)
    other_workspace = Workspace.objects.create(slug="separate", name="Separate", owner=create_user)
    foreign = general_wiki_collection(other_workspace.id)
    general = general_wiki_collection(workspace.id)
    private = client.post(page_url(workspace), {"access": Page.PRIVATE_ACCESS}, format="json").json()
    shared = client.post(page_url(workspace), {}, format="json").json()
    for requester, page_id, target, result in (
        (client, private["id"], general.id, 400),
        (session_client, private["id"], general.id, 404),
        (client, shared["id"], foreign.id, 404),
        (other_member, shared["id"], general.id, 403),
    ):
        response = requester.put(
            page_url(workspace, page_id) + "collection/", {"collection_id": str(target)}, format="json"
        )
        assert response.status_code == result
    assert client.post(page_url(workspace), {"collection_id": str(foreign.id)}, format="json").status_code == 404
    assert private["id"] not in other_member.get(page_url(workspace)).content.decode()
    assert Page.objects.get(pk=private["id"]).wiki_collection_id is None
