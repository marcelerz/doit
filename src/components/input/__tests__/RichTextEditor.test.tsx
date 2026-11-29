/**
 * @jest-environment jsdom
 */

/**
 * The first tests this component has ever had.
 *
 * 867 lines of contenteditable state handling, excluded from the coverage
 * ratchet, patched six times ("Bug fixes", "Various fixes", "More fixes") and
 * never pinned. Every case here is one of the defects found by driving the real
 * app in a browser, written as the rule it broke.
 *
 * What is deliberately not tested: anything that needs real caret movement,
 * selection ranges spanning nodes, or document.execCommand -- jsdom has no
 * layout, no editing host and no execCommand, so a test of those would assert
 * the mock rather than the behaviour. Those live in the e2e suite.
 */

import { render, screen, fireEvent, act, within } from "@testing-library/react";
import RichTextEditor from "../RichTextEditor";
import { getLinkPatternId } from "@/types/linkPattern";
import { getColor } from "@/types/types";

const DEBOUNCE_MS = 150;

/** The contenteditable itself. */
const editor = () => screen.getByTestId("rich-text-editor");

/** Type into the editor the way the browser does: mutate, then fire input. */
function typeInto(html: string): void {
  const el = editor();
  el.innerHTML = html;
  fireEvent.input(el);
}

