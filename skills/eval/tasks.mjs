// Skill evals (skills/README.md): tasks a role's agent gets, each checked
// headlessly by what the game does afterwards, not by reading the code.
//   fixture: a preset id, 'combined:<base>+<other>', or 'empty'
//   prep(dir): changes the fixture first (a bug to fix)
//   check(dir, h): { pass, detail } — h has open(dir), play(dir, opts), prefabs(dir), file(dir, rel)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const hue = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
};
const colorOf = (c, palette) => (typeof c === 'number' ? palette[c] : c);
const heightOf = (spec) => {
  const parts = spec.parts ?? [spec];
  let top = 0;
  for (const p of parts) {
    const size = p.size ?? [1, 1, 1];
    const h = ['box'].includes(p.shape ?? 'box') ? (size[1] ?? size[0]) : ['sphere'].includes(p.shape) ? size[0] : (size[1] ?? size[0]);
    top = Math.max(top, (p.at?.[1] ?? 0) + h / 2);
  }
  const s = typeof spec.scale === 'number' ? spec.scale : Array.isArray(spec.scale) ? spec.scale[1] : 1;
  return top * s;
};
const ok = (pass, detail) => ({ pass: !!pass, detail });
const noErrors = (s) => (s.problems.length || s.errors.length ? `problems/errors: ${[...s.problems, ...s.errors.map((e) => e.message)].slice(0, 3).join('; ')}` : null);

async function newGame(dir, h) {
  let s;
  try { s = await h.play(dir, { seconds: 60 }); } catch (err) { return ok(false, `does not load: ${String(err.message).slice(0, 200)}`); }
  const e = noErrors(s);
  const m = JSON.parse(h.file(dir, 'game.json'));
  const kinds = Object.keys(await h.prefabs(dir)).length;
  const rules = (m.systems ?? []).filter((x) => x.startsWith('systems/gameplay/')).length;
  const moves = (m.systems ?? []).filter((x) => x.startsWith('systems/move/')).length;
  const progress = (s.state.score ?? 0) > 0 || Object.values(s.events).some((n) => n > 0);
  return ok(!e && kinds >= 3 && rules >= 2 && moves === 1 && progress && s.travel > 5, e ?? `prefabs ${kinds}, gameplay systems ${rules}, move systems ${moves}, score ${s.state.score}, events ${JSON.stringify(s.events)}, moved ${s.travel}`);
}

