// Crops grow over growTime seconds; a grown crop is ready to pick.
export default function grow(g, dt) {
  g.each('crop', (c) => {
    if (c.has('pickup')) return;
    c.data.grow += dt;
    const k = Math.min(1, c.data.grow / g.tune.growTime);
    c.scale.set(0.2 + 0.8 * k, 0.2 + 0.8 * k, 0.2 + 0.8 * k);
    if (k === 1) { c.tags.add('pickup'); g.sfx('ripe'); g.emit('ripe', c); }
  });
}
