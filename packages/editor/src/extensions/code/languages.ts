/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { common, createLowlight } from "lowlight";

export const codeBlockLowlight = createLowlight(common);
export const plainTextLanguage = "plaintext";

const languages = [
  [plainTextLanguage, "Plain text", "text", "txt"],
  ["arduino", "Arduino", "ino"],
  ["bash", "Bash", "sh", "zsh"],
  ["c", "C", "h"],
  ["cpp", "C++", "c++", "cc", "cxx", "hpp", "hxx"],
  ["csharp", "C#", "c#", "cs"],
  ["css", "CSS"],
  ["diff", "Diff", "patch"],
  ["go", "Go", "golang"],
  ["graphql", "GraphQL", "gql"],
  ["xml", "HTML / XML", "html", "xhtml", "svg"],
  ["ini", "INI / TOML", "toml"],
  ["java", "Java", "jsp"],
  ["javascript", "JavaScript", "js", "jsx", "mjs", "cjs"],
  ["json", "JSON"],
  ["kotlin", "Kotlin", "kt", "kts"],
  ["less", "Less"],
  ["lua", "Lua"],
  ["makefile", "Makefile", "mk", "mak"],
  ["markdown", "Markdown", "md", "mdown", "mkd", "mkdown"],
  ["objectivec", "Objective-C", "objc", "obj-c", "objective-c", "obj-c++", "objective-c++"],
  ["perl", "Perl", "pl", "pm"],
  ["php", "PHP"],
  ["php-template", "PHP template"],
  ["python", "Python", "py", "gyp", "ipython"],
  ["python-repl", "Python REPL", "pycon"],
  ["r", "R"],
  ["ruby", "Ruby", "rb", "gemspec", "podspec", "thor", "irb"],
  ["rust", "Rust", "rs"],
  ["scss", "SCSS"],
  ["shell", "Shell session", "console", "shellsession"],
  ["sql", "SQL"],
  ["swift", "Swift"],
  ["typescript", "TypeScript", "ts", "tsx", "mts", "cts"],
  ["vbnet", "Visual Basic .NET", "vb"],
  ["wasm", "WebAssembly"],
  ["yaml", "YAML", "yml"],
] as const;

const aliases = new Map<string, string>();
for (const [language, , ...languageAliases] of languages) {
  for (const alias of languageAliases) aliases.set(alias, language);
}

export const codeBlockLanguageOptions = languages.map(([value, label]) => ({ value, label }));

export function normalizeCodeBlockLanguage(language: string) {
  const name = language.toLowerCase();
  return aliases.get(name) ?? name;
}
