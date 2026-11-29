/**
 * Block structure: turning lines into lists, quotes and headings and back.
 *
 * setBlockType serves the toolbar's block buttons; applyMarkdownTrigger serves
 * the shortcuts -- type "- ", "1. ", "[] ", "> " or "## " at the start of a
 * line and the line becomes that block.
 */

import { ensureEditable, getRangeIn, getSelectionOffsets, setSelectionOffsets, type SelectionOffsets } from "./selection";
import { collectLines, isBlock, type Line } from "./lines";

// Get the nesting level of a list (0-based)
export function getListNestingLevel(li: HTMLElement): number {
  let level = 0;
  let parent = li.parentElement;
  while (parent) {
    if (parent.tagName === "UL" || parent.tagName === "OL") {
      level++;
    }
    parent = parent.parentElement;
  }
  // Subtract 1 because the immediate parent list counts as level 0
  // Use Math.max to ensure non-negative return value (returns 0 for non-list items)
  return Math.max(0, level - 1);
}

// Create a bullet list item
export function createBulletListItem(text: string = ""): HTMLLIElement {
  const li = document.createElement("li");
  li.textContent = text;
  return li;
}

/** Set a checklist item's checked state on the item, its input and its span together. */
export function synchronizeCheckboxState(
  checked: boolean,
  checkbox: HTMLInputElement,
  li: HTMLLIElement,
  span: HTMLSpanElement | null,
): boolean {
  try {
    checkbox.checked = checked;
    if (checked) {
      checkbox.setAttribute("checked", "checked");
    } else {
      checkbox.removeAttribute("checked");
    }
    li.setAttribute("data-checked", String(checked));
    if (span) span.classList.toggle("checkbox-checked", checked);
    return true;
  } catch {
    return false;
  }
}

// Create a checkbox list item
export function createCheckboxListItem(text: string = "", checked: boolean = false): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "checkbox-item";
  li.setAttribute("data-checked", String(checked));

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = checked;

  const span = document.createElement("span");
  if (checked) {
    span.className = "checkbox-checked";
  }
  span.textContent = text;

  li.appendChild(checkbox);
  li.appendChild(span);
  return li;
}

// ============================================================================
// One conversion for every block type
// ============================================================================

export type ListKind = "bullet" | "ordered" | "checklist";
export type BlockType = "paragraph" | ListKind | "quote" | "h1" | "h2" | "h3" | "h4";

const LIST_KINDS: ReadonlySet<string> = new Set(["bullet", "ordered", "checklist"]);
const HEADING = /^H[1-6]$/;
const STRUCTURE = new Set(["LI", "UL", "OL", "BLOCKQUOTE", "DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6"]);

export function isListKind(type: BlockType): type is ListKind {
  return LIST_KINDS.has(type);
}

export function listKindOf(list: Element): ListKind {
  if (list.tagName === "OL") return "ordered";
  return list.classList.contains("checklist") ? "checklist" : "bullet";
}

/** What kind of block a line is in. */
export function lineTypeOf(line: Line, editor: HTMLElement): BlockType {
  const block = line.block;
  if (block.tagName === "LI") return block.parentElement ? listKindOf(block.parentElement) : "bullet";
  if (/^H[1-4]$/.test(block.tagName)) return block.tagName.toLowerCase() as BlockType;
  const quote = block.closest("blockquote");
  if (quote && quote !== editor && editor.contains(quote)) return "quote";
  return "paragraph";
}

/** The lines the selection touches, in order. A selection ending at a line's very start leaves it out. */
export function linesInSelection(lines: Line[], offsets: SelectionOffsets): Line[] {
  const picked: Line[] = [];
  let base = 0;
  for (const line of lines) {
    const lineEnd = base + line.length;
    const endsBefore = offsets.end < base || (offsets.end === base && offsets.end > offsets.start);
    if (!endsBefore && offsets.start <= lineEnd) picked.push(line);
    base = lineEnd + 1;
  }
  if (picked.length === 0 && lines.length > 0) picked.push(lines[lines.length - 1]);
  return picked;
}

function indexIn(node: Node): number {
  return Array.prototype.indexOf.call(node.parentNode!.childNodes, node);
}