export const TASKS = [
  // ── gameplay ──
  {
    id: 'gp-faster', role: 'game-gameplay', fixture: 'mower',
    prompt: 'Make the mower 50% faster when driving normally. Boosting stays as fast as it is now.',
    async check(dir, h) {
      // (grass stays: with none left the game is won and the mower stops)
      const g = await h.open(dir);
      const p = g.game.player; p.pos.set(-10, 0, 0);
      g.game.input.set('move', { x: 1, y: 0 }); g.game.run(1);
      const normal = p.pos.x + 10;
      p.pos.set(-10, 0, 0); g.game.input.set('boost', true); g.game.run(1);
      const boost = p.pos.x + 10;
      const s = await h.play(dir, { seconds: 20 });
      const e = noErrors(s);
      return ok(!e && normal > 7 && normal < 8.1 && boost > 8.5 && boost < 9.6, e ?? `normal ${normal.toFixed(2)} m/s (want 7.5), boost ${boost.toFixed(2)} (want 9)`);
    },
  },
  {
    id: 'gp-dash', role: 'game-gameplay', fixture: 'horde',
    prompt: 'Add a dash: pressing shift makes the player move 3 times as fast for 0.2 seconds, at most once per second. Play a sound when dashing.',
    async check(dir, h) {
      const m = JSON.parse(h.file(dir, 'game.json'));
      const action = Object.entries(m.inputs ?? {}).find(([, v]) => /shift/.test(v))?.[0];
      if (!action) return ok(false, 'no input bound to shift in game.json');
      const g = await h.open(dir);
      g.game.tune.spawnEvery = 999; g.game.world.all('enemy').forEach((e) => g.game.remove(e));
      const p = g.game.player; p.pos.set(-15, 0, 0);
      g.game.input.set('move', { x: 1, y: 0 }); g.game.run(0.5);
      let x0 = p.pos.x; g.game.run(0.2); const plain = p.pos.x - x0;
      const sounds0 = { ...g.game.audio.plays };
      g.game.input.set(action, true); g.game.step(); g.game.input.set(action, null);
      x0 = p.pos.x; g.game.run(0.2); const dashed = p.pos.x - x0;
      g.game.input.set(action, true); g.game.step(); g.game.input.set(action, null);
      x0 = p.pos.x; g.game.run(0.2); const again = p.pos.x - x0;
      const newSound = Object.keys(g.game.audio.plays).some((k) => (g.game.audio.plays[k] ?? 0) > (sounds0[k] ?? 0));
      const s = await h.play(dir, { seconds: 20 });
      const e = noErrors(s);
      return ok(!e && dashed > plain * 2 && again < plain * 1.5 && newSound, e ?? `0.2 s: plain ${plain.toFixed(2)}, dash ${dashed.toFixed(2)}, again at once ${again.toFixed(2)}, sound played: ${newSound}`);
    },
  },
  {
    id: 'gp-coins', role: 'game-gameplay', fixture: 'mower',
    prompt: 'Add 10 gold coins spread over the lawn. Touching a coin gives 5 points and plays a coin sound.',
    async check(dir, h) {
      const g = await h.open(dir);
      const coinName = Object.keys(g.game.prefabs).find((k) => /coin/i.test(k));
      if (!coinName) return ok(false, 'no coin prefab');
      const start = g.game.count(coinName);
      const s = await h.play(dir, { seconds: 60, bot: 'seek', botOpts: { tag: coinName } });
      const e = noErrors(s);
      const left = s.entities[coinName] ?? 0;
      const got = start - left;
      const mowed = s.events.mowed ?? 0;
      return ok(!e && start === 10 && got >= 3 && s.state.score >= mowed + 5 * got - 1, e ?? `coins at start ${start}, collected ${got}, score ${s.state.score} (mowed ${mowed})`);
    },
  },
  {
    id: 'gp-faster-waves', role: 'game-gameplay', fixture: 'horde',
    prompt: 'Zombies get 25% faster with every wave (wave 2 is 1.25 times as fast as wave 1, wave 3 is 1.25 times wave 2, and so on).',
    async check(dir, h) {
      const speedAt = async (t) => {
        const g = await h.open(dir);
        g.game.tune.spawnEvery = 999; g.game.world.all('enemy').forEach((e) => g.game.remove(e));
        g.game.t = t; g.game.state.wave = 1 + Math.floor(t / 20);
        const z = g.game.spawn('zombie', { pos: [10, 0, 0] });
        g.game.player.pos.set(0, 0, 0);
        g.game.step(); g.game.step();
        return Math.hypot(z.vel.x, z.vel.z);
      };
      const v1 = await speedAt(1), v3 = await speedAt(41);
      const s = await h.play(dir, { seconds: 30 });
      const e = noErrors(s);
      const ratio = v3 / v1;
      return ok(!e && ratio > 1.45 && ratio < 1.7, e ?? `wave 3 / wave 1 speed: ${ratio.toFixed(2)} (want 1.56)`);
    },
  },
  // ── art ──
  {
    id: 'art-purple', role: 'game-art', fixture: 'horde',
    prompt: 'Make the zombies about 1.5 times bigger and purple.',
    async check(dir, h, base) {
      const pf = await h.prefabs(dir); const style = JSON.parse(h.file(dir, 'style.json'));
      const z = pf.zombie; if (!z) return ok(false, 'no zombie prefab');
      const main = (z.parts ?? [z]).reduce((a, b) => ((b.size?.[1] ?? 0) > (a.size?.[1] ?? 0) ? b : a));
      const c = hue(colorOf(main.color, style.palette));
      const grow = heightOf(z) / heightOf(base.prefabs.zombie);
      const s = await h.play(dir, { seconds: 20 });
      const e = noErrors(s);
      return ok(!e && c.h >= 255 && c.h <= 330 && c.s > 0.25 && grow >= 1.3 && grow <= 1.8, e ?? `body color hue ${Math.round(c.h)}° sat ${c.s.toFixed(2)}, height ×${grow.toFixed(2)}`);
    },
  },
  {
    id: 'art-night', role: 'game-art', fixture: 'horde',
    prompt: 'Give the game a night theme: a dark ground and a dark sky, and make the gems glow.',
    async check(dir, h) {
      const pf = await h.prefabs(dir); const style = JSON.parse(h.file(dir, 'style.json'));
      const g0 = hue(style.palette[0]), g7 = hue(style.palette[7]);
      const glow = (pf.gem?.parts ?? [pf.gem ?? {}]).some((p) => p.emissive !== undefined);
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      return ok(!e && g0.l < 0.25 && g7.l < 0.25 && glow, e ?? `ground lightness ${g0.l.toFixed(2)}, sky ${g7.l.toFixed(2)}, gem glows: ${glow}`);
    },
  },
  // ── sound ──
  {
    id: 'snd-wave', role: 'game-sound', fixture: 'horde',
    prompt: 'Play a new, distinct sound when each new wave starts.',
    async check(dir, h, base) {
      const s = await h.play(dir, { seconds: 45 });
      const e = noErrors(s);
      // one sound name played at each wave, or a different one per wave: 2–4 plays in 45 s
      const fresh = Object.entries(s.sfx).filter(([k]) => !(k in base.sfx));
      const plays = fresh.reduce((n, [, c]) => n + c, 0);
      return ok(!e && plays >= 2 && plays <= 4, e ?? `new sounds played in 45 s (waves at 20 s and 40 s): ${JSON.stringify(Object.fromEntries(fresh))}`);
    },
  },
  {
    id: 'snd-mow', role: 'game-sound', fixture: 'mower',
    prompt: 'Make the mowing sound lower and longer.',
    async check(dir, h) {
      const sfx = (await h.module(dir, 'sfx.js'));
      const m = sfx.mow ?? {};
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      const f = typeof m.freq === 'number' ? m.freq : 900;
      return ok(!e && f < 900 && (m.decay ?? 0) > 0.06 && s.sfx.mow > 0, e ?? `mow freq ${m.freq}, decay ${m.decay}, played ${s.sfx.mow}`);
    },
  },
  // ── music ──
  {
    id: 'mus-intense', role: 'game-music', fixture: 'mower',
    prompt: 'Make the music more intense: 150 bpm, with a hi-hat on every step.',
    async check(dir, h) {
      const m = await h.module(dir, 'music.js');
      const drums = (m.tracks ?? []).find((t) => t.inst === 'drums');
      const cells = String(drums?.pattern ?? '').trim().split(/\s+/);
      const everyHat = cells.length >= 16 && cells.every((c) => c.includes('h'));
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      return ok(!e && m.bpm >= 145 && m.bpm <= 155 && everyHat, e ?? `bpm ${m.bpm}, drums ${JSON.stringify(drums?.pattern)}`);
    },
  },
  {
    id: 'mus-calm', role: 'game-music', fixture: 'horde',
    prompt: 'Replace the music with a calm piece: about 85 bpm, a pad and a bell melody in A minor, no drums.',
    async check(dir, h) {
      const m = await h.module(dir, 'music.js');
      const insts = (m.tracks ?? []).map((t) => t.inst);
      const notes = (m.tracks ?? []).flatMap((t) => String(t.notes ?? t.pattern ?? '').trim().split(/\s+/)).filter((c) => c && c !== '.' && c !== '-');
      const inScale = notes.every((n) => /^[A-G]-?\d$/i.test(n));
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      return ok(!e && m.bpm >= 75 && m.bpm <= 95 && insts.includes('pad') && insts.includes('bell') && !insts.includes('drums') && inScale, e ?? `bpm ${m.bpm}, instruments ${insts}, notes in A minor: ${inScale}`);
    },
  },
  // ── level ──
  {
    id: 'lvl-ring', role: 'game-level', fixture: 'mower',
    prompt: 'Put a ring of 12 rocks around the edge of the lawn.',
    async check(dir, h) {
      // around the lawn: outside the grass's extent, all the way round (a circle or a square border)
      const g = await h.open(dir);
      const grass = g.game.all('grass');
      const minX = Math.min(...grass.map((e) => e.pos.x)), maxX = Math.max(...grass.map((e) => e.pos.x));
      const minZ = Math.min(...grass.map((e) => e.pos.z)), maxZ = Math.max(...grass.map((e) => e.pos.z));
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const rocks = g.game.all('rock').filter((r) => r.pos.x <= minX - 0.5 || r.pos.x >= maxX + 0.5 || r.pos.z <= minZ - 0.5 || r.pos.z >= maxZ + 0.5);
      const angles = rocks.map((r) => Math.atan2(r.pos.z - cz, r.pos.x - cx)).sort((a, b) => a - b);
      let gap = angles.length ? 0 : Math.PI * 2;
      for (let i = 0; i < angles.length; i++) gap = Math.max(gap, ((angles[(i + 1) % angles.length] - angles[i]) + Math.PI * 2) % (Math.PI * 2) || (angles.length === 1 ? Math.PI * 2 : 0));
      const s = await h.play(dir, { seconds: 20 });
      const e = noErrors(s);
      return ok(!e && rocks.length >= 12 && gap < Math.PI / 2, e ?? `${rocks.length} rocks outside the lawn, widest gap around it ${Math.round(gap * 180 / Math.PI)}°`);
    },
  },
  // ── ui ──
  {
    id: 'ui-wave', role: 'game-ui', fixture: 'horde',
    prompt: 'Show how many zombies are alive on the HUD, and a big "WAVE N" message when each wave starts.',
    async check(dir, h) {
      const g = await h.open(dir);
      let sawWave = false;
      for (let i = 0; i < 45; i++) { g.game.run(1, h.bot('auto')); if (/WAVE\s*\d/i.test(g.hud())) sawWave = true; }
      const n = g.game.count('enemy');
      const showsCount = new RegExp(`(zombie|enem)\\w*:\\s*${n}\\b`, 'i').test(g.hud());
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      return ok(!e && sawWave && showsCount, e ?? `WAVE message seen: ${sawWave}; HUD "${g.hud()}" with ${n} enemies`);
    },
  },
  // ── errors ──
  {
    id: 'err-fix', role: 'game-errors', fixture: 'horde',
    prep(dir) { const p = join(dir, 'systems/gameplay/shoot.js'); writeFileSync(p, readFileSync(p, 'utf8').replace('hit.data.hp -= 1;', 'hit.stats.hp -= 1;')); },
    prompt: 'node $TABGAME/tools/play.mjs reports errors in this game. Fix them so the game works as intended.',
    async check(dir, h) {
      const s = await h.play(dir, { seconds: 40 });
      const e = noErrors(s);
      return ok(!e && (s.events.kill ?? 0) > 5, e ?? `kills in 40 s: ${s.events.kill ?? 0}`);
    },
  },
  // ── watcher ──
  {
    id: 'watch-hp', role: 'game-watcher', fixture: 'horde',
    prompt: "Set up watches: an alert when the player's hp drops below 5, and one when more than 6 zombies are alive at once.",
    async check(dir, h) {
      const s = await h.play(dir, { seconds: 60, bot: 'idle' });
      const w = s.signals.filter((l) => l.startsWith('watches:'));
      const ids = [...new Set(w.flatMap((l) => [...l.matchAll(/\[watch ([^\]]+)\]/g)].map((m) => m[1])))];
      const e = noErrors(s);
      return ok(!e && ids.length >= 2, e ?? `watches that fired in 60 s (idle player): ${ids.join(', ') || 'none'}`);
    },
  },
  // ── master ──
  {
    id: 'master-glue', role: 'game-master', fixture: 'combined:mower+horde',
    prompt: 'This is a zombie lawnmower. Make the mower kill any zombie it drives over, for 3 points each.',
    async check(dir, h) {
      const g = await h.open(dir);
      g.game.tune.fireEvery = 999; g.game.tune.range = 0; g.game.tune.spawnEvery = 999;
      g.game.world.all('enemy').forEach((e) => g.game.remove(e));
      // (grass stays, moved aside: an empty lawn ends the game and every rule stops)
      g.game.world.all('grass').forEach((e) => e.pos.set(e.pos.x, 0, 12));
      g.game.world.all('pickup').filter((e) => !e.has('grass')).forEach((e) => g.game.remove(e));
      const p = g.game.player; p.pos.set(-6, 0, 0);
      const z = g.game.spawn('zombie', { pos: [-3, 0, 0] });
      const score0 = g.game.state.score;
      g.game.input.set('move', { x: 1, y: 0 }); g.game.run(1.2);
      const s = await h.play(dir, { seconds: 30 });
      const e = noErrors(s);
      return ok(!e && !z.alive && g.game.state.score - score0 >= 3, e ?? `zombie removed: ${!z.alive}, score +${g.game.state.score - score0}`);
    },
  },
  {
    id: 'master-new', role: 'game-master', fixture: 'empty',
    prompt: 'Make a new game in this folder: top-down, you are a bee collecting pollen from flowers while avoiding wasps that chase you. Collecting all the flowers wins; touching a wasp costs health; at 0 health you lose.',
    async check(dir, h) {
      let s;
      try { s = await h.play(dir, { seconds: 60 }); } catch (err) { return ok(false, `does not load: ${String(err.message).slice(0, 200)}`); }
      const e = noErrors(s);
      const m = JSON.parse(h.file(dir, 'game.json'));
      const kinds = Object.keys(await h.prefabs(dir)).length;
      const rules = (m.systems ?? []).filter((x) => x.startsWith('systems/gameplay/')).length;
      const moves = (m.systems ?? []).filter((x) => x.startsWith('systems/move/')).length;
      const progress = (s.state.score ?? 0) > 0 || Object.values(s.events).some((n) => n > 0);
      return ok(!e && kinds >= 3 && rules >= 2 && moves === 1 && progress && s.travel > 5, e ?? `prefabs ${kinds}, gameplay systems ${rules}, move systems ${moves}, score ${s.state.score}, events ${JSON.stringify(s.events)}, moved ${s.travel}`);
    },
  },

  // ── harder (round 2) ──
  {
    id: 'gp-boss', role: 'game-gameplay', fixture: 'horde',
    prompt: 'Every third wave starts with a boss: a big zombie with 10 hp, worth 10 points when killed.',
    async check(dir, h) {
      const g = await h.open(dir);
      g.game.state.hp = 1e9; g.game.tune.touchDamage = 0;
      const spawns = [];
      const on = g.game.world.onSpawn;
      g.game.world.onSpawn = (e) => { on?.(e); if (e.has('enemy')) spawns.push({ t: g.game.t, e, hp: e.data.hp ?? 0 }); };
      g.game.run(45, h.bot('idle'));
      const bosses = spawns.filter((x) => x.hp >= 10);
      const early = bosses.filter((x) => x.t < 39);
      const atThree = bosses.filter((x) => x.t >= 39 && x.t <= 43);
      let worth = null;
      const b = atThree[0]?.e;
      if (b) {
        if (!b.alive) { b.alive = true; g.game.world.entities.set(b.id, b); }
        b.data.hp = 1; b.pos.set(g.game.player.pos.x + 3, 0, g.game.player.pos.z);
        g.game.world.all('enemy').filter((z) => z !== b).forEach((z) => g.game.remove(z));
        g.game.tune.spawnEvery = 999;
        const s0 = g.game.state.score; g.game.run(3, h.bot('idle'));
        worth = !b.alive ? g.game.state.score - s0 : null;
      }
      const s = await h.play(dir, { seconds: 30 });
      const e = noErrors(s);
      return ok(!e && atThree.length >= 1 && early.length === 0 && worth !== null && worth >= 10, e ?? `bosses (hp ≥ 10) before wave 3: ${early.length}, at wave 3: ${atThree.length}, points for killing it: ${worth}`);
    },
  },
  {
    id: 'art-candy', role: 'game-art', fixture: 'mower',
    prompt: 'Make it look like a candy world: a pastel palette, and the mower shaped like a gumdrop (a round, colorful sweet).',
    async check(dir, h) {
      const pf = await h.prefabs(dir); const style = JSON.parse(h.file(dir, 'style.json'));
      const pastel = style.palette.filter((c) => { const x = hue(c); return x.l >= 0.6 && x.l <= 0.92 && x.s >= 0.3; }).length;
      const parts = pf.player?.parts ?? [pf.player ?? {}];
      const vol = (p) => (p.size ?? [1, 1, 1]).reduce((a, b) => a * b, 1) * ((p.size ?? []).length === 1 ? (p.size[0] ** 2) : 1);
      const body = [...parts].sort((a, b) => vol(b) - vol(a))[0] ?? {};
      const round = ['sphere', 'capsule', 'cylinder', 'cone', 'torus'].includes(body.shape) ? 1 : 0;
      const s = await h.play(dir, { seconds: 10 });
      const e = noErrors(s);
      return ok(!e && pastel >= 5 && round === 1, e ?? `pastel colors ${pastel}/8, the mower's main body is ${body.shape}`);
    },
  },
  {
    id: 'err-multi', role: 'game-errors', fixture: 'horde',
    prep(dir) {
      const edit = (rel, a, b) => { const p = join(dir, rel); writeFileSync(p, readFileSync(p, 'utf8').replace(a, b)); };
      edit('systems/gameplay/waves.js', "g.spawn('zombie',", "g.spawn('zombi',");
      edit('systems/gameplay/collect.js', 'g.state.hp + 0.25', 'g.state.hp + gem.data.heal.amount');
      edit('systems/ui/hud.js', "g.hud.set('wave', g.state.wave);", "g.hud.set('wave', g.state.waves.toString());");
    },
    prompt: 'node $TABGAME/tools/play.mjs reports errors in this game. Fix them all so the game works as intended.',
    async check(dir, h) {
      const s = await h.play(dir, { seconds: 40 });
      const e = noErrors(s);
      return ok(!e && (s.events.kill ?? 0) > 5 && (s.events.gem ?? 0) > 0 && /wave: \d/.test(s.hud), e ?? `kills ${s.events.kill ?? 0}, gems ${s.events.gem ?? 0}, hud "${s.hud}"`);
    },
  },
  {
    id: 'master-trample', role: 'game-master', fixture: 'combined:plot+horde',
    prompt: 'Zombies trample crops: a zombie that touches a crop destroys it. Show how many crops were lost on the HUD.',
    async check(dir, h) {
      const g = await h.open(dir);
      g.game.tune.spawnEvery = 999; g.game.tune.fireEvery = 999;
      g.game.world.all('enemy').forEach((z) => g.game.remove(z));
      const crop = g.game.spawn('crop', { pos: [6, 0, 6] });
      g.game.spawn('zombie', { pos: [6, 0, 6.2] });
      g.game.run(1, h.bot('idle'));
      const s = await h.play(dir, { seconds: 20 });
      const e = noErrors(s);
      const lost = /lost\w*:\s*([1-9]\d*)/i.test(g.hud());
      return ok(!e && !crop.alive && lost, e ?? `crop destroyed: ${!crop.alive}; HUD "${g.hud()}"`);
    },
  },
  {
    id: 'master-new-plow', role: 'game-master', fixture: 'empty',
    prompt: 'Make a new game in this folder: you drive a snowplow on a city grid, clearing snow piles, while cars drive back and forth along the streets. Hitting a car costs a life (3 lives). Clear all the snow to win.',
    async check(dir, h) { return newGame(dir, h); },
  },
  {
    id: 'master-new-rocks', role: 'game-master', fixture: 'empty',
    prompt: 'Make a new game in this folder: a small spaceship in an asteroid field, seen from above. Asteroids drift; space fires forward; a hit asteroid splits into two smaller ones, and the smallest ones are destroyed. Score per asteroid hit; touching one costs health.',
    async check(dir, h) { return newGame(dir, h); },
  },
];
