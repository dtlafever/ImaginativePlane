/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@makeplane/propel/elements/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { SelectField } from "@makeplane/propel/components/select-field";
import { EPageAccess } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { TTemplatePageInput } from "@/services/page/page-template.service";
import { PageTemplateService } from "@/services/page/page-template.service";
import type { TWikiCollection } from "@/services/page/wiki-page.service";

type Props = {
  workspaceSlug: string;
  projectId?: string;
  defaultAccess?: EPageAccess;
  collections?: TWikiCollection[];
  onCreate: (payload: TTemplatePageInput) => Promise<void>;
};

export function CreateFromTemplate({ workspaceSlug, projectId, defaultAccess, collections, onCreate }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [access, setAccess] = useState(EPageAccess.PUBLIC);
  const [collectionId, setCollectionId] = useState("");
  const attempt = useRef<{ selection: string; requestId: string } | null>(null);
  const service = useMemo(() => new PageTemplateService(workspaceSlug, projectId), [workspaceSlug, projectId]);
  const { data: templates, error: loadError } = useSWR(open ? ["page-templates", workspaceSlug, projectId] : null, () =>
    service.list()
  );

  const submit = async () => {
    const target = access === EPageAccess.PUBLIC ? collectionId : "";
    const selection = JSON.stringify([templateId, access, target]);
    if (attempt.current?.selection !== selection) attempt.current = { selection, requestId: crypto.randomUUID() };
    setSubmitting(true);
    setError(false);
    try {
      await onCreate({
        template_id: templateId,
        request_id: attempt.current.requestId,
        access,
        collection_id: target || undefined,
      });
      setOpen(false);
      attempt.current = null;
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        stretch="auto"
        onClick={() => {
          setAccess(defaultAccess ?? EPageAccess.PUBLIC);
          setError(false);
          setOpen(true);
        }}
      >
        {t("templates.dropdown.label.page")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!submitting) setOpen(value);
        }}
      >
        <DialogContent size="sm">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>{t("templates.dropdown.label.page")}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody>
              {loadError && <p role="alert">{t("something_went_wrong_please_try_again")}</p>}
              {templates?.length === 0 && <p>{t("templates.empty_state.page.no_templates.title")}</p>}
              {!!templates?.length && (
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  <SelectField
                    size="lg"
                    label={t("templates.settings.options.page.label")}
                    placeholder={t("common.select")}
                    required
                    value={templateId || null}
                    disabled={submitting}
                    onValueChange={(id) => setTemplateId(id ?? "")}
                    options={templates.map((template) => ({
                      value: template.id,
                      label: projectId
                        ? `${template.name} (${t(template.project_id ? "common.project" : "common.workspace")})`
                        : template.name,
                    }))}
                  />
                  <SelectField<EPageAccess>
                    size="lg"
                    label={t("wiki.page_visibility")}
                    value={access}
                    disabled={submitting}
                    onValueChange={(value) => {
                      if (value !== null) setAccess(value);
                    }}
                    options={[
                      { value: EPageAccess.PUBLIC, label: t("wiki_collections.predefined.shared") },
                      { value: EPageAccess.PRIVATE, label: t("wiki_collections.predefined.private") },
                    ]}
                  />
                  {collections && access === EPageAccess.PUBLIC && (
                    <SelectField
                      size="lg"
                      label={t("wiki_collections.fallback_name")}
                      value={collectionId || collections.find((collection) => collection.is_general)?.id || null}
                      disabled={submitting}
                      onValueChange={(id) => setCollectionId(id ?? "")}
                      options={collections.map(({ id, name, is_general }) => ({
                        value: id,
                        label: is_general ? t("wiki_collections.predefined.general") : name,
                      }))}
                    />
                  )}
                  {error && <p role="alert">{t("wiki_collections.toasts.create_page_error")}</p>}
                  <Button type="submit" variant="primary" size="sm" stretch="auto" disabled={submitting || !templateId}>
                    {t(
                      submitting
                        ? "templates.settings.use_template.button.loading"
                        : "templates.settings.use_template.button.default"
                    )}
                  </Button>
                </form>
              )}
            </DialogBody>
          </DialogMain>
        </DialogContent>
      </Dialog>
    </>
  );
}
