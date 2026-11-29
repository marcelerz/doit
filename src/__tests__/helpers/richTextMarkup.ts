/**
 * Rich-text DOM written as markup with the selection in it, for tests.
 *
 * `|` marks a collapsed caret; `{` and `}` mark the start and end of a
 * selection. `editorWith()` builds a contenteditable from such a string and
 * places the selection; `markup()` prints an editor back the same way. A test
 * can then state a whole edit as one string before and one after, caret
 * included, instead of a dozen querySelector assertions that each check a
 * piece of it.
 *
 * Braces rather than square brackets for the selection, because "[] " and
 * "[x] " are checklist shortcuts the tests type.
 */

export const CARET = "|";
export const SELECTION_START = "{";
export const SELECTION_END = "}";

interface Point {
  node: Node;
  offset: number;
}

/** Remove every marker from the tree, returning where each one was. */
function extractMarkers(root: Node): Record<string, Point> {
  const found: Record<string, Point> = {};
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);

  for (const text of texts) {
    let index = text.data.search(/[|{}]/);
    while (index !== -1) {
      const marker = text.data[index];
      text.data = text.data.slice(0, index) + text.data.slice(index + 1);
      found[marker] = { node: text, offset: index };
      index = text.data.search(/[|{}]/);
    }
    // A marker that was a text node of its own, such as "<li>|<br></li>",
    // leaves an empty node behind. The point moves to the parent instead, so
    // the DOM is what the same markup without the marker would give.
    if (text.data === "" && text.parentNode) {
      const parent = text.parentNode;
      const index = Array.prototype.indexOf.call(parent.childNodes, text);
      for (const point of Object.values(found)) {
        if (point.node === text) {
          point.node = parent;
          point.offset = index;
        }
      }
      parent.removeChild(text);
    }
  }
  return found;
}

/** Put the selection on the points the markers named. */
function applyMarkers(found: Record<string, Point>): void {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  const start = found[SELECTION_START] ?? found[CARET];
  const end = found[SELECTION_END] ?? start;
  if (!start) return;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  selection.addRange(range);
}

/** A contenteditable in the document, filled from markup, selection placed. */
export function editorWith(source: string): HTMLDivElement {
  const editor = document.createElement("div");
  editor.contentEditable = "true";
  editor.innerHTML = source;
  document.body.appendChild(editor);
  applyMarkers(extractMarkers(editor));
  return editor;
}

/** Replace an editor's content and selection with markup. */
export function setMarkup(editor: HTMLElement, source: string): void {
  editor.innerHTML = source;
  applyMarkers(extractMarkers(editor));
}

const VOID_TAGS = new Set(["br", "input", "img", "hr"]);

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/** The editor's content as markup, with the selection marked if it is inside. */
export function markup(editor: HTMLElement): string {
  const selection = window.getSelection();
  const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const inside = range && editor.contains(range.startContainer) && editor.contains(range.endContainer);
  const marks: Array<{ node: Node; offset: number; mark: string }> = [];
  if (range && inside) {
    if (range.collapsed) {
      marks.push({ node: range.startContainer, offset: range.startOffset, mark: CARET });
    } else {
      marks.push({ node: range.startContainer, offset: range.startOffset, mark: SELECTION_START });
      marks.push({ node: range.endContainer, offset: range.endOffset, mark: SELECTION_END });
    }
  }
  const marksAt = (node: Node, offset: number) =>
    marks
      .filter((m) => m.node === node && m.offset === offset)
      .map((m) => m.mark)
      .join("");

  const serialize = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data;
      let out = "";
      for (let i = 0; i <= data.length; i++) {
        out += marksAt(node, i);
        if (i < data.length) out += escapeText(data[i]);
      }
      return out;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    const attributes = Array.from(element.attributes)
      .map((a) => ` ${a.name}="${escapeAttribute(a.value)}"`)
      .join("");
    return `<${tag}${attributes}>${children(element)}${VOID_TAGS.has(tag) ? "" : `</${tag}>`}`;
  };

  const children = (parent: Node): string => {
    let out = "";
    parent.childNodes.forEach((child, index) => {
      out += marksAt(parent, index) + serialize(child);
    });
    return out + marksAt(parent, parent.childNodes.length);
  };

  return children(editor);
}
