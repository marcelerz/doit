/**
 * Pasted HTML, cleaned down to the markup the editor writes itself.
 *
 * The sanitiser makes a paste safe; it does not make it fit. A Google Docs
 * paste kept its fonts, sizes and colour -- `color:#000000`, which is black
 * text on the dark theme's dark background -- and a web heading kept its
 * 40px. Docs wraps everything in a normal-weight <b>, which made the whole
 * paste bold once the style that undid it was gone. Tables turned into one
 * run-on line, and preformatted text lost its line breaks and indentation.
 *
 * So, in an inert template, before the sanitiser: tables, <pre> and the
 * headings the editor does not have become lines, Docs' wrapper goes, and
 * bold, italic and underline written as styles become <b>, <i> and <u>. After
 * it: style, foreign classes and data attributes go, paragraphs become the
 * editor's divs, whitespace from the source collapses, checklist items get
 * their checkbox back, and links get the editor's own target and rel.
 *
 * Then it has to fit where it lands. Dropped in at the caret as it was, a
 * list pasted into a heading made <h1>He<ul>...</ul>ad</h1>, and several lines
 * pasted into a list item stayed one item. Now pasted blocks split the line
 * they land in and go between its halves; inside a list, every pasted line
 * becomes an item of that list.
 *
 * A drop is cleaned the same way. The browser puts dropped HTML in itself,
 * as it came, so the editor's content is cleaned once it is in -- all of it,
 * since there is no telling which part was dropped, leaving its whitespace
 * alone, since that is the user's own.
 */

import { sanitizeHtml } from "@/utils/sanitize";
import { repairChecklistItem, tidyAfterNativeEdit } from "./normalize";
import { collectLines, isBlock } from "./lines";
import {
  caretLine,
  createBulletListItem,
  createCheckboxListItem,
  insertAtTopLevel,
  listKindOf,
  mergeWithNeighbours,
  type ListKind,
} from "./blocks";
import { deleteSelection, splitItem } from "./keyHandlers";
import { getRangeIn, getSelectionOffsets, insertFragmentAtCaret, setSelectionOffsets } from "./selection";

const EDITOR_CLASSES = new Set(["checklist", "checkbox-item", "checkbox-checked"]);

function replaceTag(element: Element, tag: string): HTMLElement {
  const replacement = element.ownerDocument.createElement(tag);
  while (element.firstChild) replacement.appendChild(element.firstChild);
  element.replaceWith(replacement);
  return replacement;
}

function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  element.remove();
}

/** Wrap an element's children in a new inline element. */
function wrapChildren(element: Element, tag: string): void {
  const wrapper = element.ownerDocument.createElement(tag);
  while (element.firstChild) wrapper.appendChild(element.firstChild);
  element.appendChild(wrapper);
}

/** A run of whitespace that would render, kept visible: leading spaces become non-breaking. */
function keepIndentation(line: string): string {
  const expanded = line.replace(/\t/g, "    ");
  const indent = expanded.match(/^ */)![0].length;
  return " ".repeat(indent) + expanded.slice(indent);
}

function linesToDivs(document: Document, lines: string[]): HTMLElement[] {
  return lines.map((text) => {
    const div = document.createElement("div");
    if (text === "") div.appendChild(document.createElement("br"));
    else div.textContent = keepIndentation(text);
    return div;
  });
}

