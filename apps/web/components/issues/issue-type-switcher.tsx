/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Button } from "@makeplane/propel/components/button";
import { WorkItemsOutline } from "@makeplane/propel/icons";
import { WorkItemTypeSelect } from "@plane/blocks/property-select";
import { useTranslation } from "@plane/i18n";
import { setToast } from "@plane/blocks/toast";
import type { TIssue, TIssueFieldValues } from "@plane/types";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useWorkItemTypes } from "@/hooks/use-work-item-types";
import { workItemTypeService } from "@/services/issue/work-item-type.service";
import type { IssueTypeSettings } from "@/services/issue/work-item-type.service";
import {
  displayFieldValue,
  getDefaultCheckboxValues,
  WorkItemFields,
  workItemValidationMessage,
} from "@/components/issues/work-item-types/field-input";

export type TIssueTypeSwitcherProps = {
  workspaceSlug: string;
  projectId: string;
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
  const { t } = useTranslation();
  const [typeId, setTypeId] = useState(issue.type_id ?? "");
  const [changes, setChanges] = useState<TIssueFieldValues>({});
  const [saving, setSaving] = useState(false);
  const currentType = settings.types.find((type) => type.id === issue.type_id);
  const changedType = typeId !== (issue.type_id ?? "");
  // Older work items keep their stored type until the user explicitly saves a change.
  const suggestedType =
    !typeId && !disabled
      ? settings.types.find((type) => type.is_default && type.is_active && !type.is_epic)
      : undefined;
  const fieldTypeId = typeId || suggestedType?.id;
  const fieldValues = { ...issue.custom_field_values, ...changes };
  const fields = settings.fields.filter((field) => fieldTypeId && field.type_ids.includes(fieldTypeId));
  const visibleFields = fields.filter((field) => field.is_active || fieldValues[field.id] != null);
  const { data: details, mutate } = useSWR(
    ["WORK_ITEM_TYPE_DETAILS", slug, projectId, issue.id] as const,
    ([, workspace, project, id]) => workItemTypeService.details(workspace, project, id)
  );
  const {
    data: conversion,
    error: conversionError,
    isValidating: previewing,
    mutate: retryPreview,
  } = useSWR(
    changedType && typeId ? (["WORK_ITEM_TYPE_CONVERSION", slug, projectId, issue.id, typeId] as const) : null,
    ([, workspace, project, id, type]) => workItemTypeService.details(workspace, project, id, type)
  );
  const changesForType = Object.fromEntries(
    fields.flatMap((field) => {
      const value = changes[field.id];
      return value === undefined ? [] : [[field.id, value]];
    })
  );
  const hasChanges = changedType || Object.keys(changesForType).length > 0;
  const canSave =
    hasChanges && !disabled && !saving && (!changedType || (!!conversion && !conversionError && !previewing));
  const retiringFields = Object.keys(conversion?.retiring_values ?? {}).map(
    (id) => settings.fields.find((field) => field.id === id)?.name ?? id
  );
  const counts = visibleChildCounts ?? details?.child_counts;
  const total = Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);

  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSave) return;
        setSaving(true);
        try {
          const fieldsToDefault = changedType ? fields : fields.filter((field) => field.is_required);
          const fieldUpdates = { ...changesForType, ...getDefaultCheckboxValues(fieldsToDefault, fieldValues) };
          await save({
            ...(changedType ? { type_id: typeId } : {}),
            ...(Object.keys(fieldUpdates).length ? { custom_field_values: fieldUpdates } : {}),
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
      <SidebarPropertyListItem icon={WorkItemsOutline} label={t("issue.display.properties.issue_type")}>
        <WorkItemTypeSelect
          types={settings.types}
          value={typeId}
          onChange={setTypeId}
          disabled={disabled || saving}
          variant="select-ghost-md"
        />
        {!changedType && currentType?.is_epic && counts && (
          <span className="text-body-xs-regular text-secondary">
            {counts.completed ?? 0} of {total} children completed
          </span>
        )}
      </SidebarPropertyListItem>
      {previewing && (
        <p role="status" className="text-body-xs-regular text-secondary">
          Checking type change…
        </p>
      )}
      {!previewing && !conversionError && retiringFields.length > 0 && (
        <p className="text-body-xs-regular text-secondary" role="status">
          Saving will move{" "}
          <strong className="font-medium wrap-anywhere text-primary">{retiringFields.join(", ")}</strong> to field
          history.
        </p>
      )}
      {conversionError && !previewing && (
        <div className="flex flex-wrap items-center gap-2 text-body-xs-regular text-danger-primary" role="alert">
          Could not preview this type change.
          <Button
            size="sm"
            variant="secondary"
            stretch="auto"
            label={t("common.retry")}
            onClick={() => void retryPreview()}
          />
        </div>
      )}
      <WorkItemFields
        fields={visibleFields}
        values={fieldValues}
        disabled={disabled || saving}
        requireValues={hasChanges}
        stacked
        onChange={(id, value) => {
          if (suggestedType) setTypeId(suggestedType.id);
          setChanges((previous) => ({ ...previous, [id]: value }));
        }}
      />
      {hasChanges && (
        <div className="flex gap-2">
          <Button
            stretch="auto"
            type="submit"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={!canSave}
            label={t("save_changes")}
          />
          <Button
            stretch="auto"
            size="sm"
            variant="ghost"
            disabled={saving}
            label={t("cancel")}
            onClick={() => {
              setTypeId(issue.type_id ?? "");
              setChanges({});
            }}
          />
        </div>
      )}
      {!!details?.retired_values.length && (
        <details className="text-body-xs-regular text-secondary">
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

export const IssueTypeSwitcher = observer(function IssueTypeSwitcher(props: TIssueTypeSwitcherProps) {
  const { workspaceSlug, projectId, issueId, disabled } = props;
  const {
    issue: { getIssueById, updateIssue, fetchIssue },
    subIssues: { stateDistributionByIssueId },
  } = useIssueDetail();
  const issue = getIssueById(issueId);
  const { data: settings } = useWorkItemTypes(workspaceSlug, projectId);
  const stateDistribution = stateDistributionByIssueId(issueId);
  const visibleChildCounts =
    stateDistribution &&
    Object.fromEntries(Object.entries(stateDistribution).map(([group, ids]) => [group, ids.length]));

  if (!issue || !settings?.enabled) return null;
  return (
    <WorkItemTypeDetails
      key={`${issueId}:${issue.type_id}`}
      issue={issue}
      slug={workspaceSlug}
      projectId={projectId}
      settings={settings}
      visibleChildCounts={visibleChildCounts}
      disabled={disabled}
      save={async (payload) => {
        await updateIssue(workspaceSlug, projectId, issueId, payload);
        await fetchIssue(workspaceSlug, projectId, issueId);
      }}
    />
  );
});
