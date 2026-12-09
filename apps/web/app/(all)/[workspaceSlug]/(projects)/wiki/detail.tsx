/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "react-router";
import useSWR from "swr";
import { EPageAccess } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { EFileAssetType } from "@plane/types";
import type { TWebhookConnectionQueryParams } from "@plane/types";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { PageHead } from "@/components/core/page-title";
import { PageRoot } from "@/components/pages/editor/page-root";
import type { TPageRootConfig, TPageRootHandlers } from "@/components/pages/editor/page-root";
import { PageOptionsDropdown } from "@/components/pages/editor/toolbar/options-dropdown";
import { useEditorConfig } from "@/hooks/editor";
import { EPageStoreType, usePageStore } from "@/hooks/store";
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { WikiPageService } from "@/services/page/wiki-page.service";
import { WorkspaceService } from "@/services/workspace.service";

const workspaceService = new WorkspaceService();
const storeType = EPageStoreType.WIKI;

export default observer(function WikiDetail() {
  const { t } = useTranslation();
  const { workspaceSlug = "", pageId = "" } = useParams();
  const { getPageById, createPage, fetchPageDetails } = usePageStore(storeType);
  const { getWorkspaceBySlug } = useWorkspace();
  const workspaceId = getWorkspaceBySlug(workspaceSlug)?.id ?? "";
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();
  const { getEditorFileHandlers } = useEditorConfig();
  const wikiUrl = `/${workspaceSlug}/wiki`;
  const service = useMemo(() => new WikiPageService(workspaceSlug), [workspaceSlug]);
  const { data, error } = useSWR(["wiki-page", workspaceSlug, pageId], () => fetchPageDetails(workspaceSlug, pageId));
  const page = getPageById(pageId);
  const handlers: TPageRootHandlers = useMemo(
    () => ({
      create: createPage,
      fetchAllVersions: (id) => service.versions(id),
      fetchDescriptionBinary: () => service.fetchDescription(pageId),
      fetchVersionDetails: (id, versionId) => service.version(id, versionId),
      fetchEntity: (payload) => workspaceService.searchEntity(workspaceSlug, payload),
      getRedirectionLink: (id) => (id ? `${wikiUrl}/${id}` : wikiUrl),
      updateDescription: (document) => service.updateDescription(pageId, document),
    }),
    [createPage, pageId, service, wikiUrl, workspaceSlug]
  );
  const config: TPageRootConfig = useMemo(
    () => ({
      fileHandler: getEditorFileHandlers({
        workspaceId,
        workspaceSlug,
        uploadFile: async (blockId, file) =>
          (
            await uploadEditorAsset({
              blockId,
              data: { entity_identifier: pageId, entity_type: EFileAssetType.PAGE_DESCRIPTION },
              file,
              workspaceSlug,
            })
          ).asset_id,
        duplicateFile: async (assetId) =>
          (
            await duplicateEditorAsset({
              assetId,
              entityId: pageId,
              entityType: EFileAssetType.PAGE_DESCRIPTION,
              workspaceSlug,
            })
          ).asset_id,
      }),
    }),
    [duplicateEditorAsset, getEditorFileHandlers, pageId, uploadEditorAsset, workspaceId, workspaceSlug]
  );
  const connection: TWebhookConnectionQueryParams = useMemo(
    () => ({ documentType: "workspace_page", workspaceSlug }),
    [workspaceSlug]
  );

  if (error)
    return (
      <p className="p-6" role="alert">
        {t("wiki.page_not_found")}
      </p>
    );
  if (!data || !page)
    return (
      <div className="grid size-full place-items-center">
        <LogoSpinner />
      </div>
    );

  return (
    <div className="flex size-full flex-col overflow-hidden">
      <PageHead title={page.name?.trim() || t("wiki_collections.list.untitled")} />
      <header className="flex shrink-0 items-center gap-3 border-b border-subtle px-5 py-2">
        <Link href={wikiUrl} className="text-body-sm-semibold hover:underline">
          {t("wiki.title")}
        </Link>
        <span className="text-body-xs-regular text-secondary">
          {t(
            page.access === EPageAccess.PRIVATE
              ? "wiki_collections.predefined.private"
              : "wiki_collections.predefined.shared"
          )}
        </span>
        <div className="ml-auto">
          <PageOptionsDropdown page={page} storeType={storeType} />
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <PageRoot
          key={pageId}
          config={config}
          handlers={handlers}
          page={page}
          storeType={storeType}
          webhookConnectionParams={connection}
          workspaceSlug={workspaceSlug}
        />
      </div>
    </div>
  );
});
