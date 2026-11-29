/**
 * @jest-environment jsdom
 */

import { linkAt, openLink } from "../links";

let open: jest.SpyInstance;

beforeEach(() => {
  open = jest.spyOn(window, "open").mockImplementation(() => null);
});

afterEach(() => {
  open.mockRestore();
  document.body.innerHTML = "";
});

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
