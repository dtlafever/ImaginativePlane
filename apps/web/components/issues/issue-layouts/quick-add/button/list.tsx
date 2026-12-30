/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";

import { useTranslation } from "@plane/i18n";
import { AddOutline } from "@makeplane/propel/icons";
import type { TQuickAddIssueButton } from "../root";

export const ListQuickAddIssueButton = observer(function ListQuickAddIssueButton(props: TQuickAddIssueButton) {
  const { onClick, isEpic = false } = props;
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-2 bg-layer-transparent px-page-x py-3 text-left hover:bg-layer-transparent-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-strong"
      onClick={onClick}
    >
      <AddOutline className="h-3.5 w-3.5" />
      <span className="text-body-xs-medium">{isEpic ? t("epic.new") : t("issue.new")}</span>
    </button>
  );
});
