/**
 * @jest-environment jsdom
 */

/**
 * What the toolbar shows as active: the formatting at the start of the
 * selection. Nothing showed it before, so a toolbar of B, I, U and a row of
 * symbols gave no hint which of them applied to the text under the caret.
 */

import { getFormatState, type FormatState } from "../formatState";
import { editorWith } from "@/__tests__/helpers/richTextMarkup";

const NONE: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  link: false,
  code: false,
  list: null,
  heading: null,
  quote: false,
};

const CHECK = '<ul class="checklist"><li class="checkbox-item" data-checked="false"><input type="checkbox"><span>a|</span></li></ul>';

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("getFormatState", () => {
  it.each<[string, string, Partial<FormatState>]>([
    ["nothing in plain text", "<div>pla|in</div>", {}],
    ["bold, italic and underline around the caret", "<div><b><i><u>a|</u></i></b></div>", { bold: true, italic: true, underline: true }],
    ["strong and em as bold and italic", "<div><strong><em>a|</em></strong></div>", { bold: true, italic: true }],
    ["a link", '<div><a href="https://example.com/">l|ink</a></div>', { link: true }],
    ["inline code", "<div><code>c|</code></div>", { code: true }],
    ["a bullet item", "<ul><li>a|</li></ul>", { list: "bullet" }],
    ["a numbered item", "<ol><li>a|</li></ol>", { list: "ordered" }],
    ["a checklist item", CHECK, { list: "checklist" }],
    ["the innermost list for a nested item", "<ul><li>a<ol><li>b|</li></ol></li></ul>", { list: "ordered" }],
    ["a heading's level", "<h2>T|itle</h2>", { heading: 2 }],
    ["a quote", "<blockquote><div>q|</div></blockquote>", { quote: true }],
  ])("reads %s", (_label, source, expected) => {
    expect(getFormatState(editorWith(source))).toEqual({ ...NONE, ...expected });
  });

  it("asks the browser about bold, italic and underline where it can, so a style waiting for the next typing counts", () => {
    const doc = document as unknown as { queryCommandState?: (command: string) => boolean };
    doc.queryCommandState = (command) => command === "bold";
    try {
      expect(getFormatState(editorWith("<div>pla|in</div>"))).toEqual({ ...NONE, bold: true });
    } finally {
      delete doc.queryCommandState;
    }
  });

  it("is null when the selection is not in the editor", () => {
    const editor = editorWith("<div>mine</div>");
    editorWith("<div>the|irs</div>");

    expect(getFormatState(editor)).toBeNull();
  });
});
