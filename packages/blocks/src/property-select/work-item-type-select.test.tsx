/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WorkItemTypeSelect } from "./work-item-type-select";

const task = { id: "task", name: "Task", is_active: true, is_default: true, is_epic: false, description: "" };
const epic = {
  ...task,
  id: "epic",
  name: "Epic",
  is_epic: true,
  is_default: false,
  description: "Group related tasks",
};
const archived = { ...task, id: "old", name: "Old bug", is_active: false, is_default: false };
const types = [task, epic, archived];

describe("WorkItemTypeSelect", () => {
  it("shows active types in project order and selects by keyboard without submitting the form", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const submit = vi.fn();
    render(
      <form onSubmit={submit}>
        <WorkItemTypeSelect types={types} value="task" onChange={onChange} variant="pill-md" />
      </form>
    );
    await user.tab();
    await user.keyboard("{Enter}");
    const rows = await screen.findAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Task");
    expect(rows[1]?.textContent).toContain(epic.description);
    await user.keyboard("{ArrowDown}{End}{Enter}");
    expect(onChange).toHaveBeenCalledWith("epic");
    expect(submit).not.toHaveBeenCalled();
  });

  it("keeps the current archived type visible but unavailable for assignment", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<WorkItemTypeSelect types={types} value="old" onChange={onChange} variant="select-ghost-lg" />);
    await user.click(screen.getByRole("button", { name: /Old bug/ }));
    const row = await screen.findByRole("option", { name: /Old bug/ });
    expect(row.getAttribute("aria-disabled")).toBe("true");
    await user.keyboard("{Escape}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves legacy nulls unassigned and respects read-only access", async () => {
    const user = userEvent.setup();
    render(<WorkItemTypeSelect types={types} value={null} onChange={vi.fn()} disabled variant="select-ghost-lg" />);
    await user.click(screen.getByText("Unspecified"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("filters larger projects by name and emits the matching ID", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const extra = Array.from({ length: 5 }, (_, index) => ({
      ...task,
      id: String(index),
      name: "Bug " + index,
      is_default: false,
    }));
    render(<WorkItemTypeSelect types={[...types, ...extra]} value="task" onChange={onChange} variant="pill-md" />);
    await user.click(screen.getByRole("button", { name: /Task/ }));
    await screen.findByRole("listbox");
    await user.keyboard("Bug 4");
    await user.click(await screen.findByRole("option", { name: "Bug 4" }));
    expect(onChange).toHaveBeenCalledWith("4");
  });
});
