# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db.models import Exists, Max, OuterRef, Q
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError

from plane.db.models import Page, WikiCollection, WorkspaceMember
from plane.db.models.project import ROLE


def wiki_memberships(user):
    return WorkspaceMember.objects.filter(
        member=user, is_active=True, role__in=(ROLE.ADMIN.value, ROLE.MEMBER.value)
    )


def visible_wiki_pages(user, **scope):
    return Page.objects.filter(
        Q(access=Page.PUBLIC_ACCESS) | Q(owned_by=user),
        Exists(wiki_memberships(user).filter(workspace_id=OuterRef("workspace_id"))),
        is_workspace_wiki=True,
        **scope,
    )


def can_manage_wiki_page(page, membership):
    return page.owned_by_id == membership.member_id or (
        page.access == Page.PUBLIC_ACCESS and membership.role == ROLE.ADMIN.value
    )


def general_wiki_collection(workspace_id):
    collection, _ = WikiCollection.objects.get_or_create(
        workspace_id=workspace_id, is_general=True, defaults={"name": "General"}
    )
    return collection


def wiki_page_collection(workspace_id, access, collection_id=None):
    if access == Page.PRIVATE_ACCESS:
        if collection_id:
            raise ValidationError({"collection_id": "Private pages cannot be placed in a collection."})
        return None
    if collection_id is None:
        return general_wiki_collection(workspace_id)
    return get_object_or_404(WikiCollection, workspace_id=workspace_id, pk=collection_id)


def next_wiki_page_order(collection):
    last_order = collection.pages.filter(
        is_workspace_wiki=True, access=Page.PUBLIC_ACCESS
    ).aggregate(last=Max("sort_order"))["last"]
    return (last_order or 0) + 1
