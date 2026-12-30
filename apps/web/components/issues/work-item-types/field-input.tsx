/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssueFieldValues } from "@plane/types";
import type { IssueField } from "@/services/issue/work-item-type.service";

type FieldValue = TIssueFieldValues[string];

export function displayFieldValue(field: IssueField, value: FieldValue | undefined) {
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
      <select
        className={className}
        aria-label={field.name}
        disabled={disabled}
        required={required}
        value={value == null ? "" : String(value)}
        onChange={(event) => onChange(event.target.value ? event.target.value === "true" : null)}
      >
        <option value="">Unset</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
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
}: {
  fields: IssueField[];
  values?: TIssueFieldValues;
  onChange: (id: string, value: FieldValue) => void;
  disabled?: boolean;
  requireValues?: boolean;
}) {
  if (!fields.length) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((field) => (
        <label className="flex min-w-0 flex-col gap-1 text-body-xs-medium text-secondary" key={field.id}>
          <span className="wrap-anywhere">
            {field.name}
            {field.is_required ? " *" : ""}
          </span>
          <WorkItemFieldInput
            field={field}
            value={values?.[field.id]}
            onChange={(value) => onChange(field.id, value)}
            disabled={disabled || !field.is_active}
            requireValue={requireValues}
          />
        </label>
      ))}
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
