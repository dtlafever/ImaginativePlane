# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import uuid4

import pytest

from plane.db.models import Page, WorkspaceMember
from plane.utils.workspace_wiki import can_manage_wiki_page


@pytest.mark.unit
@pytest.mark.parametrize(
    "access,role,is_owner,can_manage",
    [(0, 15, False, False), (0, 20, False, True), (1, 20, False, False), (1, 15, True, True)],
)
def test_wiki_management_policy(access, role, is_owner, can_manage):
    owner_id = uuid4()
    member = WorkspaceMember(member_id=owner_id if is_owner else uuid4(), role=role)
    assert can_manage_wiki_page(Page(owned_by_id=owner_id, access=access), member) == can_manage
