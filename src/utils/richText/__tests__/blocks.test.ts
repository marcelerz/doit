/**
 * @jest-environment jsdom
 */

/**
 * Tests for block structure: the toolbar's block buttons (setBlockType) and the
 * markdown shortcuts (applyMarkdownTrigger).
 *
 * Most cases are written as markup with the caret in it, before and after, so
 * the block and where the caret ended up are checked together -- the defects
 * here were mostly one of the two going wrong.
 */

import {
  isListItemEmpty,
  getListNestingLevel,
  createBulletListItem,
  createCheckboxListItem,
  setBlockType,
  isolateLine,
  applyMarkdownTrigger,
  type BlockType,
} from "../blocks";
import { collectLines } from "../lines";
import { editorWith as markupEditor, markup } from "@/__tests__/helpers/richTextMarkup";

function editorWith(html: string): HTMLDivElement {
  const editor = document.createElement("div");
  editor.contentEditable = "true";
  editor.innerHTML = html;
  document.body.appendChild(editor);
  return editor;
}

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("isListItemEmpty", () => {
  it("treats whitespace as empty", () => {
    const li = document.createElement("li");
    li.textContent = "   ";
    expect(isListItemEmpty(li)).toBe(true);
  });

  it("treats text as not empty", () => {
    const li = document.createElement("li");
    li.textContent = "item";
    expect(isListItemEmpty(li)).toBe(false);
  });

  it("reads a checkbox item's span, not its whole text", () => {
    // The <input> contributes no text, but a naive textContent read on a
    // checkbox item would still have to skip it -- so the branch exists.
    const li = createCheckboxListItem("", false);
    expect(isListItemEmpty(li)).toBe(true);

    const filled = createCheckboxListItem("task", false);
    expect(isListItemEmpty(filled)).toBe(false);
  });

  it("treats a checkbox item with no span as empty", () => {
    const li = document.createElement("li");
    li.className = "checkbox-item";
    expect(isListItemEmpty(li)).toBe(true);
  });
});

describe("getListNestingLevel", () => {
  it("returns 0 for an item in a top-level list", () => {
    const editor = editorWith("<ul><li>a</li></ul>");
    expect(getListNestingLevel(editor.querySelector("li")!)).toBe(0);
  });

  it("counts one level per enclosing list", () => {
    const editor = editorWith("<ul><li>a<ul><li id='inner'>b</li></ul></li></ul>");
    expect(getListNestingLevel(editor.querySelector("#inner")!)).toBe(1);
  });

  it("returns 0 rather than -1 for an element in no list", () => {
    const editor = editorWith("<div id='x'>a</div>");
    expect(getListNestingLevel(editor.querySelector("#x")!)).toBe(0);
  });
});

describe("createCheckboxListItem", () => {
  it("builds an unchecked item", () => {
    const li = createCheckboxListItem("task");

    expect(li.className).toBe("checkbox-item");
    expect(li.getAttribute("data-checked")).toBe("false");
    expect(li.querySelector("input")!.checked).toBe(false);
    expect(li.querySelector("span")!.textContent).toBe("task");
  });

  it("marks a checked item on the element, the input and the span", () => {
    const li = createCheckboxListItem("done", true);

    // All three have to agree: data-checked survives a round trip through
    // stored HTML, the input drives the rendered control, and the span class
    // drives the strikethrough.
    expect(li.getAttribute("data-checked")).toBe("true");
    expect(li.querySelector("input")!.checked).toBe(true);
    expect(li.querySelector("span")!.className).toBe("checkbox-checked");
  });
});

describe("createBulletListItem", () => {
  it("carries its text", () => {
    expect(createBulletListItem("x").textContent).toBe("x");
  });

  it("defaults to empty", () => {
    expect(createBulletListItem().textContent).toBe("");
  });
});

