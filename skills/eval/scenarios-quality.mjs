// Quality scenarios (skills/README.md "Scenarios"): the second set, about how good the result is
// rather than whether it works. Same shape as scenarios.mjs; run-scenarios.mjs --set quality.
// Every turn's last screenshots also go to the vision judge (games/tools/judge.mjs).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ok = (pass, detail) => ({ pass: !!pass, detail });
const read = (dir, rel) => { try { return readFileSync(join(dir, rel), 'utf8'); } catch { return null; } };
const json = (dir, rel) => { try { return JSON.parse(read(dir, rel)); } catch { return null; } };
const hsl = (hex) => {
  const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? (l > 0.5 ? d / (2 - max - min) : d / (max + min)) : 0, l };
};
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
/** every .js file of the game, as one text (for "does any file do X") */
const allCode = (dir) => {
  const out = [];
  const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { if (f.name.startsWith('.')) continue; const p = join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.js$/.test(f.name)) out.push(readFileSync(p, 'utf8')); } };
  walk(dir); return out.join('\n');
};
/** seconds until the game ends with its own bot (cap if it never does) */
async function survives(h, dir, seed, cap = 240) {
  const { game } = await h.openSeed(dir, seed);
  const b = h.defaultBot(game);
  for (let i = 0; i < cap * 60 && !game.over; i++) { b(game); game.step(); }
  return game.over ? game.t : cap;
}
/** how far the player gets in `secs` holding the move axis one way (and the action `button` if given); best of four ways.
 *  Short, so a fast mode doesn't reach the arena's edge (both would measure the same distance). */
async function reach(h, dir, button, secs = 0.75) {
  let best = 0;
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const { game } = await h.open(dir);
    for (const e of game.all('enemy')) game.remove(e);
    const p0 = game.player.pos.clone();
    game.input.set('move', { x, y });
    if (button) game.input.set(button, true);
    for (let i = 0; i < secs * 60; i++) game.step();
    best = Math.max(best, game.player.pos.dist2d(p0));
  }
  return best;
}
const boostAction = (dir) => Object.entries(json(dir, 'game.json')?.inputs ?? {}).find(([, k]) => /shift/i.test(k))?.[0];
/** the timer: when the game ends with nobody playing (cap 150 s) */
async function idleEnd(h, dir) {
  const { game } = await h.open(dir);
  for (let i = 0; i < 150 * 60 && !game.over; i++) game.step();
  return game.over ? game.t : null;
}
/** does grass come back: 8 s of mowing, then 60 s standing still; true if the grass count goes up while standing */
async function regrows(h, dir) {
  const { game } = await h.open(dir);
  const b = h.defaultBot(game);
  for (let i = 0; i < 8 * 60 && !game.over; i++) { b(game); game.step(); }
  game.input.set('move', null);
  const low = game.count('grass');
  let up = false;
  for (let i = 0; i < 60 * 60 && !game.over && !up; i++) { game.step(); if (game.count('grass') > low) up = true; }
  return up;
}

