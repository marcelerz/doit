/**
 * @jest-environment jsdom
 */

/**
 * Tidying up after the browser's own deletes. The markup here is what
 * Chromium and WebKit were seen to leave behind.
 */

import { repairChecklistItem, tidyAfterNativeEdit } from "../normalize";
import { editorWith, markup } from "@/__tests__/helpers/richTextMarkup";

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

const CHECK = (text: string, checked = false) =>
  checked
    ? `<li class="checkbox-item" data-checked="true"><input type="checkbox" checked="checked"><span class="checkbox-checked">${text}</span></li>`
    : `<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>${text}</span></li>`;

describe("tidyAfterNativeEdit", () => {
  it.each([
    ["Chromium's span from joining a paragraph into a heading", '<h1>Head|<span style="font-size: 14px;">para</span></h1>', "<h1>Head|para</h1>"],
    ["WebKit's", '<h1>Head|<span style="font-size: var(--text-sm); -webkit-tap-highlight-color: transparent;">para</span></h1>', "<h1>Head|para</h1>"],
    ["a font element", '<div>a|<font color="red">b</font></div>', "<div>a|b</div>"],
  ])("unwraps %s, keeping the caret", (_label, source, expected) => {
    const editor = editorWith(source);

    expect(tidyAfterNativeEdit(editor)).toBe(true);
    expect(markup(editor)).toBe(expected);
  });

  it("leaves styled spans outside the caret's block alone", () => {
    const editor = editorWith('<div><span style="color: red;">older</span></div><div>he|re</div>');

    expect(tidyAfterNativeEdit(editor)).toBe(false);
    expect(markup(editor)).toBe('<div><span style="color: red;">older</span></div><div>he|re</div>');
  });

  it("leaves the editor's own classed spans alone", () => {
    const source = `<ul class="checklist">${CHECK("ta|sk", true)}</ul>`;
    const editor = editorWith(source);

    expect(tidyAfterNativeEdit(editor)).toBe(false);
    expect(markup(editor)).toBe(source);
  });

  it("repairs the bare item a select-all delete leaves, with the caret in its span", () => {
    const editor = editorWith('<ul class="checklist"><li class="checkbox-item" data-checked="false">|<br></li></ul>');

    expect(tidyAfterNativeEdit(editor)).toBe(true);
    expect(markup(editor)).toBe(`<ul class="checklist">${CHECK("|<br>")}</ul>`);
  });
});

describe("repairChecklistItem", () => {
  const repair = (html: string) => {
    const editor = editorWith(`<ul class="checklist">${html}</ul>`);
    const changed = repairChecklistItem(editor.querySelector("li")!);
    return { changed, result: editor.querySelector("ul")!.innerHTML };
  };

  it("adds a missing checkbox, ticked as the item says", () => {
    expect(repair('<li class="checkbox-item" data-checked="true"><span class="checkbox-checked">done</span></li>')).toEqual({
      changed: true,
      result: CHECK("done", true),
    });
  });

  it("moves text typed straight into the item into its span", () => {
    expect(repair('<li class="checkbox-item" data-checked="false"><input type="checkbox">typed<span>task</span> more</li>')).toEqual({
      changed: true,
      result: CHECK("typedtask more"),
    });
  });

  it("keeps a nested list after the span", () => {
    expect(repair('<li class="checkbox-item" data-checked="false">x<ul><li>sub</li></ul></li>').result).toBe(
      '<li class="checkbox-item" data-checked="false"><input type="checkbox"><span>x</span><ul><li>sub</li></ul></li>',
    );
  });

  it("changes nothing in an item that is whole", () => {
    expect(repair(CHECK("fine")).changed).toBe(false);
  });
});
