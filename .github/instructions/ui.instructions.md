---
description: Match Plane's existing UI and interactions when building or reviewing frontend changes
applyTo: "**/*.{tsx,jsx,css}"
---

# Plane UI and UX guide

## Start with the closest existing flow

Find a screen in the same app where someone performs a similar task. Inspect its source and, when available, use it in the browser. Follow its information hierarchy, spacing, typography, icons, labels, keyboard behavior, and save model. If the user asks for a different interaction, keep the surrounding conventions intact.

| Task                         | Reference                                                                                                                                                                                                                               | What to reuse                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pick a work item property    | [Create form](../../apps/web/components/issues/issue-modal/components/default-properties.tsx) and [detail and peek](../../apps/web/components/issues/issue-detail/detail-meta-row.tsx)                                                  | Share selection behavior across views. Match neighboring triggers, such as `pill-md` in creation and `select-ghost-lg` in detail.                   |
| Add a project setting        | [Settings layout](../../apps/web/components/settings/content-wrapper.tsx), [heading](../../apps/web/components/settings/heading.tsx), and [feature toggle](../../apps/web/components/settings/project/content/feature-control-item.tsx) | Keep the page width, heading hierarchy, and labeled switch consistent.                                                                              |
| Manage a list of definitions | [State row](../../apps/web/components/project-states/state-item-title.tsx) and [row actions](../../apps/web/components/project-states/options/quick-actions.tsx)                                                                        | Keep names and status visible. Give the main action a clear button and group secondary actions in the row menu. Open an editor only when requested. |
| Edit in a dialog             | [Estimate dialog](../../apps/web/components/estimates/create/modal.tsx) and [input example](../../apps/web/components/issues/issue-modal/components/title-input.tsx)                                                                    | Use the standard dialog sections, labeled fields, and `InputGroup` around `Input` for a bordered field with visible focus.                          |

### Example from work item types

On branches with Step 2, look up `WorkItemTypeSelect` and `ProjectWorkItemTypes`. The [picker inside a narrow dialog](../../docs/screenshots/work-item-types/picker.png) keeps search, the current selection, and the project default distinct. The [settings list](../../docs/screenshots/work-item-types/settings.png) keeps the primary action visible and puts Edit, Set as default, and Archive in the row menu. The [dark mobile layout](../../docs/screenshots/work-item-types/mobile.png) shows how descriptions wrap while actions stay reachable.

These screenshots use sample data. Follow the current app if the patterns have evolved.

## Build with existing components

- Check [property selectors](../../packages/blocks/src/property-select) and [Select](../../packages/blocks/src/select) before building a picker. Use `@plane/blocks` subpath imports and `@makeplane/propel` controls and icons. Extend an existing component when multiple views need the same behavior.
- Follow the [theme guide](../../packages/tailwind-config/AGENTS.md) for semantic text, borders, surfaces, layers, and interaction states. Use the neighboring typography and spacing tokens. Keep expanding fields, validation, and actions out of fixed-height headers.
- Preserve familiar shortcuts, permission checks, and unsaved edits. Use the project's translations and sentence case. Give icon-only actions accessible names and distinguish selection, defaults, and archived values with text or icons as well as color.

## Verify the interaction

Use the checks relevant to the change. Add focused tests for behavior and inspect the rendered result alongside the reference screen.

- Try the main task with a pointer and keyboard. Check Tab order, visible focus, arrow keys, Enter, Escape, and focus return. Inside a dialog, verify that selection leaves the form open and Escape closes the innermost menu first.
- Try a narrow viewport and desktop, light and dark themes, and long labels. Open menus near an edge and check for clipping, overlap, or unreachable actions.
- Exercise relevant loading, empty, error, and read-only states. Check save, cancel, and retry. For persisted changes, reload and confirm the result when a backend is available.
- Report the reference, checks run, and any gaps. Include a screenshot for visible changes when practical, using sample or sanitized data. Distinguish isolated component checks from live application testing.
