// The text play.mjs and tabcomputer's `game test` print for a headless run
// (docs/GAMESTUDIO.md "Testing"): the same words in both places, so a skill
// written against one reads the other.
export function report(r) {
  const lines = [];
  lines.push(`${r.id}: ${r.t}s of game time, ${r.simSpeed}× real time${r.over ? `, ended: ${r.over}` : ''}`);
  if (r.problems.length) lines.push(`PROBLEMS (${r.problems.length}):\n  ${r.problems.join('\n  ')}`);
  if (r.errors.length) lines.push(`ERRORS (${r.errors.length} kinds):\n  ${r.errors.map((e) => `×${e.count} ${e.message}${e.where ? ` @ ${e.where}` : ''}`).join('\n  ')}`);
  if (r.quarantined.length) lines.push(`turned off: ${r.quarantined.join(', ')}`);
  lines.push(`state: ${JSON.stringify(r.state)}`);
  lines.push(`entities: ${JSON.stringify(r.entities)}`);
  lines.push(`events: ${JSON.stringify(r.events)}   sounds: ${JSON.stringify(r.sfx)}`);
  lines.push(`player: ${JSON.stringify(r.player)}, moved ${r.travel}   hud: ${JSON.stringify(r.hud)}`);
  if (r.draws !== null && r.draws !== undefined && r.render) lines.push(`render: ${r.render.meshes} meshes, ${r.render.triangles} triangles, ${r.draws} draw calls total, ${r.programs} shader programs`);
  const watches = (r.signals ?? []).filter((l) => l.startsWith('watches:'));
  if (watches.length) lines.push(`watches fired: ${watches.length}\n  ${watches.slice(-5).join('\n  ')}`);
  return lines.join('\n');
}
