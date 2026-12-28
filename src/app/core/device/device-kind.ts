/** What the user holds: the wallet question and its texts depend on it, not on the window width. */
export type DeviceKind = 'phone' | 'tablet' | 'computer';

/**
 * Short side of the screen, in CSS pixels, below which a touch device is a phone. Phones measure up to about
 * 430 and tablets from about 744, so a phone turned sideways is still a phone.
 */
export const PHONE_MAX_SHORT_SIDE_PX = 600;

/**
 * A touch screen as the main pointer is a phone or a tablet, by the short side of the screen; anything else is a
 * computer. The screen, not the window: a narrow window on a computer is still a computer.
 */
export function deviceKind(win: Window = window): DeviceKind {
  const touch = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  if (!touch) {
    return 'computer';
  }
  const shortSide = Math.min(win.screen?.width ?? 0, win.screen?.height ?? 0);
  return shortSide > 0 && shortSide < PHONE_MAX_SHORT_SIDE_PX ? 'phone' : 'tablet';
}
