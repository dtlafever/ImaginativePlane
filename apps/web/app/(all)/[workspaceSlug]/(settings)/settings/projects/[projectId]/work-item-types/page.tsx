/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Button } from "@makeplane/propel/components/button";
import { Switch } from "@makeplane/propel/components/switch";
import { Checkbox } from "@makeplane/propel/components/checkbox";
import { Badge } from "@makeplane/propel/components/badge";
import { WorkItemsOutline } from "@makeplane/propel/icons";
import { Breadcrumbs } from "@plane/blocks/breadcrumb";
import { useTranslation } from "@plane/i18n";
import { BreadcrumbLink } from "@/components/common/breadcrumb-link";
import { PageHead } from "@/components/core/page-title";
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsPageHeader } from "@/components/settings/page-header";
import { ProjectWorkItemTypes } from "@/components/settings/project/content/work-item-types";
import { workItemValidationMessage } from "@/components/issues/work-item-types/field-input";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { setToast } from "@plane/blocks/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { useUserPermissions } from "@/hooks/store/user";
import { useWorkItemTypes } from "@/hooks/use-work-item-types";
import { workItemTypeService } from "@/services/issue/work-item-type.service";
import type { IssueField, IssueFieldKind, IssueType } from "@/services/issue/work-item-type.service";
import type { Route } from "./+types/page";

const fieldKinds: Record<IssueFieldKind, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  checkbox: "Checkbox",
  single_select: "Single select",
};

const inputClass =
  "min-w-0 max-w-full rounded-md border border-subtle bg-layer-2 px-2 py-1.5 text-body-xs-regular text-primary focus-visible:ring-2 focus-visible:ring-accent-strong";

