/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Button } from "@makeplane/propel/components/button";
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

const inputClass = "min-w-0 rounded border border-subtle bg-surface-1 px-2 py-1.5 text-sm";

function TypeEditor({
  type,
  busy,
  save,
}: {
  type?: IssueType;
  busy: boolean;
  save: (change: Partial<IssueType>) => Promise<boolean>;
}) {
  const [name, setName] = useState(type?.name ?? "");
  const [description, setDescription] = useState(type?.description ?? "");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if ((await save({ name: name.trim(), description })) && !type) {
          setName("");
          setDescription("");
        }
      }}
    >
      <input
        className={inputClass}
        aria-label="Type name"
        placeholder="Type name"
        required
        maxLength={255}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <input
        className={inputClass}
        aria-label="Type description"
        placeholder="Description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Button
        stretch="auto"
        type="submit"
        size="sm"
        variant="secondary"
        disabled={busy || !name.trim()}
        label={type ? "Save" : "Add type"}
      />
      {type &&
        (type.is_default ? (
          <span className="text-secondary">Default</span>
        ) : (
          <>
            <Button
              stretch="auto"
              size="sm"
              variant="ghost"
              disabled={busy || !type.is_active}
              onClick={() => void save({ is_default: true })}
              label="Make default"
            />
            <Button
              stretch="auto"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void save({ is_active: !type.is_active })}
              label={type.is_active ? "Archive" : "Restore"}
            />
          </>
        ))}
    </form>
  );
}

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
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /> Required
        </label>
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
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="text-xs text-secondary">Applies to</legend>
        {types
          .filter((type) => type.is_active || typeIds.includes(type.id))
          .map((type) => (
            <label className="flex items-center gap-1" key={type.id}>
              <input
                type="checkbox"
                checked={typeIds.includes(type.id)}
                onChange={(event) =>
                  setTypeIds(event.target.checked ? [...typeIds, type.id] : typeIds.filter((id) => id !== type.id))
                }
              />{" "}
              {type.name}
            </label>
          ))}
      </fieldset>
    </form>
  );
}

function WorkItemTypeSettingsPage({ params: { workspaceSlug, projectId } }: Route.ComponentProps) {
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
      const response = error as { response?: { data?: Record<string, string | string[]> } };
      setToast({
        type: "error",
        title: "Could not save settings",
        message: Object.values(response.response?.data ?? {})
          .flat()
          .join(" "),
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView section="settings" isProjectView className="h-auto" />;

  return (
    <SettingsContentWrapper>
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Work item types</h1>
        {loadError && <p role="alert">Could not load work item settings.</p>}
        {!data && !loadError && <p role="status">Loading work item settings…</p>}
        {data && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={data.enabled}
              disabled={busy || !isAdmin}
              onChange={(event) => {
                const checked = event.target.checked;
                void save(() => workItemTypeService.enable(workspaceSlug, projectId, checked));
              }}
            />{" "}
            Enable work item types
          </label>
        )}
        {data?.enabled && (
          <>
            <div className="divide-y divide-subtle rounded border border-subtle">
              {data.types.map((type) => (
                <div className="p-3" key={`${type.id}:${type.name}:${type.description}`}>
                  <TypeEditor
                    type={type}
                    busy={busy || !isAdmin}
                    save={(change) =>
                      save(() => workItemTypeService.saveType(workspaceSlug, projectId, change, type.id))
                    }
                  />
                </div>
              ))}
              <div className="p-3">
                <TypeEditor
                  busy={busy || !isAdmin}
                  save={(change) => save(() => workItemTypeService.saveType(workspaceSlug, projectId, change))}
                />
              </div>
            </div>
            <h2 className="text-lg mt-4 font-semibold">Custom fields</h2>
            <div className="divide-y divide-subtle rounded border border-subtle">
              {data.fields.map((field) => (
                <div className="flex flex-col gap-3 p-3" key={field.id}>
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
                        className="flex gap-2"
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
              ))}
              <div className="p-3">
                <FieldEditor
                  types={data.types}
                  busy={busy || !isAdmin}
                  save={(change) => save(() => workItemTypeService.saveField(workspaceSlug, projectId, change))}
                />
              </div>
            </div>
          </>
        )}
      </section>
    </SettingsContentWrapper>
  );
}

export default observer(WorkItemTypeSettingsPage);