/** Put the caret at `offset` in the editor's first text node. */
function caretAt(offset: number): void {
  const el = editor();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const node = walker.nextNode();
  const range = document.createRange();
  range.setStart(node ?? el, node ? offset : 0);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Let the 150ms change debounce fire. */
function settle(): void {
  act(() => {
    jest.advanceTimersByTime(DEBOUNCE_MS);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("filling the editor from `value`", () => {
  it("puts the initial value into a freshly mounted editor", () => {
    render(<RichTextEditor value="<div>hello</div>" onChange={jest.fn()} alwaysEditable />);

    expect(editor().innerHTML).toBe("<div>hello</div>");
  });

  it("sanitises what it is given, rather than trusting stored content", () => {
    render(<RichTextEditor value='<b>keep</b><img src="x.png"><script>bad()</script>' onChange={jest.fn()} alwaysEditable />);

    expect(editor().innerHTML).toBe("<b>keep</b>");
  });

  it("applies a later value change", () => {
    const { rerender } = render(<RichTextEditor value="<div>first</div>" onChange={jest.fn()} alwaysEditable />);

    rerender(<RichTextEditor value="<div>second</div>" onChange={jest.fn()} alwaysEditable />);

    expect(editor().innerHTML).toBe("<div>second</div>");
  });
});

describe("a value coming back from the parent while the user is in the box", () => {
  // jsdom does not focus a contenteditable; a tabindex makes it focusable.
  function focusEditor() {
    editor().tabIndex = 0;
    editor().focus();
  }

  it("ignores an older value of its own, which an autosave can send back late", () => {
    // The note view autosaves what it last heard and then copies the saved note
    // back into the editor. When the save reads its state a moment before the
    // editor's newer change lands, the copy is an older value of the editor's
    // own -- and writing it undid the user's last edit.
    const props = { onChange: jest.fn(), alwaysEditable: true };
    const { rerender } = render(<RichTextEditor value="" {...props} />);
    focusEditor();
    typeInto("<div>one</div>");
    settle();
    rerender(<RichTextEditor value="<div>one</div>" {...props} />);
    typeInto("<div>one two</div>");
    settle();
    rerender(<RichTextEditor value="<div>one two</div>" {...props} />);

    rerender(<RichTextEditor value="<div>one</div>" {...props} />);

    expect(editor().innerHTML).toBe("<div>one two</div>");
  });

  it("still applies a value it never sent, from somewhere else", () => {
    const props = { onChange: jest.fn(), alwaysEditable: true };
    const { rerender } = render(<RichTextEditor value="" {...props} />);
    focusEditor();
    typeInto("<div>one</div>");
    settle();

    rerender(<RichTextEditor value="<div>from another tab</div>" {...props} />);

    expect(editor().innerHTML).toBe("<div>from another tab</div>");
  });
});

describe("emitting changes", () => {
  it("debounces typing into one call", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);

    typeInto("<div>a</div>");
    typeInto("<div>ab</div>");
    typeInto("<div>abc</div>");
    expect(onChange).not.toHaveBeenCalled();

    settle();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("<div>abc</div>");
  });

  it("commits on blur without waiting for the debounce", () => {
    // A modal can close inside 150ms, and the content has to be saved first.
    const onChange = jest.fn();
    const onBlur = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} onBlur={onBlur} alwaysEditable />);

    typeInto("<div>typed</div>");
    fireEvent.blur(editor());

    expect(onChange).toHaveBeenCalledWith("<div>typed</div>");
    expect(onBlur).toHaveBeenCalledWith("<div>typed</div>");
  });

  it("does not fire the change twice when the debounce would also have run", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);

    typeInto("<div>typed</div>");
    fireEvent.blur(editor());
    settle();

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("commits pending text on unmount instead of dropping it", () => {
    // The blocker: Escape closes a note by unmounting, and this used to clear
    // the pending timer without running it, losing everything typed since the
    // last flush.
    const onChange = jest.fn();
    const { unmount } = render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);

    typeInto("<div>unsaved</div>");
    expect(onChange).not.toHaveBeenCalled();

    unmount();

    expect(onChange).toHaveBeenCalledWith("<div>unsaved</div>");
  });

  it("has nothing to commit on unmount when the change already went out", () => {
    const onChange = jest.fn();
    const { unmount } = render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);

    typeInto("<div>saved</div>");
    settle();
    onChange.mockClear();

    unmount();

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("submitting with Enter", () => {
  const setup = () => {
    const onSubmit = jest.fn();
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} onSubmit={onSubmit} alwaysEditable />);
    return { onSubmit, onChange };
  };

  it("empties the box, so the text is not left behind", () => {
    // It used to stay put: the effect that writes `value` back was skipped
    // whenever the editor had focus, and after Enter the caret is still in it.
    const { onSubmit } = setup();

    typeInto("<div>First comment</div>");
    fireEvent.keyDown(editor(), { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledWith("<div>First comment</div>");
    expect(editor().innerHTML).toBe("");
  });

  it("submits nothing on a second Enter, rather than a duplicate", () => {
    const { onSubmit } = setup();

    typeInto("<div>First comment</div>");
    fireEvent.keyDown(editor(), { key: "Enter" });
    fireEvent.keyDown(editor(), { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenLastCalledWith("");
  });

  it("drops the pending change, or it would type the comment straight back in", () => {
    const { onSubmit, onChange } = setup();

    typeInto("<div>First comment</div>");
    fireEvent.keyDown(editor(), { key: "Enter" });
    onChange.mockClear();

    settle();

    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(editor().innerHTML).toBe("");
  });

  it("leaves Shift+Enter alone, for a newline inside a comment", () => {
    const { onSubmit } = setup();

    typeInto("<div>text</div>");
    fireEvent.keyDown(editor(), { key: "Enter", shiftKey: true });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor().innerHTML).toBe("<div>text</div>");
  });

  it("adds a list item on Shift+Enter, the only way to make one in a comment", () => {
    const { onSubmit } = setup();
    typeInto("<ul><li>first</li></ul>");
    caretAt(5);

    fireEvent.keyDown(editor(), { key: "Enter", shiftKey: true });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor().querySelectorAll("li")).toHaveLength(2);
  });

  it("posts nothing while an input method is composing, whose Enter confirms a word", () => {
    const { onSubmit } = setup();
    typeInto("<div>kana</div>");

    fireEvent.keyDown(editor(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(editor(), { key: "Enter", keyCode: 229 });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor().innerHTML).toBe("<div>kana</div>");
  });
});

describe("Enter in a note", () => {
  it("makes Shift+Enter in a list item a line break in that item, not a new item", () => {
    render(<RichTextEditor value="<ul><li>first</li></ul>" onChange={jest.fn()} alwaysEditable />);
    caretAt(5);

    fireEvent.keyDown(editor(), { key: "Enter", shiftKey: true });

    expect(editor().innerHTML).toBe("<ul><li>first<br><br></li></ul>");
  });

  it("deletes a selection before splitting", () => {
    render(<RichTextEditor value="<ul><li>alpha</li></ul>" onChange={jest.fn()} alwaysEditable />);
    const text = editor().querySelector("li")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 1, text, 3);

    fireEvent.keyDown(editor(), { key: "Enter" });

    expect(editor().innerHTML).toBe("<ul><li>a</li><li>ha</li></ul>");
  });
});

describe("pasting", () => {
  const paste = (types: Record<string, string>) =>
    fireEvent.paste(editor(), {
      clipboardData: { getData: (type: string) => types[type] ?? "" },
    });

  /** Paste goes in at the caret, so the caret has to be in the editor. */
  const putCaretInEditor = () => {
    const el = editor();
    const range = document.createRange();
    range.setStart(el, 0);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  };

  it("sanitises HTML on the way in, not at render time", () => {
    // Nothing sanitised paste before, so storage accumulated tags the render
    // allow-list would later delete -- the user's formatting vanished on reload.
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);
    putCaretInEditor();

    paste({ "text/html": '<b>bold</b><font color="red">red</font><img src="x.png">' });
    settle();

    expect(editor().innerHTML).toBe("<b>bold</b>red");
    expect(onChange).toHaveBeenCalledWith("<b>bold</b>red");
  });

  it("inserts nothing when the caret is not in this editor", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);
    window.getSelection()!.removeAllRanges();

    paste({ "text/html": "<b>nope</b>" });
    settle();

    expect(editor().innerHTML).toBe("");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("falls back to plain text when there is no HTML flavour", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);
    putCaretInEditor();

    paste({ "text/plain": "a < b && c" });
    settle();

    expect(editor().textContent).toBe("a < b && c");
    expect(editor().querySelectorAll("*")).toHaveLength(0);
  });
});

