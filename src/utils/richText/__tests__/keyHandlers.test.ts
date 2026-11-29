/**
 * @jest-environment jsdom
 */

/**
 * Tests for what Enter, Backspace and Tab do inside a rich text block.
 *
 * Each handler returns true when it consumed the key, so the editor tries them
 * in order and falls through to the browser otherwise. Getting a "false" wrong
 * is worse than getting the transformation wrong: the browser's default then
 * runs on top of a half-applied edit.
 */

import {
  synchronizeCheckboxState,
  handleEnter,
  handleBackspace,
  handleListIndent,
  toggleCheckbox,
  toggleCheckboxInHtml,
} from "../keyHandlers";
import { createCheckboxListItem } from "../blocks";
import { editorWith as markupEditor, markup } from "@/__tests__/helpers/richTextMarkup";

function editorWith(html: string): HTMLDivElement {
  const editor = document.createElement("div");
  editor.contentEditable = "true";
  editor.innerHTML = html;
  document.body.appendChild(editor);
  return editor;
}

/** Put the caret in the first text node under `selector`, at `offset`. */
function caretIn(editor: HTMLDivElement, selector: string, offset = 0): void {
  const element = editor.querySelector(selector)!;
  const target = element.firstChild ?? element;
  const range = document.createRange();
  range.setStart(target, offset);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("handlers decline what is not theirs", () => {
  it("all return false with no selection", () => {
    const editor = editorWith("<ul><li>a</li></ul>");

    expect(handleEnter(editor)).toBe(false);
    expect(handleBackspace(editor)).toBe(false);
    expect(handleListIndent(editor, true)).toBe(false);
  });

  it("the list handlers decline a caret in a plain paragraph", () => {
    const editor = editorWith("<div>plain</div>");
    caretIn(editor, "div", 0);

    expect(handleEnter(editor)).toBe(false);
    expect(handleBackspace(editor)).toBe(false);
    expect(handleListIndent(editor, true)).toBe(false);
  });

});

describe("handleEnter", () => {
  const CHECK = (text: string, checked = false) =>
    checked
      ? `<li class="checkbox-item" data-checked="true"><input type="checkbox" checked="checked"><span class="checkbox-checked">${text}</span></li>`
      : `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;
  const enter = (source: string) => {
    const editor = markupEditor(source);
    expect(handleEnter(editor)).toBe(true);
    return markup(editor);
  };

  it.each([
    ["splits an item at the caret", "<ul><li>Hello| world</li></ul>", "<ul><li>Hello</li><li>| world</li></ul>"],
    ["adds an item after the last one", "<ul><li>first|</li></ul>", "<ul><li>first</li><li>|<br></li></ul>"],
    ["adds an empty item above, at the start of one", "<ul><li>|Hello</li></ul>", "<ul><li><br></li><li>|Hello</li></ul>"],
    ["takes the sub-list along with the tail", "<ul><li>a|b<ul><li>c</li></ul></li></ul>", "<ul><li>a</li><li>|b<ul><li>c</li></ul></li></ul>"],
    ["splits a checklist item, the new one unticked", `<ul class="checklist">${CHECK("ta|sk", true)}</ul>`, `<ul class="checklist">${CHECK("ta", true)}${CHECK("|sk")}</ul>`],
    ["adds an unticked item above a ticked one", `<ul class="checklist">${CHECK("|done", true)}</ul>`, `<ul class="checklist">${CHECK("<br>")}${CHECK("|done", true)}</ul>`],
    ["splits a numbered item", "<ol><li>on|e</li></ol>", "<ol><li>on</li><li>|e</li></ol>"],
  ])("in a list: %s", (_label, source, expected) => {
    expect(enter(source)).toBe(expected);
  });

  it.each([
    ["the last empty item becomes a paragraph after the list", "<ul><li>first</li><li>|<br></li></ul>", "<ul><li>first</li></ul><div>|<br></div>"],
    ["the only, empty item removes the list", "<ul><li>|<br></li></ul>", "<div>|<br></div>"],
    ["an empty middle item splits the list where it was", "<ul><li>a</li><li>|<br></li><li>c</li></ul>", "<ul><li>a</li></ul><div>|<br></div><ul><li>c</li></ul>"],
    ["an empty nested item steps out one level", "<ul><li>a<ul><li>|<br></li></ul></li></ul>", "<ul><li>a</li><li>|<br></li></ul>"],
    ["an empty checklist item leaves too", `<ul class="checklist">${CHECK("a")}${CHECK("|<br>")}</ul>`, `<ul class="checklist">${CHECK("a")}</ul><div>|<br></div>`],
  ])("leaving a list: %s", (_label, source, expected) => {
    expect(enter(source)).toBe(expected);
  });

  it.each([
    ["splits a heading, the tail a paragraph", "<h2>Big| title</h2>", "<h2>Big</h2><div>| title</div>"],
    ["starts a paragraph after a heading", "<h1>Title|</h1>", "<h1>Title</h1><div>|<br></div>"],
    ["adds a paragraph above, at the start of a heading", "<h2>|Title</h2>", "<div><br></div><h2>|Title</h2>"],
    ["splits a quote line, staying in the quote", "<blockquote><div>one|two</div></blockquote>", "<blockquote><div>one</div><div>|two</div></blockquote>"],
    ["splits a legacy one-line quote into lines", "<blockquote>quo|ted</blockquote>", "<blockquote><div>quo</div><div>|ted</div></blockquote>"],
    ["leaves the quote from its empty last line", "<blockquote><div>a</div><div>|<br></div></blockquote>", "<blockquote><div>a</div></blockquote><div>|<br></div>"],
    ["turns a quote with nothing in it back into a paragraph", "<blockquote><div>|<br></div></blockquote>", "<div>|<br></div>"],
  ])("%s", (_label, source, expected) => {
    expect(enter(source)).toBe(expected);
  });

  it.each([
    ["a plain paragraph", "<div>pl|ain</div>"],
    ["a selection, which the caller deletes first", "<ul><li>{a}b</li></ul>"],
  ])("leaves %s to the browser", (_label, source) => {
    const editor = markupEditor(source);

    expect(handleEnter(editor)).toBe(false);
    expect(markup(editor)).toBe(source);
  });
});

describe("handleBackspace", () => {
  const CHECK = (text: string) =>
    `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;
  const backspace = (source: string) => {
    const editor = markupEditor(source);
    expect(handleBackspace(editor)).toBe(true);
    return markup(editor);
  };

  it.each([
    ["the only item becomes a paragraph", "<ul><li>|item</li></ul>", "<div>|item</div>"],
    ["a later item becomes a paragraph where it was, not above the list", "<ul><li>a</li><li>|b</li><li>c</li></ul>", "<ul><li>a</li></ul><div>|b</div><ul><li>c</li></ul>"],
    ["an empty last item becomes the line after the list", "<ul><li>a</li><li>|<br></li></ul>", "<ul><li>a</li></ul><div>|<br></div>"],
    ["a nested item steps out one level", "<ul><li>a<ul><li>|b</li></ul></li></ul>", "<ul><li>a</li><li>|b</li></ul>"],
    ["a checklist item leaves its checkbox behind", `<ul class="checklist">${CHECK("|task")}</ul>`, "<div>|task</div>"],
    ["a heading becomes a paragraph", "<h2>|Title</h2>", "<div>|Title</div>"],
    ["a one-line quote becomes a paragraph", "<blockquote>|quoted</blockquote>", "<div>|quoted</div>"],
    ["the first line of a quote leaves it; the rest stay quoted", "<blockquote><div>|one</div><div>two</div></blockquote>", "<div>|one</div><blockquote><div>two</div></blockquote>"],
  ])("at the start of a line: %s", (_label, source, expected) => {
    expect(backspace(source)).toBe(expected);
  });

  it.each([
    ["mid-line", "<ul><li>it|em</li></ul>"],
    ["at the start of a plain paragraph", "<div>a</div><div>|b</div>"],
    ["at the start of a later quote line, which joins the line above", "<blockquote><div>one</div><div>|two</div></blockquote>"],
    ["with a selection, so the selection is what gets deleted", "<h1>{Head</h1><ul><li>item}</li></ul>"],
  ])("leaves the browser to it %s", (_label, source) => {
    const editor = markupEditor(source);

    expect(handleBackspace(editor)).toBe(false);
    expect(markup(editor)).toBe(source);
  });
});

describe("handleListIndent", () => {
  const indent = (source: string, inward: boolean) => {
    const editor = markupEditor(source);
    const handled = handleListIndent(editor, inward);
    return { handled, result: markup(editor) };
  };

  it("nests an item under its previous sibling, keeping the caret where it was", () => {
    expect(indent("<ul><li>one</li><li>tw|o</li></ul>", true)).toEqual({
      handled: true,
      result: "<ul><li>one<ul><li>tw|o</li></ul></li></ul>",
    });
  });

  it("indents every selected item and keeps the selection", () => {
    expect(indent("<ul><li>a</li><li>{b</li><li>c}</li></ul>", true).result).toBe(
      "<ul><li>a<ul><li>{b</li><li>c}</li></ul></li></ul>",
    );
  });

  it("refuses to indent the first item, but still consumes Tab", () => {
    // There is nothing to nest under, but returning false would let Tab move
    // focus out of the editor entirely.
    expect(indent("<ul><li>on|ly</li></ul>", true)).toEqual({ handled: true, result: "<ul><li>on|ly</li></ul>" });
  });

  it("stops nesting at three levels", () => {
    // A fourth level would be unreadable and the outdent path has no way back from it.
    const source = "<ul><li>a<ul><li>b<ul><li>c</li><li>|d</li></ul></li></ul></li></ul>";
    expect(indent(source, true)).toEqual({ handled: true, result: source });
  });

  it("outdents back out of a nested list, keeping the caret", () => {
    expect(indent("<ul><li>one<ul><li>tw|o</li></ul></li></ul>", false).result).toBe("<ul><li>one</li><li>tw|o</li></ul>");
  });

  it("keeps the reading order when outdenting from the middle: the followers nest under the moved item", () => {
    expect(indent("<ul><li>A<ul><li>a1</li><li>a|2</li><li>a3</li></ul></li><li>B</li></ul>", false).result).toBe(
      "<ul><li>A<ul><li>a1</li></ul></li><li>a|2<ul><li>a3</li></ul></li><li>B</li></ul>",
    );
  });

  it("outdents every selected item, in order", () => {
    expect(indent("<ul><li>A<ul><li>{a1</li><li>a2}</li></ul></li></ul>", false).result).toBe(
      "<ul><li>A</li><li>{a1</li><li>a2}</li></ul>",
    );
  });

  it("declines outside a list, so Tab can move focus on", () => {
    expect(indent("<div>pl|ain</div>", true)).toEqual({ handled: false, result: "<div>pl|ain</div>" });
  });
});

describe("synchronizeCheckboxState", () => {
  it("sets the element, the input and the span together", () => {
    const li = createCheckboxListItem("task", false);
    const checkbox = li.querySelector("input")!;
    const span = li.querySelector("span")!;

    expect(synchronizeCheckboxState(true, checkbox, li, span)).toBe(true);
    expect(checkbox.checked).toBe(true);
    expect(checkbox.getAttribute("checked")).toBe("checked");
    expect(li.getAttribute("data-checked")).toBe("true");
    expect(span.classList.contains("checkbox-checked")).toBe(true);
  });

  it("clears the attribute rather than setting it false", () => {
    const li = createCheckboxListItem("task", true);
    const checkbox = li.querySelector("input")!;

    synchronizeCheckboxState(false, checkbox, li, li.querySelector("span"));

    // checked="false" is still checked in HTML, so the attribute has to go.
    expect(checkbox.hasAttribute("checked")).toBe(false);
  });

  it("tolerates a missing span", () => {
    const li = createCheckboxListItem("task");
    expect(synchronizeCheckboxState(true, li.querySelector("input")!, li, null)).toBe(true);
  });
});

describe("toggleCheckbox", () => {
  it("flips the item and reports the new html", () => {
    const editor = editorWith("<ul class='checklist'></ul>");
    editor.querySelector("ul")!.appendChild(createCheckboxListItem("task", false));
    const checkbox = editor.querySelector("input")!;
    const onChange = jest.fn();

    toggleCheckbox(checkbox, onChange, undefined, editor);

    expect(editor.querySelector("li")?.getAttribute("data-checked")).toBe("true");
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining('data-checked="true"'));
  });

  it("also calls onBlur, so the change commits rather than waiting for focus loss", () => {
    const editor = editorWith("<ul class='checklist'></ul>");
    editor.querySelector("ul")!.appendChild(createCheckboxListItem("task", false));
    const onBlur = jest.fn();

    toggleCheckbox(editor.querySelector("input")!, jest.fn(), onBlur, editor);

    expect(onBlur).toHaveBeenCalled();
  });

  it("still flips a checkbox with no enclosing list item", () => {
    const editor = editorWith("<input type='checkbox'>");
    const checkbox = editor.querySelector("input")!;

    toggleCheckbox(checkbox, jest.fn(), undefined, editor);

    expect(checkbox.checked).toBe(true);
  });

  it("reports nothing when there is no container to read html from", () => {
    const li = createCheckboxListItem("task");
    const onChange = jest.fn();

    toggleCheckbox(li.querySelector("input")!, onChange, undefined, null);

    expect(onChange).not.toHaveBeenCalled();
  });
});