/** Before the sanitiser, while styles are still there to read. */
function restructure(root: DocumentFragment): void {
  const document = root.ownerDocument;

  // Docs' normal-weight wrapper.
  for (const b of Array.from(root.querySelectorAll("b"))) {
    const style = b.getAttribute("style") ?? "";
    if (/font-weight\s*:\s*(normal|400)/i.test(style) || (b.id ?? "").startsWith("docs-internal-guid")) unwrap(b);
  }

  // Formatting written as styles.
  for (const element of Array.from(root.querySelectorAll("[style]"))) {
    const style = element.getAttribute("style") ?? "";
    if (/font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(style)) wrapChildren(element, "b");
    if (/font-style\s*:\s*italic/i.test(style)) wrapChildren(element, "i");
    if (/text-decoration[^;]*underline/i.test(style) && element.tagName !== "A") wrapChildren(element, "u");
  }

  // A table row becomes a line; its cells are separated by a space.
  for (const table of Array.from(root.querySelectorAll("table"))) {
    const rows = Array.from(table.querySelectorAll("tr")).map((row) => {
      const div = document.createElement("div");
      Array.from(row.children).forEach((cell, index) => {
        if (index > 0) div.appendChild(document.createTextNode(" "));
        while (cell.firstChild) div.appendChild(cell.firstChild);
      });
      return div;
    });
    table.replaceWith(...rows);
  }

  // Preformatted text becomes lines, its indentation kept.
  for (const pre of Array.from(root.querySelectorAll("pre"))) {
    const lines = (pre.textContent ?? "").replace(/\r\n?/g, "\n").split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    pre.replaceWith(...linesToDivs(document, lines));
  }

  for (const heading of Array.from(root.querySelectorAll("h5, h6"))) replaceTag(heading, "h4");
}

/** After the sanitiser. */
function tidy(root: DocumentFragment, collapseWhitespace: boolean): void {
  for (const p of Array.from(root.querySelectorAll("p"))) replaceTag(p, "div");

  for (const element of Array.from(root.querySelectorAll("*"))) {
    element.removeAttribute("style");
    const kept = Array.from(element.classList).filter((name) => EDITOR_CLASSES.has(name));
    if (kept.length > 0) element.setAttribute("class", kept.join(" "));
    else element.removeAttribute("class");
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name.startsWith("data-") && attribute.name !== "data-checked") element.removeAttribute(attribute.name);
    }
  }

  for (const input of Array.from(root.querySelectorAll("input"))) {
    if (input.getAttribute("type") !== "checkbox") input.remove();
  }

  for (const link of Array.from(root.querySelectorAll("a"))) {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  }

  for (const li of Array.from(root.querySelectorAll<HTMLLIElement>("li.checkbox-item"))) repairChecklistItem(li);

  for (const span of Array.from(root.querySelectorAll("span"))) {
    const isCheckboxText = span.parentElement?.classList.contains("checkbox-item");
    if (!isCheckboxText && span.attributes.length === 0) unwrap(span);
  }

  // A block the sanitiser emptied is a line with no height. Innermost first,
  // so a quote left holding only such a block goes as well.
  for (const block of Array.from(root.querySelectorAll("div, h1, h2, h3, h4, blockquote")).reverse()) {
    if (block.childNodes.length === 0) block.remove();
  }

  if (!collapseWhitespace) return;
  // Whitespace from the source: runs collapse, and between blocks it goes.
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
  for (const text of texts) {
    text.data = text.data.replace(/[\t\n\r ]+/g, " ");
    const quiet = (sibling: Node | null) => sibling === null || isBlock(sibling);
    if (text.data === " " && quiet(text.previousSibling) && quiet(text.nextSibling)) text.remove();
    else if (text.data === "") text.remove();
  }
  root.normalize();
}

function clean(html: string, collapseWhitespace: boolean): string {
  if (html.trim() === "") return "";
  const before = document.createElement("template");
  before.innerHTML = html;
  restructure(before.content);

  const after = document.createElement("template");
  after.innerHTML = sanitizeHtml(before.innerHTML);
  tidy(after.content, collapseWhitespace);
  return after.innerHTML;
}

export function cleanPastedHtml(html: string): string {
  return clean(html, true);
}

/** Clean the editor's content after a drop, keeping the selection; false when there was nothing to clean. */
export function cleanAfterDrop(editor: HTMLElement): boolean {
  const cleaned = clean(editor.innerHTML, false);
  if (cleaned === editor.innerHTML) return false;
  const offsets = getSelectionOffsets(editor);
  editor.innerHTML = cleaned;
  if (offsets) setSelectionOffsets(editor, offsets);
  return true;
}

const isList = (node: Node) => node.nodeName === "UL" || node.nodeName === "OL";

/** The line-aware length of everything in the editor, as selection offsets count it. */
function contentLength(editor: HTMLElement): number {
  const lines = collectLines(editor);
  return lines.reduce((sum, line) => sum + line.length, 0) + Math.max(0, lines.length - 1);
}

