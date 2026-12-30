/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Editor } from "@tiptap/core";
import { EditorContent } from "@tiptap/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomCodeBlockExtension } from "../code";
import { codeBlockLanguageOptions, codeBlockLowlight } from "../code/languages";
import { CustomCodeBlockExtensionWithoutProps } from "../code/without-props";
import { CustomCodeInlineExtension } from "../code-inline";
import { CustomStarterKitExtension } from "../starter-kit";

let activeEditor: Editor;

function createEditor(content: string) {
  activeEditor = new Editor({
    content,
    extensions: [
      CustomStarterKitExtension({ enableHistory: true }),
      CustomCodeBlockExtensionWithoutProps,
      CustomCodeInlineExtension,
    ],
  });
  return activeEditor;
}

afterEach(() => activeEditor?.destroy());

describe("code block languages", () => {
  it.each([
    ["```c++", "cpp"],
    ["```cpp", "cpp"],
    ["```C#", "csharp"],
    ["```tsx", "typescript"],
    ["~~~python-repl", "python-repl"],
    ["```", null],
  ])("opens the %s fence on Enter", (fence, language) => {
    const editor = createEditor(`<p>${fence}</p>`);
    editor.commands.setTextSelection(editor.state.doc.firstChild!.nodeSize - 1);
    const event = new KeyboardEvent("keydown", { key: "Enter" });

    expect(editor.view.someProp("handleKeyDown", (handler) => handler(editor.view, event))).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe("codeBlock");
    expect(editor.state.doc.firstChild?.attrs.language).toBe(language);
    expect(editor.state.doc.firstChild?.textContent).toBe("");
  });

  it("recognizes a language fence followed by a space", () => {
    const editor = createEditor("<p></p>");
    for (const character of "```c++ ") {
      const { from, to } = editor.state.selection;
      const insert = () => editor.state.tr.insertText(character, from, to);
      const handled = editor.view.someProp("handleTextInput", (handler) =>
        handler(editor.view, from, to, character, insert)
      );
      if (!handled) editor.view.dispatch(insert());
    }
    expect(editor.state.doc.firstChild?.attrs.language).toBe("cpp");
  });

  it("normalizes imported aliases and highlights the selected language", () => {
    const editor = createEditor('<pre><code class="language-c++">int count = 42;</code></pre>');

    expect(editor.view.dom.querySelector(".hljs-type")?.textContent).toBe("int");
    expect(editor.view.dom.querySelector(".hljs-number")?.textContent).toBe("42");
    expect(editor.getHTML()).toContain('class="language-cpp"');
  });

  it("refreshes highlighting after an attribute change while the selection is elsewhere", () => {
    const editor = createEditor(
      '<p>Outside the code block</p><pre><code class="language-plaintext">int count = 42;</code></pre>'
    );
    const blockPosition = editor.state.doc.firstChild!.nodeSize;
    editor.commands.setTextSelection(1);

    expect(editor.view.dom.querySelector(".hljs-type")).toBeNull();
    editor.view.dispatch(editor.state.tr.setNodeAttribute(blockPosition, "language", "cpp"));
    expect(editor.view.dom.querySelector(".hljs-type")?.textContent).toBe("int");
    expect(editor.state.selection.from).toBe(1);

    editor.view.dispatch(editor.state.tr.setNodeAttribute(blockPosition, "language", "plaintext"));
    expect(editor.view.dom.querySelector(".hljs-type")).toBeNull();
    expect(editor.state.doc.nodeAt(blockPosition)?.textContent).toBe("int count = 42;");
  });

  it("provides a grammar for every language in the dropdown", () => {
    expect(codeBlockLanguageOptions.map(({ value }) => value).toSorted()).toEqual(
      codeBlockLowlight.listLanguages().toSorted()
    );
  });

  it("switches languages in the editor and shows a read-only label after editing is disabled", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const editor = new Editor({
      content: '<pre><code class="language-plaintext">int count = 42;</code></pre>',
      extensions: [
        CustomStarterKitExtension({ enableHistory: true }),
        CustomCodeBlockExtension,
        CustomCodeInlineExtension,
      ],
    });
    activeEditor = editor;

    try {
      await act(async () => root.render(createElement(EditorContent, { editor })));
      const trigger = container.querySelector<HTMLButtonElement>("button[aria-label='Code language']");
      expect(trigger?.textContent).toContain("Plain text");
      await act(async () => trigger?.click());

      const cpp = [...document.querySelectorAll<HTMLElement>("[role='option']")].find(
        (option) => option.textContent === "C++"
      );
      expect(cpp).toBeDefined();
      await act(async () => cpp?.click());
      expect(editor.state.doc.firstChild?.attrs.language).toBe("cpp");
      expect(container.querySelector(".hljs-type")?.textContent).toBe("int");
      expect(container.querySelector("pre code")?.textContent).toBe("int count = 42;");

      await act(async () => editor.setEditable(false));
      expect(container.querySelector("button[aria-label='Code language']")).toBeNull();
      expect(container.querySelector(".code-block")?.textContent).toContain("C++");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});