/**
 * The view-mode path. It cannot read the DOM the user clicked, because view
 * mode renders link patterns as anchors first -- saving that back would write
 * generated markup into the note permanently.
 */
describe("toggleCheckboxInHtml", () => {
  const CHECKLIST =
    '<ul class="checklist">' +
    '<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>first</span></li>' +
    '<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>second</span></li>' +
    "</ul>";

  it("checks the item at the given index and leaves the rest alone", () => {
    const result = toggleCheckboxInHtml(CHECKLIST, 1)!;

    const container = document.createElement("div");
    container.innerHTML = result;
    const items = container.querySelectorAll("li");
    expect(items[0].getAttribute("data-checked")).toBe("false");
    expect(items[1].getAttribute("data-checked")).toBe("true");
    expect(items[1].querySelector("input")!.hasAttribute("checked")).toBe(true);
    expect(items[1].querySelector("span")!.className).toContain("checkbox-checked");
  });

  it("unchecks one that was checked", () => {
    const checked = toggleCheckboxInHtml(CHECKLIST, 0)!;
    const result = toggleCheckboxInHtml(checked, 0)!;

    const container = document.createElement("div");
    container.innerHTML = result;
    expect(container.querySelector("li")!.getAttribute("data-checked")).toBe("false");
    expect(container.querySelector("input")!.hasAttribute("checked")).toBe(false);
  });

  it("adds no link markup, which is the whole point", () => {
    const result = toggleCheckboxInHtml(CHECKLIST, 0)!;
    expect(result).not.toContain("<a");
  });

  it("returns null when there is no checkbox at that index", () => {
    expect(toggleCheckboxInHtml(CHECKLIST, 5)).toBeNull();
    expect(toggleCheckboxInHtml("<p>no checkboxes</p>", 0)).toBeNull();
  });

  it("handles a checkbox outside a list item", () => {
    const result = toggleCheckboxInHtml('<p><input type="checkbox"> loose</p>', 0)!;
    expect(result).toContain('checked="checked"');
  });
});