describe("dropping", () => {
  it("cleans what the browser dropped in, and saves the cleaned content", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>first</div>" onChange={onChange} alwaysEditable />);
    // The browser puts dropped HTML in itself, as it came.
    editor().innerHTML = '<div>first<span style="color: rgb(0, 0, 0);">&nbsp;dropped</span><img src="x.png"></div>';

    fireEvent(editor(), new InputEvent("input", { inputType: "insertFromDrop", bubbles: true }));
    settle();

    expect(editor().innerHTML).toBe("<div>first&nbsp;dropped</div>");
    expect(onChange).toHaveBeenLastCalledWith("<div>first&nbsp;dropped</div>");
  });
});

describe("view mode", () => {
  it("shows rendered content until it is clicked", () => {
    render(<RichTextEditor value="<b>rendered</b>" onChange={jest.fn()} />);

    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
    expect(screen.getByText("rendered")).toBeTruthy();
  });

  it("toggles a checkbox against the stored source, adding no link markup", () => {
    // Rendered view mode has link-pattern anchors in it that were never part of
    // the note; saving that DOM back baked them in permanently.
    const onChange = jest.fn();
    const source =
      '<ul class="checklist"><li class="checkbox-item" data-checked="false">' +
      "<input type=\"checkbox\"><span>T123 write it</span></li></ul>";
    render(
      <RichTextEditor
        value={source}
        onChange={onChange}
        linkPatterns={[
          {
            id: getLinkPatternId("p1"),
            prefix: "T",
            urlTemplate: "https://tickets/{id}",
            description: "Ticket",
            color: getColor("#2563eb"),
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox"));

    const saved = onChange.mock.calls[0][0] as string;
    expect(saved).toContain('data-checked="true"');
    expect(saved).not.toContain("<a");
  });

  it("switches to edit mode when clicked", () => {
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} />);

    fireEvent.click(screen.getByText("text"));

    expect(screen.getByTestId("rich-text-editor")).toBeTruthy();
  });

  it("stays in view mode when alwaysEditable is off and nothing is clicked", () => {
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} noBorderInViewMode />);

    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
  });
});

describe("toolbar", () => {
  const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
  const selectionMoved = () =>
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });

  it("is a named group whose buttons have names, not symbols", () => {
    // Its buttons were read out as "B", "⇤" and "❝".
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    const toolbar = screen.getByRole("group", { name: "Formatting" });

    for (const name of [
      "Bold",
      "Italic",
      "Underline",
      "Link",
      "Bullet list",
      "Numbered list",
      "Checklist",
      "Outdent",
      "Indent",
      "Quote",
      "Inline code",
      "Heading 1",
      "Heading 2",
      "Heading 3",
    ]) {
      expect(within(toolbar).getByRole("button", { name })).toBeTruthy();
    }
  });

  it("shows pressed what applies where the caret is", () => {
    render(<RichTextEditor value="<ul><li><b>bold item</b></li></ul><h2>Title</h2>" onChange={jest.fn()} alwaysEditable />);

    caretAt(2);
    selectionMoved();
    expect(pressed("Bold")).toBe("true");
    expect(pressed("Bullet list")).toBe("true");
    expect(pressed("Numbered list")).toBe("false");
    expect(pressed("Heading 2")).toBe("false");

    const title = editor().querySelector("h2")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(title, 1, title, 1);
    selectionMoved();
    expect(pressed("Heading 2")).toBe("true");
    expect(pressed("Bold")).toBe("false");
    expect(pressed("Bullet list")).toBe("false");
  });

  it("presses nothing for an action rather than a state", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);

    expect(pressed("Indent")).toBeNull();
    expect(pressed("Outdent")).toBeNull();
  });
});

