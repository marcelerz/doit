import { expect, type Locator, type Page } from "@playwright/test";
import type { TodoAppFixture } from "./todo-app.fixture";

/**
 * Helpers for the rich-text specs.
 *
 * The editor's state is read back as markup with the selection marked in it --
 * `|` for a caret, `{` and `}` around a selection -- the same convention as
 * src/__tests__/helpers/richTextMarkup.ts, so a spec can assert an edit and
 * where the caret ended up in one string.
 */

/** Open a new note and return its body editor, focused. */
export async function openNoteBody(page: Page, todoApp: TodoAppFixture, title = "Rich text note"): Promise<Locator> {
  await page.goto("/");
  await todoApp.waitForAppLoad();
  await page.getByTestId("view-tab-notes").click();
  await page.getByTestId("add-note-button").click();
  await page.getByTestId("smart-input").fill(title);
  await page.getByRole("button", { name: "Create Note" }).click();
  const body = page.getByTestId("rich-text-editor").first();
  await expect(body).toBeVisible();
  await body.click();
  return body;
}

/** Add a task, open its details and return the overlay. */
export async function openTask(page: Page, todoApp: TodoAppFixture, title = "Rich text task"): Promise<Locator> {
  await page.goto("/");
  await todoApp.waitForAppLoad();
  await todoApp.addTodo(title);
  await todoApp.openTodoDetails(title);
  const overlay = page.getByTestId("todo-details-overlay");
  await expect(overlay).toBeVisible();
  return overlay;
}

/** A button in this editor's own toolbar. Every editor on a page has one. */
export function toolbarButton(editor: Locator, title: string): Locator {
  return editor.locator("xpath=preceding-sibling::div[contains(@class, 'rich-text-toolbar')]").getByTitle(title, { exact: true });
}

/** The editor's content as markup, with the selection marked if it is inside. */
export function editorMarkup(editor: Locator): Promise<string> {
  return editor.evaluate((root) => {
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const inside = range && root.contains(range.startContainer) && root.contains(range.endContainer);
    const marks: Array<{ node: Node; offset: number; mark: string }> = [];
    if (range && inside) {
      if (range.collapsed) marks.push({ node: range.startContainer, offset: range.startOffset, mark: "|" });
      else {
        marks.push({ node: range.startContainer, offset: range.startOffset, mark: "{" });
        marks.push({ node: range.endContainer, offset: range.endOffset, mark: "}" });
      }
    }
    const at = (node: Node, offset: number) =>
      marks.filter((m) => m.node === node && m.offset === offset).map((m) => m.mark).join("");
    const text = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
    const children = (parent: Node): string => {
      let out = "";
      parent.childNodes.forEach((child, index) => {
        out += at(parent, index) + serialize(child);
      });
      return out + at(parent, parent.childNodes.length);
    };
    const serialize = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        const data = (node as Text).data;
        let out = "";
        for (let i = 0; i <= data.length; i++) out += at(node, i) + (i < data.length ? text(data[i]) : "");
        return out;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const element = node as Element;
      const tag = element.tagName.toLowerCase();
      const attributes = Array.from(element.attributes)
        .map((a) => ` ${a.name}="${a.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`)
        .join("");
      return `<${tag}${attributes}>${children(element)}${["br", "input", "img", "hr"].includes(tag) ? "" : `</${tag}>`}`;
    };
    return children(root);
  });
}

/**
 * Fill the editor from markup and place the selection, then tell the
 * component, as typing would. For states that are slow or impossible to reach
 * by keyboard, such as formatting inside a list item.
 */
export async function setEditorMarkup(editor: Locator, source: string): Promise<void> {
  await editor.focus();
  await editor.evaluate((root, html) => {
    root.innerHTML = html;
    const found: Record<string, { node: Node; offset: number }> = {};
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
    for (const t of texts) {
      let index = t.data.search(/[|{}]/);
      while (index !== -1) {
        found[t.data[index]] = { node: t, offset: index };
        t.data = t.data.slice(0, index) + t.data.slice(index + 1);
        index = t.data.search(/[|{}]/);
      }
      if (t.data === "" && t.parentNode) {
        const parent = t.parentNode;
        const position = Array.prototype.indexOf.call(parent.childNodes, t);
        for (const point of Object.values(found)) {
          if (point.node === t) {
            point.node = parent;
            point.offset = position;
          }
        }
        parent.removeChild(t);
      }
    }
    const start = found["{"] ?? found["|"];
    const end = found["}"] ?? start;
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    if (start) {
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      selection.addRange(range);
    }
    root.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  }, source);
}
