/**
 * Menu bar popovers stay inside the page (src/desktop/popover-place.ts). With
 * the menu bar hidden (sd-terminal-only, Garden Studio's pane) the globe's
 * rect is all zeros, and the network popover used to open at x = -272.
 */
import { describe, expect, it } from 'vitest';
import { popoverPosition } from '../../../src/desktop/popover-place';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height });

describe('popoverPosition', () => {
  it('lines up under a visible anchor, right edges together', () => {
    expect(popoverPosition(rect(1400, 4, 24, 22), 280, 1440)).toEqual({ top: 32, right: 8 });
    expect(popoverPosition(rect(1000, 4, 24, 22), 280, 1440)).toEqual({ top: 32, right: 408 });
  });

  it('centers near the top when the anchor is hidden (zero rect)', () => {
    const { top, right } = popoverPosition(rect(0, 0, 0, 0), 280, 761);
    const left = 761 - right - 280;
    expect(top).toBe(12);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  });

  it('never runs past the left edge for an anchor near it', () => {
    const { right } = popoverPosition(rect(20, 4, 24, 22), 280, 761);
    expect(761 - right - 280).toBe(8);
  });

  it('keeps the margin in a page narrower than the popover', () => {
    expect(popoverPosition(rect(0, 0, 0, 0), 280, 200).right).toBe(8);
    expect(popoverPosition(rect(150, 4, 24, 22), 280, 200).right).toBe(8);
  });
});
