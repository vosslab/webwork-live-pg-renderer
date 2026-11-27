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

export interface PgRenderError {
  message: string;
  errors: string[];
  warnings: string[];
}

export interface ExportedProblemAsset {
  name: string;
  mime: string;
  base64: string;
}

export interface RenderExport {
  schemaVersion: 1;
  status: "ok" | "pg_error";
  engine: EngineVersion;
  input: Omit<RenderInput, "source" | "files">;
  flags: { error_flag: 0 | 1 };
  debug: { pg_warn: string[] };
  errors: string[];
  renderedHTML: string | null;
  headerHtml?: string;
  postHeaderHtml?: string;
  assets?: ExportedProblemAsset[];
  answers?: Record<string, AnswerResult>;
  answerOrder?: string[];
  score?: number;
  styles?: string[];
  scripts?: string[];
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
  | { kind: "pg-error"; error: PgRenderError }
  | { kind: "error"; message: string; restart: boolean };
