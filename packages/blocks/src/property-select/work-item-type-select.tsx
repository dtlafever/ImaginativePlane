/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Badge } from "@makeplane/propel/components/badge";
import { ChevronDownOutline, EpicOutline, WorkItemsOutline } from "@makeplane/propel/icons";
import { useTranslation } from "@plane/i18n";
import { Select } from "../select/select";
import type { SelectVariant } from "../select/types";

type WorkItemTypeOption = {
  id: string;
  name: string;
  description: string;
  is_active: boolean;
  is_default: boolean;
  is_epic: boolean;
};

type Props = {
  types: WorkItemTypeOption[];
  value?: string | null;
  onChange: (typeId: string) => void;
  variant: SelectVariant;
  disabled?: boolean;
  tabIndex?: number;
};

function typeIcon(type?: WorkItemTypeOption) {
  const Icon = type?.is_epic ? EpicOutline : WorkItemsOutline;
  return <Icon className="size-4" aria-hidden />;
}

export function WorkItemTypeSelect({ types, value, onChange, variant, disabled, tabIndex }: Props) {
  const { t } = useTranslation();
  const selected = types.find((type) => type.id === value);
  const options = types.filter((type) => type.is_active || type === selected);
  const archived = t("workspace_projects.card.archived");
  const label = selected?.name ?? "Unspecified";
  const heading = t("issue.display.properties.issue_type");

  return (
    <Select<WorkItemTypeOption>
      value={selected ?? null}
      getValues={() => options}
      onChange={(id) => {
        if (id && id !== value) onChange(id);
      }}
      disabled={disabled}
      placeholder={heading}
      pinSelected={false}
      getOptionValue={(type) => type.id}
      getOptionLabel={(type) => type.name}
      getOptionSearchText={(type) => [type.name, type.description].join(" ")}
      getOptionIcon={typeIcon}
      getOptionDisabled={(type) => !type.is_active}
      getOptionDescription={(type) =>
        type.description ? <span className="line-clamp-2 wrap-anywhere">{type.description}</span> : undefined
      }
      getOptionTrailing={(type) =>
        !type.is_active || type.is_default ? (
          <Badge size="xs" variant="neutral" label={type.is_active ? t("common.default") : archived} />
        ) : undefined
      }
    >
      <Select.Trigger<WorkItemTypeOption>
        variant={variant}
        tabIndex={tabIndex}
        className="w-fit max-w-full min-w-0"
        prependIcon={typeIcon(selected)}
        tooltip={{
          heading: selected && !selected.is_active ? [heading, archived].join(", ") : heading,
          emptyContent: label,
        }}
        data-testid="work-item-type-select"
      >
        <span className="min-w-0 truncate">{label}</span>
        {selected && !selected.is_active && <Badge size="xs" variant="neutral" label={archived} />}
        {variant.startsWith("pill-") && !disabled && (
          <ChevronDownOutline className="size-2.5 shrink-0 text-placeholder" aria-hidden />
        )}
      </Select.Trigger>
    </Select>
  );
}