describe("click-to-edit fields", () => {
  const display = () => screen.getByRole("textbox", { name: "Context" });

  /** The caret's offset in the editor's first text node, or null when it is elsewhere. */
  const caretOffset = () => {
    const selection = window.getSelection()!;
    return editor().contains(selection.anchorNode) ? selection.anchorOffset : null;
  };

  it("can be reached with Tab: a named, multi-line textbox", () => {
    // It was a plain div with a click handler, so the keyboard could not get in.
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} label="Context" />);

    expect(display().tabIndex).toBe(0);
    expect(display().getAttribute("aria-multiline")).toBe("true");
  });

  it.each(["Enter", " ", "F2"])("opens on %j with the caret at the end", (key) => {
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} label="Context" />);

    fireEvent.keyDown(display(), { key });

    expect(document.activeElement).toBe(editor());
    expect(caretOffset()).toBe(4);
  });

  it("leaves a key pressed on a link inside it to the link", () => {
    render(<RichTextEditor value='<div><a href="https://example.com/">x</a></div>' onChange={jest.fn()} label="Context" />);

    fireEvent.keyDown(screen.getByText("x"), { key: "Enter" });

    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
  });

  it.each(["caretPositionFromPoint", "caretRangeFromPoint"])("puts the caret where the click landed (%s)", (api) => {
    // It went to the start, wherever the click was.
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} label="Context" />);
    const text = display().querySelector("div")!.firstChild!;
    const at = () => {
      if (api === "caretRangeFromPoint") {
        const range = document.createRange();
        range.setStart(text, 2);
        return range;
      }
      return { offsetNode: text, offset: 2 };
    };
    const doc = document as unknown as Record<string, unknown>;
    doc[api] = jest.fn(at);
    try {
      fireEvent.click(text, { clientX: 10, clientY: 10 });
    } finally {
      delete doc[api];
    }

    expect(document.activeElement).toBe(editor());
    expect(caretOffset()).toBe(2);
  });

  it("names the editor too, with its placeholder, and takes the placeholder as the name by default", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} placeholder="Add context..." alwaysEditable />);

    expect(editor().getAttribute("role")).toBe("textbox");
    expect(editor().getAttribute("aria-multiline")).toBe("true");
    expect(editor().getAttribute("aria-label")).toBe("Add context...");
    expect(editor().getAttribute("aria-placeholder")).toBe("Add context...");
  });

  it("stops editing when focus leaves the field from the link field, and not when it moves into it", () => {
    // Clicking away from the link field left the field editing, with its
    // toolbar, and a second toolbar appeared on the next click.
    render(
      <>
        <RichTextEditor value="<div>text</div>" onChange={jest.fn()} label="Context" />
        <button>elsewhere</button>
      </>,
    );
    fireEvent.click(screen.getByText("text"));
    fireEvent.click(screen.getByTitle("Link (⌘K)"));
    const field = screen.getByLabelText("Link URL");

    fireEvent.focusOut(editor(), { relatedTarget: field });
    expect(screen.queryByTestId("rich-text-editor")).not.toBeNull();

    fireEvent.focusOut(field, { relatedTarget: screen.getByText("elsewhere") });
    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
    expect(screen.queryByLabelText("Link URL")).toBeNull();
  });

  it("saves nothing for an editor emptied down to a line break, and shows its placeholder once left", () => {
    // The browser leaves a <br> behind, which was saved, and the placeholder
    // never came back.
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>x</div>" onChange={onChange} alwaysEditable />);

    typeInto("<div><br></div>");
    settle();
    expect(onChange).toHaveBeenLastCalledWith("");

    fireEvent.blur(editor());
    expect(editor().innerHTML).toBe("");
  });

  it("keeps an empty list or heading, which the user has just started", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);

    typeInto("<ul><li><br></li></ul>");
    settle();
    expect(onChange).toHaveBeenLastCalledWith("<ul><li><br></li></ul>");

    typeInto("<h2><br></h2>");
    settle();
    expect(onChange).toHaveBeenLastCalledWith("<h2><br></h2>");
  });
});

describe("opening links", () => {
  let open: jest.SpyInstance;

  beforeEach(() => {
    open = jest.spyOn(window, "open").mockImplementation(() => null);
  });

  afterEach(() => {
    open.mockRestore();
  });

  it("opens a link clicked in view mode in a new tab, without starting to edit", () => {
    render(<RichTextEditor value='<div><a href="https://example.com/"><b>bold link</b></a></div>' onChange={jest.fn()} />);

    // On the bold text inside the link, which a check of the target alone missed.
    fireEvent.click(screen.getByText("bold link"));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
  });

  it("neither opens nor starts editing for a link without an address it may open", () => {
    render(<RichTextEditor value='<div><a href="javascript:alert(1)">bad</a> <a>none</a></div>' onChange={jest.fn()} />);

    fireEvent.click(screen.getByText("bad"));
    fireEvent.click(screen.getByText("none"));

    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
  });

  it("puts the caret in a link clicked while editing, and opens it on Cmd- or Ctrl-click", () => {
    render(<RichTextEditor value='<div><a href="https://example.com/">edit me</a></div>' onChange={jest.fn()} alwaysEditable />);
    const link = editor().querySelector("a")!;

    // Not prevented: the browser places the caret on mousedown.
    expect(fireEvent.mouseDown(link)).toBe(true);
    fireEvent.click(link);
    expect(open).not.toHaveBeenCalled();

    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { ctrlKey: true });
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
  });
});

/**
 * execCommand does not exist in jsdom, so these assert the call rather than its
 * effect. That is the point of them: the rule is which command is issued and
 * that a change follows, and both were wrong before -- the keyboard shortcuts
 * emitted no change at all and relied on execCommand happening to dispatch an
 * input event.
 */
describe("inline formatting", () => {
  let exec: jest.Mock;

  beforeEach(() => {
    exec = jest.fn().mockReturnValue(true);
    (document as unknown as { execCommand: unknown }).execCommand = exec;
  });

  afterEach(() => {
    delete (document as unknown as { execCommand?: unknown }).execCommand;
  });

  it("pins styleWithCSS off, so the output is <b> and not <font>", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>text</div>" onChange={onChange} alwaysEditable />);

    fireEvent.click(screen.getByTitle("Bold (⌘B)"));
    settle();

    expect(exec).toHaveBeenNthCalledWith(1, "styleWithCSS", false, "false");
    expect(exec).toHaveBeenNthCalledWith(2, "bold");
    expect(onChange).toHaveBeenCalled();
  });

  it.each([
    ["b", "bold"],
    ["i", "italic"],
    ["u", "underline"],
  ])("emits a change for the %s shortcut", (key, command) => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>text</div>" onChange={onChange} alwaysEditable />);

    fireEvent.keyDown(editor(), { key, metaKey: true });
    settle();

    expect(exec).toHaveBeenCalledWith(command);
    expect(onChange).toHaveBeenCalled();
  });

  it("still formats when the browser refuses styleWithCSS", () => {
    exec.mockImplementationOnce(() => {
      throw new Error("unsupported");
    });
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} alwaysEditable />);

    fireEvent.click(screen.getByTitle("Italic (⌘I)"));

    expect(exec).toHaveBeenLastCalledWith("italic");
  });
});

