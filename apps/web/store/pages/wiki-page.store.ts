/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { computed, makeObservable, observable, runInAction } from "mobx";
import type { TPage } from "@plane/types";
import { WikiPageService } from "@/services/page/wiki-page.service";
import type { TWikiPage } from "@/services/page/wiki-page.service";
import type { RootStore } from "@/store/root.store";
import { BasePage } from "./base-page";
import type { TPageInstance } from "./base-page";

class WikiPage extends BasePage implements TPageInstance {
  canCurrentUserAccessPage = true;
  canCurrentUserEditPage = true;
  canCurrentUserDuplicatePage = false;
  canCurrentUserChangeAccess = false;
  canCurrentUserFavoritePage = false;
  canManage: boolean;

  constructor(
    store: RootStore,
    private slug: string,
    page: TWikiPage,
    service: WikiPageService
  ) {
    const { id } = page;
    super(store, page, {
      update: (payload) => service.update(id, payload),
      updateDescription: (document) => service.updateDescription(id, document),
      lock: async () => {
        await service.setState(id, "lock");
      },
      unlock: async () => {
        await service.setState(id, "unlock");
      },
      archive: () => service.setState(id, "archive"),
      restore: async () => {
        await service.setState(id, "restore");
      },
    });
    this.canManage = page.can_manage;
    makeObservable(this, { canManage: observable, isContentEditable: computed });
  }

  get canCurrentUserArchivePage() {
    return this.canManage;
  }
  get canCurrentUserLockPage() {
    return this.canManage;
  }
  get canCurrentUserDeletePage() {
    return this.canManage;
  }
  get canCurrentUserMovePage() {
    return this.canManage;
  }
  get isContentEditable() {
    return !this.is_locked && !this.archived_at;
  }
  getRedirectionLink = () => `/${this.slug}/wiki/${this.id}`;
}

export class WikiPageStore {
  private pages = observable.map<string, WikiPage>();

  constructor(private store: RootStore) {}

  getPageById = (pageId: string): TPageInstance | undefined => this.pages.get(pageId);

  fetchPageDetails = async (slug: string, pageId: string) => {
    const service = new WikiPageService(slug);
    const page = await service.detail(pageId);
    runInAction(() => {
      const current = this.pages.get(pageId);
      if (current) {
        current.mutateProperties(page, false);
        current.canManage = page.can_manage;
      } else {
        this.pages.set(pageId, new WikiPage(this.store, slug, page, service));
      }
    });
    return page;
  };

  createPage = async (payload: Partial<TPage>) => {
    const { workspaceSlug } = this.store.router;
    if (!workspaceSlug) throw new Error("Missing workspace");
    return new WikiPageService(workspaceSlug).create(payload);
  };

  removePage = async ({ pageId }: { pageId: string }) => {
    const { workspaceSlug } = this.store.router;
    if (!workspaceSlug) throw new Error("Missing workspace");
    await new WikiPageService(workspaceSlug).remove(pageId);
    runInAction(() => {
      this.pages.get(pageId)?.cleanup();
      this.pages.delete(pageId);
    });
  };
}
