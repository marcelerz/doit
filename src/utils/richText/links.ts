/**
 * Opening a link in rich text.
 *
 * A link opens in a new tab, and only when its address is a web page, an
 * email address or a phone number; the page it opens gets no handle on this
 * one. A click anywhere inside a link counts -- on bold text in it as well
 * as on the link itself.
 */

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