describe("block conversions from the toolbar", () => {
  it("turns the caret's line into a bullet list and emits the change", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>item</div>" onChange={onChange} alwaysEditable />);
    caretAt(4);

    fireEvent.click(screen.getByTitle("Bullet List (type - )"));
    settle();

    expect(editor().querySelector("ul li")?.textContent).toBe("item");
    expect(onChange).toHaveBeenCalledWith(editor().innerHTML);
  });

  it("turns it into a blockquote", () => {
    render(<RichTextEditor value="<div>quoted</div>" onChange={jest.fn()} alwaysEditable />);
    caretAt(6);

    fireEvent.click(screen.getByTitle("Blockquote (type > )"));

    expect(editor().querySelector("blockquote")?.textContent).toBe("quoted");
  });

  it("turns it into a heading", () => {
    render(<RichTextEditor value="<div>title</div>" onChange={jest.fn()} alwaysEditable />);
    caretAt(5);

    fireEvent.click(screen.getByTitle("Heading 2 (type ## )"));

    expect(editor().querySelector("h2")?.textContent).toBe("title");
  });
});

describe("the toolbar acts on its own editor", () => {
  // A note page has two editors, the body and the comment box, and the toolbar
  // buttons keep focus where it was. They used to act on whatever the page's
  // selection was: the body's Bullet turned the comment's text into the body.
  function twoEditors() {
    render(
      <>
        <RichTextEditor value="<div>note body</div>" onChange={jest.fn()} alwaysEditable />
        <RichTextEditor value="<div>comment text</div>" onChange={jest.fn()} alwaysEditable />
      </>,
    );
    const [body, comment] = screen.getAllByTestId("rich-text-editor");
    return { body, comment, bodyToolbar: body.previousElementSibling as HTMLElement };
  }

  it("leaves another editor's selection alone and converts its own line", () => {
    const { body, comment, bodyToolbar } = twoEditors();
    window.getSelection()!.collapse(comment.querySelector("div")!.firstChild, 3);

    fireEvent.click(within(bodyToolbar).getByTitle("Bullet List (type - )"));

    expect(comment.innerHTML).toBe("<div>comment text</div>");
    expect(body.innerHTML).toBe("<ul><li>note body</li></ul>");
  });

  it("puts its own last selection back, rather than acting at the end", () => {
    render(
      <>
        <RichTextEditor value="<div>first</div><div>second</div>" onChange={jest.fn()} alwaysEditable />
        <RichTextEditor value="<div>comment text</div>" onChange={jest.fn()} alwaysEditable />
      </>,
    );
    const [body, comment] = screen.getAllByTestId("rich-text-editor");
    window.getSelection()!.collapse(body.querySelector("div")!.firstChild, 2);
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });
    window.getSelection()!.collapse(comment.querySelector("div")!.firstChild, 3);

    fireEvent.click(within(body.previousElementSibling as HTMLElement).getByTitle("Bullet List (type - )"));

    expect(body.innerHTML).toBe("<ul><li>first</li></ul><div>second</div>");
  });

  it("does not touch the page outside every editor", () => {
    const { body, bodyToolbar } = twoEditors();
    const heading = document.createElement("h1");
    heading.textContent = "DoIt";
    document.body.appendChild(heading);
    window.getSelection()!.selectAllChildren(heading);

    fireEvent.click(within(bodyToolbar).getByTitle("Bullet List (type - )"));

    expect(heading.innerHTML).toBe("DoIt");
    expect(body.innerHTML).toBe("<ul><li>note body</li></ul>");
    heading.remove();
  });
});