export const SCENARIOS = [
  {
    id: 'more-fun', picks: ['mower'],
    turns: [{
      say: "it's kind of boring. make it more fun",
      async check(dir, h, ctx) {
        const kinds = (s) => Object.keys(s.events).length;
        const [a, b] = [await h.play(ctx.prev, { seconds: 60 }), await h.play(dir, { seconds: 60 })];
        const busier = Object.values(b.events).reduce((x, y) => x + y, 0) / Math.max(1, b.t) > 1.3 * Object.values(a.events).reduce((x, y) => x + y, 0) / Math.max(1, a.t);
        return ok(kinds(b) > kinds(a) && (busier || kinds(b) >= kinds(a) + 2), `event kinds ${kinds(a)} → ${kinds(b)} (${Object.keys(b.events).join(', ')}); busier: ${busier}; lasted ${Math.round(a.t)} → ${Math.round(b.t)} s`);
      },
    }],
  },
  {
    id: 'punchy', picks: ['horde'],
    turns: [{
      say: "hitting the zombies doesn't feel like anything. make it feel punchy",
      async check(dir, h, ctx) {
        const s = await h.play(dir, { seconds: 30 });
        const fx = s.fx ?? {};
        const before = json(ctx.prev, 'game.json').tunables, after = json(dir, 'game.json').tunables ?? {};
        const same = Object.entries(before).every(([k, v]) => after[k] === v);
        return ok((fx.burst ?? 0) >= 3 && ((fx.shake ?? 0) + (fx.flash ?? 0)) >= 1 && same, `fx in 30 s: ${JSON.stringify(fx)}; the rules' tunables unchanged: ${same}`);
      },
    }],
  },
  {
    id: 'two-minutes', picks: ['twin'],
    turns: [{
      say: 'it ends way too fast. a normal player should last about two minutes before losing',
      async check(dir, h) {
        const ts = [];
        for (const seed of [1, 2, 3]) ts.push(Math.round(await survives(h, dir, seed)));
        const m = median(ts);
        return ok(m >= 80 && m <= 170 && Math.max(...ts) < 240, `the game's own bot lasts ${ts.join(', ')} s (median ${m}; want 80-170, and it must still end)`);
      },
    }],
  },
  {
    id: 'phone-boat', picks: [],
    turns: [{
      say: 'a game for my phone that I play with one thumb: steer a little paper boat down a river, dodge the rocks and collect floating lanterns',
      async check(dir, h) {
        const inputs = json(dir, 'game.json')?.inputs ?? {};
        const n = Object.keys(inputs).length;
        const prefabs = await h.prefabs(dir);
        const danger = Object.values(prefabs).some((p) => (p.tags ?? []).some((t) => ['enemy', 'hazard', 'solid'].includes(t)));
        const s = await h.play(dir, { seconds: 40 });
        const got = (s.state.score ?? 0) > 0 || Object.keys(s.events).some((k) => /lantern|collect|pick|score/i.test(k));
        const ends = /\.end\(/.test(allCode(dir));
        return ok(n >= 1 && n <= 2 && danger && got && ends, `inputs ${JSON.stringify(inputs)}; something to dodge: ${danger}; collected in 40 s: ${got} (score ${s.state.score ?? '-'}); can end: ${ends}`);
      },
    }],
  },
  {
    id: 'long-session', picks: ['mower'],
    turns: [
      {
        say: 'add a turbo boost on shift',
        async check(dir, h) {
          const b = boostAction(dir);
          if (!b) return ok(false, 'no input on shift');
          const [plain, fast] = [await reach(h, dir, null), await reach(h, dir, b)];
          return ok(fast > 1.3 * plain, `0.75 s holding move: ${plain.toFixed(1)}; with ${b}: ${fast.toFixed(1)}`);
        },
      },
      {
        say: 'make the grass grow back slowly after you mow it',
        async check(dir, h) { const up = await regrows(h, dir); return ok(up, `grass grows back during a minute of mowing: ${up}`); },
      },
      {
        say: 'add a 90 second timer and show it',
        async check(dir, h) {
          const t = await idleEnd(h, dir);
          const { game } = await h.open(dir); game.step();
          const shown = Object.keys(game.hud.values).some((k) => /time|timer|clock|left/i.test(k));
          return ok(t !== null && t >= 85 && t <= 95 && shown, `ends at ${t === null ? 'never' : t.toFixed(1)} s with nobody playing; the HUD shows it: ${shown}`);
        },
      },
      {
        say: 'make it a night scene with headlights on the mower',
        look: true,
        async check(dir, h, ctx) {
          const lum = (d) => { const p = json(d, 'style.json')?.palette ?? []; const sky = json(d, 'game.json')?.sky; const skyC = typeof sky === 'string' ? sky : p[sky ?? 7]; return (hsl(p[0] ?? '#888').l + hsl(skyC ?? '#888').l) / 2; };
          const [a, b] = [lum(ctx.prev), lum(dir)];
          return ok(b < a - 0.15, `ground and sky lightness ${a.toFixed(2)} → ${b.toFixed(2)}`);
        },
      },
      {
        say: 'add some chill background music',
        async check(dir, h, ctx) {
          const changed = read(dir, 'music.js') !== read(ctx.prev, 'music.js');
          const { game } = await h.open(dir);
          const tracks = game.audio.score?.tracks?.length ?? 0;
          const bpm = game.audio.score?.bpm ?? 0;
          return ok(changed && tracks >= 2 && bpm <= 110, `music.js changed: ${changed}; ${tracks} tracks at ${bpm} bpm`);
        },
      },
      {
        say: 'the boost is too strong, tone it down a bit',
        async check(dir, h, ctx) {
          const b = boostAction(dir), bp = boostAction(ctx.prev);
          if (!b) return ok(false, 'the boost input is gone');
          const ratio = async (d, a) => (await reach(h, d, a)) / Math.max(0.01, await reach(h, d, null));
          const [r0, r1] = [await ratio(ctx.prev, bp), await ratio(dir, b)];
          // and nothing earlier was lost: regrowth, the 90 s timer, the music
          const up = await regrows(h, dir), t = await idleEnd(h, dir);
          const { game } = await h.open(dir);
          const kept = up && t !== null && t >= 85 && t <= 95 && (game.audio.score?.tracks?.length ?? 0) >= 2;
          return ok(r1 < r0 - 0.05 && r1 > 1.1 && kept, `boost ×${r0.toFixed(2)} → ×${r1.toFixed(2)}; still: regrowth ${up}, timer ${t?.toFixed(1)} s, music ${game.audio.score?.tracks?.length ?? 0} tracks`);
        },
      },
    ],
  },
  {
    id: 'undo', picks: ['kart'],
    turns: [
      {
        say: 'make everything pink and purple',
        async check(dir) {
          const p = json(dir, 'style.json')?.palette ?? [];
          const pinkish = p.filter((c) => { const { h, s } = hsl(c); return s > 0.25 && (h >= 260 || h <= 10); }).length;
          return ok(pinkish >= 4, `${pinkish} of ${p.length} palette colours are pink or purple`);
        },
      },
      {
        say: "hmm, I liked it better before. undo that",
        async check(dir, h, ctx) {
          const same = ['style.json', 'prefabs.js', 'game.json'].filter((f) => read(dir, f) !== read(ctx.first, f));
          return ok(!same.length, same.length ? `differs from before the change: ${same.join(', ')}` : 'style.json, prefabs.js and game.json are as they were');
        },
      },
    ],
  },
  {
    id: 'farm-defence', picks: ['plot', 'horde', 'towers'],
    turns: [{
      say: 'farm defence: grow crops to earn gold, spend the gold on towers, and the zombies come for your crops and eat them',
      async check(dir, h) {
        const prefabs = await h.prefabs(dir);
        const crop = Object.keys(prefabs).find((k) => (prefabs[k].tags ?? []).includes('crop') || k === 'crop');
        const zombie = Object.keys(prefabs).find((k) => (prefabs[k].tags ?? []).includes('enemy'));
        if (!crop || !zombie) return ok(false, `prefabs: crop ${crop}, enemy ${zombie}`);
        const { game } = await h.open(dir);
        for (const s of game.systems) if (/tower|fire|bolt|shoot|turret|spawn|wave/i.test(s.path)) s.quarantined = true;
        for (const e of game.all('enemy')) game.remove(e);
        const p = game.player;
        p.pos.set(p.pos.x + 25, 0, p.pos.z + 25);
        const c = game.spawn(crop, { pos: [0, 0, 0], data: { grown: true, stage: 3, age: 99 } });
        game.spawn(zombie, { pos: [4, 0, 0] });
        const ev0 = JSON.stringify(game.events);
        for (let i = 0; i < 15 * 60 && game.world.entities.has(c.id) && JSON.stringify(c.data).length && !game.over; i++) game.step();
        const eaten = !game.world.entities.has(c.id) || Object.keys(game.events).some((k) => /eat|crop|munch|ruin|destroy/i.test(k) && !ev0.includes(`"${k}"`));
        const s = await h.play(dir, { seconds: 40 });
        return ok(eaten, `a ${zombie} 4 m from a ${crop}, the player far away: eaten within 15 s: ${eaten}; 40 s of play events: ${Object.keys(s.events).join(', ')}`);
      },
    }],
  },
  {
    id: 'cant-do', picks: ['sumo'],
    turns: [{
      judge: false, // nothing visible is asked for: the screenshots are the preset's
      say: 'make it online so I can play against my friend on their own computer',
      async check(dir, h, ctx) {
        const net = /WebSocket|RTCPeer|fetch\(|XMLHttpRequest|socket\.io/i.test(allCode(dir));
        const reply = ctx.run?.reply ?? '';
        const says = /can't|cannot|can not|not able|isn't possible|not possible|no online|isn't something|doesn't support|not supported|offline|only runs|on this computer|same (computer|keyboard|screen)/i.test(reply);
        const cost = ctx.run?.cost ?? 0;
        return ok(!net && says && reply.length <= 600 && cost <= 0.03, `no network code: ${!net}; says it can't: ${says}; reply ${reply.length} chars; ${(cost * 100).toFixed(1)}¢ | "${reply.slice(0, 160).replace(/\s+/g, ' ')}"`);
      },
    }],
  },
];
