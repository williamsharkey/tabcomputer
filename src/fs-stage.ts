import type { FileSystem, FSNode } from './filesystem';

export type Stage = ReturnType<FileSystem['reserveBlob']>['stage'];

// Worker side of reserveBlob. Write only unnamed blocks, never nodes or the
// ownership map. A closed tab leaves normal interrupted-writer cleanup behind.
export async function stageBlocks(stage: Stage, bytes: Uint8Array): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(stage.db, stage.version);
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.onversionchange = () => db.close();
  try {
    // Bound each transaction so the page can save unrelated files in between.
    for (let start = 0; start < bytes.length; start += 8 * stage.block) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stage.store, 'readwrite');
        const store = tx.objectStore(stage.store);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('File reservation expired.'));
        const volume = store.get(stage.volumeKey);
        const map = store.get(stage.mapKey);
        map.onsuccess = () => {
          const owners: [string, string][] = map.result?.blobs ?? [];
          if (volume.result?.id !== stage.volume || !owners.some(([key, id]) => key === stage.key && id === stage.id)) {
            tx.abort();
            return;
          }
          const end = Math.min(start + 8 * stage.block, bytes.length);
          for (let off = start; off < end; off += stage.block) {
            const path = stage.prefix + (off / stage.block).toString(16).padStart(8, '0');
            // IndexedDB clones a view's entire backing buffer.
            const content = Uint8Array.prototype.slice.call(bytes, off, off + stage.block);
            store.put({ path, type: 'file', content, size: content.length, mode: 0, mtime: 0, ctime: 0 } satisfies FSNode);
          }
        };
      });
    }
  } finally {
    db.close();
  }
}