function FieldEditor({
  field,
  types,
  busy,
  save,
}: {
  field?: IssueField;
  types: IssueType[];
  busy: boolean;
  save: (change: Partial<IssueField>) => Promise<boolean>;
}) {
  const [name, setName] = useState(field?.name ?? "");
  const [kind, setKind] = useState<IssueFieldKind>(field?.kind ?? "text");
  const [required, setRequired] = useState(field?.is_required ?? false);
  const [position, setPosition] = useState(field?.position ?? 0);
  const [typeIds, setTypeIds] = useState(field?.type_ids ?? []);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if ((await save({ name: name.trim(), kind, is_required: required, position, type_ids: typeIds })) && !field) {
          setName("");
          setRequired(false);
          setTypeIds([]);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={inputClass}
          aria-label="Field name"
          placeholder="Field name"
          required
          maxLength={255}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <select
          className={inputClass}
          aria-label="Field value type"
          value={kind}
          disabled={!!field}
          onChange={(event) => setKind(event.target.value as IssueFieldKind)}
        >
          {Object.entries(fieldKinds).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          Position
          <input
            className={`${inputClass} w-20`}
            type="number"
            min={0}
            value={position}
            onChange={(event) => setPosition(event.target.valueAsNumber || 0)}
          />
        </label>
        <Checkbox checked={required} onCheckedChange={setRequired} label="Required" />
        <Button
          stretch="auto"
          type="submit"
          size="sm"
          variant="secondary"
          disabled={busy || !name.trim()}
          label={field ? "Save" : "Add field"}
        />
        {field && (
          <Button
            stretch="auto"
            size="sm"
            variant="ghost"
            disabled={busy}
            label={field.is_active ? "Archive" : "Restore"}
            onClick={() => void save({ is_active: !field.is_active })}
          />
        )}
      </div>
      <fieldset className="flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere">
        <legend className="text-body-xs-medium text-secondary">Applies to</legend>
        {types
          .filter((type) => type.is_active || typeIds.includes(type.id))
          .map((type) => (
            <Checkbox
              key={type.id}
              checked={typeIds.includes(type.id)}
              label={type.name}
              onCheckedChange={(checked) =>
                setTypeIds(checked ? [...typeIds, type.id] : typeIds.filter((id) => id !== type.id))
              }
            />
          ))}
      </fieldset>
    </form>
  );
}

function WorkItemTypeSettingsPage({ params: { workspaceSlug, projectId } }: Route.ComponentProps) {
  const { t } = useTranslation();
  const title = t("project_settings.work_item_types.heading");
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { data, error: loadError, mutate } = useWorkItemTypes(workspaceSlug, projectId);
  const [busy, setBusy] = useState(false);
  const [optionName, setOptionName] = useState<Record<string, string>>({});
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT);

  const save = async (request: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await request();
      await mutate();
      return true;
    } catch (error) {
      setToast({
        type: "error",
        title: "Could not save settings",
        message: workItemValidationMessage(error),
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView section="settings" isProjectView className="h-auto" />;

  return (
    <SettingsContentWrapper
      header={
        <SettingsPageHeader
          leftItem={
            <Breadcrumbs>
              <Breadcrumbs.Item
                component={
                  <BreadcrumbLink label={title} icon={<WorkItemsOutline className="size-4 text-tertiary" />} />
                }
              />
            </Breadcrumbs>
          }
        />
      }
    >
      <PageHead title={title} />
      <section className="flex flex-col gap-7">
        <SettingsHeading title={title} description={t("project_settings.work_item_types.description")} />
        {loadError && (
          <div role="alert" className="flex items-center gap-2 text-body-sm-regular">
            Could not load work item settings.
            <Button
              size="sm"
              variant="secondary"
              stretch="auto"
              label={t("common.retry")}
              onClick={() => void mutate()}
            />
          </div>
        )}
        {!data && !loadError && <p role="status">Loading work item settings…</p>}
        {data && (
          <SettingsBoxedControlItem
            title="Enable work item types"
            description="Start with Task and Epic or add your own types. New work items use the project default."
            control={
              <Switch
                size="sm"
                aria-label="Enable work item types"
                checked={data.enabled}
                disabled={busy || !isAdmin}
                onCheckedChange={(checked) =>
                  void save(() => workItemTypeService.enable(workspaceSlug, projectId, checked))
                }
              />
            }
          />
        )}
        {data?.enabled && (
          <>
            <ProjectWorkItemTypes
              types={data.types}
              disabled={busy || !isAdmin}
              save={(change, id) => save(() => workItemTypeService.saveType(workspaceSlug, projectId, change, id))}
            />
            <section className="space-y-3">
              <SettingsHeading
                variant="h5"
                title="Custom fields"
                description="Choose which types use each field. Shared fields keep their values when a work item changes type."
              />
              <div className="divide-y divide-subtle rounded-lg border border-subtle bg-layer-2 text-body-xs-regular">
                {data.fields.map((field) => (
                  <details className="px-4 py-3" key={field.id}>
                    <summary className="cursor-pointer text-body-sm-medium wrap-anywhere">
                      {field.name}{" "}
                      <span className="mx-2 text-body-xs-regular text-tertiary">{fieldKinds[field.kind]}</span>
                      {!field.is_active && (
                        <Badge size="xs" variant="grey" label={t("workspace_projects.card.archived")} />
                      )}
                    </summary>
                    <div className="mt-3 flex flex-col gap-3">
                      <FieldEditor
                        field={field}
                        types={data.types}
                        busy={busy || !isAdmin}
                        save={(change) =>
                          save(() => workItemTypeService.saveField(workspaceSlug, projectId, change, field.id))
                        }
                      />
                      {field.kind === "single_select" && (
                        <div className="flex flex-col gap-2 pl-4">
                          {field.options.map((option) => (
                            <form
                              key={option.id}
                              className="flex flex-wrap items-center gap-2"
                              onSubmit={(event) => {
                                event.preventDefault();
                                const form = new FormData(event.currentTarget);
                                void save(() =>
                                  workItemTypeService.saveOption(
                                    workspaceSlug,
                                    projectId,
                                    field.id,
                                    {
                                      name: String(form.get("name")).trim(),
                                      position: Number(form.get("position")),
                                    },
                                    option.id
                                  )
                                );
                              }}
                            >
                              <input
                                className={inputClass}
                                aria-label="Option name"
                                name="name"
                                defaultValue={option.name}
                                required
                              />
                              <input
                                className={`${inputClass} w-20`}
                                aria-label="Option position"
                                name="position"
                                type="number"
                                min={0}
                                defaultValue={option.position}
                                required
                              />
                              <Button
                                stretch="auto"
                                type="submit"
                                size="sm"
                                variant="secondary"
                                disabled={busy || !isAdmin}
                                label="Save option"
                              />
                              <Button
                                stretch="auto"
                                size="sm"
                                variant="ghost"
                                disabled={busy || !isAdmin}
                                label={option.is_active ? "Archive" : "Restore"}
                                onClick={() =>
                                  void save(() =>
                                    workItemTypeService.saveOption(
                                      workspaceSlug,
                                      projectId,
                                      field.id,
                                      { is_active: !option.is_active },
                                      option.id
                                    )
                                  )
                                }
                              />
                            </form>
                          ))}
                          <form
                            className="flex flex-wrap gap-2"
                            onSubmit={async (event) => {
                              event.preventDefault();
                              const name = optionName[field.id]?.trim();
                              if (
                                name &&
                                (await save(() =>
                                  workItemTypeService.saveOption(workspaceSlug, projectId, field.id, { name })
                                ))
                              ) {
                                setOptionName((previous) => ({ ...previous, [field.id]: "" }));
                              }
                            }}
                          >
                            <input
                              className={inputClass}
                              aria-label="New option name"
                              placeholder="Option name"
                              required
                              value={optionName[field.id] ?? ""}
                              onChange={(event) => setOptionName({ ...optionName, [field.id]: event.target.value })}
                            />
                            <Button
                              stretch="auto"
                              type="submit"
                              size="sm"
                              variant="secondary"
                              disabled={busy || !isAdmin}
                              label="Add option"
                            />
                          </form>
                        </div>
                      )}
                    </div>
                  </details>
                ))}
                <details className="px-4 py-3">
                  <summary className="cursor-pointer text-body-sm-medium text-secondary">Add field</summary>
                  <div className="mt-3">
                    <FieldEditor
                      types={data.types}
                      busy={busy || !isAdmin}
                      save={(change) => save(() => workItemTypeService.saveField(workspaceSlug, projectId, change))}
                    />
                  </div>
                </details>
              </div>
            </section>
          </>
        )}
      </section>
    </SettingsContentWrapper>
  );
}

export default observer(WorkItemTypeSettingsPage);
