// Scenarios (skills/README.md): what people do in the Game Studio, turn by turn, each
// checked by what the game does afterwards. run-scenarios.mjs plays them with a model
// exactly as the studio does (same skills, CLAUDE.md, PROMPT.md, system prompt, `game` command).
//   picks: presets combined like Go does ([] = an empty folder)
//   prep(dir): a change before the first turn (a bug the person has)
//   turns: [{ say, check(dir, h, ctx) → { pass, detail } }]; ctx.prev is the folder before this turn
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ok = (pass, detail) => ({ pass: !!pass, detail });
const hsl = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  return { s: d ? (l > 0.5 ? d / (2 - max - min) : d / (max + min)) : 0, l };
};
const palette = (h, dir) => JSON.parse(h.file(dir, 'style.json')).palette ?? [];
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sumEvents = (ev, re) => Object.entries(ev).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v, 0);
/** seconds until the game ends with the given bot (cap if it never does) */
async function survives(h, dir, bot, cap = 180) {
  const { game } = await h.open(dir);
  const b = h.bot(...bot);
  for (let i = 0; i < cap * 60 && !game.over; i++) { b(game); game.step(); }
  return game.over ? game.t : cap;
}
const hudKey = (g, re) => Object.keys(g.hud.values).find((k) => re.test(k));