describe("markdown triggers", () => {
  const triggerSpace = (line: string, caret: number) => {
    const onChange = jest.fn();
    render(<RichTextEditor value={`<div>${line}</div>`} onChange={onChange} alwaysEditable />);
    caretAt(caret);
    fireEvent.keyDown(editor(), { key: " " });
    return onChange;
  };

  it("makes a bullet list out of '- '", () => {
    const onChange = triggerSpace("-", 1);
    settle();

    expect(editor().querySelector("ul li")).toBeTruthy();
    expect(onChange).toHaveBeenCalled();
  });

  it("makes an ordered list out of '1. '", () => {
    triggerSpace("1.", 2);
    expect(editor().querySelector("ol li")).toBeTruthy();
  });

  it("makes an empty checkbox out of '[] '", () => {
    triggerSpace("[]", 2);
    expect(editor().querySelector("li.checkbox-item")?.getAttribute("data-checked")).toBe("false");
  });

  it("makes a ticked checkbox out of '[x] '", () => {
    triggerSpace("[x]", 3);
    expect(editor().querySelector("li.checkbox-item")?.getAttribute("data-checked")).toBe("true");
  });

  it("makes a blockquote out of '> '", () => {
    triggerSpace(">", 1);
    expect(editor().querySelector("blockquote")).toBeTruthy();
  });

  it("makes a heading out of '## ', with the caret after the text", () => {
    // "# " typed in front of an existing line used to leave the caret at the
    // start of the new heading, so the next character landed before the text.
    // The space is prevented, so at trigger time the line reads "##Heading"
    // with the caret between the hashes and the text.
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>##Heading</div>" onChange={onChange} alwaysEditable />);
    caretAt(2);

    fireEvent.keyDown(editor(), { key: " " });

    const header = editor().querySelector("h2")!;
    expect(header.textContent).toBe("Heading");
    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer.textContent).toBe("Heading");
    expect(range.startOffset).toBe(7);
  });

  it("leaves an ordinary space alone", () => {
    const onChange = triggerSpace("word", 4);
    expect(editor().querySelector("ul, ol, h1, h2, blockquote")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("leaving the editor", () => {
  it("blurs on Escape even when alwaysEditable, because blur is what commits", () => {
    // Escape is how you leave a note. It used to do nothing here, so the
    // pending change went out with the unmount instead of before it.
    const onChange = jest.fn();
    render(<RichTextEditor value="" onChange={onChange} alwaysEditable />);
    const el = editor();
    const blur = jest.spyOn(el, "blur");

    typeInto("<div>typed</div>");
    fireEvent.keyDown(el, { key: "Escape" });

    expect(blur).toHaveBeenCalled();
  });

  it("stays in edit mode when focus moves into the toolbar", () => {
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} />);
    fireEvent.click(screen.getByText("text"));

    fireEvent.blur(editor(), { relatedTarget: screen.getByTitle("Bold (⌘B)") });

    expect(screen.getByTestId("rich-text-editor")).toBeTruthy();
  });

  it("returns to view mode when focus leaves entirely", () => {
    render(<RichTextEditor value="<div>text</div>" onChange={jest.fn()} />);
    fireEvent.click(screen.getByText("text"));

    fireEvent.blur(editor(), { relatedTarget: null });

    expect(screen.queryByTestId("rich-text-editor")).toBeNull();
  });
});

describe("links", () => {
  const selectEverything = () => {
    const range = document.createRange();
    range.selectNodeContents(editor());
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const openDialog = () => {
    selectEverything();
    fireEvent.click(screen.getByTitle("Link (⌘K)"));
    return screen.getByPlaceholderText("https://...");
  };

  const apply = (url: string) => {
    const input = openDialog();
    fireEvent.change(input, { target: { value: url } });
    fireEvent.keyDown(input, { key: "Enter" });
  };

  it("wraps the selection in a link, with no inline style", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="doit" onChange={onChange} alwaysEditable />);

    apply("https://example.com");
    settle();

    const link = editor().querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.com");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.hasAttribute("style")).toBe(false);
    expect(link.textContent).toBe("doit");
    expect(onChange).toHaveBeenCalled();
  });

  it("refuses a javascript: URL, saying so and keeping the field open", () => {
    // It used to close the field and do nothing, which looked like a bug.
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);

    apply("javascript:alert(1)");

    expect(editor().querySelector("a")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("That link type isn't allowed");
    expect(screen.getByLabelText("Link URL")).toBeTruthy();
  });

  it("trims the URL", () => {
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);

    apply("  https://example.com/  ");

    expect(editor().querySelector("a")!.getAttribute("href")).toBe("https://example.com/");
  });

  it("escapes quotes in the URL, so it cannot break out of the attribute", () => {
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);

    apply('https://x.test/" onmouseover="steal()');

    // The whole string stays inside href as one value -- no second attribute
    // and no event handler is created out of it.
    const link = editor().querySelector("a")!;
    expect(link.getAttribute("href")).toBe('https://x.test/" onmouseover="steal()');
    expect(link.hasAttribute("onmouseover")).toBe(false);
  });

  it("links what was selected when the field opened, however long ago", () => {
    // The selection is kept as positions in the text, not as a Range into
    // nodes that may since have gone, so it no longer expires after 30 seconds.
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);
    const input = openDialog();

    act(() => {
      jest.advanceTimersByTime(31_000);
    });
    fireEvent.change(input, { target: { value: "https://example.com" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(editor().querySelector("a")!.textContent).toBe("doit");
    expect(screen.queryByPlaceholderText("https://...")).toBeNull();
  });

  it("closes only the field on Escape, without changing anything", () => {
    // Escape went on to close the whole note or task the editor was in.
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);
    const input = openDialog();
    const elsewhere = jest.fn();
    document.addEventListener("keydown", elsewhere);

    fireEvent.keyDown(input, { key: "Escape" });
    document.removeEventListener("keydown", elsewhere);

    expect(screen.queryByPlaceholderText("https://...")).toBeNull();
    expect(editor().innerHTML).toBe("doit");
    expect(elsewhere).not.toHaveBeenCalled();
  });

  it("is a labelled field that a click can focus", () => {
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);
    openDialog();

    // The toolbar keeps focus in the editor for its buttons, and did so for
    // this field too, so once focus had left it nothing could click back in.
    expect(fireEvent.mouseDown(screen.getByLabelText("Link URL"))).toBe(true);
  });

  it("puts in the URL as a link where the caret is, when nothing is selected", () => {
    render(<RichTextEditor value="<div>see </div>" onChange={jest.fn()} alwaysEditable />);
    const text = editor().querySelector("div")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 4, text, 4);
    fireEvent.click(screen.getByTitle("Link (⌘K)"));

    fireEvent.change(screen.getByLabelText("Link URL"), { target: { value: "https://example.com/" } });
    fireEvent.keyDown(screen.getByLabelText("Link URL"), { key: "Enter" });

    expect(editor().querySelector("a")!.textContent).toBe("https://example.com/");
  });

  it("edits the link the caret is in, and removes it", () => {
    render(<RichTextEditor value='<div><a href="https://old.test/">doit</a></div>' onChange={jest.fn()} alwaysEditable />);
    const text = editor().querySelector("a")!.firstChild!;
    const caretInLink = () => window.getSelection()!.setBaseAndExtent(text, 2, text, 2);
    caretInLink();
    fireEvent.click(screen.getByTitle("Link (⌘K)"));

    fireEvent.change(screen.getByLabelText("Link URL"), { target: { value: "https://new.test/" } });
    fireEvent.keyDown(screen.getByLabelText("Link URL"), { key: "Enter" });
    expect(editor().querySelectorAll("a")).toHaveLength(1);
    expect(editor().querySelector("a")!.getAttribute("href")).toBe("https://new.test/");

    caretInLink();
    fireEvent.click(screen.getByTitle("Link (⌘K)"));
    fireEvent.click(screen.getByRole("button", { name: "Remove link" }));
    expect(editor().innerHTML).toBe("<div>doit</div>");
  });

  it("prefills the dialog with an existing link's URL", () => {
    render(<RichTextEditor value='<a href="https://old.test/">doit</a>' onChange={jest.fn()} alwaysEditable />);

    const input = openDialog() as HTMLInputElement;

    expect(input.value).toBe("https://old.test/");
  });

  it("opens the dialog from the keyboard too", () => {
    render(<RichTextEditor value="doit" onChange={jest.fn()} alwaysEditable />);
    selectEverything();

    fireEvent.keyDown(editor(), { key: "k", metaKey: true });

    expect(screen.getByPlaceholderText("https://...")).toBeTruthy();
  });
});

