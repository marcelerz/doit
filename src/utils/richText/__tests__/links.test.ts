/**
 * @jest-environment jsdom
 */

import { linkAt, linkInRange, openLink, removeLink, setLink } from "../links";
import { editorWith, markup } from "@/__tests__/helpers/richTextMarkup";

let open: jest.SpyInstance;

beforeEach(() => {
  open = jest.spyOn(window, "open").mockImplementation(() => null);
});

afterEach(() => {
  open.mockRestore();
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

const LINK = 'target="_blank" rel="noopener noreferrer"';
const selected = () => window.getSelection()!.getRangeAt(0);

function root(html: string): HTMLDivElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  document.body.appendChild(div);
  return div;
}

describe("linkAt", () => {
  it("finds the link around a click on formatted text inside it", () => {
    const content = root('<a href="https://example.com/"><b>bold</b></a>');

    expect(linkAt(content.querySelector("b"), content)).toBe(content.querySelector("a"));
  });

  it("finds nothing outside a link, or outside the content", () => {
    const outer = root('<a href="https://example.com/"><div id="inner"><span>text</span></div></a>');
    const inner = outer.querySelector<HTMLElement>("#inner")!;

    expect(linkAt(inner.querySelector("span"), inner)).toBeNull();
    expect(linkAt(null, inner)).toBeNull();
  });
});

describe("openLink", () => {
  it.each(["https://example.com/", "http://example.com/", "mailto:a@example.com", "tel:+15550100"])(
    "opens %s in a new tab, with no way back to this page",
    (href) => {
      const link = root(`<a href="${href}">x</a>`).querySelector("a")!;

      expect(openLink(link)).toBe(true);

      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(link.href, "_blank", "noopener,noreferrer");
    },
  );

  it.each([
    ["an address of another kind", '<a href="ftp://example.com/file">x</a>'],
    ["a script address", '<a href="javascript:alert(1)">x</a>'],
    ["no address at all", "<a>x</a>"],
  ])("opens nothing for %s", (_label, html) => {
    const link = root(html).querySelector("a")!;

    expect(openLink(link)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("linkInRange", () => {
  it.each([
    ["a caret inside a link", '<div>see <a href="https://example.com/">the| docs</a></div>', true],
    ["a selection over a link", '<div>{see <a href="https://example.com/">the docs</a>}</div>', true],
    ["a caret outside any link", '<div>se|e <a href="https://example.com/">the docs</a></div>', false],
  ])("finds the link for %s", (_label, source, found) => {
    const editor = editorWith(source);

    expect(linkInRange(selected(), editor)).toBe(found ? editor.querySelector("a") : null);
  });
});

describe("setLink", () => {
  afterEach(() => {
    delete (document as unknown as { execCommand?: unknown }).execCommand;
  });

  it("changes the address of the link the caret is in, instead of putting a link inside it", () => {
    const editor = editorWith('<div><a href="https://old.test/">te|xt</a></div>');

    expect(setLink(editor, "https://new.test/")).toBe(true);

    expect(markup(editor)).toBe(`<div><a href="https://new.test/" ${LINK}>te|xt</a></div>`);
  });

  it("puts in a link with its address as its text at a caret outside any link", () => {
    // Link with nothing selected did nothing at all.
    const editor = editorWith("<div>see |</div>");

    setLink(editor, "https://example.com/");

    expect(markup(editor)).toBe(`<div>see <a href="https://example.com/" ${LINK}>https://example.com/</a>|</div>`);
  });

  it("links a selection with the browser's own command, and gives the links it made the editor's attributes", () => {
    const exec = jest.fn((_command: string, _ui: boolean, url: string) => {
      const range = selected();
      const anchor = document.createElement("a");
      anchor.setAttribute("href", url);
      anchor.append(range.extractContents());
      range.insertNode(anchor);
      return true;
    });
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    const editor = editorWith("<div>see {the docs}</div>");

    setLink(editor, "https://example.com/");

    expect(exec).toHaveBeenCalledWith("createLink", false, "https://example.com/");
    expect(editor.innerHTML).toBe(`<div>see <a href="https://example.com/" ${LINK}>the docs</a></div>`);
  });

  it("without that command, wraps the selection itself, taking out links inside it", () => {
    const editor = editorWith('<div>{a <a href="https://old.test/">b</a> c}</div>');

    setLink(editor, "https://new.test/");

    expect(markup(editor)).toBe(`<div><a href="https://new.test/" ${LINK}>{a b c}</a></div>`);
  });

  it("does nothing without a selection in the editor", () => {
    const editor = editorWith("<div>text</div>");
    window.getSelection()!.removeAllRanges();

    expect(setLink(editor, "https://example.com/")).toBe(false);
  });
});

describe("removeLink", () => {
  it("takes away the link the caret is in, keeping its text and the caret", () => {
    const editor = editorWith('<div>see <a href="https://example.com/"><b>the</b> d|ocs</a></div>');

    expect(removeLink(editor)).toBe(true);

    expect(markup(editor)).toBe("<div>see <b>the</b> d|ocs</div>");
  });

  it("takes away every link a selection touches", () => {
    const editor = editorWith('<div><a href="https://a.test/">o{ne</a> and <a href="https://b.test/">tw}o</a></div>');

    removeLink(editor);

    expect(editor.querySelectorAll("a")).toHaveLength(0);
    expect(editor.textContent).toBe("one and two");
  });

  it("does nothing where there is no link", () => {
    const editor = editorWith("<div>pla|in</div>");

    expect(removeLink(editor)).toBe(false);
  });
});
