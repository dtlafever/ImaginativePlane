/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useRef, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "react-router";
import useSWR from "swr";
import { Button } from "@makeplane/propel/elements/button";
import { InputField } from "@makeplane/propel/components/input-field";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import type { EditorRefApi } from "@plane/editor";
import { useTranslation } from "@plane/i18n";
import { EFileAssetType } from "@plane/types";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { DocumentEditor } from "@/components/editor/document/editor";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import type { TPageTemplateDetail } from "@/services/page/page-template.service";
import { PageTemplateService } from "@/services/page/page-template.service";
import { WorkspaceService } from "@/services/workspace.service";

const workspaceService = new WorkspaceService();

export default observer(function PageTemplatesSettings() {
  const { t } = useTranslation();
  const { workspaceSlug = "", projectId } = useParams();
  const { allowPermissions } = useUserPermissions();
  const { getWorkspaceBySlug } = useWorkspace();
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();
  const canManage = allowPermissions(
    [EUserPermissions.ADMIN],
    projectId ? EUserPermissionsLevel.PROJECT : EUserPermissionsLevel.WORKSPACE,
    workspaceSlug,
    projectId
  );
  const service = useMemo(() => new PageTemplateService(workspaceSlug, projectId), [workspaceSlug, projectId]);
  const {
    data: templates,
    error: loadError,
    mutate,
  } = useSWR(canManage ? ["page-templates", workspaceSlug, projectId] : null, () => service.list());
  const [activeTemplate, setActiveTemplate] = useState<TPageTemplateDetail | null>(null);
  const [name, setName] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const editor = useRef<EditorRefApi>(null);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError(false);
    setSaved(false);
    try {
      await operation();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const open = (template: TPageTemplateDetail) => {
    setName(template.name);
    setActiveTemplate(template);
  };

  if (!canManage) return <NotAuthorizedView section="settings" isProjectView={!!projectId} className="h-auto" />;

  return (
    <SettingsContentWrapper>
      <PageHead title={t("templates.settings.options.page.label")} />
      <h1 className="text-heading-lg-semibold mb-5">{t("templates.settings.options.page.label")}</h1>
      {(loadError || error) && <p role="alert">{t("something_went_wrong_please_try_again")}</p>}
      <form
        className="mb-5 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!newName.trim()) return;
          void run(async () => {
            open(await service.create(newName));
            setNewName("");
            await mutate();
          });
        }}
      >
        <InputField
          aria-label={t("templates.settings.form.publish.name.label")}
          placeholder={t("templates.settings.form.publish.name.label")}
          size="lg"
          orientation="vertical"
          maxLength={255}
          required
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
        />
        <Button type="submit" variant="primary" size="sm" stretch="auto" disabled={busy || !newName.trim()}>
          {t("templates.settings.create_template.label")}
        </Button>
      </form>
      <ul className="mb-6 flex flex-wrap gap-2">
        {templates
          ?.filter((template) => template.project_id === (projectId ?? null))
          .map((template) => (
            <li key={template.id}>
              <Button
                variant={template.id === activeTemplate?.id ? "secondary" : "ghost"}
                size="sm"
                stretch="auto"
                disabled={busy}
                onClick={() => run(async () => open(await service.detail(template.id)))}
              >
                {template.name}
              </Button>
            </li>
          ))}
      </ul>
      {activeTemplate && (
        <section className="flex flex-col gap-4 rounded-lg border border-subtle p-4">
          <InputField
            label={t("templates.settings.form.publish.name.label")}
            size="lg"
            orientation="vertical"
            maxLength={255}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <DocumentEditor
            key={activeTemplate.id}
            id={activeTemplate.id}
            ref={editor}
            editable
            workspaceSlug={workspaceSlug}
            workspaceId={getWorkspaceBySlug(workspaceSlug)?.id ?? ""}
            value={activeTemplate.description_html}
            containerClassName="min-h-36"
            searchMentionCallback={(payload) =>
              workspaceService.searchEntity(workspaceSlug, { ...payload, project_id: projectId })
            }
            uploadFile={async (blockId, file) =>
              (
                await uploadEditorAsset({
                  blockId,
                  data: { entity_identifier: activeTemplate.id, entity_type: EFileAssetType.PAGE_TEMPLATE },
                  file,
                  workspaceSlug,
                })
              ).asset_id
            }
            duplicateFile={async (assetId) =>
              (
                await duplicateEditorAsset({
                  assetId,
                  entityId: activeTemplate.id,
                  entityType: EFileAssetType.PAGE_TEMPLATE,
                  workspaceSlug,
                })
              ).asset_id
            }
            preserveAssets
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              stretch="auto"
              disabled={busy || !name.trim()}
              onClick={() =>
                run(async () => {
                  const html = editor.current?.getDocument().html ?? activeTemplate.description_html;
                  await service.update(activeTemplate.id, name, html);
                  await mutate();
                  setSaved(true);
                })
              }
            >
              {t("common.save_changes")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              stretch="auto"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("wiki.delete_template_confirmation", { name: activeTemplate.name }))) {
                  void run(async () => {
                    await service.remove(activeTemplate.id);
                    setActiveTemplate(null);
                    await mutate();
                  });
                }
              }}
            >
              {t("templates.delete_confirmation.title")}
            </Button>
            {saved && <span role="status">{t("templates.toasts.update.success.title")}</span>}
          </div>
        </section>
      )}
    </SettingsContentWrapper>
  );
});
