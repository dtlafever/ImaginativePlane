/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, NodeViewContent, useEditorState } from "@tiptap/react";
import { CopyOutline, TickOutline } from "@makeplane/propel/icons";
import { useState } from "react";
// ui
import { IconButton } from "@makeplane/propel/components/icon-button";
import { SelectField } from "@makeplane/propel/components/select-field";
import { codeBlockLanguageOptions, normalizeCodeBlockLanguage, plainTextLanguage } from "./languages";
// types
import type { TCodeBlockAttributes } from "./types";
import { ECodeBlockAttributeNames } from "./types";

export function CodeBlockComponent({ editor, node, updateAttributes }: NodeViewProps) {
  const [copied, setCopied] = useState(false);
  const isEditable = useEditorState({ editor, selector: ({ editor: currentEditor }) => currentEditor.isEditable });
  const attrs = node.attrs as TCodeBlockAttributes;
  const language = normalizeCodeBlockLanguage(attrs[ECodeBlockAttributeNames.LANGUAGE] || plainTextLanguage);
  const knownLanguage = codeBlockLanguageOptions.find((option) => option.value === language);
  const currentLanguage = knownLanguage ?? { value: language, label: language };
  const options = knownLanguage ? codeBlockLanguageOptions : [currentLanguage, ...codeBlockLanguageOptions];

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <NodeViewWrapper className="code-block my-2 rounded-lg bg-layer-3 text-primary">
      <div className="flex items-center justify-between gap-2 px-3 pt-2" contentEditable={false}>
        {isEditable ? (
          <SelectField<string>
            aria-label="Code language"
            variant="pill"
            size="sm"
            options={options}
            value={language}
            onValueChange={(value) => {
              if (value && editor.isEditable) updateAttributes({ language: value });
            }}
          />
        ) : (
          <span className="text-caption-md-regular text-secondary">{currentLanguage.label}</span>
        )}
        <IconButton
          aria-label={copied ? "Copied code" : "Copy code"}
          variant="secondary"
          size="sm"
          icon={copied ? <TickOutline className="text-success-primary" /> : <CopyOutline />}
          onClick={() => void copyToClipboard()}
        />
      </div>

      <pre className="m-0 px-4 pt-2 pb-4">
        <NodeViewContent<"code"> as="code" className="whitespace-pre-wrap" />
      </pre>
    </NodeViewWrapper>
  );
}
