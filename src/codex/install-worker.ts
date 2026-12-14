import { stageBlocks, type Stage } from '../fs-stage';
import { extractTarGzFiles } from '../utils/tar-utils';
import { ARCHIVE, INTEGRITY, PATHS, PLATFORM, SIZES, type Files } from './release';

// Fetch, integrity checking and decompression all run off the UI thread.
// The filesystem keeps the unpacked release, so avoid a second HTTP cache copy.
self.onmessage = async ({ data }: MessageEvent<Record<keyof Files, Stage>>) => {
  try {
    const response = await fetch(ARCHIVE, { integrity: INTEGRITY, credentials: 'omit', cache: 'no-store' });
    if (!response.ok || !response.body) throw new Error(`npm returned HTTP ${response.status}`);
    self.postMessage({ status: 'Unpacking Codex…' });
    const prefix = 'vendor/' + PLATFORM + '/';
    const entries = await extractTarGzFiles(response.body, name => PATHS.some(path => name === prefix + path));
    const files = {} as Files;
    for (const path of PATHS) {
      const bytes = entries.find(e => e.name === prefix + path)?.data;
      if (!bytes || bytes.length !== SIZES[path] || bytes[0] !== 127 || bytes[1] !== 69 || bytes[2] !== 76 || bytes[3] !== 70) {
        throw new Error(`Invalid Codex release file ${path}`);
      }
      files[path] = bytes;
    }
    self.postMessage({ status: 'Saving Codex for later launches…' });
    for (const path of PATHS) await stageBlocks(data[path], files[path]);
    self.postMessage({ files }, { transfer: PATHS.map(path => files[path].buffer as ArrayBuffer) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
