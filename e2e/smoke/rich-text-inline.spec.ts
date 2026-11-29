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

    test("Cmd+K opens the link field, not the command palette, and links the selection", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>see {the docs}</div>");

      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByLabel("Link URL")).toBeFocused();
      await expect(page.getByRole("dialog", { name: "Search everything" })).toHaveCount(0);
      await page.keyboard.type("example.com/docs");
      await page.keyboard.press("Enter");

      const link = body.locator("a");
      await expect(link).toHaveText("the docs");
      await expect(link).toHaveAttribute("href", "https://example.com/docs");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(await link.getAttribute("style")).toBeNull();
    });

    test("with only a caret, the URL goes in as a link", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>see |</div>");

      await page.keyboard.press("ControlOrMeta+k");
      await page.getByLabel("Link URL").fill("https://example.com/");
      await page.keyboard.press("Enter");

      await expect(body.locator("a")).toHaveText("https://example.com/");
    });

    test("linking a link again replaces it, and a link across two lines is one link on each", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, '<div>see <a href="https://old.test/">{the docs}</a></div>');

      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByLabel("Link URL")).toHaveValue("https://old.test/");
      await page.getByLabel("Link URL").fill("https://new.test/");
      await page.keyboard.press("Enter");

      await expect(body.locator("a")).toHaveCount(1);
      await expect(body.locator("a")).toHaveAttribute("href", "https://new.test/");

      await setEditorMarkup(body, "<div>{one</div><div>two}</div>");
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByLabel("Link URL").fill("https://example.com/");
      await page.keyboard.press("Enter");

      await expect(body.locator(":scope > div > a")).toHaveCount(2);
      await expect(body.locator("a div, a a")).toHaveCount(0);
    });

    test("Escape in the link field closes only the field", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>{text}</div>");
      await toolbarButton(body, "Link (⌘K)").click();

      await page.getByLabel("Link URL").press("Escape");

      await expect(page.getByLabel("Link URL")).toHaveCount(0);
      await expect(body).toBeVisible();
    });

    test("the link field can be clicked into after typing in the note", async ({ page, todoApp }) => {
      const body = await openNoteBody(page, todoApp);
      await setEditorMarkup(body, "<div>{text}</div>");
      await toolbarButton(body, "Link (⌘K)").click();
      await body.click();
      await page.keyboard.type("x");

      await page.getByLabel("Link URL").click();
      await page.keyboard.type("example.com");

      await expect(page.getByLabel("Link URL")).toHaveValue("example.com");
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