/** Whether an item's own line, leaving out its checkbox and sub-lists, is empty. */
function itemLineIsEmpty(li: Element): boolean {
  return Array.from(li.childNodes).every((child) => isList(child) || child.nodeName === "INPUT" || (child.textContent ?? "") === "");
}

/** The lines of pasted content, each as the nodes on it; empty lines are left out. */
function linesOf(nodes: Node[]): Node[][] {
  const lines: Node[][] = [];
  let run: Node[] = [];
  const flush = () => {
    if (run.some((node) => (node.textContent ?? "") !== "")) lines.push(run);
    run = [];
  };
  for (const node of nodes) {
    if (node.nodeName === "INPUT") continue;
    if (node.nodeName === "BR") {
      flush();
    } else if (isBlock(node)) {
      flush();
      lines.push(...linesOf(Array.from(node.childNodes)));
    } else {
      run.push(node);
    }
  }
  flush();
  return lines;
}

function itemOf(kind: ListKind, nodes: Node[]): HTMLLIElement {
  const li = kind === "checklist" ? createCheckboxListItem("") : createBulletListItem("");
  (kind === "checklist" ? li.querySelector("span")! : li).append(...nodes);
  return li;
}

/** A pasted item made into an item of the list it goes into; its sub-lists stay as they are. */
function fitItem(li: HTMLLIElement, kind: ListKind): HTMLLIElement {
  const isChecklistItem = li.classList.contains("checkbox-item");
  if (kind === "checklist" && !isChecklistItem) {
    li.className = "checkbox-item";
    li.setAttribute("data-checked", "false");
    repairChecklistItem(li);
  } else if (kind !== "checklist" && isChecklistItem) {
    li.querySelector(":scope > input")?.remove();
    const span = li.querySelector(":scope > span");
    if (span) unwrap(span);
    li.removeAttribute("class");
    li.removeAttribute("data-checked");
  }
  return li;
}

/**
 * Pasted content in a list item: the item splits at the caret and every
 * pasted line goes between the halves as an item of the same list. Pasted
 * list items keep their sub-lists; a half left empty goes.
 */
function pasteIntoItem(li: HTMLLIElement, point: { node: Node; offset: number }, fragment: DocumentFragment): boolean {
  const kind = listKindOf(li.parentElement!);
  const items: HTMLLIElement[] = [];
  let loose: Node[] = [];
  const flushLoose = () => {
    for (const line of linesOf(loose)) items.push(itemOf(kind, line));
    loose = [];
  };
  for (const node of Array.from(fragment.childNodes)) {
    if (isList(node)) {
      flushLoose();
      for (const child of Array.from((node as Element).children)) {
        if (child.tagName === "LI") items.push(fitItem(child as HTMLLIElement, kind));
      }
    } else {
      loose.push(node);
    }
  }
  flushLoose();
  if (items.length === 0) return false;

  const next = splitItem(li, point);
  next.before(...items);
  if (itemLineIsEmpty(li)) li.remove();
  if (itemLineIsEmpty(next)) {
    const last = items[items.length - 1];
    for (const list of Array.from(next.childNodes).filter(isList)) last.appendChild(list);
    next.remove();
  }
  return true;
}

/**
 * Pasted blocks anywhere else: the line splits at the caret and they go
 * between the halves, at the top level -- or, when they are plain lines and
 * the caret is in a quote, as lines of the quote. Inline content between
 * pasted blocks becomes a line of its own, and a pasted list or quote joins
 * one of its kind next to it.
 */
