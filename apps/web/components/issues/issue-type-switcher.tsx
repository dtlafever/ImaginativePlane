/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Button } from "@makeplane/propel/components/button";
import { setToast } from "@plane/blocks/toast";
import type { TIssue, TIssueFieldValues } from "@plane/types";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useWorkItemTypes } from "@/hooks/use-work-item-types";
import { workItemTypeService } from "@/services/issue/work-item-type.service";
import type { IssueTypeSettings } from "@/services/issue/work-item-type.service";
import { IssueIdentifier } from "@/components/issues/issue-detail/issue-identifier";
import {
  displayFieldValue,
  WorkItemFields,
  workItemValidationMessage,
} from "@/components/issues/work-item-types/field-input";

export type TIssueTypeSwitcherProps = {
  issueId: string;
  disabled: boolean;
};

function WorkItemTypeDetails({
  issue,
  slug,
  projectId,
  settings,
  visibleChildCounts,
  disabled,
  save,
}: {
  issue: TIssue;
  slug: string;
  projectId: string;
  settings: IssueTypeSettings;
  visibleChildCounts?: Record<string, number>;
  disabled: boolean;
  save: (payload: Partial<TIssue>) => Promise<void>;
}) {
  const [typeId, setTypeId] = useState(issue.type_id ?? "");
  const [changes, setChanges] = useState<TIssueFieldValues>({});
  const [saving, setSaving] = useState(false);
  const currentType = settings.types.find((type) => type.id === issue.type_id);
  const changedType = typeId !== (issue.type_id ?? "");
  const fieldValues = { ...issue.custom_field_values, ...changes };
  const fields = settings.fields.filter((field) => field.type_ids.includes(typeId));
  const { data: details, mutate } = useSWR(
    ["WORK_ITEM_TYPE_DETAILS", slug, projectId, issue.id] as const,
    ([, workspace, project, id]) => workItemTypeService.details(workspace, project, id)
  );
  const { data: conversion, error: conversionError } = useSWR(
    changedType && typeId ? (["WORK_ITEM_TYPE_CONVERSION", slug, projectId, issue.id, typeId] as const) : null,
    ([, workspace, project, id, type]) => workItemTypeService.details(workspace, project, id, type)
  );
  const changesForType = Object.fromEntries(
    fields.flatMap((field) => {
      const value = changes[field.id];
      return value === undefined ? [] : [[field.id, value]];
    })
  );
  const retiringFields = Object.keys(conversion?.retiring_values ?? {}).map(
    (id) => settings.fields.find((field) => field.id === id)?.name ?? id
  );
  const counts = visibleChildCounts ?? details?.child_counts;
  const total = Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
          await save({
            ...(changedType ? { type_id: typeId } : {}),
            ...(Object.keys(changesForType).length ? { custom_field_values: changesForType } : {}),
          });
          setChanges({});
          await mutate();
        } catch (error) {
          setToast({ type: "error", title: "Could not save work item", message: workItemValidationMessage(error) });
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm flex items-center gap-2">
          Type
          <select
            className="rounded border border-subtle bg-surface-1 px-2 py-1"
            value={typeId}
            disabled={disabled || saving}
            onChange={(event) => setTypeId(event.target.value)}
          >
            <option value="" disabled>
              Unspecified
            </option>
            {settings.types
              .filter((option) => option.is_active || option.id === issue.type_id)
              .map((option) => (
                <option key={option.id} value={option.id} disabled={!option.is_active}>
                  {option.name}
                </option>
              ))}
          </select>
        </label>
        {currentType?.is_epic && counts && (
          <span className="text-sm text-secondary">
            {counts.completed ?? 0} of {total} children completed
          </span>
        )}
      </div>
      {retiringFields.length > 0 && (
        <p className="text-sm text-secondary" role="status">
          Move to field history: {retiringFields.join(", ")}
        </p>
      )}
      {conversionError && (
        <p className="text-sm text-danger-primary" role="alert">
          Could not preview this type change.
        </p>
      )}
      <WorkItemFields
        fields={fields.filter((field) => field.is_active || fieldValues[field.id] != null)}
        values={fieldValues}
        disabled={disabled || saving}
        requireValues={changedType || Object.keys(changesForType).length > 0}
        onChange={(id, value) => setChanges((previous) => ({ ...previous, [id]: value }))}
      />
      {(changedType || Object.keys(changesForType).length > 0) && (
        <div className="flex gap-2">
          <Button
            stretch="auto"
            type="submit"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={disabled || (changedType && !conversion)}
            label="Save fields"
          />
          <Button
            stretch="auto"
            size="sm"
            variant="ghost"
            disabled={saving}
            label="Cancel"
            onClick={() => {
              setTypeId(issue.type_id ?? "");
              setChanges({});
            }}
          />
        </div>
      )}
      {!!details?.retired_values.length && (
        <details className="text-sm text-secondary">
          <summary>Field history</summary>
          <ul className="mt-1 space-y-1">
            {details.retired_values.map((entry) => {
              const definition = settings.fields.find((field) => field.id === entry.definition_id);
              return (
                <li key={`${entry.definition_id}:${entry.retired_at}`}>
                  {definition?.name ?? entry.definition_id} ·{" "}
                  {definition ? displayFieldValue(definition, entry.value) : String(entry.value)}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </form>
  );
}

export const IssueTypeSwitcher = observer(function IssueTypeSwitcher({ issueId, disabled }: TIssueTypeSwitcherProps) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString();
  const {
    issue: { getIssueById, updateIssue, fetchIssue },
    subIssues: { stateDistributionByIssueId },
  } = useIssueDetail();
  const issue = getIssueById(issueId);
  const projectId = issue?.project_id;
  const { data: settings } = useWorkItemTypes(slug, projectId);
  const stateDistribution = stateDistributionByIssueId(issueId);
  const visibleChildCounts =
    stateDistribution &&
    Object.fromEntries(Object.entries(stateDistribution).map(([group, ids]) => [group, ids.length]));

  if (!issue || !projectId) return null;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <IssueIdentifier issueId={issueId} projectId={projectId} size="md" enableClickToCopyIdentifier />
      {slug && settings?.enabled && (
        <WorkItemTypeDetails
          key={`${issueId}:${issue.type_id}`}
          issue={issue}
          slug={slug}
          projectId={projectId}
          settings={settings}
          visibleChildCounts={visibleChildCounts}
          disabled={disabled}
          save={async (payload) => {
            await updateIssue(slug, projectId, issueId, payload);
            await fetchIssue(slug, projectId, issueId);
          }}
        />
      )}
    </div>
  );
});
