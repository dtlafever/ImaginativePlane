/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { AppError } from "@/lib/errors";
import { PageService } from "./extended.service";

export class WikiPageService extends PageService {
  protected basePath: string;

  constructor(workspaceSlug: string | null, cookie: string) {
    super();
    if (!workspaceSlug || !cookie) throw new AppError("Missing workspace or credentials.");
    this.setHeader("Cookie", cookie);
    this.basePath = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/wiki`;
  }

  override async fetchUserMentions() {
    return [];
  }
}
