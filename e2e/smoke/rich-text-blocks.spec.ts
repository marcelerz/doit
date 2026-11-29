import { isolatedTest as test, expect } from "../fixtures/todo-app.fixture";
import { editorMarkup, openNoteBody, toolbarButton } from "../fixtures/rich-text";

/**
 * Rich text: block structure -- what the toolbar's block buttons, the markdown
 * shortcuts and Enter, Backspace and Tab do to lines, lists, headings and
 * quotes. Each case reads the editor back with the caret marked, because most
 * of the defects here were the right block with the caret in the wrong place.
 */

test.describe("Rich text: blocks", () => {
  test.describe("the toolbar acts on its own editor", () => {
    test("with the caret in the comment box, the note's Bullet leaves the comment alone", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("note body");
      const comment = page.getByTestId("rich-text-editor").last();
      await comment.click();
      await page.keyboard.type("composer text");

      await toolbarButton(body, "Bullet List (type - )").click();

      expect(await editorMarkup(comment)).toBe("composer text");
      expect(await editorMarkup(body)).toBe("<ul><li>note body|</li></ul>");
    });

    test("with text outside every editor selected, Code changes nothing outside", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("note body");
      const heading = page.locator("h1").first();
      const before = await heading.innerHTML();
      await heading.evaluate((element) => window.getSelection()!.selectAllChildren(element));

      await toolbarButton(body, "Inline Code (type `text`)").click();

      expect(await heading.innerHTML()).toBe(before);
      await expect(body.locator("code")).toHaveCount(1);
    });
  });
});
