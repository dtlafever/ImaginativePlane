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
import { EPageAccess, EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { getPageName } from "@plane/utils";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { CreateFromTemplate } from "@/components/pages/modals/create-from-template";
import { PageHead } from "@/components/core/page-title";
import { useUserPermissions } from "@/hooks/store/user";
import type { TWikiCollection, TWikiPage } from "@/services/page/wiki-page.service";
import { WikiPageService } from "@/services/page/wiki-page.service";

export default observer(function WikiList() {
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
  const renderPage = (page: TWikiPage) => (
    <li key={page.id} className="flex items-center justify-between gap-3 px-4 py-3">
      <Link className="min-w-0 flex-1 truncate hover:underline" href={`${wikiUrl}/${page.id}`}>
        {getPageName(page.name)}
      </Link>
      {page.archived_at && <span className="text-secondary">Archived</span>}
      {page.access === EPageAccess.PUBLIC && page.can_manage && (collections?.length ?? 0) > 1 && (
        <select
          aria-label={`Collection for ${getPageName(page.name)}`}
          className="max-w-40 rounded border border-subtle bg-layer-1 px-2 py-1 text-body-xs-regular"
          disabled={busy}
          value={page.collection_id ?? collections?.find((collection) => collection.is_general)?.id}
          onChange={(event) => {
            const collectionId = event.target.value;
            void mutateWiki(() => service.movePage(page.id, collectionId));
          }}
        >
          {collections?.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
      )}
    </li>
  );

  return (
    <main className="h-full overflow-y-auto p-6">
      <PageHead title="Wiki" />
      <div className="mx-auto max-w-4xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-heading-lg-semibold">Wiki</h1>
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
                New private page
              </Button>
            </div>
          )}
        </header>
        {mutationError && (
          <p role="alert" className="mb-4">
            Could not update the Wiki. Try again.
          </p>
        )}
        {loadError && <p role="alert">Wiki pages are unavailable.</p>}
        {(!pages || !collections) && !loadError && <LogoSpinner />}
        {pages && collections && (
          <div className="flex flex-col gap-5">
            {canManageCollections && (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void mutateWiki(async () => {
                    await service.createCollection(newCollectionName);
                    setNewCollectionName("");
                  });
                }}
              >
                <input
                  aria-label="Collection name"
                  placeholder="Collection name"
                  maxLength={255}
                  required
                  value={newCollectionName}
                  onChange={(event) => setNewCollectionName(event.target.value)}
                  className="rounded border border-subtle bg-layer-1 px-3 py-1.5"
                />
                <Button type="submit" variant="secondary" size="sm" stretch="auto" disabled={busy}>
                  Create collection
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
                    <h2 className="text-body-md-semibold">{collection.name}</h2>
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
                            Move up
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy || index === collections.length - 1}
                            onClick={() => reorder(collection, 1)}
                          >
                            Move down
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy}
                            onClick={() => {
                              const name = window.prompt("Rename collection", collection.name)?.trim();
                              if (name && name !== collection.name)
                                void mutateWiki(() => service.renameCollection(collection.id, name));
                            }}
                          >
                            Rename
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            stretch="auto"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Delete "${collection.name}" and move its pages to General?`)) {
                                void mutateWiki(() => service.deleteCollection(collection.id));
                              }
                            }}
                          >
                            Delete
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
                        New shared page
                      </Button>
                    </div>
                  </div>
                  <ul className="divide-y divide-subtle">{members.map(renderPage)}</ul>
                  {!members.length && <p className="px-4 py-3 text-secondary">No pages yet</p>}
                </section>
              );
            })}
            <section className="rounded-lg border border-subtle">
              <h2 className="border-b border-subtle px-4 py-3 text-body-md-semibold">Private</h2>
              <ul className="divide-y divide-subtle">{privatePages.map(renderPage)}</ul>
              {!privatePages.length && <p className="px-4 py-3 text-secondary">No private pages yet</p>}
            </section>
          </div>
        )}
      </div>
    </main>
  );
});
