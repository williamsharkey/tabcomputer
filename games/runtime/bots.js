// tabgame bots (docs/GAMESTUDIO.md): players made of input, so any game that uses
// named actions can be played headlessly. They steer with the `move` axis (up is
// -z) and press the other buttons now and then.

function steer(g, from, to, away = false) {
  let dx = to.x - from.x, dz = to.z - from.z;
  if (away) { dx = -dx; dz = -dz; }
  const l = Math.hypot(dx, dz) || 1;
  g.input.set('move', { x: dx / l, y: -dz / l });
}

/** Buttons the game binds, other than axes. */
const buttonsOf = (g) => Object.keys(g.input.bindings.buttons);

export const bots = {
  /** Sits still. */
  idle: () => (g) => { g.input.clear(); },
  /** A new direction every 0.5–2 s; presses a button now and then. */
  wander: ({ press = 0.04 } = {}) => {
    let until = 0;
    return (g) => {
      if (g.t >= until) {
        const a = g.random(0, Math.PI * 2);
        g.input.set('move', { x: Math.cos(a), y: Math.sin(a) });
        until = g.t + g.random(0.5, 2);
      }
      for (const b of buttonsOf(g)) g.input.set(b, g.rand() < press);
    };
  },
  /** Toward the nearest entity with `tag` (pickups, goals, grass...). */
  seek: ({ tag = 'pickup', press = 0.04 } = {}) => (g) => {
    const p = g.player; if (!p) return;
    const t = g.nearest(p, tag);
    if (t) steer(g, p.pos, t.pos); else g.input.set('move', { x: 0, y: 0 });
    for (const b of buttonsOf(g)) g.input.set(b, g.rand() < press);
  },
  /** Away from the nearest `tag`. */
  flee: ({ tag = 'enemy' } = {}) => (g) => {
    const p = g.player; if (!p) return;
    const t = g.nearest(p, tag);
    if (t) steer(g, p.pos, t.pos, true);
  },
  /**
   * The default: away from an enemy closer than 3, else toward the nearest
   * pickup or goal, else wander; buttons pressed now and then.
   */
  auto: ({ press = 0.05, danger = 3 } = {}) => {
    const w = bots.wander({ press: 0 });
    return (g) => {
      const p = g.player;
      if (!p) return w(g);
      const foe = g.nearest(p, 'enemy', danger);
      const want = foe ? null : (g.nearest(p, 'pickup') ?? g.nearest(p, 'goal') ?? g.nearest(p, 'target'));
      if (foe) steer(g, p.pos, foe.pos, true);
      else if (want) steer(g, p.pos, want.pos);
      else w(g);
      for (const b of buttonsOf(g)) g.input.set(b, g.rand() < press);
    };
  },
};

/**
 * The bot that plays this game when none is named: its own bot.js, else game.json `bot`
 * ("seek:sheep"), else auto.
 */
export function defaultBot(game) {
  if (game.botFn) return (g) => { try { g.botFn(g); } catch { /* a broken bot.js plays nothing */ } };
  const [name, tag] = String(game.manifest.bot ?? 'auto').split(':');
  return botFor(name, tag ? { tag } : {});
}

export function botFor(name = 'auto', opts = {}) {
  // the game's own bot.js (plain `game test` already plays with it)
  if (name === 'game' || /^(\.\/)?bot(\.js)?$/.test(name)) return (g) => g.botFn?.(g);
  const make = bots[name];
  if (!make) throw new Error(`no bot "${name}" (${Object.keys(bots).join(', ')}, or game: bot.js, which plain \`game test\` already uses)`);
  return make(opts);
}
