// Cut-off chips fall and are cleared away after a moment.
export default function chips(g) {
  g.each('chip', (c) => { if (c.age > 1.5) g.remove(c); });
}
