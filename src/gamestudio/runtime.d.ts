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
