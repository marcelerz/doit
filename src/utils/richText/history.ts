/**
 * The editor's own undo history.
 *
 * The browser's undo stack only knows about the edits the browser made. The
 * editor makes many itself -- block conversions, Enter in lists, Tab, paste,
 * inline code -- by changing the DOM directly, and the browser's undo then
 * replayed its own steps against a document they no longer described: "intro",
 * Enter, "- item", Cmd+Z, Cmd+Z deleted "intro" and left an empty bullet.
 *
 * So the editor keeps whole states instead: the HTML and the selection after
 * each change. Undo puts back the state before; nothing has to be replayed.
 */

import type { SelectionOffsets } from "./selection";

export interface HistoryState {
  html: string;
  selection: SelectionOffsets | null;
}

/**
 * What kind of change a state came from. Typing runs together into one undo
 * step, as in any editor, and so does deleting; anything else is a step of
 * its own.
 */
export type ChangeKind = "typing" | "deleting" | "other";

const MERGE_WINDOW_MS = 1000;

export class EditorHistory {
  private past: HistoryState[] = [];
  private future: HistoryState[] = [];
  private current: HistoryState | null = null;
  private lastKind: ChangeKind | null = null;
  private lastTime = 0;

  constructor(
    private readonly limit = 100,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Start over from a state: a new value from outside, or a submitted comment. */
  reset(state: HistoryState): void {
    this.past = [];
    this.future = [];
    this.current = state;
    this.lastKind = null;
  }

  /**
   * Record the state after a change. A change of the same kind as the last,
   * within a second of it, extends that step instead of adding one -- unless
   * it is "other", which always stands alone.
   */
  record(state: HistoryState, kind: ChangeKind = "other"): void {
    if (this.current && state.html === this.current.html) {
      this.current = state;
      return;
    }
    const time = this.now();
    const extends_ =
      kind !== "other" && kind === this.lastKind && time - this.lastTime < MERGE_WINDOW_MS && this.past.length > 0;
    if (!extends_ && this.current) {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.current = state;
    this.future = [];
    this.lastKind = kind;
    this.lastTime = time;
  }

  /** The state before the current one, which becomes current; null if there is none. */
  undo(): HistoryState | null {
    const previous = this.past.pop();
    if (!previous || !this.current) return null;
    this.future.push(this.current);
    this.current = previous;
    this.lastKind = null;
    return previous;
  }

  /** The state an undo took away, which becomes current again; null if there is none. */
  redo(): HistoryState | null {
    const next = this.future.pop();
    if (!next || !this.current) return null;
    this.past.push(this.current);
    this.current = next;
    this.lastKind = null;
    return next;
  }

  /** The HTML the history believes the editor holds. */
  get currentHtml(): string | null {
    return this.current?.html ?? null;
  }
}

/** The kind of change an input event made. */
export function changeKindOf(inputType: string): ChangeKind {
  if (inputType.startsWith("insertText") || inputType === "insertCompositionText" || inputType === "insertReplacementText") {
    return "typing";
  }
  if (inputType.startsWith("delete") && inputType !== "deleteByDrag" && inputType !== "deleteByCut") return "deleting";
  return "other";
}