describe("keys inside structured blocks", () => {
  it("continues a list on Enter", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<ul><li>item</li></ul>" onChange={onChange} alwaysEditable />);
    caretAt(4);

    fireEvent.keyDown(editor(), { key: "Enter" });
    settle();

    expect(editor().querySelectorAll("li")).toHaveLength(2);
    expect(onChange).toHaveBeenCalled();
  });

  it("unwraps a list item on Backspace at its start", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<ul><li>item</li></ul>" onChange={onChange} alwaysEditable />);
    caretAt(0);

    fireEvent.keyDown(editor(), { key: "Backspace" });
    settle();

    expect(editor().querySelector("ul")).toBeNull();
    expect(editor().textContent).toBe("item");
    expect(onChange).toHaveBeenCalled();
  });

  it("indents a list item with Tab", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<ul><li>one</li><li>two</li></ul>" onChange={onChange} alwaysEditable />);
    const second = editor().querySelectorAll("li")[1].firstChild!;
    const range = document.createRange();
    range.setStart(second, 1);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    fireEvent.keyDown(editor(), { key: "Tab" });
    settle();

    expect(editor().querySelector("li ul li")?.textContent).toBe("two");
    expect(onChange).toHaveBeenCalled();
  });

  it("leaves Tab alone outside a list, so focus can still move on", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="<div>plain</div>" onChange={onChange} alwaysEditable />);
    caretAt(2);

    fireEvent.keyDown(editor(), { key: "Tab" });
    settle();

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("inline code", () => {
  it("wraps the selection in a code element", () => {
    const onChange = jest.fn();
    render(<RichTextEditor value="npm run dev" onChange={onChange} alwaysEditable />);
    const range = document.createRange();
    range.selectNodeContents(editor());
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    fireEvent.click(screen.getByTitle("Inline Code (type `text`)"));
    settle();

    expect(editor().querySelector("code")?.textContent).toBe("npm run dev");
    expect(onChange).toHaveBeenCalled();
  });

  /**
   * Type the way a browser does: a cancelable beforeinput, then -- unless the
   * editor took it -- the text goes in at the caret and input fires.
   */
  function typeChars(text: string): void {
    for (const data of text) {
      const before = new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true });
      editor().dispatchEvent(before);
      if (before.defaultPrevented) continue;
      const range = window.getSelection()!.getRangeAt(0);
      const node = range.startContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        (node as Text).insertData(range.startOffset, data);
        window.getSelection()!.collapse(node, range.startOffset + data.length);
      } else {
        const textNode = document.createTextNode(data);
        range.insertNode(textNode);
        window.getSelection()!.collapse(textNode, data.length);
      }
      fireEvent(editor(), new InputEvent("input", { inputType: "insertText", data, bubbles: true }));
    }
  }

  it("turns `text` into code the moment the closing backtick lands, not a frame later", () => {
    // Waiting a frame missed it whenever the next character came first.
    render(<RichTextEditor value="<div>run</div>" onChange={jest.fn()} alwaysEditable />);
    caretAt(3);

    typeChars(" `npm`b");

    expect(editor().innerHTML).toBe("<div>run <code>npm</code>b</div>");
  });

  it("puts what is typed after a closing backtick outside the code", () => {
    render(<RichTextEditor value="<div>x</div>" onChange={jest.fn()} alwaysEditable />);
    caretAt(1);

    typeChars("`a` now");

    // The space comes first, at the end of the line, so it goes in as a
    // non-breaking space: an ordinary one would collapse and be dropped.
    expect(editor().innerHTML).toBe("<div>x<code>a</code>&nbsp;now</div>");
  });

  it("types after a selection the Code button wrapped, not into it", () => {
    render(<RichTextEditor value="<div>call fn</div>" onChange={jest.fn()} alwaysEditable />);
    const text = editor().querySelector("div")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 5, text, 7);

    fireEvent.click(screen.getByTitle("Inline Code (type `text`)"));
    typeChars("()");

    expect(editor().innerHTML).toBe("<div>call <code>fn</code>()</div>");
  });

  it("steps out of a code span on → at its end", () => {
    render(<RichTextEditor value="<div><code>code</code></div>" onChange={jest.fn()} alwaysEditable />);
    window.getSelection()!.collapse(editor().querySelector("code")!.firstChild, 4);

    fireEvent.keyDown(editor(), { key: "ArrowRight" });
    typeChars("!");

    expect(editor().innerHTML).toBe("<div><code>code</code>!</div>");
  });

  it("starts a code span with the next typed text when nothing is selected, storing no zero-width space", () => {
    render(<RichTextEditor value="<div>see </div>" onChange={jest.fn()} alwaysEditable />);
    caretAt(4);

    fireEvent.click(screen.getByTitle("Inline Code (type `text`)"));
    expect(editor().innerHTML).toBe("<div>see </div>");
    typeChars("fn");

    expect(editor().innerHTML).toBe("<div>see <code>fn</code></div>");
    expect(editor().innerHTML).not.toContain("\u200B");
  });

  it("takes a code span away again when the caret is inside it", () => {
    render(<RichTextEditor value="<div>a <code>b</code></div>" onChange={jest.fn()} alwaysEditable />);
    window.getSelection()!.collapse(editor().querySelector("code")!.firstChild, 1);

    fireEvent.click(screen.getByTitle("Inline Code (type `text`)"));

    expect(editor().innerHTML).toBe("<div>a b</div>");
  });
});

