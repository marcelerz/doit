import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { sanitizeHtml, sanitizeUrl } from "@/utils/sanitize";
import {
  isRangeValid,
  getSelectionOffsets,
  setSelectionOffsets,
  getRangeIn,
  placeCaretAtContentEnd,
  offsetAtPoint,
  isBlank,
  type SelectionOffsets,
} from "@/utils/richText/selection";
import { applyMarkdownTrigger, setBlockType, type BlockType } from "@/utils/richText/blocks";
import { tidyAfterNativeEdit } from "@/utils/richText/normalize";
import { cleanAfterDrop, cleanPastedHtml, insertPastedHtml, insertPastedText } from "@/utils/richText/paste";
import { linkAt, linkInRange, openLink, removeLink, setLink } from "@/utils/richText/links";
import { getFormatState, type FormatState } from "@/utils/richText/formatState";
import { EditorHistory, changeKindOf, type ChangeKind, type HistoryState } from "@/utils/richText/history";
import {
  codeEndingAtCaret,
  convertInlineCode,
  insertCodeAtCaret,
  insertTextAfter,
  isCaretAtCodeEnd,
  toggleInlineCode,
} from "@/utils/richText/inlineCode";
import {
  handleEnter,
  deleteSelection,
  insertLineBreak,
  handleBackspace,
  handleListIndent,
  toggleCheckbox,
  toggleCheckboxInHtml,
} from "@/utils/richText/keyHandlers";
import { LinkPattern } from "@/types/linkPattern";
import { processLinkPatternsInHtml } from "@/utils/linkPatternUtils";
import { LinkIcon } from "@/components/shared/Icons";

/** Shared empty default, so the display memo is not defeated by a fresh []. */
const NO_LINK_PATTERNS: LinkPattern[] = [];

const NO_FORMAT: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  link: false,
  code: false,
  list: null,
  heading: null,
  quote: false,
};

const sameFormat = (a: FormatState, b: FormatState) =>
  (Object.keys(a) as Array<keyof FormatState>).every((key) => a[key] === b[key]);

/** A toolbar button's classes; a pressed one is shaded, so it shows what applies at the caret. */
const toolButton = (extra: string, pressed = false) =>
  `p-1.5 ${extra} text-zinc-700 dark:text-zinc-200 rounded transition-colors ${
    pressed ? "bg-zinc-300 dark:bg-zinc-500" : "hover:bg-zinc-200 dark:hover:bg-zinc-600"
  }`;

interface RichTextEditorProps {
  value?: string;
  onChange: (html: string) => void;
  onBlur?: (html: string) => void; // Called when editor loses focus, useful for committing changes
  onSubmit?: (html: string) => void; // Called when Enter is pressed without modifiers (for comment submission)
  placeholder?: string;
  /** The field's accessible name; the placeholder when not given. */
  label?: string;
  minHeight?: string;
  maxHeight?: string;
  className?: string;
  alwaysEditable?: boolean; // When true, always stays in edit mode
  noBorderInViewMode?: boolean; // When true, hides border in view mode
  linkPatterns?: LinkPattern[]; // Link patterns to auto-detect in display mode
}