function pasteAsBlocks(editor: HTMLElement, point: { node: Node; offset: number }, fragment: DocumentFragment): void {
  const blocks: Node[] = [];
  let run: HTMLDivElement | null = null;
  for (const node of Array.from(fragment.childNodes)) {
    if (isBlock(node)) {
      run = null;
      blocks.push(node);
    } else {
      if (!run) blocks.push((run = document.createElement("div")));
      run.appendChild(node);
    }
  }

  const element = point.node.nodeType === Node.ELEMENT_NODE ? (point.node as Element) : point.node.parentElement;
  const quote = element?.closest("blockquote");
  const plainLines = blocks.every((block) => block.nodeName === "DIV" && !Array.from(block.childNodes).some(isBlock));
  if (quote && editor.contains(quote) && plainLines) {
    insertAtTopLevel(quote as HTMLElement, point, blocks);
    return;
  }
  if (editor.textContent === "" && !editor.querySelector("input")) {
    editor.replaceChildren(...blocks);
    return;
  }
  insertAtTopLevel(editor, point, blocks);
  for (const block of blocks) {
    if (block.parentNode === editor && (isList(block) || block.nodeName === "BLOCKQUOTE")) mergeWithNeighbours(block as HTMLElement);
  }
}

/**
 * Put a pasted fragment in at the caret. Inline content goes in where the
 * caret is; block content splits the line, and the caret ends after the last
 * pasted line.
 */
function insertPastedFragment(editor: HTMLElement, fragment: DocumentFragment): boolean {
  if (!Array.from(fragment.childNodes).some(isBlock)) return insertFragmentAtCaret(editor, fragment);

  const range = getRangeIn(editor);
  const offsets = getSelectionOffsets(editor);
  if (!range || !offsets) return false;
  const point = { node: range.startContainer, offset: range.startOffset };

  // The caret ends where the content after it begins, which is the same
  // distance from the end before and after: one more when the rest of the
  // caret's line is now a line of its own.
  const hit = caretLine(collectLines(editor), offsets.start);
  const restOfLine = hit !== null && hit.base + hit.line.length > offsets.start;
  const fromEnd = contentLength(editor) - offsets.start;

  const element = point.node.nodeType === Node.ELEMENT_NODE ? (point.node as Element) : point.node.parentElement;
  const li = element?.closest("li");
  if (li && editor.contains(li)) {
    if (!pasteIntoItem(li, point, fragment)) return false;
  } else {
    pasteAsBlocks(editor, point, fragment);
  }

  const caret = Math.max(0, contentLength(editor) - fromEnd - (restOfLine ? 1 : 0));
  setSelectionOffsets(editor, { start: caret, end: caret, backward: false });
  return true;
}

/** Delete the selection the way the browser does, so items and blocks join, before a paste. */
function clearSelection(editor: HTMLElement): boolean {
  const range = getRangeIn(editor);
  if (!range) return false;
  if (!range.collapsed) {
    deleteSelection(editor);
    tidyAfterNativeEdit(editor);
  }
  return getRangeIn(editor) !== null;
}

/** Insert pasted HTML, already cleaned, at the caret. */
export function insertPastedHtml(editor: HTMLElement, html: string): boolean {
  if (!clearSelection(editor)) return false;
  const template = document.createElement("template");
  template.innerHTML = html;
  return insertPastedFragment(editor, document.importNode(template.content, true));
}

/**
 * Insert pasted plain text at the caret: in a list item each line becomes an
 * item; anywhere else the lines stay lines of the block, with their leading
 * spaces kept. Built out of text nodes rather than an escaped HTML string, so
 * there is no escaping to get wrong -- text from a terminal is full of angle
 * brackets and ampersands that mean nothing.
 */
export function insertPastedText(editor: HTMLElement, text: string): boolean {
  if (!clearSelection(editor)) return false;
  const lines = text.split(/\r\n|\r|\n/);

  const range = getRangeIn(editor)!;
  const start = range.startContainer;
  const inItem = (start.nodeType === Node.ELEMENT_NODE ? (start as Element) : start.parentElement)?.closest("li");
  if (lines.length > 1 && inItem && editor.contains(inItem)) {
    const fragment = document.createDocumentFragment();
    fragment.append(...linesToDivs(document, lines));
    return insertPastedFragment(editor, fragment);
  }

  const fragment = document.createDocumentFragment();
  lines.forEach((line, index) => {
    if (index > 0) fragment.appendChild(document.createElement("br"));
    if (line !== "") fragment.appendChild(document.createTextNode(keepIndentation(line)));
  });
  return insertFragmentAtCaret(editor, fragment);
}
