/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TBaseFilterFieldConfig } from "./shared";

/**
 * Extended filter types
 */
export const EXTENDED_FILTER_FIELD_TYPE = { TEXT: "text", NUMBER: "number" } as const;

// -------- UNION TYPES --------

/**
 * All extended filter configurations
 */
export type TExtendedFilterFieldConfigs = TBaseFilterFieldConfig & {
  type: (typeof EXTENDED_FILTER_FIELD_TYPE)[keyof typeof EXTENDED_FILTER_FIELD_TYPE];
  defaultValue?: string | number;
};
