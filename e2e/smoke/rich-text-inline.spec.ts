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

  test.describe("links", () => {
    test("a click on a link while editing puts the caret in it; Cmd- or Ctrl-click opens it", async ({ page, todoApp }) => {
      await page.context().route("https://example.com/**", (route) => route.fulfill({ body: "opened" }));
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, '<div>see <a href="https://example.com/" target="_blank" rel="noopener noreferrer">the docs</a></div>');
      const popups: string[] = [];
      page.on("popup", (popup) => popups.push(popup.url()));

      await body.locator("a").click();
      await page.keyboard.type("X");

      await expect(body.locator("a")).toContainText("X");
      expect(popups).toEqual([]);

      const popup = page.waitForEvent("popup");
      await body.locator("a").click({ modifiers: ["ControlOrMeta"] });
      expect((await popup).url()).toBe("https://example.com/");
    });
  });

  test.describe("paste", () => {
    test.beforeEach(({ browserName }) => {
      test.fixme(browserName === "firefox", "Firefox drops the data of a script-made paste event");
    });

    const paste = (editor: Parameters<typeof editorMarkup>[0], html: string, text: string) =>
      editor.evaluate(
        (element, [htmlData, textData]) => {
          const data = new DataTransfer();
          data.setData("text/html", htmlData);
          data.setData("text/plain", textData);
          element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
        },
        [html, text],
      );

    test("a Google Docs paste keeps its bold and drops its fonts and colours", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await paste(
        body,
        '<b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-size:11pt;font-family:Arial;color:#000000;font-weight:700;">Bold para</span></p><p dir="ltr"><span style="font-size:11pt;color:#000000;">Second para</span></p></b>',
        "Bold para\nSecond para",
      );

      const html = await body.evaluate((element) => element.innerHTML);
      expect(html).not.toMatch(/style=|font-family|color/);
      await expect(body.locator("b")).toHaveText("Bold para");
      await expect(body).toContainText("Second para");
    });

    test("a list pasted into a heading splits the heading around it", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<h1>He|ad</h1>");

      await paste(body, "<ul><li>a</li><li>b</li></ul>", "a\nb");

      expect(await editorMarkup(body)).toBe("<h1>He</h1><ul><li>a</li><li>b|</li></ul><h1>ad</h1>");
    });

    test("plain lines pasted into a list item become items", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<ul><li>x|</li></ul>");

      await paste(body, "", "a\nb");

      expect(await editorMarkup(body)).toBe("<ul><li>x</li><li>a</li><li>b|</li></ul>");
    });

    test("plain text keeps its leading spaces", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>x|</div>");

      await paste(body, "", "  y");

      expect(await editorMarkup(body)).toBe("<div>x&nbsp;&nbsp;y|</div>");
    });
  });

  test.describe("drop", () => {
    test("HTML dropped from another app is cleaned like a paste", async ({ page, todoApp, browserName }) => {
      test.skip(browserName !== "chromium", "Only Chromium can drop data from outside the page in a test");
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>first line|</div><div>second line</div>");
      const line = (await body.locator("div").first().boundingBox())!;
      const [x, y] = [line.x + line.width - 4, line.y + line.height / 2];
      const data = {
        items: [
          { mimeType: "text/html", data: '<p style="color:#000000;font-family:Arial">Dropped <b>bold</b><img src="x.png"></p>' },
          { mimeType: "text/plain", data: "Dropped bold" },
        ],
        dragOperationsMask: 1,
      };

      const cdp = await page.context().newCDPSession(page);
      for (const type of ["dragEnter", "dragOver", "drop"] as const) await cdp.send("Input.dispatchDragEvent", { type, x, y, data });

      await expect(body.locator("b")).toHaveText("bold");
      await expect(body).toContainText("Dropped");
      expect(await body.evaluate((element) => element.innerHTML)).not.toMatch(/style=|<img/);
    });
  });
});