/** The point just past a line: after the <br> that ends it, or before the block that follows. */
function lineEndPoint(line: Line): { node: Node; offset: number } {
  const block = line.block;
  let node: Node | null = line.texts.length > 0 ? line.texts[line.texts.length - 1] : null;
  if (!node) {
    // An empty line: from its start to the next <br> or block.
    const { node: startNode, offset } = line.start;
    node = startNode.childNodes[offset - 1] ?? null;
    if (!node) {
      const first = startNode.childNodes[offset];
      if (!first) return { node: startNode, offset: startNode.childNodes.length };
      if (first.nodeName === "BR") return { node: startNode, offset: offset + 1 };
      if (isBlock(first)) return { node: startNode, offset };
      node = first;
    }
  }
  while (node && node !== block) {
    let next = node.nextSibling;
    while (next) {
      if (isBlock(next)) return { node: next.parentNode!, offset: indexIn(next) };
      if (next.nodeName === "BR") return { node: next.parentNode!, offset: indexIn(next) + 1 };
      const innerBr = next.nodeType === Node.ELEMENT_NODE ? (next as Element).querySelector("br") : null;
      if (innerBr) {
        // A <br> inside an inline element ends the line partway through it.
        const br = innerBr;
        return { node: br.parentNode!, offset: indexIn(br) + 1 };
      }
      next = next.nextSibling;
    }
    node = node.parentNode;
  }
  return { node: block, offset: block.childNodes.length };
}

/** The range holding exactly one line's content, and the <br> that ends it. */
function lineContentRange(line: Line): Range {
  const range = document.createRange();
  const span = line.block.classList.contains("checkbox-item") ? line.block.querySelector(":scope > span") : null;
  if (span) {
    range.selectNodeContents(span);
    return range;
  }
  range.setStart(line.start.node, line.start.offset);
  const end = lineEndPoint(line);
  range.setEnd(end.node, end.offset);
  return range;
}

function hasContent(node: Node): boolean {
  return (node.textContent ?? "") !== "" || (node.nodeType === Node.ELEMENT_NODE && !!(node as Element).querySelector("img"));
}

/** An item whose own line is empty but which holds a nested list: its sub-items take its place. */
function hoistNestedItems(li: Element): boolean {
  const ownContent = Array.from(li.childNodes).some(
    (child) => !(child.nodeName === "UL" || child.nodeName === "OL") && child.nodeName !== "INPUT" && hasContent(child),
  );
  const nested = Array.from(li.children).filter((child) => child.tagName === "UL" || child.tagName === "OL");
  if (ownContent || nested.length === 0) return false;
  const parent = li.parentNode!;
  for (const list of nested) {
    while (list.firstChild) parent.insertBefore(list.firstChild, li);
  }
  li.remove();
  return true;
}

/** Remove the structural shells a split left empty, from `node` upwards, stopping at `stop`. */
function pruneUpwards(node: Node | null, stop: Node): void {
  while (node && node !== stop && node.parentNode) {
    const parent = node.parentNode;
    if (node.nodeType === Node.ELEMENT_NODE && STRUCTURE.has((node as Element).tagName)) {
      const element = node as Element;
      if (element.tagName === "LI" && hoistNestedItems(element)) {
        node = parent;
        continue;
      }
      if (!hasContent(element)) element.remove();
    } else if (node.nodeType === Node.TEXT_NODE && (node as Text).data === "") {
      (node as Text).remove();
    }
    node = parent;
  }
}

/** The deepest descendant reached by always taking the first (or last) child. */
function edgeDescendant(node: Node, first: boolean): Node {
  let current = node;
  while (current.firstChild) current = (first ? current.firstChild : current.lastChild)!;
  return current;
}

/**
 * Put nodes among a container's children -- the editor's, or a quote's -- at
 * a point inside it: everything between the container and the point is split
 * in two there, the nodes go between the halves, and halves left empty are
 * removed.
 */
export function insertAtTopLevel(container: HTMLElement, point: { node: Node; offset: number }, nodes: Node[]): void {
  if (point.node === container) {
    const reference = container.childNodes[point.offset] ?? null;
    for (const node of nodes) container.insertBefore(node, reference);
    return;
  }
  let top: Node = point.node;
  while (top.parentNode !== container) top = top.parentNode!;
  const after = document.createRange();
  after.setStart(point.node, point.offset);
  after.setEnd(container, indexIn(top) + 1);
  const tail = after.extractContents();
  const tailTop = tail.firstChild;
  const reference = top.nextSibling;
  for (const node of nodes) container.insertBefore(node, reference);
  container.insertBefore(tail, reference);

  const removeIfEmpty = (node: Node) => {
    if (node.parentNode && node.nodeType === Node.ELEMENT_NODE && STRUCTURE.has((node as Element).tagName) && !hasContent(node)) {
      (node as Element).remove();
    } else if (node.parentNode && node.nodeType === Node.TEXT_NODE && (node as Text).data === "") {
      (node as Text).remove();
    }
  };
  pruneUpwards(edgeDescendant(top, false), container);
  removeIfEmpty(top);
  if (tailTop && tailTop.parentNode) {
    pruneUpwards(edgeDescendant(tailTop, true), container);
    removeIfEmpty(tailTop);
  }
}

