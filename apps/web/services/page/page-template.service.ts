/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { EPageAccess } from "@plane/constants";
import { APIService } from "@/services/api.service";

export type TPageTemplate = { id: string; name: string; project_id: string | null };
export type TPageTemplateDetail = { id: string; name: string; description_html: string };
export type TTemplatePageInput = {
  template_id: string;
  request_id: string;
  access: EPageAccess;
  collection_id?: string;
};

export class PageTemplateService extends APIService {
  private path: string;

  constructor(workspaceSlug: string, projectId?: string) {
    super(API_BASE_URL);
    const workspacePath = `/api/workspaces/${encodeURIComponent(workspaceSlug)}`;
    const scope = projectId ? `${workspacePath}/projects/${encodeURIComponent(projectId)}` : workspacePath;
    this.path = `${scope}/page-templates/`;
  }

  async list(): Promise<TPageTemplate[]> {
    return (await this.get(this.path)).data;
  }

  async create(name: string): Promise<TPageTemplateDetail> {
    return (await this.post(this.path, { name })).data;
  }

  async detail(templateId: string): Promise<TPageTemplateDetail> {
    return (await this.get(this.templatePath(templateId))).data;
  }

  async update(templateId: string, name: string, descriptionHtml: string): Promise<TPageTemplateDetail> {
    return (await this.patch(this.templatePath(templateId), { name, description_html: descriptionHtml })).data;
  }

  async remove(templateId: string): Promise<void> {
    await this.delete(this.templatePath(templateId));
  }

  private templatePath(templateId: string) {
    return `${this.path}${encodeURIComponent(templateId)}/`;
  }
}
