/**
 * @jest-environment jsdom
 */

/**
 * Cleaning pasted HTML down to the markup the editor itself writes. The
 * inputs are what Google Docs, web pages, Slack and Doit itself put on the
 * clipboard.
 */

import { cleanAfterDrop, cleanPastedHtml, insertPastedHtml, insertPastedText } from "../paste";
import { editorWith, markup } from "@/__tests__/helpers/richTextMarkup";

const CHECK = (text: string, checked = false) =>
  checked
    ? `<li class="checkbox-item" data-checked="true"><input type="checkbox" checked="checked"><span class="checkbox-checked">${text}</span></li>`
    : `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;

describe("cleanPastedHtml", () => {
  it("turns a Google Docs paste into lines with its bold, and none of its fonts or colours", () => {
    // Stored as it came, the black text was unreadable in dark mode, and the
    // normal-weight <b> Docs wraps everything in made all of it bold once its
    // style was gone.
    const docs =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38;margin-top:0pt;"><span style="font-size:11pt;font-family:Arial;color:#000000;background-color:transparent;font-weight:700;">Bold para</span></p><p dir="ltr"><span style="font-size:11pt;color:#000000;font-style:italic;">Second para</span></p></b>';

    expect(cleanPastedHtml(docs)).toBe("<div><b>Bold para</b></div><div><i>Second para</i></div>");
  });

  it.each([
    ["a heading's colour and size", '<h2 style="color:red;font-size:40px">Title</h2>', "<h2>Title</h2>"],
    ["an underlined span, kept as underline", '<span style="text-decoration: underline">u</span>', "<u>u</u>"],
    ["a weight of 600 and up, kept as bold", '<span style="font-weight: 600">b</span>', "<b>b</b>"],
    ["classes and data attributes", '<span class="c1" data-stringify-type="text">t</span>', "t"],
    ["form fields other than a checkbox", '<div>a<input type="text" value="x">b</div>', "<div>ab</div>"],
    ["the line breaks inside a paragraph's source", "<p>one\n   two</p>", "<div>one two</div>"],
    ["the whitespace between blocks", "<p>a</p>\n\n<p>b</p>", "<div>a</div><div>b</div>"],
  ])("drops %s", (_label, source, expected) => {
    expect(cleanPastedHtml(source)).toBe(expected);
  });

  it.each([
    ["table rows as lines", "<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>", "<div>A B</div><div>C D</div>"],
    ["preformatted text as lines, keeping indentation", "<pre>if (x) {\n  y();\n}</pre>", "<div>if (x) {</div><div>&nbsp;&nbsp;y();</div><div>}</div>"],
    ["a level-5 heading as the smallest heading the editor has", "<h5>Small</h5>", "<h4>Small</h4>"],
  ])("keeps %s", (_label, source, expected) => {
    expect(cleanPastedHtml(source)).toBe(expected);
  });

  it("keeps the editor's own checklist as it is", () => {
    const own = `<ul class="checklist">${CHECK("done", true)}${CHECK("todo")}</ul>`;

    expect(cleanPastedHtml(own)).toBe(own);
  });

  it("gives a checklist item copied without its checkbox one back", () => {
    // A selection starting mid-item copies the item's span but not its input.
    const partial = '<ul class="checklist"><li class="checkbox-item" data-checked="false"><span>half</span></li></ul>';

    expect(cleanPastedHtml(partial)).toBe(`<ul class="checklist">${CHECK("half")}</ul>`);
  });

  it("gives pasted links the attributes the editor's own links have", () => {
    expect(cleanPastedHtml('<a href="https://example.com/" target="_self" style="color:red">x</a>')).toBe(
      '<a href="https://example.com/" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  it("still removes what the sanitiser removes", () => {
    expect(cleanPastedHtml('<div>ok<img src="x.png"><script>bad()</script></div>')).toBe("<div>ok</div>");
  });

  it("drops a block the sanitiser left with nothing in it", () => {
    // An empty <div> is a line with no height: there, but impossible to click into.
    expect(cleanPastedHtml('<p><img src="x.png"></p><blockquote><p><img src="y.png"></p></blockquote><p>ok</p>')).toBe("<div>ok</div>");
  });

  it("does not wrap an underlined link's text in <u>", () => {
    expect(cleanPastedHtml('<a href="https://example.com/" style="text-decoration: underline">x</a>')).toBe(
      '<a href="https://example.com/" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  it("returns nothing for nothing", () => {
    expect(cleanPastedHtml("")).toBe("");
  });
});

describe("insertPastedHtml", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it.each([
    [
      "a list pasted into a heading splits the heading around it",
      "<h1>He|ad</h1>",
      "<ul><li>a</li><li>b</li></ul>",
      "<h1>He</h1><ul><li>a</li><li>b|</li></ul><h1>ad</h1>",
    ],
    [
      "paragraphs pasted into a heading go between its halves",
      "<h1>He|ad</h1>",
      "<div>p1</div><div>p2</div>",
      "<h1>He</h1><div>p1</div><div>p2|</div><h1>ad</h1>",
    ],
    [
      "a list pasted at the start of a heading joins the list above it",
      "<ul><li>a</li></ul><h2>|Title</h2>",
      "<ul><li>b</li></ul>",
      "<ul><li>a</li><li>b|</li></ul><h2>Title</h2>",
    ],
    [
      "paragraphs pasted into a line split it, and inline runs become lines",
      "<div>He|ad</div>",
      "intro<div>p1</div>",
      "<div>He</div><div>intro</div><div>p1|</div><div>ad</div>",
    ],
    [
      "an empty line takes the pasted blocks and leaves no empty line behind",
      "<div>x</div><div>|<br></div><div>y</div>",
      "<div>a</div><div>b</div>",
      "<div>x</div><div>a</div><div>b|</div><div>y</div>",
    ],
    ["an empty editor takes the pasted blocks in place of its placeholder", "|<br>", "<div>a</div><div>b</div>", "<div>a</div><div>b|</div>"],
    [
      "paragraphs pasted into a quote become lines of the quote",
      "<blockquote><div>He|ad</div></blockquote>",
      "<div>p1</div>",
      "<blockquote><div>He</div><div>p1|</div><div>ad</div></blockquote>",
    ],
    [
      "a list pasted into a quote splits the quote around it",
      "<blockquote><div>He|ad</div></blockquote>",
      "<ul><li>a</li></ul>",
      "<blockquote><div>He</div></blockquote><ul><li>a|</li></ul><blockquote><div>ad</div></blockquote>",
    ],
    [
      "paragraphs pasted into a list item become items of that list",
      "<ul><li>He|ad</li></ul>",
      "<div>p1</div><div><b>p2</b></div>",
      "<ul><li>He</li><li>p1</li><li><b>p2|</b></li><li>ad</li></ul>",
    ],
    [
      "a bullet list pasted into a checklist becomes checklist items",
      `<ul class="checklist">${CHECK("one|")}</ul>`,
      "<ul><li>a</li><li>b</li></ul>",
      `<ul class="checklist">${CHECK("one")}${CHECK("a")}${CHECK("b|")}</ul>`,
    ],
    [
      "a checklist pasted into a bullet list loses its checkboxes",
      "<ul><li>x|</li></ul>",
      `<ul class="checklist">${CHECK("done", true)}${CHECK("todo")}</ul>`,
      "<ul><li>x</li><li>done</li><li>todo|</li></ul>",
    ],
    [
      "a pasted item keeps its nested items",
      "<ol><li>x|</li></ol>",
      "<ul><li>a<ul><li>a1</li></ul></li></ul>",
      "<ol><li>x</li><li>a<ul><li>a1|</li></ul></li></ol>",
    ],
    [
      "the sub-list of the item pasted at the end of goes under the last pasted item",
      "<ul><li>x|<ul><li>c</li></ul></li></ul>",
      "<div>p</div>",
      "<ul><li>x</li><li>p|<ul><li>c</li></ul></li></ul>",
    ],
    ["inline content goes in at the caret", "<h1>He|ad</h1>", "<b>X</b>", "<h1>He<b>X</b>|ad</h1>"],
    [
      "a selection is replaced",
      "<div>a{bc}d</div>",
      "<div>x</div><div>y</div>",
      "<div>a</div><div>x</div><div>y|</div><div>d</div>",
    ],
  ])("%s", (_label, before, html, after) => {
    // Pasted block content used to be dropped in at the caret as it was, so a
    // list pasted into a heading made <h1>He<ul>...</ul>ad</h1>.
    const editor = editorWith(before);

    expect(insertPastedHtml(editor, html)).toBe(true);

    expect(markup(editor)).toBe(after);
  });

  it("refuses when the caret is in another editor", () => {
    const editor = editorWith("<div>mine</div>");
    editorWith("<div>the|irs</div>");

    expect(insertPastedHtml(editor, "<div>x</div>")).toBe(false);
    expect(editor.innerHTML).toBe("<div>mine</div>");
  });
});

describe("insertPastedText", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it.each([
    ["several lines pasted into a list item become items", "<ul><li>He|ad</li></ul>", "a\nb", "<ul><li>He</li><li>a</li><li>b|</li><li>ad</li></ul>"],
    ["blank lines pasted into a list are left out", "<ul><li>|<br></li></ul>", "a\n\nb\n", "<ul><li>a</li><li>b|</li></ul>"],
    [
      "lines pasted into a checklist item become checklist items",
      `<ul class="checklist">${CHECK("x|")}</ul>`,
      "a\r\nb",
      `<ul class="checklist">${CHECK("x")}${CHECK("a")}${CHECK("b|")}</ul>`,
    ],
    ["one line pasted into a list item stays in that item", "<ul><li>x|</li></ul>", "a", "<ul><li>xa|</li></ul>"],
    ["lines outside a list stay lines of the block they land in", "<div>x|</div>", "one\ntwo\r\nthree", "<div>xone<br>two<br>three|</div>"],
    ["leading spaces are kept, as non-breaking spaces", "<div>x|</div>", "  y\n\tz", "<div>x&nbsp;&nbsp;y<br>&nbsp;&nbsp;&nbsp;&nbsp;z|</div>"],
  ])("%s", (_label, before, text, after) => {
    const editor = editorWith(before);

    expect(insertPastedText(editor, text)).toBe(true);

    expect(markup(editor)).toBe(after);
  });

  it("inserts text without reading it as markup", () => {
    // Terminal output is full of angle brackets that mean nothing.
    const editor = editorWith("<div>x|</div>");

    insertPastedText(editor, "a < b && c > d");

    expect(editor.textContent).toBe("xa < b && c > d");
    expect(editor.querySelectorAll("*").length).toBe(1);
  });

  it("refuses with no selection", () => {
    const editor = editorWith("<div>text</div>");
    window.getSelection()!.removeAllRanges();

    expect(insertPastedText(editor, "x")).toBe(false);
  });
});

describe("cleanAfterDrop", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it("cleans what the browser dropped in as a paste is cleaned, keeping the selection on it", () => {
    // What Chrome put in for HTML dropped from another app: the source's
    // styles copied onto spans, and an image the sanitiser does not allow.
    const editor = editorWith(
      '<div>first<span style="color: rgb(0, 0, 0); font-family: Arial;">{ dropped </span><b style="color: rgb(0, 0, 0);">bold}</b></div><p style="color:#000000"><img src="x.png"></p><div>second</div>',
    );

    expect(cleanAfterDrop(editor)).toBe(true);

    expect(markup(editor)).toBe("<div>first{ dropped <b>bold}</b></div><div>second</div>");
  });

  it("leaves the editor's own text as it is: spacing in code, and links", () => {
    const editor = editorWith(
      '<div><code>x  y</code> <a href="https://example.com/" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline;">link</a><span style="color: red">|d</span></div>',
    );

    cleanAfterDrop(editor);

    expect(editor.innerHTML).toBe(
      '<div><code>x  y</code> <a href="https://example.com/" target="_blank" rel="noopener noreferrer">link</a>d</div>',
    );
  });

  it("changes nothing when there is nothing to clean", () => {
    const editor = editorWith("<div>pla|in</div>");

    expect(cleanAfterDrop(editor)).toBe(false);
    expect(markup(editor)).toBe("<div>pla|in</div>");
  });
});
