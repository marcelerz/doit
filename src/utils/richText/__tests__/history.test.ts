import { EditorHistory, changeKindOf, type HistoryState } from "../history";

const state = (html: string, caret = 0): HistoryState => ({ html, selection: { start: caret, end: caret, backward: false } });

function historyAt(time: { now: number }) {
  return new EditorHistory(100, () => time.now);
}

describe("EditorHistory", () => {
  it("undoes to the state before each change, and redoes it again", () => {
    const time = { now: 0 };
    const history = historyAt(time);
    history.reset(state(""));
    history.record(state("<div>intro</div>", 5));
    time.now += 5000;
    history.record(state("<ul><li>intro</li></ul>", 5));

    expect(history.undo()).toEqual(state("<div>intro</div>", 5));
    expect(history.undo()).toEqual(state(""));
    expect(history.undo()).toBeNull();
    expect(history.redo()).toEqual(state("<div>intro</div>", 5));
    expect(history.redo()).toEqual(state("<ul><li>intro</li></ul>", 5));
    expect(history.redo()).toBeNull();
  });

  it("runs typing within a second together into one step", () => {
    const time = { now: 0 };
    const history = historyAt(time);
    history.reset(state(""));
    history.record(state("a"), "typing");
    time.now += 300;
    history.record(state("ab"), "typing");
    time.now += 300;
    history.record(state("abc"), "typing");

    expect(history.undo()).toEqual(state(""));
  });

  it("starts a new step after a pause, or when typing turns into deleting", () => {
    const time = { now: 0 };
    const history = historyAt(time);
    history.reset(state(""));
    history.record(state("ab"), "typing");
    time.now += 1500;
    history.record(state("abc"), "typing");
    time.now += 100;
    history.record(state("ab"), "deleting");

    expect(history.undo()).toEqual(state("abc"));
    expect(history.undo()).toEqual(state("ab"));
    expect(history.undo()).toEqual(state(""));
  });

  it("never merges changes of the other kind, however quick", () => {
    const time = { now: 0 };
    const history = historyAt(time);
    history.reset(state(""));
    history.record(state("<ul><li>a</li></ul>"), "other");
    history.record(state("<ol><li>a</li></ol>"), "other");

    expect(history.undo()).toEqual(state("<ul><li>a</li></ul>"));
  });

  it("drops what could be redone once something new is recorded", () => {
    const history = historyAt({ now: 0 });
    history.reset(state(""));
    history.record(state("a"));
    history.undo();
    history.record(state("b"));

    expect(history.redo()).toBeNull();
  });

  it("only moves the selection when the html did not change", () => {
    const history = historyAt({ now: 0 });
    history.reset(state(""));
    history.record(state("a", 1));
    history.record(state("a", 0));

    expect(history.currentHtml).toBe("a");
    expect(history.undo()).toEqual(state(""));
  });

  it("forgets everything on reset, so a submitted comment does not come back", () => {
    const history = historyAt({ now: 0 });
    history.reset(state(""));
    history.record(state("comment"));
    history.reset(state(""));

    expect(history.undo()).toBeNull();
  });

  it("keeps at most the limit of steps", () => {
    const history = new EditorHistory(2, () => 0);
    history.reset(state("0"));
    history.record(state("1"));
    history.record(state("2"));
    history.record(state("3"));

    expect(history.undo()).toEqual(state("2"));
    expect(history.undo()).toEqual(state("1"));
    expect(history.undo()).toBeNull();
  });
});

describe("changeKindOf", () => {
  it.each([
    ["insertText", "typing"],
    ["insertCompositionText", "typing"],
    ["insertReplacementText", "typing"],
    ["deleteContentBackward", "deleting"],
    ["deleteWordBackward", "deleting"],
    ["deleteByCut", "other"],
    ["insertParagraph", "other"],
    ["insertFromPaste", "other"],
  ])("%s is %s", (inputType, kind) => {
    expect(changeKindOf(inputType)).toBe(kind);
  });
});
