// npm @openai/codex@VERSION-linux-x64 (the npm launcher's platform dependency).
export const VERSION = '0.177.4';
export const PLATFORM = 'x86_64-unknown-linux-musl';
export const ARCHIVE = `https://registry.npmjs.org/@openai/codex/-/codex-${VERSION}-linux-x64.tgz`;
export const INTEGRITY = 'sha512-DRvCCqRt4krDATyxcEYVHHniCshGkSlDOAyZXp0APe1y9F3ZFlDnNKZSnGVtQVUPhjR/h5t4GeT8jCp/kUnfFw==';
// The text CLI and its helpers. Do not retain the separate voice runtime.
export const SIZES = {
  'bin/codex': 300694200,
  'bin/codex-code-mode-host': 58927640,
  'codex-path/rg': 5220648,
  'codex-resources/bwrap': 492984,
};
export const PATHS = Object.keys(SIZES) as (keyof typeof SIZES)[];
export type Files = Record<keyof typeof SIZES, Uint8Array>;
