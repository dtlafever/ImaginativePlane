/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { workItemTypeService } from "@/services/issue/work-item-type.service";

export function useWorkItemTypes(slug?: string | null, projectId?: string | null) {
  return useSWR(
    slug && projectId ? (["PROJECT_WORK_ITEM_TYPES", slug, projectId] as const) : null,
    ([, workspace, project]) => workItemTypeService.settings(workspace, project)
  );
}
