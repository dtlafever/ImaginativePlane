# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db.models import Exists, OuterRef, Q

from plane.db.models import Page, WorkspaceMember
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
