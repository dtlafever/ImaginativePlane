/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useNavigate, useParams } from "react-router";
import useSWR from "swr";
import { Button } from "@makeplane/propel/elements/button";
import { InputField } from "@makeplane/propel/components/input-field";
import { SelectField } from "@makeplane/propel/components/select-field";
import { EPageAccess, EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { CreateFromTemplate } from "@/components/pages/modals/create-from-template";
import { PageHead } from "@/components/core/page-title";
import { useUserPermissions } from "@/hooks/store/user";
import type { TWikiCollection, TWikiPage } from "@/services/page/wiki-page.service";
import { WikiPageService } from "@/services/page/wiki-page.service";

export default observer(function WikiList() {
  const { t } = useTranslation();
  const { workspaceSlug = "" } = useParams();
  const navigate = useNavigate();
  const { allowPermissions } = useUserPermissions();
  const canManageCollections = allowPermissions(
    [EUserPermissions.ADMIN],
    EUserPermissionsLevel.WORKSPACE,
    workspaceSlug
  );
  const service = useMemo(() => new WikiPageService(workspaceSlug), [workspaceSlug]);
  const {
    data: pages,
    error: pagesError,
    mutate: reloadPages,
  } = useSWR(["wiki-pages", workspaceSlug], () => service.list());
  const {
    data: collections,
    error: collectionsError,
    mutate: reloadCollections,
  } = useSWR(["wiki-collections", workspaceSlug], () => service.collections());
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const wikiUrl = `/${workspaceSlug}/wiki`;

  const mutateWiki = async (operation: () => Promise<void>) => {
    setBusy(true);
    setMutationError(false);
    try {
      await operation();
      await Promise.all([reloadPages(), reloadCollections()]);
    } catch {
      setMutationError(true);
    } finally {
      setBusy(false);
    }
  };

  const createPage = (access: EPageAccess, collectionId?: string) =>
    mutateWiki(async () => {
      const page = await service.create({ access, collection_id: collectionId });
      await navigate(`${wikiUrl}/${page.id}`);
    });

  const reorder = (collection: TWikiCollection, offset: number) => {
    const ids = collections?.filter((item) => !item.is_general).map((item) => item.id) ?? [];
    const index = ids.indexOf(collection.id);
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    ids.splice(index, 1);
    ids.splice(target, 0, collection.id);
    return mutateWiki(() => service.reorderCollections(ids));
  };

  const loadError = pagesError || collectionsError;
  const privatePages = pages?.filter((page) => page.access === EPageAccess.PRIVATE) ?? [];
  const collectionOptions =
    collections?.map(({ id, name, is_general }) => ({
      value: id,
      label: is_general ? t("wiki_collections.predefined.general") : name,
    })) ?? [];
  const renderPage = (page: TWikiPage) => (
    <li key={page.id} className="flex items-center justify-between gap-3 px-4 py-3">
      <Link className="min-w-0 flex-1 truncate hover:underline" href={`${wikiUrl}/${page.id}`}>
        {page.name?.trim() || t("wiki_collections.list.untitled")}
      </Link>
      {page.archived_at && <span className="text-secondary">{t("wiki_collections.predefined.archived")}</span>}
      {page.access === EPageAccess.PUBLIC && page.can_manage && (collections?.length ?? 0) > 1 && (
        <div className="max-w-40">
          <SelectField
            aria-label={t("wiki.collection_for_page", {
              name: page.name?.trim() || t("wiki_collections.list.untitled"),
            })}
            disabled={busy}
            size="md"
            width="fit"
            options={collectionOptions}
            value={page.collection_id ?? collections?.find((collection) => collection.is_general)?.id ?? null}
            onValueChange={(collectionId) => {
              if (collectionId) void mutateWiki(() => service.movePage(page.id, collectionId));
            }}
          />
        </div>
      )}
    </li>
  );

  return (
    <main className="h-full overflow-y-auto p-6">
      <PageHead title={t("wiki.title")} />
      <div className="mx-auto max-w-4xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-heading-lg-semibold">{t("wiki.title")}</h1>
          {pages && collections && (
            <div className="flex flex-wrap gap-2">
              <CreateFromTemplate
                workspaceSlug={workspaceSlug}
                collections={collections}
                onCreate={async (payload) => {
                  const page = await service.create(payload);
                  await navigate(`${wikiUrl}/${page.id}`);
                }}
              />
              <Button
                variant="primary"
                size="sm"
                stretch="auto"
                disabled={busy}
                onClick={() => createPage(EPageAccess.PRIVATE)}
              >
                {t("wiki.new_private_page")}
              </Button>
            </div>
          )}
        </header>
        {(mutationError || loadError) && (
          <p role="alert" className="mb-4">
            {t("something_went_wrong_please_try_again")}
          </p>
        )}
        {(!pages || !collections) && !loadError && <LogoSpinner />}
        {pages && collections && (
          <div className="flex flex-col gap-5">
            {canManageCollections && (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!newCollectionName.trim()) return;
                  void mutateWiki(async () => {
                    await service.createCollection(newCollectionName);
                    setNewCollectionName("");
                  });
                }}
              >
                <InputField
                  aria-label={t("wiki_collections.form.name_placeholder_edit")}
                  placeholder={t("wiki_collections.form.name_placeholder_edit")}
                  size="lg"
                  orientation="vertical"
                  maxLength={255}
                  required
                  value={newCollectionName}
                  onChange={(event) => setNewCollectionName(event.target.value)}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  stretch="auto"
                  disabled={busy || !newCollectionName.trim()}
                >
                  {t("wiki_collections.create_modal.submit")}
                </Button>
              </form>
            )}
            {collections.map((collection, index) => {
              const members = pages.filter(
                (page) =>
                  page.access === EPageAccess.PUBLIC &&
                  (page.collection_id === collection.id || (!page.collection_id && collection.is_general))
              );
              return (
                <section key={collection.id} className="rounded-lg border border-subtle">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2">
                    <h2 className="text-body-md-semibold">
                      {collection.is_general ? t("wiki_collections.predefined.general") : collection.name}
                    </h2>
                    <div className="flex flex-wrap gap-1">
                      {canManageCollections && !collection.is_general && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy || index === 1}
                            onClick={() => reorder(collection, -1)}
                          >
                            {t("wiki.move_collection_up")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy || index === collections.length - 1}
                            onClick={() => reorder(collection, 1)}
                          >
                            {t("wiki.move_collection_down")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy}
                            onClick={() => {
                              const name = window
                                .prompt(t("wiki_collections.form.name_placeholder_edit"), collection.name)
                                ?.trim();
                              if (name && name !== collection.name)
                                void mutateWiki(() => service.renameCollection(collection.id, name));
                            }}
                          >
                            {t("common.edit")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  t("wiki.delete_collection_confirmation", {
                                    name: collection.name,
                                    general: t("wiki_collections.predefined.general"),
                                  })
                                )
                              ) {
                                void mutateWiki(() => service.deleteCollection(collection.id));
                              }
                            }}
                          >
                            {t("common.delete")}
                          </Button>
                        </>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        stretch="auto"
                        disabled={busy}
                        onClick={() => createPage(EPageAccess.PUBLIC, collection.id)}
                      >
                        {t("wiki.new_shared_page")}
                      </Button>
                    </div>
                  </div>
                  <ul className="divide-y divide-subtle">{members.map(renderPage)}</ul>
                  {!members.length && (
                    <p className="px-4 py-3 text-secondary">{t("wiki_collections.list.no_pages_title")}</p>
                  )}
                </section>
              );
            })}
            <section className="rounded-lg border border-subtle">
              <h2 className="border-b border-subtle px-4 py-3 text-body-md-semibold">
                {t("wiki_collections.predefined.private")}
              </h2>
              <ul className="divide-y divide-subtle">{privatePages.map(renderPage)}</ul>
              {!privatePages.length && (
                <p className="px-4 py-3 text-secondary">{t("wiki_collections.list.no_pages_title")}</p>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
});
