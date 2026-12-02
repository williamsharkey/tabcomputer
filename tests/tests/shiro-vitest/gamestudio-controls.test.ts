/**
 * Game Studio's shared controls (games/runtime/controls.js) and what games keep
 * (g.saved), headless in linkedom: the keys card from game.json inputs, the
 * touch sticks and buttons setting Input.virtual, Play again, the portrait camera.
 */
import { describe, it, expect } from 'vitest';
import { parseHTML } from 'linkedom';
// @ts-ignore plain JS modules
import { openGame } from '../../../games/tools/node.mjs';
// @ts-ignore
import { Controls, describeControls, View } from '../../../games/runtime/index.js';

const PRESETS = decodeURIComponent(new URL('../../../games/presets/', import.meta.url).pathname);
const page = () => { const { document } = parseHTML('<!doctype html><html><body><div id="hud"></div></body></html>'); return { document, hud: document.getElementById('hud') }; };
const pointer = (doc: any, el: any, type: string, x = 0, y = 0) => { const e = doc.createEvent('Event'); e.initEvent(type, true, true); Object.assign(e, { pointerId: 1, clientX: x, clientY: y }); el.dispatchEvent(e); };

describe('shared controls', () => {
  it('game.json inputs read as a player says them, labelled with the action', () => {
    expect(describeControls({ move: 'wasd|arrows', dig: 'space', trap: 'e', fire: 'mouse' }, { trap: 'Set trap' })).toEqual([
      { action: 'move', label: 'Move', keys: 'WASD / arrows', axis: true },
      { action: 'dig', label: 'Dig', keys: 'Space', axis: false },
      { action: 'trap', label: 'Set trap', keys: 'E', axis: false },
      { action: 'fire', label: 'Fire', keys: 'click', axis: false },
    ]);
  });

  it('the card shows the goal and the keys, and fades once the player moves', async () => {
    const { document, hud } = page();
    const { game } = await openGame(`${PRESETS}mower`, { render: false });
    const c = new Controls(game, { document, parent: hud, touch: false });
    const card = document.querySelector('.tg-hint') as any;
    expect(card.textContent).toContain(game.manifest.goal);
    expect(card.textContent).toContain('WASD / arrows');
    expect(card.style.opacity).toBe('1');
    game.input.down.add('KeyD');
    for (let i = 0; i < 120; i++) { game.step(); c.update(); }
    expect(card.style.opacity).toBe('0');
  });

  it('on a touch screen: a stick moves the player, a button holds its action', async () => {
    const { document, hud } = page();
    const { game } = await openGame(`${PRESETS}mower`, { render: false });
    const c = new Controls(game, { document, parent: hud, touch: true });
    expect((document.querySelector('.tg-touch') as any).style.display).toBe('block');
    const stick = document.querySelector('.tg-stick-move');
    const x0 = game.player.pos.x;
    // linkedom has no layout: the stick's box is at 0,0, 112 wide, so its centre is 56,56
    pointer(document, stick, 'pointerdown', 56, 56);
    pointer(document, stick, 'pointermove', 106, 56);
    expect(game.input.axis('move').x).toBeGreaterThan(0.8);
    for (let i = 0; i < 60; i++) game.step();
    expect(game.player.pos.x).toBeGreaterThan(x0 + 1);
    pointer(document, stick, 'pointerup');
    expect(game.input.axis('move')).toEqual({ x: 0, y: 0 });
    const boost = document.querySelector('.tg-btn-boost') as any;
    expect(boost.textContent).toBe('Boost');
    pointer(document, boost, 'pointerdown');
    game.step();
    expect(game.input.held('boost')).toBe(true);
    pointer(document, boost, 'pointerup');
    expect(game.input.held('boost')).toBe(false);
    c.dispose();
    expect(document.querySelector('.tg-controls')).toBe(null);
  });

  it('Play again shows when the game ends and starts it over', async () => {
    const { document, hud } = page();
    const { game } = await openGame(`${PRESETS}mower`, { render: false });
    const c = new Controls(game, { document, parent: hud, touch: false });
    const again = document.querySelector('.tg-again') as any;
    c.update();
    expect(again.style.display).toBe('none');
    game.end('time up');
    c.update();
    expect(again.style.display).toBe('block');
    const click = document.createEvent('Event'); click.initEvent('click', true, true);
    again.dispatchEvent(click);
    expect(game.over).toBe(null);
  });
});

describe('g.saved', () => {
  it('survives a restart and goes to the store when it changes', async () => {
    let stored: string | null = JSON.stringify({ best: 4 });
    const store = { load: () => stored, save: (j: string) => { stored = j; } };
    const { game } = await openGame(`${PRESETS}mower`, { render: false, store });
    expect(game.saved.best).toBe(4);
    game.saved.best = 9;
    for (let i = 0; i < 31; i++) game.step();
    expect(JSON.parse(stored!).best).toBe(9);
    game.restart();
    expect(game.saved.best).toBe(9);
    expect(game.stats().saved).toEqual({ best: 9 });
  });
});

describe('the camera on a phone', () => {
  it('a tall view widens the field of view so the level keeps its width; a wide one keeps 60°', () => {
    const v = new View({});
    v.fit(16 / 9);
    expect(v.camera.fov).toBe(60);
    v.fit(390 / 844);
    expect(v.camera.fov).toBeGreaterThan(90);
    expect(v.camera.fov).toBeLessThanOrEqual(100);
  });
});

describe('what the player sees at the start (game test)', () => {
  it('no preset starts badly; a wall right in front of a first-person player is a warning', async () => {
    const { readdirSync } = await import('node:fs');
    for (const id of readdirSync(PRESETS).filter((d) => !d.includes('.'))) {
      const { game } = await openGame(`${PRESETS}${id}`, {});
      expect(game.firstLook().warnings, id).toEqual([]);
    }
    const { game } = await openGame(`${PRESETS}crawl`, {});
    const p = game.player;
    game.spawn('wall', { pos: [p.pos.x + Math.sin(p.rot.y) * 1.2, 0, p.pos.z + Math.cos(p.rot.y) * 1.2] });
    expect(game.firstLook().warnings.join()).toMatch(/right in front of the camera/);
  });
});

describe('g.fx (game feel the runtime draws)', () => {
  it('bursts, shakes and flashes are counted, fade on their own, and never change the game', async () => {
    const { game: a } = await openGame(`${PRESETS}horde`, { render: false });
    const { game: b } = await openGame(`${PRESETS}horde`, { render: false });
    a.fx.burst(a.player, { n: 10 }); a.fx.shake(0.4); a.fx.flash('#f00');
    expect(a.fx.parts.length).toBe(10);
    expect(a.fx.offset()).not.toBe(null);
    for (let i = 0; i < 60; i++) { a.step(); b.step(); }
    expect(a.fx.parts.length).toBe(0);
    expect(a.fx.offset()).toBe(null);
    expect(a.stats().fx).toEqual({ burst: 1, shake: 1, flash: 1 });
    expect(a.stats().state).toEqual(b.stats().state);
    expect(a.player.pos.toArray()).toEqual(b.player.pos.toArray());
  });
});
