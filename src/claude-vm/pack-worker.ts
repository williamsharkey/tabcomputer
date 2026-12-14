import { preparePack, type PackJob } from './prepare-pack';

self.onmessage = async (event: MessageEvent<PackJob>) => {
  try {
    const files = await preparePack(event.data);
    self.postMessage(files, { transfer: files?.map(f => f.bytes.buffer as ArrayBuffer) ?? [] });
  } catch {
    // A malformed layout follows the same fallback as a missing pack.
    self.postMessage(null);
  }
};
