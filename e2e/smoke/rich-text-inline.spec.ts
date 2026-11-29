import { isolatedTest as test, expect } from "../fixtures/todo-app.fixture";
import { editorMarkup, openNoteBody, setEditorMarkup, toolbarButton } from "../fixtures/rich-text";

/**
 * Rich text: inline formatting -- code spans and links, where the caret's
 * position at the edge of an element decides what the next character joins.
 */

/** Markup with a non-breaking space read as a space: browsers type one at the end of a line. */
const plainSpaces = async (editor: Parameters<typeof editorMarkup>[0]) => (await editorMarkup(editor)).replace(/&nbsp;/g, " ");

test.describe("Rich text: inline", () => {
  test.describe("inline code", () => {
    test("`text` typed at full speed converts, and what follows stays outside", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);

      await page.keyboard.type("run `npm test` now");

      expect(await plainSpaces(body)).toBe("run <code>npm test</code> now|");
    });

    test("text typed after Code wraps a selection goes after the span", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>call {fn}</div>");

      await toolbarButton(body, "Inline Code (type `text`)").click();
      await page.keyboard.type("()");

      expect(await plainSpaces(body)).toBe("<div>call <code>fn</code>()|</div>");
    });

    test("→ at the end of a span steps out of it", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>a <code>code|</code></div>");

      await page.keyboard.press("ArrowRight");
      await page.keyboard.type(" after");

      expect(await plainSpaces(body)).toBe("<div>a <code>code</code> after|</div>");
    });

    test("Code with nothing selected starts a span with what is typed next, and stores no zero-width space", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await page.keyboard.type("x ");

      await toolbarButton(body, "Inline Code (type `text`)").click();
      await page.keyboard.type("fn()");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.type(" done");

      const html = await body.evaluate((element) => element.innerHTML);
      expect(html).not.toContain("​");
      await expect(body.locator("code")).toHaveText("fn()");
      await expect(body).toHaveText(/^x\s+fn\(\)\s+done$/);
    });

    test("Code inside a span takes it away again", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>a <code>b|c</code></div>");

      await toolbarButton(body, "Inline Code (type `text`)").click();

      await expect(body.locator("code")).toHaveCount(0);
      await expect(body).toHaveText("a bc");
    });
  });
});
