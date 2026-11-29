import { isolatedTest as test, expect } from "../fixtures/todo-app.fixture";
import { editorMarkup, openNoteBody, setEditorMarkup } from "../fixtures/rich-text";

/**
 * Rich text: undo and redo. The editor changes the DOM itself for block
 * conversions, list keys, paste and inline code, and the browser's own undo
 * could not undo those: it replayed its steps against a document that no
 * longer matched them and deleted the wrong text.
 */

test.describe("Rich text: undo and redo", () => {
  test("undoing a shortcut keeps the text above it", async ({ page, todoApp }) => {
    const body = await openNoteBody(page, todoApp);
    await page.keyboard.type("intro", { delay: 15 });
    await page.keyboard.press("Enter");
    await page.keyboard.type("- item", { delay: 15 });

    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");

    await expect(body).toContainText("intro");
    await expect(body.locator("ul")).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+Shift+z");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(body.locator("ul li")).toHaveText("item");
    await expect(body).toContainText("intro");
  });

  test("undoing a paste keeps what was typed before it", async ({ page, todoApp, browserName }) => {
    test.fixme(browserName === "firefox", "Firefox drops the data of a script-made paste event");
    const body = await openNoteBody(page, todoApp);
    await page.keyboard.type("keep", { delay: 15 });
    await body.evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", " PASTED");
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(body).toHaveText("keep PASTED");

    await page.keyboard.press("ControlOrMeta+z");

    await expect(body).toHaveText("keep");
  });

  test("Tab can be undone", async ({ page, todoApp }) => {
    const body = await openNoteBody(page, todoApp);
    await setEditorMarkup(body, "<ul><li>a</li><li>b|</li></ul>");

    await page.keyboard.press("Tab");
    await expect(body.locator("li li")).toHaveText("b");
    await page.keyboard.press("ControlOrMeta+z");

    expect(await editorMarkup(body)).toBe("<ul><li>a</li><li>b|</li></ul>");
  });

  test("a code span made with backticks can be undone", async ({ page, todoApp }) => {
    const body = await openNoteBody(page, todoApp);
    await page.keyboard.type("see `x`", { delay: 40 });
    await expect(body.locator("code")).toHaveText("x");

    await page.keyboard.press("ControlOrMeta+z");

    await expect(body.locator("code")).toHaveCount(0);
  });

  test("a posted comment does not come back with undo", async ({ page, todoApp }) => {
    await openNoteBody(page, todoApp);
    const comment = page.getByTestId("rich-text-editor").last();
    await comment.click();
    await page.keyboard.type("posted", { delay: 15 });
    await page.keyboard.press("Enter");
    await expect(comment).toHaveText("");

    await page.keyboard.press("ControlOrMeta+z");

    await expect(comment).toHaveText("");
  });
});