describe("applyMarkdownTrigger", () => {
  // Called on the Space keydown, before the space lands: "- |" means the user
  // has typed "-" and is pressing Space.
  const trigger = (source: string) => {
    const editor = markupEditor(source);
    const converted = applyMarkdownTrigger(editor);
    return { converted, result: markup(editor) };
  };
  const CHECK = (text: string, checked = false) =>
    checked
      ? `<li class="checkbox-item" data-checked="true"><input type="checkbox" checked="checked"><span class="checkbox-checked">${text}</span></li>`
      : `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;

  it.each([
    ["'- ' makes a bullet item", "<div>-|</div>", "<ul><li>|<br></li></ul>"],
    ["'1. ' makes a numbered item", "<div>1.|</div>", "<ol><li>|<br></li></ol>"],
    ["'4. ' starts the numbering at 4", "<div>4.|</div>", '<ol start="4"><li>|<br></li></ol>'],
    ["'[] ' makes a checklist item", "<div>[]|</div>", `<ul class="checklist">${CHECK("|<br>")}</ul>`],
    ["'[ ] ' does too", "<div>[ ]|</div>", `<ul class="checklist">${CHECK("|<br>")}</ul>`],
    ["'[x] ' makes a ticked one", "<div>[x]|</div>", `<ul class="checklist">${CHECK("|<br>", true)}</ul>`],
    ["'> ' makes a quote", "<div>&gt;|</div>", "<blockquote><div>|<br></div></blockquote>"],
    ["'## ' makes a level-2 heading", "<div>##|</div>", "<h2>|<br></h2>"],
    ["the bare first line converts like any other", "-|", "<ul><li>|<br></li></ul>"],
  ])("%s", (_label, source, expected) => {
    expect(trigger(source)).toEqual({ converted: true, result: expected });
  });

  it.each([
    // The September sweep's R6: typed in front of existing text, the caret
    // used to land at offset 0 and the next character went before the line.
    ["'> ' in front of existing text", "<div>&gt;|existing</div>", "<blockquote><div>existing|</div></blockquote>"],
    ["'# ' in front of existing text", "<div>#|existing</div>", "<h1>existing|</h1>"],
  ])("leaves the caret after the text after %s", (_label, source, expected) => {
    expect(trigger(source).result).toBe(expected);
  });

  it.each([
    ["formatted text after the trigger", "<div>#|<b>Bold</b> rest</div>", "<h1><b>Bold</b> rest|</h1>"],
    ["the line above a <br>", "<div>line one<br>-|</div>", "<div>line one</div><ul><li>|<br></li></ul>"],
  ])("keeps %s", (_label, source, expected) => {
    expect(trigger(source).result).toBe(expected);
  });

  it.each([
    ["inside a list item", "<ul><li>-|</li></ul>"],
    ["on a line that already is that block", "<h1>#|</h1>"],
    ["with text before the trigger", "<div>a -|</div>"],
    ["with a selection", "<div>{-}</div>"],
    ["for something that is not a trigger", "<div>#5|</div>"],
  ])("leaves the space to be typed %s", (_label, source) => {
    const before = source;
    const { converted, result } = trigger(source);
    expect(converted).toBe(false);
    expect(result).toBe(before);
  });
});

describe("setBlockType", () => {
  const CHECK = (text: string) =>
    `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;

  const convert = (source: string, type: BlockType, options?: { start?: number }) => {
    const editor = markupEditor(source);
    expect(setBlockType(editor, type, options)).toBe(true);
    return markup(editor);
  };

  it.each<[string, string, BlockType, string]>([
    ["the caret's line", "<div>ite|m</div>", "bullet", "<ul><li>ite|m</li></ul>"],
    ["the bare first line a browser leaves unwrapped", "Hel|lo<div>World</div>", "bullet", "<ul><li>Hel|lo</li></ul><div>World</div>"],
    ["a line that starts with formatting, keeping it", "<div><b>Bo|ld</b> rest</div>", "h2", "<h2><b>Bo|ld</b> rest</h2>"],
    ["a partly selected line, whole", "<div>keep {this} text</div>", "bullet", "<ul><li>keep {this} text</li></ul>"],
    ["each selected line, one item each", "<div>o{ne</div><div>two</div><div>thr}ee</div>", "bullet", "<ul><li>o{ne</li><li>two</li><li>thr}ee</li></ul>"],
    ["only the line of a block with <br> lines", "<div>first<br>sec|ond</div>", "bullet", "<div>first</div><ul><li>sec|ond</li></ul>"],
    ["an empty line", "<div>|<br></div>", "checklist", `<ul class="checklist">${CHECK("|<br>")}</ul>`],
    ["an empty editor", "|", "bullet", "<ul><li>|<br></li></ul>"],
    ["the start of a line, not the end of the one above", "<div>one</div><div>|two</div>", "h1", "<div>one</div><h1>|two</h1>"],
    ["not the line a selection ends at the very start of", "<div>{one</div><div>}two</div>", "bullet", "<ul><li>{one</li></ul><div>}two</div>"],
  ])("converts %s", (_label, source, type, expected) => {
    expect(convert(source, type)).toBe(expected);
  });

  it.each<[string, string, BlockType, string]>([
    ["a bullet item back to a paragraph", "<ul><li>it|em</li></ul>", "bullet", "<div>it|em</div>"],
    ["a heading of the same level", "<h1>Ti|tle</h1>", "h1", "<div>Ti|tle</div>"],
    ["a one-line legacy quote", "<blockquote>quo|ted</blockquote>", "quote", "<div>quo|ted</div>"],
    ["one line of a quote, splitting it", "<blockquote><div>a</div><div>b|</div><div>c</div></blockquote>", "quote", "<blockquote><div>a</div></blockquote><div>b|</div><blockquote><div>c</div></blockquote>"],
    ["a nested item, whose followers move up rather than dangle", "<ul><li>A<ul><li>a1</li><li>a2|</li><li>a3</li></ul></li><li>B</li></ul>", "bullet", "<ul><li>A<ul><li>a1</li></ul></li></ul><div>a2|</div><ul><li>a3</li><li>B</li></ul>"],
  ])("toggles off %s", (_label, source, type, expected) => {
    expect(convert(source, type)).toBe(expected);
  });

  it.each<[string, string, BlockType, string]>([
    ["bullets to numbers", "<ul><li>it|em</li></ul>", "ordered", "<ol><li>it|em</li></ol>"],
    ["bullets to a checklist", "<ul><li>it|em</li></ul>", "checklist", `<ul class="checklist">${CHECK("it|em")}</ul>`],
    ["a checklist to bullets", `<ul class="checklist">${CHECK("it|em")}</ul>`, "bullet", "<ul><li>it|em</li></ul>"],
    ["only the selected item, splitting its list", "<ul><li>a</li><li>b|</li><li>c</li></ul>", "ordered", "<ul><li>a</li></ul><ol><li>b|</li></ol><ul><li>c</li></ul>"],
    ["a nested item, keeping it nested", "<ul><li>a<ul><li>b|</li></ul></li></ul>", "ordered", "<ul><li>a<ol><li>b|</li></ol></li></ul>"],
    ["an item with a nested list, leaving the nested list as it was", "<ul><li>a|<ul><li>b</li></ul></li></ul>", "checklist", `<ul class="checklist"><li class="checkbox-item" data-checked="false"><input type="checkbox"><span>a|</span><ul><li>b</li></ul></li></ul>`],
  ])("switches %s", (_label, source, type, expected) => {
    expect(convert(source, type)).toBe(expected);
  });

  it.each<[string, string, BlockType, string]>([
    ["takes an item out of its list for a heading", "<ul><li>a</li><li>b|</li><li>c</li></ul>", "h1", "<ul><li>a</li></ul><h1>b|</h1><ul><li>c</li></ul>"],
    ["changes a heading's level", "<h1>T|</h1>", "h2", "<h2>T|</h2>"],
    ["puts several lines in one quote, a div per line", "<div>{a</div><div>b}</div>", "quote", "<blockquote><div>{a</div><div>b}</div></blockquote>"],
    ["joins a list right above", "<ul><li>a</li></ul><div>b|</div>", "bullet", "<ul><li>a</li><li>b|</li></ul>"],
    ["joins lists on both sides", "<ul><li>a</li></ul><div>b|</div><ul><li>c</li></ul>", "bullet", "<ul><li>a</li><li>b|</li><li>c</li></ul>"],
    ["does not join a list of another kind", "<ol><li>a</li></ol><div>b|</div>", "bullet", "<ol><li>a</li></ol><ul><li>b|</li></ul>"],
    ["joins a quote right above, legacy markup included", "<blockquote>a</blockquote><div>b|</div>", "quote", "<blockquote><div>a</div><div>b|</div></blockquote>"],
    ["makes a paragraph and an item one list", "<div>{a</div><ul><li>b}</li></ul>", "bullet", "<ul><li>{a</li><li>b}</li></ul>"],
    ["takes quote lines out into a list", "<blockquote><div>{a</div><div>b}</div></blockquote>", "bullet", "<ul><li>{a</li><li>b}</li></ul>"],
    ["takes one <br> line out of a legacy quote", "<blockquote>a<br>b|</blockquote>", "quote", "<blockquote>a</blockquote><div>b|</div>"],
    ["takes a checklist item out, leaving its checkbox behind", `<ul class="checklist">${CHECK("a")}${CHECK("b|")}</ul>`, "h3", `<ul class="checklist">${CHECK("a")}</ul><h3>b|</h3>`],
  ])("%s", (_label, source, type, expected) => {
    expect(convert(source, type)).toBe(expected);
  });

  it("starts a numbered list at the number given", () => {
    expect(convert("<div>x|</div>", "ordered", { start: 3 })).toBe('<ol start="3"><li>x|</li></ol>');
  });

  it("does nothing when the selection is not in the editor", () => {
    const editor = markupEditor("<div>mine</div>");
    markupEditor("<div>the|irs</div>");

    expect(setBlockType(editor, "bullet")).toBe(false);
    expect(editor.innerHTML).toBe("<div>mine</div>");
  });
});

describe("isolateLine", () => {
  it("moves a line's nodes, not a copy of its text", () => {
    const editor = markupEditor("<ul><li><b>bo|ld</b> tail</li></ul>");
    const bold = editor.querySelector("b")!;
    const line = collectLines(editor)[0];

    const div = isolateLine(editor, line);

    expect(div.querySelector("b")).toBe(bold);
    expect(editor.innerHTML).toBe("<div><b>bold</b> tail</div>");
  });
});
