/**
 * Links in rich text: opening them, and making, changing and removing them.
 *
 * A link opens in a new tab, and only when its address is a web page, an
 * email address or a phone number; the page it opens gets no handle on this
 * one. A click anywhere inside a link counts -- on bold text in it as well
 * as on the link itself.
 *
 * The link field used to wrap the selection's HTML in an <a> of its own: a
 * selection inside a link made a link inside a link, a selection over two
 * lines made one link around both divs, and with only a caret nothing
 * happened at all. Now the browser's own createLink links a selection, one
 * link per line and replacing any link already there; a caret in a link
 * changes that link; a caret anywhere else puts the address in as a link.
 */

import { getRangeIn, getSelectionOffsets, insertFragmentAtCaret, setSelectionOffsets } from "./selection";

const OPENABLE = new Set(["http:", "https:", "mailto:", "tel:"]);

/** The link a click landed in, if it is inside root; null when it is not in one. */
export function linkAt(target: EventTarget | null, root: Element): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a");
  return anchor && root.contains(anchor) ? anchor : null;
}

/** Open a link in a new tab; false when it has no address of a kind that may be opened. */
export function openLink(anchor: HTMLAnchorElement): boolean {
  if (!anchor.hasAttribute("href")) return false;
  let protocol: string;
  try {
    protocol = new URL(anchor.href).protocol;
  } catch {
    return false;
  }
  if (!OPENABLE.has(protocol)) return false;
  window.open(anchor.href, "_blank", "noopener,noreferrer");
  return true;
}

function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  element.remove();
}

/** The attributes every link the editor makes has; no style -- the editor's CSS colours links. */
function giveLinkAttributes(anchor: HTMLAnchorElement): void {
  anchor.setAttribute("target", "_blank");
  anchor.setAttribute("rel", "noopener noreferrer");
  anchor.removeAttribute("style");
}

const elementOf = (node: Node) => (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement);

/** Every link a range is in or touches: around its start or end, or inside it. */
function linksInRange(range: Range, root: Element): HTMLAnchorElement[] {
  const links = new Set<HTMLAnchorElement>();
  for (const node of [range.startContainer, range.endContainer]) {
    const around = linkAt(elementOf(node), root);
    if (around) links.add(around);
  }
  if (!range.collapsed) {
    for (const anchor of Array.from(root.querySelectorAll("a"))) {
      if (range.intersectsNode(anchor)) links.add(anchor);
    }
  }
  return Array.from(links);
}

/** The link a range is in or touches, for the link field to edit; null when there is none. */
export function linkInRange(range: Range, root: Element): HTMLAnchorElement | null {
  return linksInRange(range, root)[0] ?? null;
}

/** Link what is selected to an address the caller has already checked. False without a selection in the editor. */
export function setLink(editor: HTMLElement, url: string): boolean {
  const range = getRangeIn(editor);
  if (!range) return false;

  if (range.collapsed) {
    const existing = linkInRange(range, editor);
    if (existing) {
      existing.setAttribute("href", url);
      giveLinkAttributes(existing);
      return true;
    }
    const anchor = document.createElement("a");
    anchor.setAttribute("href", url);
    giveLinkAttributes(anchor);
    anchor.textContent = url;
    const fragment = document.createDocumentFragment();
    fragment.appendChild(anchor);
    return insertFragmentAtCaret(editor, fragment);
  }

  const created = typeof document.execCommand === "function" && document.execCommand("createLink", false, url);
  if (!created) {
    const anchor = document.createElement("a");
    anchor.setAttribute("href", url);
    anchor.append(range.extractContents());
    for (const inner of Array.from(anchor.querySelectorAll("a"))) unwrap(inner);
    range.insertNode(anchor);
    const selection = window.getSelection()!;
    const linked = document.createRange();
    linked.selectNodeContents(anchor);
    selection.removeAllRanges();
    selection.addRange(linked);
  }
  for (const anchor of Array.from(editor.querySelectorAll("a"))) {
    if (anchor.getAttribute("href") === url) giveLinkAttributes(anchor);
  }
  return true;
}

/** Take away every link the selection is in or touches, keeping their text and the selection. */
export function removeLink(editor: HTMLElement): boolean {
  const range = getRangeIn(editor);
  if (!range) return false;
  const links = linksInRange(range, editor);
  if (links.length === 0) return false;
  const offsets = getSelectionOffsets(editor);
  links.forEach(unwrap);
  editor.normalize();
  if (offsets) setSelectionOffsets(editor, offsets);
  return true;
}
