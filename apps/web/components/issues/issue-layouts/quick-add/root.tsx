/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { FC } from "react";
import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import type { UseFormRegister } from "react-hook-form";
import { useForm } from "react-hook-form";
// plane imports
import { useTranslation } from "@plane/i18n";
import { AddOutline } from "@makeplane/propel/icons";
import { setPromiseToast } from "@plane/blocks/toast";
import type { EIssueLayoutTypes, IProject, TIssue } from "@plane/types";
import { cn, createIssuePayload } from "@plane/utils";
import { CreateUpdateIssueModal } from "@/components/issues/issue-modal/modal";
import { getDefaultCheckboxValues, workItemValidationMessage } from "@/components/issues/work-item-types/field-input";
import { useWorkItemTypes } from "@/hooks/use-work-item-types";
// local imports
import { QuickAddIssueFormRoot } from "./form";
import { useCreateIssueToastActions } from "../../create-issue-toast-action-items";

export type TQuickAddIssueForm = {
  ref: React.RefObject<HTMLFormElement | null>;
  isOpen: boolean;
  projectDetail: IProject;
  hasError: boolean;
  register: UseFormRegister<TIssue>;
  onSubmit: () => void;
  isEpic: boolean;
};

export type TQuickAddIssueButton = {
  isEpic?: boolean;
  onClick: () => void;
};

type TQuickAddIssueRoot = {
  isQuickAddOpen?: boolean;
  layout: EIssueLayoutTypes;
  prePopulatedData?: Partial<TIssue>;
  QuickAddButton?: FC<TQuickAddIssueButton>;
  customQuickAddButton?: React.ReactNode;
  containerClassName?: string;
  setIsQuickAddOpen?: (isOpen: boolean) => void;
  quickAddCallback?: (projectId: string | null | undefined, data: TIssue) => Promise<TIssue | undefined>;
  isEpic?: boolean;
};

const defaultValues: Partial<TIssue> = {
  name: "",
};

export const QuickAddIssueRoot = observer(function QuickAddIssueRoot(props: TQuickAddIssueRoot) {
  const {
    isQuickAddOpen,
    layout,
    prePopulatedData,
    QuickAddButton,
    customQuickAddButton,
    containerClassName = "",
    setIsQuickAddOpen,
    quickAddCallback,
    isEpic = false,
  } = props;
  // i18n
  const { t } = useTranslation();
  // router
  const { workspaceSlug, projectId } = useParams();
  const { data: typeSettings, mutate: loadTypeSettings } = useWorkItemTypes(
    workspaceSlug?.toString(),
    isEpic ? undefined : projectId?.toString()
  );
  // propel: toast actions cross the boundary as data, never as JSX
  const buildCreateIssueToastActions = useCreateIssueToastActions();
  // states
  const [isOpen, setIsOpen] = useState(isQuickAddOpen ?? false);
  const [createModalData, setCreateModalData] = useState<Partial<TIssue>>();
  // form info
  const {
    reset,
    handleSubmit,
    setFocus,
    register,
    formState: { errors, isSubmitting },
  } = useForm<TIssue>({ defaultValues });

  useEffect(() => {
    if (isQuickAddOpen !== undefined) {
      setIsOpen(isQuickAddOpen);
    }
  }, [isQuickAddOpen]);

  useEffect(() => {
    if (!isOpen) reset({ ...defaultValues });
  }, [isOpen, reset]);

  // oxlint-disable-next-line no-shadow
  const handleIsOpen = (isOpen: boolean) => {
    if (isQuickAddOpen !== undefined && setIsQuickAddOpen) {
      setIsQuickAddOpen(isOpen);
    } else {
      setIsOpen(isOpen);
    }
  };

  const openQuickAdd = () => handleIsOpen(true);

  const onSubmitHandler = async (formData: TIssue) => {
    if (isSubmitting || !workspaceSlug || !projectId) return;

    const issueData = { ...prePopulatedData, ...formData, project_id: projectId.toString() };
    if (!isEpic) {
      const settings = typeSettings ?? (await loadTypeSettings().catch(() => undefined));
      const typeId = issueData.type_id ?? settings?.types.find((type) => type.is_active && type.is_default)?.id;
      const fields =
        settings?.enabled && typeId
          ? settings.fields.filter((field) => field.is_active && field.type_ids.includes(typeId))
          : [];
      // Keep inline add title-only. Collect required custom values in the full create form.
      if (fields.some((field) => field.is_required && field.kind !== "checkbox")) {
        setCreateModalData(issueData);
        return;
      }
      const checkboxDefaults = getDefaultCheckboxValues(fields, issueData.custom_field_values);
      if (Object.keys(checkboxDefaults).length) {
        issueData.custom_field_values = { ...issueData.custom_field_values, ...checkboxDefaults };
      }
    }

    if (quickAddCallback) {
      const quickAddPromise = quickAddCallback(
        issueData.project_id,
        createIssuePayload(issueData.project_id, issueData)
      );
      setPromiseToast<any>(quickAddPromise, {
        loading: isEpic ? t("epic.adding") : t("issue.adding"),
        success: {
          title: t("common.success"),
          message: () => `${isEpic ? t("epic.create.success") : t("issue.create.success")}`,
          actionItems: (data) =>
            buildCreateIssueToastActions({ workspaceSlug: workspaceSlug.toString(), issueId: data.id, isEpic }),
        },
        error: {
          title: t("common.error.label"),
          message: (err) => workItemValidationMessage(err) || err?.message || t("common.error.message"),
        },
      });

      await quickAddPromise.then(() => reset({ ...defaultValues })).catch(() => {});
    }
  };

  if (!projectId) return null;

  return (
    <div
      className={cn(
        containerClassName,
        errors && errors?.name && errors?.name?.message ? `border-danger-strong bg-danger-subtle` : ``
      )}
    >
      {isOpen && !createModalData && (
        <QuickAddIssueFormRoot
          isOpen={isOpen}
          layout={layout}
          prePopulatedData={prePopulatedData}
          projectId={projectId.toString()}
          hasError={!!errors.name?.message}
          setFocus={setFocus}
          register={register}
          onSubmit={handleSubmit(onSubmitHandler)}
          onClose={() => handleIsOpen(false)}
          isEpic={isEpic}
        />
      )}
      {!isOpen && !createModalData && (
        <>
          {QuickAddButton && <QuickAddButton isEpic={isEpic} onClick={openQuickAdd} />}
          {customQuickAddButton && <>{customQuickAddButton}</>}
          {!QuickAddButton && !customQuickAddButton && (
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 bg-layer-transparent px-2 py-3 hover:bg-layer-transparent-hover"
              onClick={openQuickAdd}
            >
              <AddOutline className="h-3.5 w-3.5" />
              <span className="text-body-xs-medium">{t(`${isEpic ? "epic.new" : "issue.new"}`)}</span>
            </button>
          )}
        </>
      )}
      <CreateUpdateIssueModal
        isOpen={!!createModalData}
        onClose={() => setCreateModalData(undefined)}
        onSubmit={async () => reset(defaultValues)}
        data={createModalData}
      />
    </div>
  );
});
