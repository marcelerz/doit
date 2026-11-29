/**
 * @jest-environment jsdom
 */

/**
 * Tests for the rich text editor's markdown-shortcut conversions.
 *
 * Typing "- ", "1. ", "[] ", "> " or "## " turns the caret's line into that
 * block. Each conversion has two paths -- replace an existing block, or insert
 * next to a bare text node -- and every one of them leaves the caret somewhere
 * specific afterwards, which is what makes the shortcut feel like typing
 * rather than like a command.
 */

import {
  isListItemEmpty,
  getListNestingLevel,
  createBulletListItem,
  createCheckboxListItem,
  convertToBulletList,
  convertToOrderedList,
  convertToCheckboxList,
  convertToBlockquote,
  convertToHeader,
  setBlockType,
  isolateLine,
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

function placeCaret(node: Node, offset: number): void {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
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

describe("conversions with no selection", () => {
  it("each leave the editor untouched", () => {
    const editor = editorWith("<div>text</div>");
    const before = editor.innerHTML;

    convertToBulletList(editor);
    convertToOrderedList(editor);
    convertToCheckboxList(editor);
    convertToBlockquote(editor);
    convertToHeader(editor, 2);

    expect(editor.innerHTML).toBe(before);
  });
});

describe("convertToBulletList", () => {
  it("replaces the caret's block with a ul", () => {
    const editor = editorWith("<div>hello</div>");
    placeCaret(editor.firstChild!.firstChild!, 5);

    convertToBulletList(editor, "hello");

    expect(editor.querySelector("ul li")?.textContent).toBe("hello");
    expect(editor.querySelector("div")).toBeNull();
  });

  it("drops the trigger characters when given a trigger length", () => {
    const editor = editorWith("<div>- item</div>");
    placeCaret(editor.firstChild!.firstChild!, 2);

    convertToBulletList(editor, "", 2);

    expect(editor.querySelector("ul li")?.textContent).toBe("item");
  });

  it("leaves the caret at the end of the new item", () => {
    const editor = editorWith("<div>hello</div>");
    placeCaret(editor.firstChild!.firstChild!, 5);

    convertToBulletList(editor, "hello");

    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startOffset).toBe(5);
  });
});

describe("convertToOrderedList", () => {
  it("produces an ol, not a ul", () => {
    const editor = editorWith("<div>first</div>");
    placeCaret(editor.firstChild!.firstChild!, 5);

    convertToOrderedList(editor, "first");

    expect(editor.querySelector("ol li")?.textContent).toBe("first");
    expect(editor.querySelector("ul")).toBeNull();
  });
});

describe("convertToCheckboxList", () => {
  it("produces a checkbox item carrying the line text", () => {
    const editor = editorWith("<div>task</div>");
    placeCaret(editor.firstChild!.firstChild!, 4);

    convertToCheckboxList(editor, false, "task");

    const li = editor.querySelector("li.checkbox-item")!;
    expect(li.querySelector("span")?.textContent).toBe("task");
    expect(li.getAttribute("data-checked")).toBe("false");
  });

  it("honours the checked flag, for the [x] shortcut", () => {
    const editor = editorWith("<div>done</div>");
    placeCaret(editor.firstChild!.firstChild!, 4);

    convertToCheckboxList(editor, true, "done");

    expect(editor.querySelector("li.checkbox-item")?.getAttribute("data-checked")).toBe("true");
  });
});

describe("convertToBlockquote", () => {
  it("replaces the block with a blockquote carrying the text", () => {
    const editor = editorWith("<div>quoted</div>");
    placeCaret(editor.firstChild!.firstChild!, 6);

    convertToBlockquote(editor, "quoted");

    expect(editor.querySelector("blockquote")?.textContent).toBe("quoted");
  });

  it("leaves the caret after the text, not in front of it", () => {
    // "> " typed ahead of an existing line used to drop the caret at offset 0
    // of the blockquote, so the next character landed before the line.
    const editor = editorWith("<div>&gt; existing</div>");
    placeCaret(editor.firstChild!.firstChild!, 2); // just past "> "

    convertToBlockquote(editor, "", 2);

    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer.textContent).toBe("existing");
    expect(range.startOffset).toBe(8);
  });

  it("gives an empty blockquote a br so it does not collapse", () => {
    const editor = editorWith("<div>x</div>");
    placeCaret(editor.firstChild!.firstChild!, 1);

    convertToBlockquote(editor, "");

    // Without this the blockquote has zero height and the caret has nowhere
    // to sit, so the user sees the line vanish.
    expect(editor.querySelector("blockquote br")).not.toBeNull();
  });
});

describe("convertToHeader", () => {
  it.each([1, 2, 3])("produces an h%i", (level) => {
    const editor = editorWith("<div>title</div>");
    placeCaret(editor.firstChild!.firstChild!, 5);

    convertToHeader(editor, level, "title");

    expect(editor.querySelector(`h${level}`)?.textContent).toBe("title");
  });

  it("leaves the caret after the text, like the list conversions do", () => {
    const editor = editorWith("<div># existing</div>");
    placeCaret(editor.firstChild!.firstChild!, 2); // just past "# "

    convertToHeader(editor, 1, "", 2);

    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer.textContent).toBe("existing");
    expect(range.startOffset).toBe(8);
  });

  it("drops the trigger characters", () => {
    const editor = editorWith("<div>## Heading</div>");
    placeCaret(editor.firstChild!.firstChild!, 3);

    convertToHeader(editor, 2, "", 3);

    expect(editor.querySelector("h2")?.textContent).toBe("Heading");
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