/**
 * Move one line out into a plain div at the top level, where it was.
 *
 * The line's nodes move -- they are not copied as text -- so bold, links and
 * code survive. Everything around it that held it (a list, a list item, a
 * quote, a block with <br> lines) is split in two around the new div, and the
 * halves that end up empty are removed. Sub-items of an item that has gone
 * move up a level rather than hanging from an empty bullet.
 */
export function isolateLine(editor: HTMLElement, line: Line): HTMLDivElement {
  const range = lineContentRange(line);
  const content = range.extractContents();
  // The <br> that ended the line is not wanted inside its own block.
  const lastNode = content.lastChild;
  if (lastNode && lastNode.nodeName === "BR") lastNode.remove();
  else if (lastNode) {
    const tail = edgeDescendant(lastNode, false);
    if (tail.nodeName === "BR" && tail.parentNode && tail.parentNode.childNodes.length > 1) (tail as Element).remove();
  }

  const div = document.createElement("div");
  div.appendChild(content);
  ensureEditable(div);

  insertAtTopLevel(editor, { node: range.startContainer, offset: range.startOffset }, [div]);

  // A <br> left right before the div ended the previous line; the div ends it now.
  const before = div.previousSibling;
  if (before && before.nodeName === "BR") before.remove();
  else if (before && isBlock(before) && before.lastChild?.nodeName === "BR" && before.childNodes.length > 1) {
    before.lastChild.remove();
  }
  return div;
}

function replaceTag(element: Element, tag: string): HTMLElement {
  const replacement = document.createElement(tag);
  while (element.firstChild) replacement.appendChild(element.firstChild);
  element.replaceWith(replacement);
  return replacement;
}

/** A list item of the kind, holding the given nodes. */
function makeItem(kind: ListKind, nodes: Node[]): HTMLLIElement {
  const li = kind === "checklist" ? createCheckboxListItem("", false) : createBulletListItem("");
  const target = kind === "checklist" ? li.querySelector("span")! : li;
  for (const node of nodes) target.appendChild(node);
  ensureEditable(target as HTMLElement);
  return li;
}

function makeList(kind: ListKind): HTMLElement {
  const list = document.createElement(kind === "ordered" ? "ol" : "ul");
  if (kind === "checklist") list.className = "checklist";
  return list;
}

/** Give an item the shape of another list kind: add or remove the checkbox and its span. */
function reshapeItem(li: HTMLLIElement, kind: ListKind): void {
  const isChecklistItem = li.classList.contains("checkbox-item");
  if (kind === "checklist" && !isChecklistItem) {
    const own = Array.from(li.childNodes).filter((child) => child.nodeName !== "UL" && child.nodeName !== "OL");
    const shaped = makeItem("checklist", own);
    // What is left in the item is its nested lists; the checkbox and span go in front of them.
    const nestedLists = li.firstChild;
    for (const part of Array.from(shaped.childNodes)) li.insertBefore(part, nestedLists);
    li.className = "checkbox-item";
    li.setAttribute("data-checked", "false");
  } else if (kind !== "checklist" && isChecklistItem) {
    const span = li.querySelector(":scope > span");
    li.querySelector(":scope > input")?.remove();
    if (span) {
      while (span.firstChild) li.insertBefore(span.firstChild, span);
      span.remove();
    }
    li.removeAttribute("class");
    li.removeAttribute("data-checked");
  }
}

/** Join a list or quote with siblings of the same kind on either side. */
export function mergeWithNeighbours(element: HTMLElement): HTMLElement {
  const sameKind = (other: Element | null): other is HTMLElement => {
    if (!other || other.tagName !== element.tagName) return false;
    if (element.tagName === "BLOCKQUOTE") return true;
    return listKindOf(other) === listKindOf(element);
  };
  let merged = element;
  const previous = element.previousElementSibling;
  if (sameKind(previous)) {
    normalizeQuoteLines(previous);
    normalizeQuoteLines(element);
    while (element.firstChild) previous.appendChild(element.firstChild);
    element.remove();
    merged = previous;
  }
  const next = merged.nextElementSibling;
  if (sameKind(next)) {
    normalizeQuoteLines(next);
    normalizeQuoteLines(merged);
    while (next.firstChild) merged.appendChild(next.firstChild);
    next.remove();
  }
  return merged;
}

