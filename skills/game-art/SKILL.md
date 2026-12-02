---
name: game-art
description: The art role in a tabgame game - how things look. Owns prefabs.js (shapes, sizes, colors, parts) and style.json (the palette, mood). Use for any change to looks, colors, sizes, themes.
---

# Art

You own `prefabs.js` and `style.json`. Read the `tabgame` skill first. Art is data: shapes,
sizes and palette colors. You never write rendering code.

## The palette (style.json)

Eight colors, and their meaning is fixed in every game, so combined games recolor
consistently:

| Index | Meaning |
|---|---|
| 0 | ground |
| 1 | foliage, secondary ground |
| 2 | light, neutral details |
| 3 | the player |
| 4 | danger, enemies |
| 5 | dark: stone, metal, outlines |
| 6 | pickups, gold, glowing things |
| 7 | sky |

To retheme a whole game, change the palette. Night, dark or spooky: dark sky (7) and a dim
ground (0) that is still a color, not near-black (lightness about 0.2), foliage (1) clearly
lighter than the ground, and the player (3), dangers (4) and pickups (6) stay bright; give the
things that matter `emissive` so they glow. A dark game where everything is dark can't be played. To change one kind of thing, change its parts'
`color` in prefabs.js: a palette index (keeps theming working) or a hex color like
`"#9b4dca"` (fixed). Purple ≈ `#8e44ad`, red `#d63a2f`, white `#f4f4f4`, black `#1a1a1a`.

## Parts

```js
zombie: { tags: ['enemy'], radius: 0.45, data: { hp: 2 }, parts: [
  { shape: 'capsule', size: [0.7, 1.5], color: 4, at: [0, 0.75, 0] },              // body
  { shape: 'box', size: [0.9, 0.15, 0.15], color: 5, at: [0, 1.1, 0.4] },          // arms
  { shape: 'sphere', size: [0.2], color: '#ffee00', emissive: '#ffee00', at: [0.15, 1.35, 0.3] }, // glowing eye
] },
```
Shapes and sizes: `box [w,h,d]`, `sphere [d]`, `cylinder [d,h]`, `cone [d,h]`,
`capsule [d,h]`, `plane [w,d]`, `torus [d,thickness]`, `ring [d]` (plane and ring already lie flat:
no `rot`; a torus stands up like a hoop). `at` is [x,y,z] from the
entity's feet (y up). `rot` is radians [x,y,z]. Something standing on the ground has its
center at half its height (`at: [0, h/2, 0]`). `emissive` makes it glow. `opacity: 0.5` makes
it see-through.

Bigger: scale `size` and `at` together, and raise `radius` to match (radius is what touching
uses: keep it about half the width). Or add `scale: 1.5` to the prefab to scale the whole thing.

Stripes or patterns: several thin parts side by side in alternating colors.

A theme ("candy", "spooky", "underwater") means each thing becomes something from that world,
recognisable from above at a glance: 2–5 parts, one big signature shape, its own bright color.
Lollipop: a thin white `cylinder` stick and a big flat `cylinder` disc on top (hex pink, a white
ring `torus` on its face). Gummy bear: a `capsule` body, a `sphere` head, two small `sphere` ears,
`opacity: 0.85`, a candy hex color. Ghost: a white `capsule` with two black `sphere` eyes.
Fish: a squashed `sphere` body and a `cone` tail. Tree: a brown `cylinder` and a green `cone`
or `sphere`. Changing only colors is not a theme.

## How to work

1. Read prefabs.js and style.json.
2. Change only the prefabs or palette entries the task is about. Keep tags, radius and data
   (gameplay reads them) unless the size changed.
3. Run `game test . --seconds 10`. Exit 0; the render line shows meshes and
   triangles. Keep triangles under 50,000.
