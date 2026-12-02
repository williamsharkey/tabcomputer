// tabgame's runtime is plain JavaScript (games/runtime, run as is by Node tests and
// exported games); tabcomputer bundles it and uses it untyped.
declare module '*games/runtime/index.js' {
  const anything: any;
  export = anything;
}
declare module '*games/runtime/stage.js' {
  export const Stage: any;
}
declare module '*games/tools/report.js' {
  export function report(r: unknown): string;
}
declare module '*games/tools/texts.js' {
  export const CLAUDE_MD: string;
  export const ROLE_FILES: Record<string, string>;
  export function systemPrompt(role: string): string;
  export const UNUSED_TOOLS: string[];
  export const MODEL: string;
  export function goMessage(want: string, picks: string[]): string;
  export function promptFile(want: string, picks: string[]): string;
}
declare module '*games/tools/info.js' {
  export function gameInfo(game: any, read: (rel: string) => Promise<string | null>, files?: string[]): Promise<string>;
}

declare module '*games/tools/undo.js' {
  export const UNDO_LOG: string;
  export function pickUndo(log: string): string | null;
}