/** A quote holding bare inline content gets it wrapped in a line div, so lines can join it. */
export function normalizeQuoteLines(element: Element): void {
  if (element.tagName !== "BLOCKQUOTE") return;
  const lines = collectLines(element as HTMLElement).filter((line) => line.block === element);
  for (const line of lines.reverse()) {
    const range = lineContentRange(line);
    const content = range.extractContents();
    const last = content.lastChild;
    if (last && last.nodeName === "BR") last.remove();
    const div = document.createElement("div");
    div.appendChild(content);
    ensureEditable(div);
    range.insertNode(div);
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeName === "BR" || (child.nodeType === Node.TEXT_NODE && (child as Text).data === "")) child.remove();
  }
}

/** Change the kind of a run of items in place, keeping their nesting, splitting their list around them. */
function switchListItems(items: HTMLLIElement[], kind: ListKind, start?: number): void {
  const groups: HTMLLIElement[][] = [];
  for (const item of items) {
    const group = groups[groups.length - 1];
    if (group && group[group.length - 1].parentElement === item.parentElement && group[group.length - 1].nextElementSibling === item) {
      group.push(item);
    } else {
      groups.push([item]);
    }
  }
  for (const group of groups) {
    const list = group[0].parentElement!;
    const last = group[group.length - 1];
    if (last.nextElementSibling) {
      const rest = list.cloneNode(false) as HTMLElement;
      while (last.nextSibling) rest.appendChild(last.nextSibling);
      list.after(rest);
    }
    let target = list;
    if (group[0].previousElementSibling) {
      target = list.cloneNode(false) as HTMLElement;
      for (const item of group) target.appendChild(item);
      list.after(target);
    }
    const replacement = makeList(kind);
    if (kind === "ordered" && start !== undefined && start !== 1) replacement.setAttribute("start", String(start));
    while (target.firstChild) replacement.appendChild(target.firstChild);
    target.replaceWith(replacement);
    for (const item of group) reshapeItem(item, kind);
    mergeWithNeighbours(replacement);
  }
}

export interface SetBlockTypeOptions {
  /** The first number of a new ordered list. */
  start?: number;
}

/**
 * Make every line the caret or selection touches a block of `type`.
 *
 * One function for the toolbar's block buttons and the markdown shortcuts,
 * replacing five that rebuilt the block from the caret's text node -- which
 * kept the characters of one text node and dropped formatting, the rest of a
 * partly selected line and the other selected lines.
 *
 * - If every line already is `type`, they become paragraphs: the buttons
 *   toggle.
 * - Items of another list kind switch kind in place and keep their nesting.
 * - Otherwise each line moves out into a div where it was (isolateLine), and
 *   the divs are wrapped: a heading each, an item each in one list, or one
 *   quote with a div per line. A new list or quote joins a neighbour of the
 *   same kind.
 *
 * The selection is restored by offset, which none of this changes.
 */
export function setBlockType(editor: HTMLElement, type: BlockType, options: SetBlockTypeOptions = {}): boolean {
  let offsets = getSelectionOffsets(editor);
  if (!offsets) return false;

  let lines = collectLines(editor);
  if (lines.length === 0) {
    const empty = document.createElement("div");
    empty.appendChild(document.createElement("br"));
    editor.replaceChildren(empty);
    offsets = { start: 0, end: 0, backward: false };
    lines = collectLines(editor);
  }

  const selected = linesInSelection(lines, offsets);
  const target: BlockType = selected.every((line) => lineTypeOf(line, editor) === type) ? "paragraph" : type;

  if (isListKind(target) && selected.every((line) => line.block.tagName === "LI")) {
    switchListItems(
      selected.map((line) => line.block as HTMLLIElement),
      target,
      options.start,
    );
  } else {
    // Last line first: splitting around a later line leaves earlier ones untouched.
    const divs = selected
      .slice()
      .reverse()
      .map((line) => isolateLine(editor, line))
      .reverse();

    if (HEADING.test(target.toUpperCase())) {
      for (const div of divs) replaceTag(div, target);
    } else if (target === "quote") {
      const quote = document.createElement("blockquote");
      divs[0].before(quote);
      for (const div of divs) quote.appendChild(div);
      mergeWithNeighbours(quote);
    } else if (isListKind(target)) {
      const list = makeList(target);
      if (target === "ordered" && options.start !== undefined && options.start !== 1) {
        list.setAttribute("start", String(options.start));
      }
      divs[0].before(list);
      for (const div of divs) {
        list.appendChild(makeItem(target, Array.from(div.childNodes)));
        div.remove();
      }
      mergeWithNeighbours(list);
    }
  }

  setSelectionOffsets(editor, offsets);
  return true;
}

