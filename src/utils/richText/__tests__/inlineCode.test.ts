/**
 * @jest-environment jsdom
 */

import {
  codeEndingAtCaret,
  convertInlineCode,
  insertCodeAtCaret,
  insertTextAfter,
  isCaretAtCodeEnd,
  toggleInlineCode,
} from "../inlineCode";
import { editorWith, markup } from "@/__tests__/helpers/richTextMarkup";

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("isCaretAtCodeEnd", () => {
  it.each([
    ["at the end of its text", "<div><code>ab|</code></div>", true],
    ["just after the span", "<div><code>ab</code>|</div>", true],
    ["at the start of the text after it", "<div><code>ab</code>|cd</div>", true],
    ["inside its text", "<div><code>a|b</code></div>", false],
    ["at the end of an earlier text in the span", "<div><code><b>a|</b>b</code></div>", false],
    ["elsewhere", "<div>x|<code>ab</code></div>", false],
  ])("is %s: %s", (_label, source, expected) => {
    const editor = editorWith(source);

    expect(isCaretAtCodeEnd(editor, editor.querySelector("code")!)).toBe(expected);
  });

  it("finds the span from inside it", () => {
    const editor = editorWith("<div><code>ab|</code></div>");

    expect(codeEndingAtCaret(editor)).toBe(editor.querySelector("code"));
  });
});

describe("convertInlineCode", () => {
  it("turns the backtick pair before the caret into code, the caret after it", () => {
    const editor = editorWith("<div>run `npm`|</div>");

    expect(convertInlineCode(editor)).toBe(editor.querySelector("code"));
    expect(markup(editor)).toBe("<div>run <code>npm</code>|</div>");
  });

  it.each([
    ["no closing backtick", "<div>run `npm|</div>"],
    ["an empty pair", "<div>``|</div>"],
    ["the caret already in code", "<div><code>`a`|</code></div>"],
  ])("does nothing with %s", (_label, source) => {
    const editor = editorWith(source);

    expect(convertInlineCode(editor)).toBeNull();
    expect(markup(editor)).toBe(source);
  });
});

describe("insertTextAfter and insertCodeAtCaret", () => {
  it("joins the text that already follows the span", () => {
    const editor = editorWith("<div><code>a|</code>b</div>");

    insertTextAfter(editor.querySelector("code")!, "x");

    expect(markup(editor)).toBe("<div><code>a</code>x|b</div>");
  });

  it("starts a span at the caret, the caret inside it", () => {
    const editor = editorWith("<div>see |</div>");

    insertCodeAtCaret(editor, "f");

    expect(markup(editor)).toBe("<div>see <code>f|</code></div>");
  });
});

describe("toggleInlineCode", () => {
  it.each([
    ["wraps a selection", "<div>call {fn}</div>", "wrapped", "<div>call <code>fn</code>|</div>"],
    ["arms a caret, changing nothing yet", "<div>x|</div>", "armed", "<div>x|</div>"],
    ["takes a span away", "<div><code>a|b</code></div>", "unwrapped", "<div>ab</div>"],
  ])("%s", (_label, source, kind, expected) => {
    const editor = editorWith(source);

    expect(toggleInlineCode(editor).kind).toBe(kind);
    expect(markup(editor).replace("|", kind === "unwrapped" ? "" : "|")).toBe(expected);
  });

  it("does nothing when the selection is not in the editor", () => {
    const editor = editorWith("<div>mine</div>");
    editorWith("<div>the|irs</div>");

    expect(toggleInlineCode(editor).kind).toBe("none");
  });
});
