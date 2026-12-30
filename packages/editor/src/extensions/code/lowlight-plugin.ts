/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { findChildren } from "@tiptap/core";
import type { Node as ProsemirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { createLowlight } from "lowlight";
import { normalizeCodeBlockLanguage } from "./languages";

type Lowlight = ReturnType<typeof createLowlight>;
type HighlightNodes = ReturnType<Lowlight["highlight"]>["children"];

function parseNodes(nodes: HighlightNodes, classes: string[] = []): { text: string; classes: string[] }[] {
  return nodes.flatMap((node) => {
    if (node.type === "text") return [{ text: node.value, classes }];
    if (node.type !== "element") return [];

    const classNames = node.properties.className;
    const childClasses = Array.isArray(classNames) ? [...classes, ...classNames.map(String)] : classes;
    return parseNodes(node.children, childClasses);
  });
}

function getDecorations({
  doc,
  name,
  lowlight,
  defaultLanguage,
}: {
  doc: ProsemirrorNode;
  name: string;
  lowlight: Lowlight;
  defaultLanguage: string | null | undefined;
}) {
  const decorations: Decoration[] = [];

  findChildren(doc, (node) => node.type.name === name).forEach((block) => {
    let from = block.pos + 1;
    const requestedLanguage = block.node.attrs.language || defaultLanguage;
    const language = typeof requestedLanguage === "string" ? normalizeCodeBlockLanguage(requestedLanguage) : null;
    const highlight =
      language && lowlight.registered(language)
        ? lowlight.highlight(language, block.node.textContent)
        : lowlight.highlightAuto(block.node.textContent);

    parseNodes(highlight.children).forEach((node) => {
      const to = from + node.text.length;

      if (to > from && node.classes.length) {
        const decoration = Decoration.inline(from, to, {
          class: node.classes.join(" "),
        });

        decorations.push(decoration);
      }

      from = to;
    });
  });

  return DecorationSet.create(doc, decorations);
}

export function LowlightPlugin({
  name,
  lowlight,
  defaultLanguage,
}: {
  name: string;
  lowlight: Lowlight;
  defaultLanguage: string | null | undefined;
}) {
  const lowlightPlugin: Plugin = new Plugin({
    key: new PluginKey("lowlight"),

    state: {
      init: (_, { doc }) =>
        getDecorations({
          doc,
          name,
          lowlight,
          defaultLanguage,
        }),
      apply: (transaction, decorationSet, oldState, newState) => {
        if (!transaction.docChanged) return decorationSet;

        const oldNodes = findChildren(oldState.doc, (node) => node.type.name === name);
        const newNodes = findChildren(newState.doc, (node) => node.type.name === name);
        const blocksUnchanged =
          oldNodes.length === newNodes.length &&
          oldNodes.every((block, index) => {
            const position = transaction.mapping.mapResult(block.pos);
            return !position.deleted && position.pos === newNodes[index].pos && block.node === newNodes[index].node;
          });

        if (blocksUnchanged) return decorationSet.map(transaction.mapping, transaction.doc);

        return getDecorations({ doc: transaction.doc, name, lowlight, defaultLanguage });
      },
    },

    props: {
      decorations(state) {
        return lowlightPlugin.getState(state);
      },
    },
  });

  return lowlightPlugin;
}
