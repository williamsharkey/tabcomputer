/**
 * Game Studio's presets (games/presets, docs/GAMESTUDIO.md): each plays 60 s with
 * its own bot and makes progress, and survives a wandering and an idle player,
 * with no problems and no errors, headlessly (fake WebGL2, linkedom).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-ignore plain JS module
import { playGame } from '../../../public/games/tools/node.mjs';

const PRESETS = decodeURIComponent(new URL('../../../public/games/presets/', import.meta.url).pathname);
const ids = readdirSync(PRESETS).filter((d) => existsSync(join(PRESETS, d, 'game.json'))).sort();

describe('the presets', () => {
  it('there are 20, each small', () => {
    expect(ids.length).toBe(20);
    for (const id of ids) {
      const m = JSON.parse(readFileSync(join(PRESETS, id, 'game.json'), 'utf8'));
      expect(m.id).toBe(id);
      expect(m.systems.length).toBeLessThanOrEqual(8);
      expect(m.systems.filter((s: string) => s.startsWith('systems/move/')).length).toBe(1);
    }
  });
  for (const id of ids) {
    it(`${id}: plays with its bot, and with wander and idle`, async () => {
      const r = await playGame(join(PRESETS, id), { seconds: 60 });
      expect(r.problems).toEqual([]);
      expect(r.errors).toEqual([]);
      const progress = (r.state.score ?? 0) > 0 || Object.values(r.events).some((n: any) => n > 0);
      expect(progress).toBe(true);
      expect(r.render.meshes).toBeGreaterThan(0);
      for (const bot of ['wander', 'idle']) {
        const o = await playGame(join(PRESETS, id), { seconds: 30, bot, render: false });
        expect([...o.problems, ...o.errors.map((e: any) => e.message)]).toEqual([]);
      }
    });
  }
});
