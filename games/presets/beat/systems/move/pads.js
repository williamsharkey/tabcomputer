// A lane's pad squashes while its key is held.
export default function pads(g) {
  g.each('pad', (pad) => {
    const down = g.input.held(`lane${pad.data.lane}`);
    pad.scale.set(1, down ? 0.4 : 1, 1);
  });
}
