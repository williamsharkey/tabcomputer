// The text play.mjs and tabcomputer's `game test` print for a headless run
// (docs/GAMESTUDIO.md "Testing"): the same words in both places, so a skill
// written against one reads the other.
/** JSON with numbers to 2 decimals: float noise (55.000000000000284) costs an agent tokens and reads as a bug */
const short = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isInteger(x) ? Math.round(x * 100) / 100 : x));

export function report(r) {
  const lines = [];
  lines.push(`${r.id}: ${r.t}s of game time, ${r.simSpeed}× real time${r.over ? `, ended: ${r.over}` : ''}`);
  if (r.problems.length) lines.push(`PROBLEMS (${r.problems.length}):\n  ${r.problems.join('\n  ')}`);
  if (r.errors.length) lines.push(`ERRORS (${r.errors.length} kinds):\n  ${r.errors.map((e) => `×${e.count} ${e.message}${e.where ? ` @ ${e.where}` : ''}`).join('\n  ')}`);
  if (r.quarantined.length) lines.push(`turned off: ${r.quarantined.join(', ')}`);
  lines.push(`state: ${short(r.state)}`);
  if (r.saved && Object.keys(r.saved).length) lines.push(`saved: ${short(r.saved)}`);
  lines.push(`entities: ${JSON.stringify(r.entities)}`);
  lines.push(`events: ${JSON.stringify(r.events)}   sounds: ${JSON.stringify(r.sfx)}${r.fx && Object.keys(r.fx).length ? `   fx: ${JSON.stringify(r.fx)}` : ''}`);
  lines.push(`player: ${JSON.stringify(r.player)}, moved ${r.travel}   hud: ${JSON.stringify(r.hud)}`);
  if (r.look) {
    lines.push(`view at the start: ${r.look.parts.slice(0, 4).map(([k, s]) => `${k} ${Math.round(s * 100)}%`).join(' · ')}`);
    for (const w of r.look.warnings) lines.push(`WARNING: ${w}`);
  }
  if (r.draws !== null && r.draws !== undefined && r.render) lines.push(`render: ${r.render.meshes} meshes, ${r.render.triangles} triangles, ${r.draws} draw calls total, ${r.programs} shader programs`);
  const watches = (r.signals ?? []).filter((l) => l.startsWith('watches:'));
  if (watches.length) lines.push(`watches fired: ${watches.length}\n  ${watches.slice(-5).join('\n  ')}`);
  // the verdict last, so nobody needs `; echo $?`
  const np = r.problems?.length ?? 0, ne = r.errors?.length ?? 0;
  lines.push(np || ne ? `FAILED (exit 1): ${np} problems, ${ne} errors` : r.look?.warnings?.length ? 'OK (exit 0), but fix the WARNINGs' : 'OK (exit 0)');
  return lines.join('\n');
}
