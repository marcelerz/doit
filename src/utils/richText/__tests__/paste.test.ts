/**
 * @jest-environment jsdom
 */

/**
 * Cleaning pasted HTML down to the markup the editor itself writes. The
 * inputs are what Google Docs, web pages, Slack and Doit itself put on the
 * clipboard.
 */

import { cleanPastedHtml } from "../paste";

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

  it("returns nothing for nothing", () => {
    expect(cleanPastedHtml("")).toBe("");
  });
});
