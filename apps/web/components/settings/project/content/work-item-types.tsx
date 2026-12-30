/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { Badge } from "@makeplane/propel/components/badge";
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { Input, InputGroup } from "@makeplane/propel/components/input";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@makeplane/propel/components/menu";
import {
  AddOutline,
  ArchiveOutline,
  DefaultTabOutline,
  EditOutline,
  EpicOutline,
  MoreHorizontalOutline,
  RestoreOutline,
  WorkItemsOutline,
} from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { SettingsHeading } from "@/components/settings/heading";
import type { IssueType } from "@/services/issue/work-item-type.service";

type Props = {
  types: IssueType[];
  disabled: boolean;
  save: (change: Partial<IssueType>, id?: string) => Promise<boolean>;
};

function TypeDialog({ type, disabled, save, close }: Omit<Props, "types"> & { type?: IssueType; close: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(type?.name ?? "");
  const [description, setDescription] = useState(type?.description ?? "");
  const unchanged = name.trim() === type?.name && description.trim() === type.description;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !disabled) close();
      }}
    >
      <DialogContent size="xs">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={async (event) => {
            event.preventDefault();
            if (disabled || !name.trim() || unchanged) return;
            if (await save({ name: name.trim(), description: description.trim() }, type?.id)) close();
          }}
        >
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>{t(type ? "work_item_types.update.title" : "work_item_types.create.title")}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody>
              <div className="flex flex-col gap-4 text-body-xs-medium">
                <label className="flex flex-col gap-1.5">
                  {t("name")}
                  <InputGroup size="lg">
                    <Input
                      size="lg"
                      required
                      maxLength={255}
                      value={name}
                      disabled={disabled}
                      placeholder={t("work_item_types.create_update.form.name.placeholder")}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </InputGroup>
                </label>
                <label className="flex flex-col gap-1.5">
                  {t("description")}
                  <InputGroup size="lg">
                    <Input
                      size="lg"
                      value={description}
                      disabled={disabled}
                      placeholder={t("work_item_types.create_update.form.description.placeholder")}
                      onChange={(event) => setDescription(event.target.value)}
                    />
                  </InputGroup>
                </label>
              </div>
            </DialogBody>
          </DialogMain>
          <DialogActions>
            <Button
              size="md"
              stretch="auto"
              variant="secondary"
              disabled={disabled}
              onClick={close}
              label={t("cancel")}
            />
            <Button
              size="md"
              stretch="auto"
              type="submit"
              variant="primary"
              loading={disabled}
              disabled={!name.trim() || unchanged}
              label={t(type ? "save_changes" : "work_item_types.create.button")}
            />
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectWorkItemTypes({ types, disabled, save }: Props) {
  const { t } = useTranslation();
  const [editor, setEditor] = useState<IssueType | "new" | null>(null);

  return (
    <section className="space-y-3">
      <SettingsHeading
        variant="h5"
        title={t("work_item_types.settings.types.title")}
        control={
          <Button
            size="sm"
            stretch="auto"
            variant="primary"
            icon={<Icon icon={AddOutline} />}
            label={t("work_item_types.create.button")}
            disabled={disabled}
            onClick={() => setEditor("new")}
          />
        }
      />
      <ul className="divide-y divide-subtle rounded-lg border border-subtle bg-layer-2">
        {types.map((type) => {
          const TypeIcon = type.is_epic ? EpicOutline : WorkItemsOutline;
          return (
            <li className="flex items-center gap-3 px-4 py-3" key={type.id}>
              <TypeIcon aria-hidden className="size-4 shrink-0 text-icon-secondary" />
              <div className="min-w-0 grow">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body-sm-medium wrap-anywhere text-primary">{type.name}</span>
                  {type.is_default && <Badge size="xs" variant="neutral" label={t("common.default")} />}
                  {!type.is_active && <Badge size="xs" variant="grey" label={t("workspace_projects.card.archived")} />}
                </div>
                {type.description && (
                  <p className="mt-1 text-body-xs-regular wrap-anywhere text-tertiary">{type.description}</p>
                )}
              </div>
              <Menu>
                <MenuTrigger
                  render={
                    <IconButton
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      aria-label={`${t("aria_labels.common.more_actions")} · ${type.name}`}
                      icon={<Icon icon={MoreHorizontalOutline} />}
                    />
                  }
                />
                <MenuContent side="bottom" align="end">
                  <MenuItem
                    icon={<Icon icon={EditOutline} />}
                    label={t("common.actions.edit")}
                    onClick={() => setEditor(type)}
                  />
                  {!type.is_default && type.is_active && (
                    <MenuItem
                      icon={<Icon icon={DefaultTabOutline} />}
                      label={t("work_item_types.settings.set_as_default")}
                      onClick={() => void save({ is_default: true }, type.id)}
                    />
                  )}
                  {!type.is_default && (
                    <>
                      <MenuSeparator />
                      <MenuItem
                        icon={<Icon icon={type.is_active ? ArchiveOutline : RestoreOutline} />}
                        label={t(type.is_active ? "archive" : "restore")}
                        onClick={() => void save({ is_active: !type.is_active }, type.id)}
                      />
                    </>
                  )}
                </MenuContent>
              </Menu>
            </li>
          );
        })}
      </ul>
      {editor && (
        <TypeDialog
          type={editor === "new" ? undefined : editor}
          save={save}
          disabled={disabled}
          close={() => setEditor(null)}
        />
      )}
    </section>
  );
}