export default function RichTextEditor({
  value,
  onChange,
  onBlur,
  onSubmit,
  placeholder = "Start typing...",
  label,
  minHeight = "100px",
  maxHeight = "300px",
  className = "",
  alwaysEditable = false,
  noBorderInViewMode = false,
  linkPatterns = NO_LINK_PATTERNS,
}: RichTextEditorProps) {
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  /** Whether the link field opened on an existing link, which it can then remove. */
  const [editingLink, setEditingLink] = useState(false);
  /** The formatting at the caret, which the toolbar shows pressed. */
  const [format, setFormat] = useState<FormatState>(NO_FORMAT);
  const [isEditing, setIsEditing] = useState(alwaysEditable);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const displayRef = useRef<HTMLDivElement>(null);

  /**
   * This component's half of the contract with `value`.
   *
   * `domValueRef` is what the contenteditable is believed to hold -- either what
   * the user last typed and we emitted, or what we last wrote into it. Incoming
   * `value` is compared against that and never against innerHTML, which is the
   * browser's own serialisation and differs from the string the parent stores
   * for reasons that have nothing to do with anyone having edited anything.
   *
   * null means "this element is new and holds nothing", which is how a freshly
   * mounted editor gets filled.
   */
  const domValueRef = useRef<string | null>(null);
  /** HTML waiting on the debounce, so blur and unmount can still commit it. */
  const pendingHtmlRef = useRef<string | null>(null);
  /**
   * The HTML most recently handed to onChange, newest last, for spotting our
   * own values coming back. Not only the last one: the note view autosaves and
   * then copies the saved note back in, and a save that read its state just
   * before the newest change arrived sends back an older value of ours.
   */
  const recentEmittedRef = useRef<string[]>([]);
  const RECENT_EMITTED = 20;

  /**
   * The selection when the link field opened, as positions in the text: a
   * Range points at nodes, which the user may have changed since, so a saved
   * one had to expire.
   */
  const linkOffsetsRef = useRef<SelectionOffsets | null>(null);

  /**
   * Inline code state. `codeExitRef` is a code span whose end the caret is at
   * and which the next typed text goes after rather than into; `codeArmRef` is
   * where the Code button was pressed on a caret, so the next typed text there
   * starts a code span.
   */
  const codeExitRef = useRef<HTMLElement | null>(null);
  const codeArmRef = useRef<number | null>(null);
  /** Undo and redo; see history.ts for why the browser's own cannot do it. */
  const [history] = useState(() => new EditorHistory());
  const handleBeforeInputRef = useRef<(event: InputEvent) => void>(() => {});

  const onChangeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isToolbarInteractionRef = useRef(false);
  const DEBOUNCE_MS = 150;

  // onChange through a ref, so a debounce can never fire a stale callback
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const fire = useCallback((html: string) => {
    const recent = recentEmittedRef.current.filter((earlier) => earlier !== html);
    recent.push(html);
    recentEmittedRef.current = recent.slice(-RECENT_EMITTED);
    onChangeRef.current(html);
  }, []);

  /** A newly mounted contenteditable holds nothing, whatever `value` says. */
  const attachEditor = useCallback((node: HTMLDivElement | null) => {
    editorRef.current = node;
    if (!node) return;
    domValueRef.current = null;
    const onBeforeInput = (event: Event) => handleBeforeInputRef.current(event as InputEvent);
    node.addEventListener("beforeinput", onBeforeInput);
    return () => node.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  /**
   * The one place an edit leaves this component.
   *
   * There were twenty copies of "read innerHTML, call onChange", one per key
   * handler and toolbar button. Typing debounced; every other path fired
   * immediately without cancelling the pending debounce, so typing and then
   * clicking a toolbar button inside 150ms let the older text win. Now every
   * path goes through here, and each one supersedes the last.
   */
  const emitChange = useCallback((immediate = false, kind: ChangeKind = "other") => {
    const editor = editorRef.current;
    if (!editor) return;

    // An editor emptied down to the <br> the browser leaves is empty, so the
    // placeholder can come back.
    const html = isBlank(editor) ? "" : editor.innerHTML || "";
    domValueRef.current = html;
    history.record({ html: editor.innerHTML, selection: getSelectionOffsets(editor) }, kind);
    if (onChangeTimeoutRef.current) clearTimeout(onChangeTimeoutRef.current);

    if (immediate) {
      onChangeTimeoutRef.current = null;
      pendingHtmlRef.current = null;
      fire(html);
      return;
    }

    pendingHtmlRef.current = html;
    onChangeTimeoutRef.current = setTimeout(() => {
      onChangeTimeoutRef.current = null;
      pendingHtmlRef.current = null;
      fire(html);
    }, DEBOUNCE_MS);
  }, [fire, history]);

  /**
   * Put an incoming `value` into the DOM, keeping the caret where it was.
   *
   * The old version refused to do this whenever the editor had focus, and its
   * only trigger was [value, isEditing] -- so a change arriving mid-typing was
   * not deferred, it was dropped for good. That is why a comment box would not
   * empty after Enter: the caret was still in it, so the clear never landed and
   * never came back.
   *
   * Writing while focused is safe now because the caret is saved as a character
   * offset, which survives the nodes it pointed at being replaced.
   */
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    const next = value ?? "";
    if (next === domValueRef.current) return;

    // `value` lags behind the DOM -- a debounce here, an autosave in the note
    // view -- so the parent can echo back text the user has already moved
    // past. Writing that would undo the edit. A value this editor sent itself
    // is never news while the user is in the box; once focus is gone, whatever
    // the parent says is the truth.
    const focused = document.activeElement === editor;
    if (focused && recentEmittedRef.current.includes(next)) return;

    const caret = focused ? getSelectionOffsets(editor) : null;

    editor.innerHTML = sanitizeHtml(next);
    domValueRef.current = next;
    // The content is someone else's now; our earlier values are history.
    recentEmittedRef.current = [];

    if (caret !== null) setSelectionOffsets(editor, caret);
    history.reset({ html: editor.innerHTML, selection: caret });
  }, [value, isEditing, history]);

  /**
   * Where the caret goes when a click-to-edit field opens: where it was
   * clicked, or the end. Placed by an effect after the one above, so the
   * content is in the editor by then.
   */
  const pendingCaretRef = useRef<number | "end" | null>(null);
  useEffect(() => {
    const caret = pendingCaretRef.current;
    const editor = editorRef.current;
    if (!isEditing || caret === null || !editor) return;
    pendingCaretRef.current = null;
    editor.focus();
    if (caret === "end") placeCaretAtContentEnd(editor);
    else setSelectionOffsets(editor, { start: caret, end: caret, backward: false });
  }, [isEditing]);

  const startEditing = (caret: number | "end") => {
    if (alwaysEditable) return;
    pendingCaretRef.current = caret;
    setIsEditing(true);
  };

  /**
   * The last selection the user made inside this editor.
   *
   * The toolbar keeps focus where it was, so when a button is clicked the
   * page's selection can be anywhere: in the other editor on the same page, or
   * on the app's own heading. Every button used to act on it regardless. Now a
   * button puts this editor's own selection back first -- or, if it never had
   * one, the caret at the end -- and acts on that.
   */
  const lastRangeRef = useRef<Range | null>(null);
  useEffect(() => {
    if (!isEditing) return;
    const remember = () => {
      const editor = editorRef.current;
      const range = editor ? getRangeIn(editor) : null;
      if (range) lastRangeRef.current = range.cloneRange();
      // Only while the selection is here: in the link field, the toolbar
      // keeps showing the formatting it was opened on.
      const current = editor ? getFormatState(editor) : null;
      if (current) setFormat((previous) => (sameFormat(previous, current) ? previous : current));
      // The inline code states hold only while the caret stays put.
      if (editor && codeExitRef.current && !isCaretAtCodeEnd(editor, codeExitRef.current)) codeExitRef.current = null;
      if (editor && codeArmRef.current !== null) {
        const offsets = getSelectionOffsets(editor);
        if (!offsets || offsets.start !== offsets.end || offsets.start !== codeArmRef.current) codeArmRef.current = null;
      }
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, [isEditing]);

  /** Focus this editor with its own selection in place, for a toolbar action. */
  const prepareToolbarAction = (): HTMLDivElement | null => {
    const editor = editorRef.current;
    if (!editor) return null;
    // Read before focusing: focusing can move the selection to the start.
    const saved = lastRangeRef.current;
    const target =
      getRangeIn(editor)?.cloneRange() ??
      (saved && isRangeValid(saved) && editor.contains(saved.commonAncestorContainer) ? saved : null);
    if (document.activeElement !== editor) editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (target && selection) {
      selection.removeAllRanges();
      selection.addRange(target);
    } else {
      placeCaretAtContentEnd(editor);
    }
    return editor;
  };

  // Cleanup on unmount -- committing what is pending rather than dropping it.
  // Closing a note with Escape used to throw away everything typed in the last
  // 150ms, because this cleared the timer without running it.
  useEffect(() => {
    return () => {
      if (onChangeTimeoutRef.current) {
        clearTimeout(onChangeTimeoutRef.current);
        onChangeTimeoutRef.current = null;
      }
      const pending = pendingHtmlRef.current;
      pendingHtmlRef.current = null;
      if (pending !== null) fire(pending);
    };
  }, [fire]);

  /**
   * Bold, italic and underline -- the one place execCommand is still the right
   * tool. It is the only browser primitive that splits and merges inline ranges
   * correctly, and the only one that takes part in the native undo stack; hand
   * rolling it would mean range surgery that breaks Cmd+Z rather than fixing it.
   *
   * styleWithCSS is pinned off so the output is <b>/<i>/<u> in every browser
   * rather than <span style> or <font> depending on the day. The sanitiser's
   * allow-list has those tags; it does not have <font> at all.
   */
  const execFormat = (command: string) => {
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {
      // Not supported everywhere, and not worth failing the format over.
    }
    document.execCommand(command);
  };

  // DOMPurify plus a full text-node walk, previously re-run on every parent
  // render whether or not anything had changed.
  const sanitizedValue = useMemo(() => sanitizeHtml(value || ""), [value]);
  const displayHtml = useMemo(
    () => processLinkPatternsInHtml(sanitizedValue, linkPatterns),
    [sanitizedValue, linkPatterns],
  );

  const openLinkField = () => {
    const editor = prepareToolbarAction();
    const range = editor ? getRangeIn(editor) : null;
    const offsets = editor ? getSelectionOffsets(editor) : null;
    if (!editor || !range || !offsets) return;
    const link = linkInRange(range, editor);
    linkOffsetsRef.current = offsets;
    setLinkUrl(link?.getAttribute("href") ?? "");
    setEditingLink(link !== null);
    setLinkError(null);
    setShowLinkInput(true);
  };

  const closeLinkField = () => {
    setShowLinkInput(false);
    setLinkUrl("");
    setLinkError(null);
    setEditingLink(false);
    linkOffsetsRef.current = null;
  };

  /** Back into the editor, with the selection it had when the link field opened. */
  const returnFromLinkField = (): HTMLElement | null => {
    const editor = editorRef.current;
    const offsets = linkOffsetsRef.current;
    if (!editor) return null;
    editor.focus();
    if (offsets) setSelectionOffsets(editor, offsets);
    return editor;
  };

  const applyLink = () => {
    if (linkUrl.trim() === "") return;
    const url = sanitizeUrl(linkUrl);
    if (!url) {
      setLinkError("That link type isn't allowed");
      return;
    }
    const editor = returnFromLinkField();
    if (editor && setLink(editor, url)) emitChange();
    closeLinkField();
  };

  const removeLinkHere = () => {
    const editor = returnFromLinkField();
    if (editor && removeLink(editor)) emitChange();
    closeLinkField();
  };

  const cancelLinkField = () => {
    returnFromLinkField();
    closeLinkField();
  };

  // Toolbar button handler - applies formatting and refocuses editor
  const applyFormatting = (command: string) => {
    if (!prepareToolbarAction()) return;
    execFormat(command);
    emitChange();
  };

  /**
   * The block buttons: every line the caret or selection touches becomes the
   * block, or goes back to a paragraph if it already was one.
   */
  const insertBlockElement = (type: BlockType) => {
    const editor = prepareToolbarAction();
    if (editor && setBlockType(editor, type)) emitChange();
  };

  // Handle list indentation from toolbar
  const handleToolbarIndent = (indent: boolean) => {
    if (!prepareToolbarAction() || !editorRef.current) return;
    if (handleListIndent(editorRef.current, indent)) {
      emitChange();
    }
  };

  /** The Code button: wrap the selection, unwrap a span, or arm the next typing as code. */
  const insertInlineCode = () => {
    const editor = prepareToolbarAction();
    if (!editor) return;
    const result = toggleInlineCode(editor);
    if (result.kind === "armed") {
      codeArmRef.current = getSelectionOffsets(editor)?.start ?? null;
      return;
    }
    if (result.kind === "wrapped") codeExitRef.current = result.code;
    if (result.kind !== "none") emitChange();
  };

  /** Put a state from the history back, selection included. */
  const restoreState = (state: HistoryState | null) => {
    const editor = editorRef.current;
    if (!editor || !state) return;
    codeExitRef.current = null;
    codeArmRef.current = null;
    editor.innerHTML = state.html;
    if (state.selection) setSelectionOffsets(editor, state.selection);
    else placeCaretAtContentEnd(editor);
    emitChange();
  };

  const undo = () => {
    const editor = editorRef.current;
    if (!editor) return;
    // A change that never reached emitChange is still a step to undo.
    if (history.currentHtml !== editor.innerHTML) {
      history.record({ html: editor.innerHTML, selection: getSelectionOffsets(editor) });
    }
    restoreState(history.undo());
  };

  const redo = () => restoreState(history.redo());

  /**
   * Typed text at a remembered code position: after the span, or as a new span.
   * A native listener, because React's onBeforeInput has no inputType.
   */
  const handleBeforeInput = (event: InputEvent) => {
    const editor = editorRef.current;
    if (!editor) return;
    // Undo and redo from the Edit menu or the context menu.
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      event.preventDefault();
      if (event.inputType === "historyUndo") undo();
      else redo();
      return;
    }
    if (event.inputType !== "insertText" || !event.data) return;

    const armedAt = codeArmRef.current;
    codeArmRef.current = null;
    if (armedAt !== null) {
      const offsets = getSelectionOffsets(editor);
      if (offsets && offsets.start === armedAt && offsets.end === armedAt) {
        event.preventDefault();
        insertCodeAtCaret(editor, event.data);
        emitChange();
        return;
      }
    }

    const exit = codeExitRef.current;
    if (exit && isCaretAtCodeEnd(editor, exit)) {
      event.preventDefault();
      codeExitRef.current = null;
      insertTextAfter(exit, event.data);
      emitChange();
    }
  };
  useEffect(() => {
    handleBeforeInputRef.current = handleBeforeInput;
  });

  return (
    <div
      className="relative"
      onBlur={(e) => {
        // Editing ends when focus leaves the field -- the editor, its toolbar
        // and its link field together. The editor's own blur decided this,
        // so leaving from the link field left the field editing for good.
        if (alwaysEditable || !isEditing || e.target === displayRef.current) return;
        const next = e.relatedTarget as Node | null;
        if (next && e.currentTarget.contains(next)) return;
        if (isToolbarInteractionRef.current) return;
        setIsEditing(false);
        closeLinkField();
      }}
    >
      {/* Display Mode - Shows rendered HTML with clickable links and checkboxes */}
      {!isEditing && (
        <div
          ref={displayRef}
          onClick={(e) => {
            // If clicking a checkbox, toggle it and persist the change
            if (e.target instanceof HTMLInputElement && e.target.type === "checkbox") {
              e.preventDefault();
              e.stopPropagation();

              // Toggle in the source rather than in displayRef, whose HTML has
              // link-pattern anchors in it that were never part of the note.
              const boxes = displayRef.current?.querySelectorAll('input[type="checkbox"]');
              const index = boxes ? [...boxes].indexOf(e.target) : -1;
              const next = index < 0 ? null : toggleCheckboxInHtml(sanitizedValue, index);
              if (next !== null) {
                onChange(next);
                onBlur?.(next);
              }
              return;
            }

            // A click on a link opens it, and never starts editing.
            const link = displayRef.current ? linkAt(e.target, displayRef.current) : null;
            if (link) {
              e.preventDefault();
              openLink(link);
              return;
            }

            // Otherwise edit, with the caret where the click landed.
            const offset = displayRef.current ? offsetAtPoint(displayRef.current, e.clientX, e.clientY) : null;
            startEditing(offset ?? "end");
          }}
          onKeyDown={(e) => {
            // Opened from the keyboard, as a field one tabs to should be. A
            // key on a link inside is the link's.
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " " || e.key === "F2") {
              e.preventDefault();
              startEditing("end");
            }
          }}
          tabIndex={0}
          role="textbox"
          aria-multiline="true"
          aria-label={label ?? placeholder}
          aria-placeholder={placeholder}
          dangerouslySetInnerHTML={{ __html: displayHtml }}
          style={{ minHeight, maxHeight }}
          className={`rich-text-content overflow-y-auto text-sm px-3 py-2 rounded whitespace-pre-wrap ${
            noBorderInViewMode ? "border-0" : "border border-zinc-300 dark:border-zinc-600"
          } bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 ${
            noBorderInViewMode ? "cursor-pointer" : "cursor-text"
          } empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 dark:empty:before:text-zinc-500 [&_a]:text-blue-600 dark:[&_a]:text-blue-400 [&_a]:underline [&_a]:cursor-pointer ${className}`}
          data-placeholder={placeholder}
        />
      )}

      {/* Edit Mode - Toolbar and ContentEditable */}
      {isEditing && (
        <div className="border border-zinc-300 dark:border-zinc-600 rounded overflow-hidden">
          {/* Formatting Toolbar */}
          <div
            className="rich-text-toolbar flex flex-wrap items-center gap-0.5 px-1.5 py-1 bg-zinc-100 dark:bg-zinc-700 border-b border-zinc-300 dark:border-zinc-600"
            role="group"
            aria-label="Formatting"
            onMouseDown={(e) => {
              // Buttons keep focus in the editor; the link field has to take it.
              if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
              isToolbarInteractionRef.current = true;
              requestAnimationFrame(() => {
                isToolbarInteractionRef.current = false;
              });
            }}
          >
            {/* Text formatting */}
            <button
              onClick={() => applyFormatting("bold")}
              className={toolButton("text-xs font-bold", format.bold)}
              title="Bold (⌘B)"
              aria-label="Bold"
              aria-pressed={format.bold}
            >
              B
            </button>
            <button
              onClick={() => applyFormatting("italic")}
              className={toolButton("text-xs italic", format.italic)}
              title="Italic (⌘I)"
              aria-label="Italic"
              aria-pressed={format.italic}
            >
              I
            </button>
            <button
              onClick={() => applyFormatting("underline")}
              className={toolButton("text-xs underline", format.underline)}
              title="Underline (⌘U)"
              aria-label="Underline"
              aria-pressed={format.underline}
            >
              U
            </button>
            <button
              onClick={openLinkField}
              className={toolButton("", format.link)}
              title="Link (⌘K)"
              aria-label="Link"
              aria-pressed={format.link}
            >
              <LinkIcon className="w-3.5 h-3.5" />
            </button>

            {/* Separator */}
            <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-500 mx-1" />

            {/* Lists */}
            <button
              onClick={() => insertBlockElement("bullet")}
              className={toolButton("", format.list === "bullet")}
              title="Bullet List (type - )"
              aria-label="Bullet list"
              aria-pressed={format.list === "bullet"}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16">
                <circle cx="2" cy="3" r="1.5" />
                <rect x="5" y="2" width="10" height="2" rx="0.5" />
                <circle cx="2" cy="8" r="1.5" />
                <rect x="5" y="7" width="10" height="2" rx="0.5" />
                <circle cx="2" cy="13" r="1.5" />
                <rect x="5" y="12" width="10" height="2" rx="0.5" />
              </svg>
            </button>
            <button
              onClick={() => insertBlockElement("ordered")}
              className={toolButton("text-xs", format.list === "ordered")}
              title="Numbered List (type 1. )"
              aria-label="Numbered list"
              aria-pressed={format.list === "ordered"}
            >
              1.
            </button>
            <button
              onClick={() => insertBlockElement("checklist")}
              className={toolButton("text-xs", format.list === "checklist")}
              title="Checkbox (type [] )"
              aria-label="Checklist"
              aria-pressed={format.list === "checklist"}
            >
              ☑
            </button>

            {/* Separator */}
            <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-500 mx-1" />

            {/* Indent/Outdent */}
            <button
              onClick={() => handleToolbarIndent(false)}
              className={toolButton("text-xs")}
              title="Outdent (Shift+Tab)"
              aria-label="Outdent"
            >
              ⇤
            </button>
            <button
              onClick={() => handleToolbarIndent(true)}
              className={toolButton("text-xs")}
              title="Indent (Tab)"
              aria-label="Indent"
            >
              ⇥
            </button>

            {/* Separator */}
            <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-500 mx-1" />

            {/* Block elements */}
            <button
              onClick={() => insertBlockElement("quote")}
              className={toolButton("text-xs", format.quote)}
              title="Blockquote (type > )"
              aria-label="Quote"
              aria-pressed={format.quote}
            >
              ❝
            </button>
            <button
              onClick={insertInlineCode}
              className={toolButton("text-xs font-mono", format.code)}
              title="Inline Code (type `text`)"
              aria-label="Inline code"
              aria-pressed={format.code}
            >
              &lt;/&gt;
            </button>

            {/* Separator */}
            <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-500 mx-1" />

            {/* Headers */}
            <button
              onClick={() => insertBlockElement("h1")}
              className={toolButton("text-xs font-bold", format.heading === 1)}
              title="Heading 1 (type # )"
              aria-label="Heading 1"
              aria-pressed={format.heading === 1}
            >
              H1
            </button>
            <button
              onClick={() => insertBlockElement("h2")}
              className={toolButton("text-xs font-bold", format.heading === 2)}
              title="Heading 2 (type ## )"
              aria-label="Heading 2"
              aria-pressed={format.heading === 2}
            >
              H2
            </button>
            <button
              onClick={() => insertBlockElement("h3")}
              className={toolButton("text-xs font-semibold", format.heading === 3)}
              title="Heading 3 (type ### )"
              aria-label="Heading 3"
              aria-pressed={format.heading === 3}
            >
              H3
            </button>

            {/* Link Input - shown inline when active */}
            {showLinkInput && (
              <>
                <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-500 mx-1" />
                <input
                  type="text"
                  inputMode="url"
                  aria-label="Link URL"
                  aria-invalid={linkError ? true : undefined}
                  value={linkUrl}
                  onChange={(e) => {
                    setLinkUrl(e.target.value);
                    setLinkError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyLink();
                    } else if (e.key === "Escape") {
                      // This field's Escape; the note or task around it stays open.
                      e.preventDefault();
                      e.nativeEvent.stopImmediatePropagation();
                      cancelLinkField();
                    }
                  }}
                  placeholder="https://..."
                  autoFocus
                  className="text-xs px-2 py-1 rounded bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-blue-500 w-36"
                />
                <button
                  onClick={applyLink}
                  className="p-1.5 text-xs text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors"
                  title="Apply Link"
                  aria-label="Apply link"
                >
                  ✓
                </button>
                {editingLink && (
                  <button
                    onClick={removeLinkHere}
                    className="px-1.5 py-1 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-600 rounded transition-colors"
                  >
                    Remove link
                  </button>
                )}
                <button
                  onClick={cancelLinkField}
                  className="p-1.5 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 rounded transition-colors"
                  title="Cancel"
                  aria-label="Cancel link"
                >
                  ✕
                </button>
                {linkError && (
                  <span role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {linkError}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Editor */}
          <div
            ref={attachEditor}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={label ?? placeholder}
            aria-placeholder={placeholder}
            data-testid="rich-text-editor"
            onMouseDown={(e) => {
              // Handle checkbox clicks in edit mode - must use onMouseDown to capture before contenteditable
              if (e.target instanceof HTMLInputElement && e.target.type === "checkbox") {
                e.preventDefault();
                e.stopPropagation();
                // Capture reference to checkbox element
                const checkbox = e.target as HTMLInputElement;
                // Use requestAnimationFrame and validate element is still connected
                requestAnimationFrame(() => {
                  if (checkbox.isConnected) {
                    // Through emitChange, so the DOM and `value` stay agreed --
                    // otherwise the next render writes the editor back out.
                    toggleCheckbox(checkbox, () => emitChange(true), onBlur, editorRef.current);
                  }
                });
                return;
              }
            }}
            onClick={(e) => {
              // Prevent native checkbox toggle on click (we handle it in onMouseDown)
              if (e.target instanceof HTMLInputElement && e.target.type === "checkbox") {
                e.preventDefault();
                e.stopPropagation();
                return;
              }
              // While editing, a click on a link puts the caret in it, so its
              // text can be edited; Cmd- or Ctrl-click opens it.
              const link = editorRef.current ? linkAt(e.target, editorRef.current) : null;
              if (link) {
                e.preventDefault();
                e.stopPropagation();
                if (e.metaKey || e.ctrlKey) openLink(link);
                return;
              }
            }}
            onPaste={(e) => {
              const editor = editorRef.current;
              if (!editor) return;

              // Sanitise on the way IN. There was no paste handler at all
              // before, so the browser dropped whatever was on the clipboard
              // straight into the document and it was stored verbatim -- <font>,
              // <img>, <table> and all. None of those are in the allow-list, so
              // the formatting the user could see disappeared the next time the
              // content was rendered.
              e.preventDefault();
              const html = e.clipboardData.getData("text/html");
              const text = e.clipboardData.getData("text/plain");

              const inserted = html ? insertPastedHtml(editor, cleanPastedHtml(html)) : insertPastedText(editor, text);
              if (inserted) emitChange();
            }}
            onInput={(e) => {
              // After the browser's own delete: unwrap the styled spans it adds
              // when blocks join, and repair a checklist item it broke.
              const native = e.nativeEvent as InputEvent;
              const inputType = native.inputType ?? "";
              if (inputType.startsWith("delete") && editorRef.current) tidyAfterNativeEdit(editorRef.current);
              // A drop is left to the browser, so a move inside the editor
              // stays a move; what it dropped in is cleaned as a paste is.
              if (inputType === "insertFromDrop" && editorRef.current) cleanAfterDrop(editorRef.current);
              // The backtick shortcut, once the closing backtick is in.
              if (inputType === "insertText" && native.data === "`" && editorRef.current) {
                const code = convertInlineCode(editorRef.current);
                if (code) codeExitRef.current = code;
              }
              emitChange(false, changeKindOf(inputType));
            }}
            onBlur={() => {
              // Commit now rather than on the debounce: a modal can close
              // before 150ms is up, and the content has to be saved first.
              // Whether editing ends is the field's call; see its onBlur.
              const editor = editorRef.current;
              if (editor && isBlank(editor)) editor.replaceChildren();
              emitChange(true);
              if (onBlur && editor) onBlur(editor.innerHTML);
            }}
          onKeyDown={(e) => {
            // While an input method is composing, Enter and Space confirm its
            // text; acting on them here would post a comment or start a list
            // halfway through a word.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;

            // Undo and redo. Ctrl+Y is redo except on a Mac, where it is yank.
            const letter = e.key.toLowerCase();
            if ((e.metaKey || e.ctrlKey) && !e.altKey && letter === "z") {
              e.preventDefault();
              if (e.shiftKey) redo();
              else undo();
              return;
            }
            if (e.ctrlKey && !e.metaKey && !e.altKey && letter === "y" && !/Mac|iPhone|iPad|iPod/.test(navigator.platform)) {
              e.preventDefault();
              redo();
              return;
            }

            // Handle formatting shortcuts
            if (e.key === "b" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              execFormat("bold");
              emitChange();
              return;
            }
            if (e.key === "i" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              execFormat("italic");
              emitChange();
              return;
            }
            if (e.key === "u" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              execFormat("underline");
              emitChange();
              return;
            }
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              openLinkField();
              return;
            }

            // Escape leaves the editor, and blurring is what commits the
            // text. An alwaysEditable editor stays in edit mode -- see onBlur --
            // but it still has to commit, or Escape silently discards typing.
            if (e.key === "Escape") {
              e.currentTarget.blur();
              return;
            }

            // Handle Tab for list indentation
            if (e.key === "Tab" && editorRef.current) {
              const handled = handleListIndent(editorRef.current, !e.shiftKey);
              if (handled) {
                e.preventDefault();
                emitChange();
                return;
              }
            }

            // Handle Backspace at start of structured elements
            if (e.key === "Backspace" && editorRef.current) {
              if (handleBackspace(editorRef.current)) {
                e.preventDefault();
                emitChange();
                return;
              }
            }

            // Handle Enter key
            if (e.key === "Enter") {
              // If onSubmit is provided and no modifiers, submit content
              if (onSubmit && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                if (editorRef.current) {
                  const html = editorRef.current.innerHTML || "";
                  // Empty the box before handing the text over. Anything still
                  // queued would otherwise fire afterwards and type the
                  // submitted comment straight back in.
                  if (onChangeTimeoutRef.current) {
                    clearTimeout(onChangeTimeoutRef.current);
                    onChangeTimeoutRef.current = null;
                  }
                  pendingHtmlRef.current = null;
                  editorRef.current.innerHTML = "";
                  domValueRef.current = "";
                  // Or Cmd+Z would type the posted comment back in.
                  history.reset({ html: "", selection: null });
                  onSubmit(html);
                }
                return;
              }

              // Shift+Enter in a note is a line break in the current block.
              if (!onSubmit && e.shiftKey && editorRef.current) {
                e.preventDefault();
                if (insertLineBreak(editorRef.current)) emitChange();
                return;
              }

              // In a box that posts on Enter, Shift+Enter is what Enter is in
              // a note -- the only way to add a list item there.
              const structured = onSubmit ? e.shiftKey && !e.ctrlKey && !e.metaKey : true;
              if (editorRef.current && structured) {
                deleteSelection(editorRef.current);
                if (handleEnter(editorRef.current)) {
                  e.preventDefault();
                  emitChange();
                  return;
                }
              }
            }

            // A markdown shortcut at the start of a line: "- ", "1. ", "## "...
            if (e.key === " " && editorRef.current && applyMarkdownTrigger(editorRef.current)) {
              e.preventDefault();
              emitChange();
              return;
            }

            // → at the end of a code span steps out of it, the first time,
            // without moving: the next typed text goes after the span.
            if (e.key === "ArrowRight" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && editorRef.current) {
              const code = codeEndingAtCaret(editorRef.current);
              if (code && codeExitRef.current !== code) {
                e.preventDefault();
                codeExitRef.current = code;
                return;
              }
            }
          }}
          style={{ minHeight, maxHeight }}
          className={`overflow-y-auto text-sm px-3 py-2 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 dark:empty:before:text-zinc-500 [&_a]:text-blue-600 dark:[&_a]:text-blue-400 [&_a]:underline ${className}`}
          data-placeholder={placeholder}
        />
        </div>
      )}

    </div>
  );
}
