/**
 * @jest-environment jsdom
 */

/**
 * The markup helper is what every rich-text test states its before and after
 * in, so a mistake here would make those tests agree with a wrong DOM.
 */

import { editorWith, markup, setMarkup } from "../richTextMarkup";

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

describe("editorWith and markup", () => {
  it.each([
    ["a caret inside text", "<div>ab|c</div>"],
    ["a caret in an element of its own", "<ul><li>|<br></li></ul>"],
    ["a selection across blocks", "<div>a{b</div><div>c}d</div>"],
    ["a caret at the very end", "plain|"],
    ["attributes and void elements", '<ul class="checklist"><li data-checked="true"><input type="checkbox" checked=""><span>x|</span></li></ul>'],
    ["escaped text", "<div>a &amp; b &lt;c&gt;&nbsp;|</div>"],
  ])("round-trips %s", (_label, source) => {
    const editor = editorWith(source);

    expect(markup(editor)).toBe(source);
  });

  it("leaves no empty text node behind where a marker stood alone", () => {
    const editor = editorWith("<ul><li>|<br></li></ul>");

    expect(editor.querySelector("li")!.childNodes).toHaveLength(1);
    expect(window.getSelection()!.getRangeAt(0).startContainer).toBe(editor.querySelector("li"));
  });

  it("prints no marker when the selection is outside the editor", () => {
    const editor = editorWith("<div>inside</div>");
    const outside = document.createElement("p");
    outside.textContent = "outside";
    document.body.appendChild(outside);
    window.getSelection()!.collapse(outside.firstChild, 2);

    expect(markup(editor)).toBe("<div>inside</div>");
  });

  it("setMarkup replaces the content and the selection", () => {
    const editor = editorWith("<div>old|</div>");

    setMarkup(editor, "<h1>{new}</h1>");

    expect(markup(editor)).toBe("<h1>{new}</h1>");
  });
});
