/**
 * The formatting at the selection, for the toolbar to show as active.
 *
 * Read at the start of the selection. Bold, italic and underline come from
 * the browser's queryCommandState where it has one, which also knows about a
 * style switched on for the next typing; elsewhere, from the elements around
 * the caret. The rest always come from the elements around it.
 */

import { getRangeIn } from "./selection";
import { listKindOf, type ListKind } from "./blocks";

export interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  link: boolean;
  code: boolean;
  list: ListKind | null;
  heading: 1 | 2 | 3 | 4 | null;
  quote: boolean;
}

function queryState(command: string): boolean | null {
  if (typeof document.queryCommandState !== "function") return null;
  try {
    return document.queryCommandState(command);
  } catch {
    return null;
  }
}

/** The formatting at the selection; null when the selection is not in the editor. */
export function getFormatState(editor: HTMLElement): FormatState | null {
  const range = getRangeIn(editor);
  if (!range) return null;
  const start = range.startContainer;
  const element = start.nodeType === Node.ELEMENT_NODE ? (start as Element) : start.parentElement;
  const within = (selector: string): Element | null => {
    const found = element?.closest(selector) ?? null;
    return found && found !== editor && editor.contains(found) ? found : null;
  };
  const inline = (command: string, selector: string) => queryState(command) ?? within(selector) !== null;

  const item = within("li");
  const heading = within("h1, h2, h3, h4");
  return {
    bold: inline("bold", "b, strong"),
    italic: inline("italic", "i, em"),
    underline: inline("underline", "u"),
    link: within("a") !== null,
    code: within("code") !== null,
    list: item?.parentElement ? listKindOf(item.parentElement) : null,
    heading: heading ? (Number(heading.tagName[1]) as 1 | 2 | 3 | 4) : null,
    quote: within("blockquote") !== null,
  };
}
