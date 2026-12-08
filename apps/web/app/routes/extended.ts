/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { layout, route } from "@react-router/dev/routes";
import type { RouteConfigEntry } from "@react-router/dev/routes";

const workspace = "./(all)/[workspaceSlug]";

export const extendedRoutes: RouteConfigEntry[] = [
  layout("./(all)/layout.tsx", [
    layout(`${workspace}/layout.tsx`, [
      layout(`${workspace}/(projects)/layout.tsx`, [
        route(":workspaceSlug/wiki", `${workspace}/(projects)/wiki/list.tsx`),
        route(":workspaceSlug/wiki/:pageId", `${workspace}/(projects)/wiki/detail.tsx`),
      ]),
      layout(`${workspace}/(settings)/layout.tsx`, [
        layout(`${workspace}/(settings)/settings/(workspace)/layout.tsx`, [
          route(":workspaceSlug/settings/page-templates", `${workspace}/(settings)/settings/page-templates.tsx`, {
            id: "workspace-page-templates",
          }),
        ]),
        layout(`${workspace}/(settings)/settings/projects/layout.tsx`, [
          layout(`${workspace}/(settings)/settings/projects/[projectId]/layout.tsx`, [
            route(
              ":workspaceSlug/settings/projects/:projectId/page-templates",
              `${workspace}/(settings)/settings/page-templates.tsx`,
              { id: "project-page-templates" }
            ),
          ]),
        ]),
      ]),
    ]),
  ]),
];