describe("undo and redo", () => {
  const press = (key: string, modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = { metaKey: true }) =>
    fireEvent.keyDown(editor(), { key, ...modifiers });

  it("undoes a block conversion and gives the text back, then redoes it", () => {
    // The browser's own undo replayed its steps against a document the
    // editor had changed under it, and deleted the line instead.
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    typeInto("<div>intro</div>");
    caretAt(5);
    fireEvent.click(screen.getByTitle("Bullet List (type - )"));
    expect(editor().innerHTML).toBe("<ul><li>intro</li></ul>");

    press("z");
    expect(editor().innerHTML).toBe("<div>intro</div>");

    press("z", { metaKey: true, shiftKey: true });
    expect(editor().innerHTML).toBe("<ul><li>intro</li></ul>");
  });

  it("undoes a paste without taking the typing before it", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    typeInto("<div>keep</div>");
    caretAt(4);
    fireEvent.paste(editor(), { clipboardData: { getData: (type: string) => (type === "text/plain" ? " pasted" : "") } });

    press("z");

    expect(editor().innerHTML).toBe("<div>keep</div>");
  });

  it("takes the Edit menu's undo, which arrives as a beforeinput", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    typeInto("<div>intro</div>");
    caretAt(5);
    fireEvent.click(screen.getByTitle("Heading 1 (type # )"));

    const event = new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true });
    editor().dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(editor().innerHTML).toBe("<div>intro</div>");
  });

  it("redoes with Ctrl+Y away from a Mac", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    typeInto("<div>a</div>");
    press("z", { ctrlKey: true });
    expect(editor().innerHTML).toBe("");

    press("y", { ctrlKey: true });

    expect(editor().innerHTML).toBe("<div>a</div>");
  });

  it("does not bring a posted comment back", () => {
    render(<RichTextEditor value="" onChange={jest.fn()} onSubmit={jest.fn()} alwaysEditable />);
    typeInto("<div>posted</div>");
    fireEvent.keyDown(editor(), { key: "Enter" });

    press("z");

    expect(editor().innerHTML).toBe("");
  });

  it("starts over when the parent writes a new value", () => {
    const { rerender } = render(<RichTextEditor value="" onChange={jest.fn()} alwaysEditable />);
    typeInto("<div>mine</div>");
    rerender(<RichTextEditor value="<div>from elsewhere</div>" onChange={jest.fn()} alwaysEditable />);

    press("z");

    expect(editor().innerHTML).toBe("<div>from elsewhere</div>");
  });
});

