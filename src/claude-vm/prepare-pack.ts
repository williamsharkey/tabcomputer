import { decodeLayoutPack, materializeLayout, type PackedFile } from './layout-pack';
import { putModules } from './module-store';

export interface PackJob { blob: Blob; dir: string; sha256: string; layout: number }

export async function preparePack({ blob, dir, sha256, layout }: PackJob): Promise<PackedFile[] | null> {
  const decoded = decodeLayoutPack(new Uint8Array(await blob.arrayBuffer()));
  if (decoded.sha256 !== sha256 || decoded.vmLayout !== layout) return null;
  const files = materializeLayout(decoded.files, decoded.placeholder, dir);
  const modules = files.find(f => f.rel === 'modules.js');
  if (modules) await putModules(dir, modules.bytes).catch(() => {});
  // Unchanged files can still be views of the whole pack. Transfer each
  // output once and leave the 80 MB input behind when the worker stops.
  for (const file of files) {
    if (file.bytes.byteLength !== file.bytes.buffer.byteLength) file.bytes = file.bytes.slice();
  }
  return files;
}
