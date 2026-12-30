/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Checkbox } from "@makeplane/propel/components/checkbox";
import type { TIssueFieldValues } from "@plane/types";
import type { IssueField } from "@/services/issue/work-item-type.service";

type FieldValue = TIssueFieldValues[string];

export function getDefaultCheckboxValues(fields: IssueField[], values?: TIssueFieldValues): TIssueFieldValues {
  return Object.fromEntries(
    fields
      .filter((field) => field.is_active && field.kind === "checkbox" && values?.[field.id] == null)
      .map((field) => [field.id, false])
  );
}

export function displayFieldValue(field: IssueField, value: FieldValue | undefined) {
  if (field.kind === "checkbox") return value === true ? "Yes" : "No";
  if (value == null) return "—";
  if (field.kind === "single_select") return field.options.find((option) => option.id === value)?.name ?? "Unavailable";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function WorkItemFieldInput({
  field,
  value,
  onChange,
  disabled,
  requireValue = false,
}: {
  field: IssueField;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
  disabled?: boolean;
  requireValue?: boolean;
}) {
  const className = "w-full rounded border border-subtle bg-surface-1 px-2 py-1.5 text-sm";
  const required = requireValue && field.is_required;
  if (field.kind === "checkbox") {
    return (
      <div className="wrap-anywhere">
        <Checkbox
          label={field.is_required ? `${field.name} *` : field.name}
          aria-label={field.name}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      </div>
    );
  }
  if (field.kind === "single_select") {
    return (
      <select
        className={className}
        aria-label={field.name}
        disabled={disabled}
        required={required}
        value={value == null ? "" : String(value)}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">Select an option</option>
        {field.options
          .filter((option) => option.is_active || option.id === value)
          .map((option) => (
            <option key={option.id} value={option.id} disabled={!option.is_active}>
              {option.name}
            </option>
          ))}
      </select>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <input
        className={className}
        aria-label={field.name}
        type={field.kind}
        value={value == null ? "" : String(value)}
        required={required}
        disabled={disabled}
        step={field.kind === "number" ? "any" : undefined}
        onChange={(event) => {
          const { value: inputValue, valueAsNumber } = event.target;
          onChange(
            field.kind === "number"
              ? inputValue
                ? valueAsNumber
                : null
              : inputValue || (field.kind === "text" ? "" : null)
          );
        }}
      />
      {field.kind === "text" && value != null && !disabled && (
        <button type="button" className="text-xs px-1 text-secondary" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
    </div>
  );
}

export function WorkItemFields({
  fields,
  values,
  onChange,
  disabled,
  requireValues,
  stacked = false,
}: {
  fields: IssueField[];
  values?: TIssueFieldValues;
  onChange: (id: string, value: FieldValue) => void;
  disabled?: boolean;
  requireValues?: boolean;
  stacked?: boolean;
}) {
  if (!fields.length) return null;
  return (
    <div className={stacked ? "grid gap-3" : "grid gap-3 sm:grid-cols-2"}>
      {fields.map((field) => {
        const input = (
          <WorkItemFieldInput
            field={field}
            value={values?.[field.id]}
            onChange={(value) => onChange(field.id, value)}
            disabled={disabled || !field.is_active}
            requireValue={requireValues}
          />
        );
        return field.kind === "checkbox" ? (
          <div className="min-w-0" key={field.id}>
            {input}
          </div>
        ) : (
          <label className="flex min-w-0 flex-col gap-1 text-body-xs-medium text-secondary" key={field.id}>
            <span className="wrap-anywhere">
              {field.name}
              {field.is_required ? " *" : ""}
            </span>
            {input}
          </label>
        );
      })}
    </div>
  );
}

export function workItemValidationMessage(error: unknown): string | undefined {
  const detail = (error as { response?: { data?: unknown } })?.response?.data ?? error;
  if (typeof detail === "string") return detail;
  if (detail instanceof Error) return detail.message;
  if (Array.isArray(detail)) return detail.map(workItemValidationMessage).filter(Boolean).join(" ");
  if (detail && typeof detail === "object") {
    return Object.values(detail).map(workItemValidationMessage).filter(Boolean).join(" ") || undefined;
  }
}
