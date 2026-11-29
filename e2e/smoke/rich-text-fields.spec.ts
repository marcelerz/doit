import { isolatedTest as test, expect } from "../fixtures/todo-app.fixture";
import { openTask, toolbarButton } from "../fixtures/rich-text";
import { STORAGE_KEYS } from "../../src/storage/keys";
import type { Locator } from "@playwright/test";

/** Whether a field is showing its content rather than being edited. The task overlay's comment box is always an editor. */
const expectShowing = (field: Locator) => expect(field).not.toHaveAttribute("data-testid", "rich-text-editor");

/**
 * Rich text: the click-to-edit fields -- a task's Context, a person's or
 * project's context, a sprint goal, a review summary -- which show their
 * content until they are clicked, or opened from the keyboard.
 */

test.describe("Rich text: click-to-edit fields", () => {
  test("Tab reaches Context, Enter opens it, and what is typed is saved when Tab leaves it", async ({ page, todoApp }) => {
    const overlay = await openTask(page, todoApp, "Keyboard context");
    const context = overlay.getByRole("textbox", { name: "Context" });

    await overlay.locator("h4", { hasText: "Context" }).getByLabel("More information").focus();
    await page.keyboard.press("Tab");
    await expect(context).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type("typed from the keyboard");
    await page.keyboard.press("Tab");

    await expectShowing(context);
    await expect(context).toHaveText("typed from the keyboard");
    await expect
      .poll(async () => (await todoApp.getStoredValue(STORAGE_KEYS.TODOS)) ?? "")
      .toContain("typed from the keyboard");
  });

  test("a click puts the caret where it landed", async ({ page, todoApp }) => {
    const overlay = await openTask(page, todoApp, "Click context");
    const context = overlay.getByRole("textbox", { name: "Context" });
    await context.click();
    await page.keyboard.type("hello world");
    await overlay.locator("h4", { hasText: "Context" }).click();
    await expectShowing(context);

    // Just before the "w" of "world".
    const point = await context.evaluate((root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode() as Text;
      const range = document.createRange();
      range.setStart(text, 6);
      range.setEnd(text, 7);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + 1, y: rect.top + rect.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    await page.keyboard.type("X");

    await expect(context).toHaveText("hello Xworld");
  });

  test("clicking away from the link field ends editing, leaving no toolbar behind", async ({ page, todoApp }) => {
    const overlay = await openTask(page, todoApp, "Link context");
    const context = overlay.getByRole("textbox", { name: "Context" });
    const toolbars = overlay.locator(".rich-text-toolbar");
    const atRest = await toolbars.count();
    await context.click();
    await page.keyboard.type("text");
    await toolbarButton(context, "Link (⌘K)").click();
    await expect(page.getByLabel("Link URL")).toBeFocused();

    await overlay.locator("h4", { hasText: "Context" }).click();

    await expectShowing(context);
    await expect(toolbars).toHaveCount(atRest);
    await context.click();
    await expect(toolbars).toHaveCount(atRest + 1);
  });

  test("a field emptied by deleting everything shows its placeholder again", async ({ page, todoApp }) => {
    const overlay = await openTask(page, todoApp, "Empty context");
    const context = overlay.getByRole("textbox", { name: "Context" });
    await context.click();
    await page.keyboard.type("gone soon");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await overlay.locator("h4", { hasText: "Context" }).click();

    await expectShowing(context);
    expect(await context.evaluate((element) => element.innerHTML)).toBe("");
    await expect(context).toHaveAttribute("data-placeholder", "Add context...");
  });
});
