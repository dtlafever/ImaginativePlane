/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TIssueFieldValues } from "@plane/types";
import { APIService } from "@/services/api.service";

export type IssueType = {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  is_active: boolean;
  is_epic: boolean;
};

export type IssueFieldKind = "text" | "number" | "date" | "checkbox" | "single_select";

export type IssueFieldOption = { id: string; name: string; position: number; is_active: boolean };

export type IssueField = {
  id: string;
  name: string;
  kind: IssueFieldKind;
  is_required: boolean;
  is_active: boolean;
  position: number;
  type_ids: string[];
  options: IssueFieldOption[];
};

export type IssueTypeSettings = { enabled: boolean; types: IssueType[]; fields: IssueField[] };

export type IssueTypeDetails = {
  child_counts?: Record<string, number>;
  preserved_values?: TIssueFieldValues;
  retiring_values?: TIssueFieldValues;
  retired_values: { definition_id: string; value: TIssueFieldValues[string]; retired_at: string }[];
};

class WorkItemTypeService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  settings(slug: string, projectId: string) {
    return this.get(this.path(slug, projectId, "issue-types")).then(({ data }) => data as IssueTypeSettings);
  }

  enable(slug: string, projectId: string, enabled: boolean) {
    return this.patch(this.path(slug, projectId, "issue-types"), { enabled });
  }

  saveType(slug: string, projectId: string, data: Partial<IssueType>, id?: string) {
    return id
      ? this.patch(this.path(slug, projectId, `issue-types/${id}`), data)
      : this.post(this.path(slug, projectId, "issue-types"), data);
  }

  saveField(slug: string, projectId: string, data: Partial<IssueField>, id?: string) {
    return id
      ? this.patch(this.path(slug, projectId, `issue-fields/${id}`), data)
      : this.post(this.path(slug, projectId, "issue-fields"), data);
  }

  saveOption(slug: string, projectId: string, fieldId: string, data: Partial<IssueFieldOption>, id?: string) {
    const options = `issue-fields/${fieldId}/options`;
    return id
      ? this.patch(this.path(slug, projectId, `${options}/${id}`), data)
      : this.post(this.path(slug, projectId, options), data);
  }

  details(slug: string, projectId: string, issueId: string, typeId?: string) {
    return this.get(this.path(slug, projectId, `issues/${issueId}/type-details`), {
      params: { type_id: typeId },
    }).then(({ data }) => data as IssueTypeDetails);
  }

  private path(slug: string, projectId: string, path: string) {
    return `/api/workspaces/${slug}/projects/${projectId}/${path}/`;
  }
}

export const workItemTypeService = new WorkItemTypeService();