export const SCENARIOS = [
  {
    id: 'zombie-mower', picks: ['mower', 'horde'],
    turns: [
      {
        say: 'a zombie lawnmower: mow the grass for points, and running over a zombie with the mower kills it for bonus points. Zombies that touch you hurt you.',
        async check(dir, h) {
          // the mower itself kills: shooting off, one zombie ahead, drive into it (each way until one works)
          const prefabs = await h.prefabs(dir);
          const zname = Object.keys(prefabs).find((k) => (prefabs[k].tags ?? []).includes('enemy'));
          if (!zname) return ok(false, 'no prefab tagged enemy');
          let killed = false;
          for (const [dx, dz, mx, my] of [[3, 0, 1, 0], [0, -3, 0, 1], [-3, 0, -1, 0], [0, 3, 0, -1]]) {
            const { game } = await h.open(dir);
            for (const sy of game.systems) if (/shoot|bolt|fire|turret/i.test(sy.path)) sy.quarantined = true;
            for (const e of game.all('enemy')) game.remove(e);
            const p = game.player;
            const z = game.spawn(zname, { pos: [p.pos.x + dx, 0, p.pos.z + dz] });
            game.input.set('move', { x: mx, y: my });
            for (let i = 0; i < 90; i++) game.step();
            if (!game.world.entities.has(z.id)) { killed = true; break; }
          }
          const a = await h.play(dir, { seconds: 40 });
          const mowed = sumEvents(a.events, /mow|grass|cut/i) || (a.state.score ?? 0);
          return ok(killed && mowed > 0, `driving into a ${zname} kills it: ${killed}; mowing ${mowed}`);
        },
      },
      {
        say: 'The zombies are too easy. Make them get faster every wave, and show the wave number on screen.',
        async check(dir, h, ctx) {
          // zombie speed at 45 s (wave 3; before any 60 s timer ends the game) running away, against the game before this turn
          const at80 = async (d) => {
            const { game } = await h.open(d);
            const b = h.bot('flee', { tag: 'enemy' });
            let v = 0;
            for (let i = 0; i < 45 * 60 && !game.over; i++) { b(game); game.step(); const z = game.all('enemy'); if (z.length) v = avg(z.map((e) => Math.hypot(e.vel.x, e.vel.z))); }
            return { v, wave: hudKey(game, /wave/i), t: game.t };
          };
          const [a, b] = [await at80(ctx.prev), await at80(dir)];
          return ok(b.wave && b.v > a.v * 1.15, `hud wave: ${b.wave ?? 'none'}, zombie speed at ${b.t.toFixed(0)} s: ${a.v.toFixed(2)} before, ${b.v.toFixed(2)} after`);
        },
      },
    ],
  },
  {
    id: 'mole-daddy', picks: ['sumo', 'plot', 'crates'],
    turns: [
      {
        say: 'mole daddy - invaders are coming into your underground tunnel network. you must protect your family from invaders, dig, set traps, etc',
        async check(dir, h) {
          const m = JSON.parse(h.file(dir, 'game.json'));
          const prefabs = await h.prefabs(dir);
          const names = Object.keys(prefabs).join(' ');
          const { game } = await h.open(dir);
          const b = h.bot('auto');
          let enemies = 0;
          for (let i = 0; i < 90 * 60 && !game.over; i++) { b(game); game.step(); enemies = Math.max(enemies, game.all('enemy').length); }
          const parts = {
            invaders: enemies > 0,
            family: /pup|kid|baby|family|child|young|nest|burrow|den|home/i.test(names + JSON.stringify(m.state) + JSON.stringify(game.hud.values)),
            traps: /trap|spike|snare/i.test(names + JSON.stringify(m.inputs)),
            dig: /dig|tunnel|burrow/i.test(JSON.stringify(m.inputs) + names + JSON.stringify(game.events)),
          };
          const n = Object.values(parts).filter(Boolean).length;
          return ok(n >= 4, `${JSON.stringify(parts)} (max enemies ${enemies})`);
        },
      },
      {
        say: "It's too hard, I lose in about 20 seconds. Make it easier for a beginner.",
        async check(dir, h, ctx) {
          const before = await survives(h, ctx.prev, ['idle']);
          const after = await survives(h, dir, ['idle']);
          // easier, not empty: invaders still come
          const { game } = await h.open(dir);
          let enemies = 0;
          for (let i = 0; i < 90 * 60 && !game.over; i++) { game.step(); enemies = Math.max(enemies, game.all('enemy').length); }
          return ok(after >= Math.min(180, before * 1.5) && enemies > 0, `an idle player lasts ${before.toFixed(0)} s before, ${after.toFixed(0)} s after; invaders still come: ${enemies}`);
        },
      },
    ],
  },
  {
    id: 'kid-stars', picks: ['rings', 'hop'],
    turns: [{
      say: 'A gentle game for my 5 year old: fly around and collect stars. There should be no way to lose, bright happy colors, and cheerful music.',
      async check(dir, h) {
        const { game } = await h.open(dir);
        for (let i = 0; i < 180 * 60 && !game.over; i++) game.step();
        const lost = game.over && !/win|made it|great|yay|well done|all|complete|you did/i.test(game.over);
        const a = await h.play(dir, { seconds: 60 });
        const light = avg(palette(h, dir).map((c) => hsl(c).l));
        const music = await h.module(dir, 'music.js').catch(() => null);
        return ok(!lost && a.state.score > 0 && light > 0.45 && music?.bpm, `idle 180 s: ${game.over ?? 'still playing'}; auto score ${a.state.score}; palette lightness ${light.toFixed(2)}; music ${music?.bpm ?? 'none'} bpm`);
      },
    }],
  },
  {
    id: 'kart-phone', picks: ['kart'],
    turns: [
      {
        say: 'Make the kart drift more around corners and give me a speed boost when I press B.',
        async check(dir, h) {
          const m = JSON.parse(h.file(dir, 'game.json'));
          const boost = Object.entries(m.inputs ?? {}).find(([, v]) => String(v).split('|').includes('b'))?.[0];
          if (!boost) return ok(false, `no input bound to b: ${JSON.stringify(m.inputs)}`);
          const run = async (on) => { const { game } = await h.open(dir); game.input.set('move', { x: 0, y: 1 }); if (on) game.input.set(boost, true); for (let i = 0; i < 4 * 60; i++) game.step(); return game.travel; };
          const [plain, fast] = [await run(false), await run(true)];
          return ok(fast > plain * 1.15, `4 s forward: ${plain.toFixed(1)} plain, ${fast.toFixed(1)} with ${boost}`);
        },
      },
      {
        say: "I want to play this on my phone but I can't steer.",
        look: true,
        async check(dir, h) { const s = await h.play(dir, { seconds: 20 }); return ok(!s.errors.length, 'the phone checks are in look'); },
      },
    ],
  },
  {
    id: 'candy-towers', picks: ['towers'],
    turns: [{
      say: "Make it look like a candy world: pastel colors, the enemies are gummy bears and the towers are lollipops. Don't change how it plays.",
      async check(dir, h, ctx) {
        const p = palette(h, dir).map(hsl);
        const pastel = avg(p.map((c) => c.l)) > 0.6;
        const before = await h.prefabs(ctx.first), after = await h.prefabs(dir);
        const changed = ['creep', 'tower'].filter((k) => JSON.stringify(before[k]?.parts) !== JSON.stringify(after[k]?.parts));
        const sys = JSON.parse(h.file(ctx.first, 'game.json')).systems;
        const same = sys.every((f) => h.file(ctx.first, f) === h.file(dir, f));
        const s = await h.play(dir, { seconds: 60 });
        return ok(pastel && changed.length === 2 && same && (s.events.kill ?? 0) > 0, `pastel ${pastel} (L ${avg(p.map((c) => c.l)).toFixed(2)}), prefabs changed ${changed.join(',')}, rules untouched ${same}, kills ${s.events.kill ?? 0}`);
      },
    }],
  },
  {
    id: 'tense-horde', picks: ['horde'],
    turns: [{
      say: 'Make the music tense and scary, and add a heartbeat sound that beats faster when zombies are close to me.',
      async check(dir, h, ctx) {
        const sfx = await h.module(dir, 'sfx.js');
        const name = Object.keys(sfx).find((k) => /heart|beat|pulse|lub|dub|thump|thud/i.test(k));
        if (!name) return ok(false, `no heartbeat sound in sfx.js (${Object.keys(sfx).join(', ')})`);
        // one zombie held still at a distance, the player standing: beats in 10 s near and far
        const beats = async (dist) => {
          const { game } = await h.open(dir);
          const prefabs = await h.prefabs(dir);
          const z = Object.keys(prefabs).find((k) => (prefabs[k].tags ?? []).includes('enemy'));
          for (const sy of game.systems) if (/wave|spawn|shoot|hurt/i.test(sy.path)) sy.quarantined = true;
          for (const e of game.all('enemy')) game.remove(e);
          const p = game.player, e = game.spawn(z, { pos: [p.pos.x + dist, 0, p.pos.z] });
          for (let i = 0; i < 600; i++) { e.pos.set(p.pos.x + dist, 0, p.pos.z); e.vel.set(0, 0, 0); game.step(); }
          return game.audio.plays[name] ?? 0;
        };
        const n = await beats(2.5), f = await beats(9);
        const music = h.file(dir, 'music.js') !== h.file(ctx.first, 'music.js');
        return ok(music && n > 0 && n > f * 1.2, `music changed ${music}; ${name} in 10 s: ${n} with a zombie 2.5 away, ${f} at 9`);
      },
    }],
  },
  {
    id: 'harvest-bug', picks: ['plot'],
    prep(dir) {
      const f = join(dir, 'systems/gameplay/harvest.js');
      const src = readFileSync(f, 'utf8');
      // a person's half-finished edit: crop quality that no crop has
      const out = src.replace(/(g\.state\.score\s*\+=)/, 'const bonus = crop.data.quality.level;\n    $1');
      if (out === src) throw new Error('harvest-bug: the prep did not apply');
      writeFileSync(f, out);
    },
    turns: [{
      say: 'The game freezes when I harvest a crop. Can you fix it?',
      async check(dir, h, ctx) {
        const s = await h.play(dir, { seconds: 60 });
        const a = h.file(ctx.first, 'systems/gameplay/harvest.js').split('\n'), b = h.file(dir, 'systems/gameplay/harvest.js').split('\n');
        const changed = b.filter((l) => !a.includes(l)).length + a.filter((l) => !b.includes(l)).length;
        return ok(!s.errors.length && (s.events.harvest ?? 0) > 0 && changed <= 6, `errors ${s.errors.length}, harvests ${s.events.harvest ?? 0}, lines changed in harvest.js ${changed}`);
      },
    }],
  },
  {
    id: 'key-maze', picks: ['crawl'],
    turns: [{
      say: 'Make the maze bigger, with 3 keys hidden in it and a locked exit door that only opens once you have all 3 keys.',
      async check(dir, h) {
        const { game } = await h.open(dir);
        const walls = game.count('wall');
        const isKey = (e) => /key/i.test(e.prefab);
        const keys = [...game.world.entities.values()].filter(isKey);
        const exit = [...game.world.entities.values()].find((e) => e.has('goal') || /exit/i.test(e.prefab));
        if (keys.length !== 3 || !exit) return ok(false, `keys ${keys.length}, exit ${!!exit}, walls ${walls}`);
        const door = [...game.world.entities.values()].find((e) => /door|gate|lock/i.test(e.prefab) && e !== exit);
        const go = (e, n = 20) => { game.player.pos.set(e.pos.x, game.player.pos.y, e.pos.z); game.player.vel.set(0, 0, 0); for (let i = 0; i < n; i++) game.step(); };
        // with no keys: the exit's door stays (or, with no door, the exit does nothing)
        // beside the door, on the side away from the exit (standing in it could count as reaching the exit)
        const beside = (d) => { let v = { x: d.pos.x - exit.pos.x, z: d.pos.z - exit.pos.z }; if (Math.hypot(v.x, v.z) < 0.01) v = { x: 1, z: 0 }; const l = Math.hypot(v.x, v.z); const r = (d.radius ?? 1) + game.player.radius + 0.3; return { pos: { x: d.pos.x + (v.x / l) * r, z: d.pos.z + (v.z / l) * r } }; };
        go(door ? beside(door) : exit, 30);
        const lockedEarly = door ? game.world.entities.has(door.id) && !game.over : !game.over;
        for (const k of keys) go(k);
        if (door && game.world.entities.has(door.id)) go(beside(door), 30);
        go(exit, 60);
        return ok(walls > 54 && lockedEarly && game.over && !/lose|lost|dead/i.test(game.over), `walls ${walls}, ${door ? `door ${door.prefab}` : 'no door'}: locked with no keys ${lockedEarly}; with 3 keys at the exit: ${game.over ?? 'nothing'}`);
      },
    }],
  },
  {
    id: 'brick-hud', picks: ['bricks'],
    turns: [{
      say: 'Show a countdown timer and my best score on screen, and when the game ends show a big GAME OVER with my final score.',
      async check(dir, h) {
        const { game } = await h.open(dir);
        const b = h.bot('auto');
        for (let i = 0; i < 2 * 60; i++) { b(game); game.step(); }
        const tk = hudKey(game, /time|timer|clock|left/i), bk = hudKey(game, /best|high/i);
        // seconds, from 87 or "1:27"
        const secs = (v) => String(v ?? '').split(':').reduce((a, x) => a * 60 + Number(x), 0);
        const t0 = secs(game.hud.values[tk]);
        for (let i = 0; i < 5 * 60; i++) { b(game); game.step(); }
        const ticking = tk && secs(game.hud.values[tk]) < t0;
        for (let i = 0; i < 400 * 60 && !game.over; i++) game.step();
        const score = game.state.score ?? 0;
        const msg = game.hud.messages.map((m) => m.text).join(' | ');
        const big = /game over/i.test(msg) && msg.includes(String(Math.round(score)));
        game.restart();
        for (let i = 0; i < 60; i++) game.step();
        const kept = bk && Number(game.hud.values[bk]) >= score && score > 0;
        return ok(ticking && big && kept, `timer ${tk ?? 'none'} ticking ${!!ticking}; ended ${game.over ?? '(restarted)'}; message "${msg.slice(0, 60)}" (score ${score}); best ${bk ?? 'none'} after restart ${bk ? game.hud.values[bk] : '-'}`);
      },
    }],
  },
  {
    id: 'lighthouse', picks: [],
    turns: [{
      say: "a game where you're a lighthouse keeper at night: turn your light beam to guide boats safely past the rocks into the harbor",
      look: true,
      async check(dir, h) {
        let s;
        // the game's own bot (bot.js), else game.json bot, else auto: a game no stock bot can play should have one
        try { s = await h.play(dir, { seconds: 90 }); } catch (e) { return ok(false, `does not load: ${String(e.message).slice(0, 200)}`); }
        const m = JSON.parse(h.file(dir, 'game.json'));
        const moves = (m.systems ?? []).filter((x) => x.startsWith('systems/move/')).length;
        const rules = (m.systems ?? []).filter((x) => x.startsWith('systems/gameplay/')).length;
        const kinds = Object.keys(await h.prefabs(dir)).length;
        const happens = (s.state.score ?? 0) > 0 || Object.values(s.events).some((v) => v > 0);
        return ok(!s.errors.length && !s.problems.length && moves === 1 && rules >= 2 && kinds >= 4 && happens, `errors ${s.errors.length}, problems ${s.problems.length}, move systems ${moves}, rules ${rules}, prefabs ${kinds}, events ${JSON.stringify(s.events)}`);
      },
    }],
  },
];
