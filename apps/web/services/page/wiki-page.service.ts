/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TDocumentPayload, TPage, TPageVersion } from "@plane/types";
import { APIService } from "@/services/api.service";

export type TWikiPage = TPage & { id: string; can_manage: boolean; collection_id?: string | null };
export type TWikiPageInput = Partial<TPage> & {
  collection_id?: string;
  template_id?: string;
  request_id?: string;
};
export type TWikiCollection = { id: string; name: string; is_general: boolean; position: number };

export class WikiPageService extends APIService {
  private path: string;
  private collectionPath: string;

  constructor(workspaceSlug: string) {
    super(API_BASE_URL);
    const wikiPath = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/wiki/`;
    this.path = `${wikiPath}pages/`;
    this.collectionPath = `${wikiPath}collections/`;
  }

  async list(): Promise<TWikiPage[]> {
    return (await this.get(this.path)).data;
  }

  async create(payload: TWikiPageInput): Promise<TWikiPage> {
    return (await this.post(this.path, payload)).data;
  }

  async detail(pageId: string): Promise<TWikiPage> {
    return (await this.get(this.pagePath(pageId))).data;
  }

  async update(pageId: string, payload: Partial<TPage>): Promise<TWikiPage> {
    return (await this.patch(this.pagePath(pageId), payload)).data;
  }

  async remove(pageId: string): Promise<void> {
    await this.delete(this.pagePath(pageId));
  }

  async setState(pageId: string, action: "lock" | "unlock" | "archive" | "restore"): Promise<{ archived_at: string }> {
    return (await this.post(`${this.pagePath(pageId)}${action}/`)).data;
  }

  async fetchDescription(pageId: string): Promise<ArrayBuffer> {
    return (await this.get(`${this.pagePath(pageId)}description/`, { responseType: "arraybuffer" })).data;
  }

  async updateDescription(pageId: string, document: TDocumentPayload): Promise<void> {
    await this.patch(`${this.pagePath(pageId)}description/`, document);
  }

  async versions(pageId: string): Promise<TPageVersion[]> {
    return (await this.get(`${this.pagePath(pageId)}versions/`)).data;
  }

  async version(pageId: string, versionId: string): Promise<TPageVersion> {
    return (await this.get(`${this.pagePath(pageId)}versions/${encodeURIComponent(versionId)}/`)).data;
  }

  async collections(): Promise<TWikiCollection[]> {
    return (await this.get(this.collectionPath)).data;
  }

  async createCollection(name: string): Promise<void> {
    await this.post(this.collectionPath, { name });
  }

  async renameCollection(collectionId: string, name: string): Promise<void> {
    await this.patch(`${this.collectionPath}${encodeURIComponent(collectionId)}/`, { name });
  }

  async deleteCollection(collectionId: string): Promise<void> {
    await this.delete(`${this.collectionPath}${encodeURIComponent(collectionId)}/`);
  }

  async reorderCollections(collectionIds: string[]): Promise<void> {
    await this.put(this.collectionPath, { collection_ids: collectionIds });
  }

  async movePage(pageId: string, collectionId: string): Promise<void> {
    await this.put(`${this.pagePath(pageId)}collection/`, { collection_id: collectionId });
  }

  private pagePath(pageId: string) {
    return `${this.path}${encodeURIComponent(pageId)}/`;
  }
}
