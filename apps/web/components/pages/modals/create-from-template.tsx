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
import { EPageAccess } from "@plane/constants";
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
        New from template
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
                <DialogTitle>New page from template</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody>
              {loadError && <p role="alert">Could not load templates.</p>}
              {templates?.length === 0 && <p>No templates available.</p>}
              {!!templates?.length && (
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  <label className="flex flex-col gap-1">
                    Page template
                    <select
                      aria-label="Page template"
                      className="rounded border border-subtle bg-layer-1 p-2"
                      required
                      value={templateId}
                      disabled={submitting}
                      onChange={(event) => setTemplateId(event.target.value)}
                    >
                      <option value="">Select a template</option>
                      {templates.map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.name}
                          {projectId ? (template.project_id ? " (Project)" : " (Workspace)") : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    Access
                    <select
                      aria-label="Access"
                      className="rounded border border-subtle bg-layer-1 p-2"
                      value={access}
                      disabled={submitting}
                      onChange={(event) => setAccess(Number(event.target.value))}
                    >
                      <option value={EPageAccess.PUBLIC}>Shared</option>
                      <option value={EPageAccess.PRIVATE}>Private</option>
                    </select>
                  </label>
                  {collections && access === EPageAccess.PUBLIC && (
                    <label className="flex flex-col gap-1">
                      Collection
                      <select
                        aria-label="Collection"
                        className="rounded border border-subtle bg-layer-1 p-2"
                        value={collectionId || collections.find((collection) => collection.is_general)?.id}
                        disabled={submitting}
                        onChange={(event) => setCollectionId(event.target.value)}
                      >
                        {collections.map((collection) => (
                          <option key={collection.id} value={collection.id}>
                            {collection.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {error && <p role="alert">Could not create the page. Try again.</p>}
                  <Button type="submit" variant="primary" size="sm" stretch="auto" disabled={submitting || !templateId}>
                    {submitting ? "Creating page" : "Create page"}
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
