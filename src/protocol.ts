export interface ProblemAsset {
  name: string;
  bytes: Uint8Array;
  mime: string;
}

export interface RenderInput {
  source: string;
  filename: string;
  seed: number;
  action: "render" | "preview" | "submit";
  answers: [string, string][];
  instructor: boolean;
  showHints: boolean;
  files?: ProblemAsset[];
}

export interface AnswerResult {
  score: number;
  studentAnswer: string;
  feedback: string;
  previewText: string;
  correctAnswer?: string;
  correctChoice?: string;
}

export interface RenderResult {
  bodyHtml: string;
  headerHtml: string;
  postHeaderHtml: string;
  assets: ProblemAsset[];
  answers: Record<string, AnswerResult>;
  answerOrder?: string[];
  score?: number;
  warnings: string[];
  styles?: string[];
  scripts?: string[];
}

export interface EngineVersion {
  pgRelease: string;
  perl: string;
}

export interface RuntimeParts {
  runtimeUrl: string;
  binary: Blob;
  archive: Blob;
  program: string;
}

export type EngineRequest =
  { kind: "start"; parts: RuntimeParts } | { kind: "render"; input: RenderInput };

export type EngineReply =
  | { kind: "started"; version: EngineVersion }
  | { kind: "rendered"; result: RenderResult }
  | { kind: "error"; message: string; restart: boolean };
