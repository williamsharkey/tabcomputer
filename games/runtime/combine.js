// Combining presets (docs/GAMESTUDIO.md "The wall"): the base game plus the rules
// of the others, as one self-contained folder an agent can keep editing. No model
// is involved: this is the mechanical first step, done in milliseconds, before the
// master agent writes the glue the prompt asks for.
//
// What the combined game takes:
//   from the base: everything (movement, camera, inputs, level, HUD, music, style)
//   from each other game: its gameplay and HUD systems (renamed <id>-<name>.js) except its clock
//   (systems/gameplay/timer.js: one clock per game, the base's, or a ring's 45 s ends a farm), its
//   prefabs (not its player or ground), its sounds, tunables and state it adds,
//   and its level as a function in setup.js that skips a second player or ground.
// Conflicts (the same tunable, prefab or sound name) keep the base's and are listed
// in game.json `combined.conflicts` for the agent.

/**
 * game: { manifest, prefabs, sfx, music, style, files: { 'setup.js': text, 'systems/...': text } }
 * Returns { files: { rel: text }, manifest, conflicts }.
 */
export function combine(base, others) {
  const m = JSON.parse(JSON.stringify(base.manifest));
  const conflicts = [];
  const prefabs = { ...base.prefabs };
  const sfx = { ...base.sfx };
  const files = {};
  m.tunables = { ...(m.tunables ?? {}) };
  m.state = { ...(m.state ?? {}) };
  m.inputs = { ...(m.inputs ?? {}) };
  m.systems = [...(m.systems ?? [])];
  m.tags = [...new Set([...(m.tags ?? [])])];
  for (const rel of base.manifest.systems ?? []) files[rel] = base.files[rel];
  const setups = [[base.manifest.id, base.files['setup.js'] ?? 'export default function setup(g) {}', true]];
  for (const o of others) {
    const id = o.manifest.id;
    for (const [k, v] of Object.entries(o.manifest.tunables ?? {})) {
      if (k in m.tunables && m.tunables[k] !== v) conflicts.push(`tunable ${k}: ${base.manifest.id} ${m.tunables[k]}, ${id} ${v} (kept ${m.tunables[k]})`);
      else m.tunables[k] = v;
    }
    for (const [k, v] of Object.entries(o.manifest.state ?? {})) if (!(k in m.state)) m.state[k] = v;
    for (const [k, v] of Object.entries(o.manifest.inputs ?? {})) if (!(k in m.inputs)) m.inputs[k] = v;
    for (const [k, v] of Object.entries(o.prefabs ?? {})) {
      const tags = v?.tags ?? [];
      if (tags.includes('player') || tags.includes('ground')) continue;
      if (k in prefabs) { if (JSON.stringify(prefabs[k]) !== JSON.stringify(v)) conflicts.push(`prefab ${k}: kept ${base.manifest.id}'s`); continue; }
      prefabs[k] = v;
    }
    for (const [k, v] of Object.entries(o.sfx ?? {})) if (!(k in sfx)) sfx[k] = v;
    for (const rel of o.manifest.systems ?? []) {
      const m2 = /^systems\/(gameplay|ui)\/(.+)$/.exec(rel);
      if (!m2) continue; // its movement stays with it: one movement scheme per game
      if (rel === 'systems/gameplay/timer.js') continue; // its clock too: one clock per game
      const to = `systems/${m2[1]}/${id}-${m2[2]}`;
      // the file's own first comment stays first (game info shows it), with where it came from
      const said = o.files[rel].split('\n').find((l) => l.trim().startsWith('//'))?.trim().replace(/^\/\/\s*/, '');
      files[to] = `// ${said ? `${said} ` : ''}(From ${o.manifest.title ?? id}, ${rel}.)\n${o.files[rel]}`;
      m.systems.push(to);
    }
    m.tags = [...new Set([...m.tags, ...(o.manifest.tags ?? [])])];
    setups.push([id, o.files['setup.js'] ?? 'export default function setup(g) {}', false]);
  }
  // HUD systems last, so they show what the rules did this step
  m.systems = [...m.systems.filter((s) => !s.startsWith('systems/ui/')), ...m.systems.filter((s) => s.startsWith('systems/ui/'))];
  m.id = [base.manifest.id, ...others.map((o) => o.manifest.id)].join('-').slice(0, 40);
  m.title = [base.manifest.title, ...others.map((o) => o.manifest.title)].join(' + ');
  m.goal = [base.manifest.goal, ...others.map((o) => o.manifest.goal)].filter(Boolean).join(' Also: ');
  m.combined = { base: base.manifest.id, from: others.map((o) => o.manifest.id), conflicts };
  delete m.bot;

  files['game.json'] = JSON.stringify(m, null, 2) + '\n';
  files['prefabs.js'] = `// Art, from ${[base.manifest.id, ...others.map((o) => o.manifest.id)].join(', ')}. Colors are palette indexes (style.json).\nexport default ${JSON.stringify(prefabs, null, 2)};\n`;
  files['sfx.js'] = `export default ${JSON.stringify(sfx, null, 2)};\n`;
  if (base.music) files['music.js'] = `export default ${JSON.stringify(base.music, null, 2)};\n`;
  files['style.json'] = JSON.stringify(base.style ?? {}, null, 2) + '\n';
  files['setup.js'] = combinedSetup(setups);
  return { files, manifest: m, conflicts };
}

/** One setup.js: each game's level as a function; the others skip a second player or ground and key their spawns by game. */
export function combinedSetup(setups) {
  const fn = (id) => `setup_${id.replace(/[^a-z0-9]/gi, '_')}`;
  // each level in its own scope, so two games' helper names don't collide
  const bodies = setups.map(([id, text]) => {
    const renamed = String(text).replace(/export\s+default\s+function\s*([\w$]*)\s*\(/, (all, name) => `const __level = function ${name || 'setup'}(`);
    if (renamed === text) throw new Error(`${id}/setup.js: expected "export default function setup(g) { ... }"`);
    return `// The level of ${id}\nconst ${fn(id)} = (() => {\n${renamed.trim()}\nreturn __level;\n})();\n`;
  });
  const [baseId] = setups[0];
  const extras = setups.slice(1).map(([id]) => `  extra(g, '${id}', ${fn(id)});`).join('\n');
  return `// Level: ${setups.map(([id]) => id).join(' + ')}. The first is the base; the others add their things.
${bodies.join('\n')}
// Another game's level, without a second player or ground; its keys get its name.
function extra(g, id, setup) {
  const spawn = g.spawn;
  g.spawn = (prefab, spec = {}) => {
    // its player and ground were left out of the combined prefabs: skip spawning them
    const tags = g.prefabs[prefab]?.tags;
    if (!tags || tags.includes('player') || tags.includes('ground')) return null;
    return spawn.call(g, prefab, { ...spec, key: spec.key ? \`\${id}:\${spec.key}\` : undefined });
  };
  try { setup(g); } finally { g.spawn = spawn; }
}

export default function setup(g) {
  ${fn(baseId)}(g);
${extras}
}
`;
}