/**
 * Unwrapping keeps the content, not just the characters.
 *
 * Every one of these rebuilt the block from `textContent`, so backspacing out
 * of a formatted line returned plain text -- the bold, the link and the code
 * span were simply gone.
 */
describe("unwrapping keeps inline formatting", () => {
  it("keeps bold when a list item is unwrapped", () => {
    const editor = editorWith("<ul><li><b>Bold</b> tail</li></ul>");
    caretIn(editor, "li b", 0);

    expect(handleBackspace(editor)).toBe(true);
    expect(editor.innerHTML).toBe("<div><b>Bold</b> tail</div>");
  });

  it("keeps a link when a blockquote is unwrapped", () => {
    const editor = editorWith('<blockquote><a href="https://x.test/">link</a> after</blockquote>');
    caretIn(editor, "blockquote a", 0);

    expect(handleBackspace(editor)).toBe(true);
    expect(editor.querySelector("a")?.getAttribute("href")).toBe("https://x.test/");
    expect(editor.querySelector("blockquote")).toBeNull();
  });

  it("keeps a code span when a header is unwrapped", () => {
    const editor = editorWith("<h2><code>npm</code> run</h2>");
    caretIn(editor, "h2 code", 0);

    expect(handleBackspace(editor)).toBe(true);
    expect(editor.innerHTML).toBe("<div><code>npm</code> run</div>");
  });

  it("drops the input when a checkbox item is unwrapped, but keeps its text", () => {
    const editor = editorWith(
      '<ul class="checklist"><li class="checkbox-item"><input type="checkbox"><span><b>task</b></span></li></ul>',
    );
    caretIn(editor, "li span b", 0);

    expect(handleBackspace(editor)).toBe(true);
    expect(editor.querySelector("input")).toBeNull();
    expect(editor.innerHTML).toBe("<div><b>task</b></div>");
  });

  it("leaves the caret at the very start, ready for the next keystroke", () => {
    const editor = editorWith("<ul><li><b>Bold</b> tail</li></ul>");
    caretIn(editor, "li b", 0);

    handleBackspace(editor);

    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer.textContent).toBe("Bold");
    expect(range.startOffset).toBe(0);
  });

  it("gives an emptied block a br so it does not collapse", () => {
    const editor = editorWith("<h1></h1>");
    const range = document.createRange();
    range.setStart(editor.querySelector("h1")!, 0);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    expect(handleBackspace(editor)).toBe(true);
    expect(editor.innerHTML).toBe("<div><br></div>");
  });
});