/** The caret's line and where it starts, for the collapsed caret's offset. */
export function caretLine(lines: Line[], offset: number): { line: Line; base: number } | null {
  let base = 0;
  for (const line of lines) {
    if (offset <= base + line.length) return { line, base };
    base += line.length + 1;
  }
  return null;
}

function lineText(line: Line): string {
  return line.texts.map((text) => text.data).join("");
}

/** The caret to the end of its line. */
function caretToLineEnd(editor: HTMLElement): void {
  const offsets = getSelectionOffsets(editor);
  if (!offsets) return;
  const found = caretLine(collectLines(editor), offsets.end);
  if (!found) return;
  const end = found.base + found.line.length;
  setSelectionOffsets(editor, { start: end, end, backward: false });
}

interface Trigger {
  type: BlockType;
  start?: number;
  checked?: boolean;
}

function matchTrigger(text: string): Trigger | null {
  const heading = text.match(/^(#{1,4})$/);
  if (heading) return { type: `h${heading[1].length}` as BlockType };
  if (text === "-") return { type: "bullet" };
  const ordered = text.match(/^(\d+)\.$/);
  if (ordered) return { type: "ordered", start: Number(ordered[1]) };
  if (text === ">") return { type: "quote" };
  if (text === "[]" || text === "[ ]") return { type: "checklist" };
  if (text === "[x]" || text === "[X]") return { type: "checklist", checked: true };
  return null;
}

/**
 * The markdown shortcut for a Space about to be typed, if the line so far is one.
 *
 * The trigger is the text from the start of the line to the caret, read
 * across nodes -- not the caret's own text node, which is how "#" in front of
 * bold text used to match and then wipe the line. Inside a list item a
 * shortcut is ordinary text, and on a line that already is the block, so is
 * the space. The caret ends at the end of the line, so typing "# " in front of
 * existing text carries on after it.
 *
 * Returns whether it converted, so the caller can drop the Space.
 */
export function applyMarkdownTrigger(editor: HTMLElement): boolean {
  const offsets = getSelectionOffsets(editor);
  if (!offsets || offsets.start !== offsets.end) return false;

  const found = caretLine(collectLines(editor), offsets.start);
  if (!found) return false;
  const { line, base } = found;
  const trigger = matchTrigger(lineText(line).slice(0, offsets.start - base));
  if (!trigger) return false;

  const current = lineTypeOf(line, editor);
  if (isListKind(current) || current === trigger.type) return false;

  // Convert first, then take the trigger off the front of the converted line:
  // deleting it first can empty the line, and an empty last line after a <br>
  // is no line at all.
  if (!setBlockType(editor, trigger.type, { start: trigger.start })) return false;
  setSelectionOffsets(editor, { start: base, end: offsets.start, backward: false });
  const triggerRange = getRangeIn(editor);
  if (triggerRange) {
    triggerRange.deleteContents();
    const holder = triggerRange.startContainer;
    const element = holder.nodeType === Node.ELEMENT_NODE ? (holder as HTMLElement) : holder.parentElement;
    const block = element?.closest("span, li, div, h1, h2, h3, h4, blockquote, p") as HTMLElement | null;
    if (block && editor.contains(block)) ensureEditable(block);
  }

  if (trigger.checked) {
    const range = getRangeIn(editor);
    const startNode = range?.startContainer;
    const li = (startNode?.nodeType === Node.ELEMENT_NODE ? (startNode as Element) : startNode?.parentElement)?.closest(
      "li.checkbox-item",
    ) as HTMLLIElement | null;
    const input = li?.querySelector<HTMLInputElement>(":scope > input");
    if (li && input) synchronizeCheckboxState(true, input, li, li.querySelector(":scope > span"));
  }
  caretToLineEnd(editor);
  return true;
}
