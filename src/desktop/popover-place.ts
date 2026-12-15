/**
 * Where a menu bar popover goes: under its anchor, right edges lined up, kept
 * inside the page. When the anchor isn't laid out (the menu bar is hidden, as
 * in `sd-terminal-only` or an embedding host's pane), the popover is centered
 * near the top of the page instead of lining up with a zero rect, which put
 * it almost entirely past the left edge.
 */

export interface AnchorRect { top: number; right: number; bottom: number; left: number; width: number; height: number }

const MARGIN = 8;

/** `top` and `right` (CSS px, for a `position: fixed` popover) */
export function popoverPosition(anchor: AnchorRect, popWidth: number, viewWidth: number): { top: number; right: number } {
  const shown = anchor.width > 0 || anchor.height > 0;
  const maxRight = Math.max(MARGIN, viewWidth - popWidth - MARGIN);
  if (!shown) return { top: MARGIN + 4, right: Math.max(MARGIN, Math.round((viewWidth - popWidth) / 2)) };
  const right = Math.max(MARGIN, viewWidth - anchor.right - MARGIN);
  return { top: anchor.bottom + 6, right: Math.min(right, maxRight) };
}

/** Place an attached popover `p` for `anchor` (call after it's in the page, so its width is known) */
export function placePopover(p: HTMLElement, anchor: HTMLElement): void {
  const { top, right } = popoverPosition(anchor.getBoundingClientRect(), p.offsetWidth || 280, window.innerWidth);
  p.style.top = `${top}px`;
  p.style.right = `${right}px`;
}
