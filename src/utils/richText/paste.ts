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
 */

import { sanitizeHtml } from "@/utils/sanitize";
import { repairChecklistItem } from "./normalize";
import { isBlock } from "./lines";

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
    if (/text-decoration[^;]*underline/i.test(style)) wrapChildren(element, "u");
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
function tidy(root: DocumentFragment): void {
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

export function cleanPastedHtml(html: string): string {
  if (html.trim() === "") return "";
  const before = document.createElement("template");
  before.innerHTML = html;
  restructure(before.content);

  const after = document.createElement("template");
  after.innerHTML = sanitizeHtml(before.innerHTML);
  tidy(after.content);
  return after.innerHTML;
}
