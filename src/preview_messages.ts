import type { RenderResult } from "./protocol";
import type { JsmolAssets } from "./widgets/jsmol";
import type { RdkitAssets } from "./widgets/rdkit";

export type AnswerFields = [string, string][];
export type AnswerAction = "preview" | "submit";
export type PreviewAction = "render" | AnswerAction;

export interface CoreAssets {
  mathjax: string;
  styles: Record<string, string>;
  scripts: Record<string, string>;
}

export interface WidgetAssets {
  core: CoreAssets;
  rdkit?: RdkitAssets;
  jsmol?: JsmolAssets;
}

export interface PreviewPayload {
  kind: "display";
  result: RenderResult;
  widgets: WidgetAssets;
  approvedInlineScripts: string[];
  action: PreviewAction;
  submittedAnswers: AnswerFields;
}

export type FrameMessage =
  | { kind: "displayed" }
  | { kind: "error"; message: string }
  | { kind: "answer"; action: AnswerAction; fields: AnswerFields };
