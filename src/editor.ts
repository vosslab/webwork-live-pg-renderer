import { EditorState } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { pg } from "@openwebwork/codemirror-lang-pg";
import { basicSetup } from "codemirror";

type ProblemEditor = {
  readonly source: string;
  open(source: string): void;
};

export function createEditor(parent: HTMLElement, source: string): ProblemEditor {
  let original = source;
  const extensions = [
    basicSetup,
    pg(),
    oneDark,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": "Problem source", spellcheck: "false" }),
  ];
  const view = new EditorView({ state: EditorState.create({ doc: source, extensions }), parent });
  let openDocument = view.state.doc;

  return {
    get source(): string {
      // CodeMirror normalizes line breaks. Retain the selected bytes for unedited renders and saves.
      if (view.state.doc.eq(openDocument)) return original;
      const updated = view.state.doc.toString();
      if (original.includes("\r\n") && !/[\r\n]/.test(original.replace(/\r\n/g, ""))) {
        return updated.replace(/\n/g, "\r\n");
      }
      return updated;
    },
    open(nextSource: string): void {
      view.setState(EditorState.create({ doc: nextSource, extensions }));
      original = nextSource;
      openDocument = view.state.doc;
    },
  };
}
