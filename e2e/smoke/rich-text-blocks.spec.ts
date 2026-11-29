import { isolatedTest as test, expect } from "../fixtures/todo-app.fixture";
import { editorMarkup, openNoteBody, setEditorMarkup, toolbarButton } from "../fixtures/rich-text";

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

  test.describe("block buttons", () => {
    test("convert a partly selected line whole, keeping the rest of it", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>keep {this} text</div>");

      await toolbarButton(body, "Bullet List (type - )").click();

      expect(await editorMarkup(body)).toBe("<ul><li>keep {this} text</li></ul>");
    });

    test("make one item per selected line", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("one");
      await page.keyboard.press("Enter");
      await page.keyboard.type("two");
      await page.keyboard.press("Enter");
      await page.keyboard.type("three");
      await page.keyboard.press("ControlOrMeta+a");

      await toolbarButton(body, "Bullet List (type - )").click();

      await expect(body.locator("ul > li")).toHaveText(["one", "two", "three"]);
      await expect(body.locator(":scope > div")).toHaveCount(0);
    });

    test("toggle off, switch list kind, and keep a line's formatting", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div><b>Bold</b> re|st</div>");

      await toolbarButton(body, "Bullet List (type - )").click();
      expect(await editorMarkup(body)).toBe("<ul><li><b>Bold</b> re|st</li></ul>");

      await toolbarButton(body, "Numbered List (type 1. )").click();
      expect(await editorMarkup(body)).toBe("<ol><li><b>Bold</b> re|st</li></ol>");

      await toolbarButton(body, "Numbered List (type 1. )").click();
      expect(await editorMarkup(body)).toBe("<div><b>Bold</b> re|st</div>");

      await toolbarButton(body, "Heading 1 (type # )").click();
      await toolbarButton(body, "Heading 1 (type # )").click();
      expect(await editorMarkup(body)).toBe("<div><b>Bold</b> re|st</div>");
    });

    test("take a list item out of its list for a heading or quote", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>a</li><li>b|</li><li>c</li></ul>");

      await toolbarButton(body, "Blockquote (type > )").click();

      expect(await editorMarkup(body)).toBe("<ul><li>a</li></ul><blockquote><div>b|</div></blockquote><ul><li>c</li></ul>");
    });
  });

  test.describe("markdown shortcuts", () => {
    test("'# ' before formatted text keeps the text, with the caret after it", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>#|<b>Bold</b> rest</div>");

      await page.keyboard.press(" ");

      expect(await editorMarkup(body)).toBe("<h1><b>Bold</b> rest|</h1>");
    });

    test("'- ' on the second line of a <br> block leaves the first line alone", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>line one<br>-|</div>");

      await page.keyboard.press(" ");
      await page.keyboard.type("item");

      expect(await editorMarkup(body)).toBe("<div>line one</div><ul><li>item|</li></ul>");
    });

    test("'- ' inside a list item is just text", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("- item", { delay: 20 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("- x", { delay: 20 });

      await expect(body.locator("ul ul")).toHaveCount(0);
      await expect(body.locator("li").last()).toHaveText("- x");
    });

    test("'3. ' starts the list at 3", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("3. third", { delay: 20 });

      await expect(body.locator("ol")).toHaveAttribute("start", "3");
      await expect(body.locator("ol li")).toHaveText("third");
    });

    test("'[x] ' makes a ticked item", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("[x] done", { delay: 20 });

      await expect(body.locator("li.checkbox-item input")).toBeChecked();
      await expect(body.locator("li.checkbox-item span")).toHaveText("done");
    });
  });
});
