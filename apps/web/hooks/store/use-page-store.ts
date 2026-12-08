/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useContext } from "react";
// context
import { StoreContext } from "@/lib/store-context";
// mobx store
import type { IProjectPageStore } from "@/store/pages/project-page.store";

import type { WikiPageStore } from "@/store/pages/wiki-page.store";

export enum EPageStoreType {
  WIKI = "WORKSPACE_WIKI_PAGE",
  PROJECT = "PROJECT_PAGE",
}

export type TReturnType = {
  [EPageStoreType.PROJECT]: IProjectPageStore;
  [EPageStoreType.WIKI]: WikiPageStore;
};

export const usePageStore = <T extends EPageStoreType>(storeType: T): TReturnType[T] => {
  const context = useContext(StoreContext);
  if (context === undefined) throw new Error("usePageStore must be used within StoreProvider");

  const stores: TReturnType = {
    [EPageStoreType.PROJECT]: context.projectPages,
    [EPageStoreType.WIKI]: context.wikiPages,
  };
  return stores[storeType];
};
