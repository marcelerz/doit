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
      await page.keyboard.type("x");

      expect(await heading.innerHTML()).toBe(before);
      await expect(body.locator("code")).toHaveText("x");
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

  test.describe("Enter", () => {
    test("splits a list item at the caret", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("- hello world", { delay: 15 });
      for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Enter");

      expect(await editorMarkup(body)).toBe("<ul><li>hello</li><li>| world</li></ul>");
    });

    test("an empty nested item steps out, then leaves, and what follows is not nested", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>a<ul><li>b|</li></ul></li></ul>");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("1. first", { delay: 15 });

      expect(await editorMarkup(body)).toBe("<ul><li>a<ul><li>b</li></ul></li></ul><ol><li>first|</li></ol>");
    });

    test("in a quote makes a new line in the same quote; on an empty line it leaves", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("> one", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("two", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("after", { delay: 15 });

      expect(await editorMarkup(body)).toBe("<blockquote><div>one</div><div>two</div></blockquote><div>after|</div>");
    });

    test("splits a heading, and at its start adds the line above", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("# Head line", { delay: 15 });
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Enter");
      expect(await editorMarkup(body)).toBe("<h1>Head</h1><div>| line</div>");

      await setEditorMarkup(body, "<h1>|Title</h1>");
      await page.keyboard.press("Enter");
      await page.keyboard.type("x");
      expect(await editorMarkup(body)).toBe("<div><br></div><h1>x|Title</h1>");
    });

    test("with text selected across items deletes it first", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>al{pha</li><li>be}ta</li></ul>");

      await page.keyboard.press("Enter");

      await expect(body.locator("li")).toHaveText(["al", "ta"]);
    });

    test("Shift+Enter in a note's list item is a line break in that item", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("- a", { delay: 15 });
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("b", { delay: 15 });

      await expect(body.locator("li")).toHaveCount(1);
      await expect(body.locator("li br")).toHaveCount(1);
    });

    test("Shift+Enter in a comment list adds an item; Enter posts the comment", async ({ page, todoApp }) => {
      await openNoteBody(page, todoApp);
      const comment = page.getByTestId("rich-text-editor").last();
      await comment.click();
      await page.keyboard.type("- a", { delay: 15 });
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("b", { delay: 15 });
      expect(await editorMarkup(comment)).toBe("<ul><li>a</li><li>b|</li></ul>");

      await page.keyboard.press("Enter");
      await expect(comment).toHaveText("");
    });
  });

  test.describe("Backspace, Delete and Tab", () => {
    test("Backspace at the start of an item makes it a paragraph where it is", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>a</li><li>|b</li><li>c</li></ul>");

      await page.keyboard.press("Backspace");

      expect(await editorMarkup(body)).toBe("<ul><li>a</li></ul><div>|b</div><ul><li>c</li></ul>");
    });

    test("select-all and Backspace deletes everything", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("# Heading", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("- item", { delay: 15 });

      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");

      await expect(body).toHaveText("");
    });

    test("joining a paragraph into a heading stores no styled span", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<h1>Head</h1><div>|para</div>");

      await page.keyboard.press("Backspace");

      expect(await editorMarkup(body)).toBe("<h1>Head|para</h1>");
    });

    test("deleting across a checklist leaves a whole item that typing goes into", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("[] one", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("two", { delay: 15 });

      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("new", { delay: 15 });

      // Whether an empty item survives the delete is the browser's call; a
      // checklist item without its checkbox or span is not.
      await expect(body.locator("li.checkbox-item:not(:has(> input[type=checkbox]))")).toHaveCount(0);
      await expect(body.locator("li.checkbox-item:not(:has(> span))")).toHaveCount(0);
      await expect(body).toHaveText("new");
    });

    test("Tab and Shift+Tab keep the caret where it was", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("- a", { delay: 15 });
      await page.keyboard.press("Enter");
      await page.keyboard.type("bcd", { delay: 15 });
      await page.keyboard.press("ArrowLeft");

      await page.keyboard.press("Tab");
      await page.keyboard.type("X");
      expect(await editorMarkup(body)).toBe("<ul><li>a<ul><li>bcX|d</li></ul></li></ul>");

      await page.keyboard.press("Shift+Tab");
      await page.keyboard.type("Y");
      expect(await editorMarkup(body)).toBe("<ul><li>a</li><li>bcXY|d</li></ul>");
    });

    test("Tab indents every selected item", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>a</li><li>{b</li><li>c}</li></ul>");

      await page.keyboard.press("Tab");

      expect(await editorMarkup(body)).toBe("<ul><li>a<ul><li>{b</li><li>c}</li></ul></li></ul>");
    });

    test("outdenting from the middle of a sub-list keeps the reading order", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>A<ul><li>a1</li><li>a|2</li><li>a3</li></ul></li><li>B</li></ul>");

      await page.keyboard.press("Shift+Tab");

      await expect(body.locator("li")).toHaveText([/^Aa1$/, "a1", /^a2a3$/, "a3", "B"]);
    });

    test("a nested checklist sits on its own row under its item", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(
        body,
        '<ul class="checklist"><li class="checkbox-item" data-checked="false"><input type="checkbox"><span>parent|</span><ul class="checklist"><li class="checkbox-item" data-checked="false"><input type="checkbox"><span>child</span></li></ul></li></ul>',
      );

      const parent = await body.locator("li > span").first().boundingBox();
      const child = await body.locator("li li > span").boundingBox();

      expect(child!.y).toBeGreaterThanOrEqual(parent!.y + parent!.height - 1);
    });
  });
});
