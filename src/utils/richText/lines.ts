/**
 * Lines: the unit the editor's caret, conversions and key handling reason in.
 *
 * A line is what the user sees as one line of text: the inline content of a
 * block between block boundaries and line-breaking <br>s. An empty block is an
 * empty line. A run of inline nodes directly in the editor -- the first line a
 * browser leaves unwrapped -- is a line like any other.
 *
 * Blocks are told apart by tag rather than computed style, so jsdom and the
 * browsers agree, and so does a display element that has not been laid out.
 */

export const BLOCK_TAGS = new Set([
  "DIV",
  "P",
  "LI",
  "UL",
  "OL",
  "BLOCKQUOTE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "PRE",
  "TABLE",
  "THEAD",
  "TBODY",
  "TR",
  "TD",
  "TH",
]);

/** Inline elements that hold no text but are part of a line, like a checkbox. */
const ATOM_TAGS = new Set(["INPUT", "IMG"]);

export function isBlock(node: Node | null | undefined): node is HTMLElement {
  return !!node && node.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((node as Element).tagName);
}

export interface Point {
  node: Node;
  offset: number;
}

export interface Line {
  /** The nearest block holding the line; the editor for a top-level run. */
  block: HTMLElement;
  /** The line's text nodes, in order. Empty for an empty line. */
  texts: Text[];
  /** Where the line begins. Everything from here to the next line's start is this line. */
  start: Point;
  length: number;
}

function indexOf(node: Node): number {
  return Array.prototype.indexOf.call(node.parentNode!.childNodes, node);
}

const isBlank = (node: Node | null): boolean =>
  !!node && node.nodeType === Node.TEXT_NODE && /^[ \t\n\r]*$/.test((node as Text).data);

/** Whitespace a browser does not render: between blocks in stored or pasted markup. */
function isIgnorableWhitespace(text: Text): boolean {
  if (!isBlank(text)) return false;
  let previous = text.previousSibling;
  while (isBlank(previous)) previous = previous!.previousSibling;
  let next = text.nextSibling;
  while (isBlank(next)) next = next!.nextSibling;
  return (previous === null || isBlock(previous)) && (next === null || isBlock(next));
}

/** Whether inline content follows a <br> before its block ends -- if not, it breaks nothing. */
function brBreaksLine(br: Element, block: HTMLElement): boolean {
  let node: Node | null = br;
  while (node && node !== block) {
    let next: Node | null = node.nextSibling;
    while (next) {
      if (isBlock(next)) return false;
      if (hasInlineContent(next)) return true;
      next = next.nextSibling;
    }
    node = node.parentNode;
  }
  return false;
}

function hasInlineContent(node: Node): boolean {
  if (node.nodeType === Node.TEXT_NODE) return (node as Text).data !== "";
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  if (isBlock(element)) return false;
  if (element.tagName === "BR" || ATOM_TAGS.has(element.tagName)) return true;
  return Array.from(element.childNodes).some(hasInlineContent);
}

/** Every line in the root, in reading order. */
export function collectLines(root: HTMLElement): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;
  let nextStart: Point = { node: root, offset: 0 };
  // A <br> that broke a line owes a line after it, even an empty one.
  let owedLine = false;

  const settleOwed = (block: HTMLElement) => {
    if (owedLine && !current) lines.push({ block, texts: [], start: nextStart, length: 0 });
    owedLine = false;
  };

  const walk = (parent: Node, block: HTMLElement): boolean => {
    let sawLine = false;
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child as Text;
        if (text.data === "" || isIgnorableWhitespace(text)) continue;
        if (!current) {
          current = { block, texts: [], start: nextStart, length: 0 };
          lines.push(current);
          owedLine = false;
        }
        current.texts.push(text);
        current.length += text.data.length;
        sawLine = true;
      } else if (isBlock(child)) {
        settleOwed(block);
        current = null;
        nextStart = { node: child, offset: 0 };
        const before = lines.length;
        const childHadLines = walk(child, child);
        settleOwed(child);
        if (!childHadLines && lines.length === before) {
          lines.push({ block: child, texts: [], start: { node: child, offset: 0 }, length: 0 });
        }
        current = null;
        nextStart = { node: parent, offset: indexOf(child) + 1 };
        sawLine = true;
      } else if (child.nodeName === "BR") {
        if (brBreaksLine(child as Element, block)) {
          if (!current) lines.push({ block, texts: [], start: nextStart, length: 0 });
          current = null;
          nextStart = { node: parent, offset: indexOf(child) + 1 };
          owedLine = true;
          sawLine = true;
        }
      } else if (child.nodeType === Node.ELEMENT_NODE && !ATOM_TAGS.has(child.nodeName)) {
        if (walk(child, block)) sawLine = true;
      }
    }
    return sawLine;
  };

  walk(root, root);
  settleOwed(root);
  return lines;
}
