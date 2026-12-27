// js/touch.js
// Per-touch keypad tap recognizer (DOM-free pure state machine).
//
// Why this exists:
//  - On iOS standalone PWAs, touchstart + preventDefault() defeats WebKit's
//    double-tap-zoom gesture deferral (WebKit bug 246313), preventing dropped
//    rapid taps (4+4+4 -> 44/++).
//  - Dispatching immediately on touchstart, however, causes accidental input
//    whenever the user swipes up from the bottom of an iPhone to go Home:
//    the thumb lands on the bottom-center key (EE -> ×10^), firing touchstart
//    before iOS's system Home gesture takes over and sends touchcancel.
//  - Tracking each active touch independently by touch.identifier and
//    dispatching on touchend (only if not cancelled, not swiped beyond
//    maxMove, and still on the starting key) solves both problems at once:
//      1. Overlapping multi-finger taps have independent entries (no clobber).
//      2. Home-indicator swipes (touchcancel, upward swipe, or app background)
//         never trigger a key.

export const MAX_TAP_MOVE = 24;   // px: generous for fast thumb roll, rejects swipes
export const GAP_SLOP = 2;        // px: tolerates lifting on the 1px grid gap

export function pointInRect(x, y, rect, slop = 0) {
  return !!rect
    && x >= rect.left - slop
    && x <= rect.right + slop
    && y >= rect.top - slop
    && y <= rect.bottom + slop;
}

export class KeypadTouchTracker {
  constructor({ maxMove = MAX_TAP_MOVE, gapSlop = GAP_SLOP } = {}) {
    this.maxMove = maxMove;
    this.gapSlop = gapSlop;
    this.active = new Map(); // touch.identifier -> { keyId, btn, startX, startY }
  }

  get(id) {
    return this.active.get(id) ?? null;
  }

  // Record a finger landing on a key. Returns the previously tracked button
  // for this touch id (if any) so the caller can clear stale pressed state.
  start(id, keyId, btn, x, y) {
    const prev = this.active.get(id)?.btn ?? null;
    if (!keyId || !btn) {
      this.active.delete(id);
      return prev;
    }
    this.active.set(id, { keyId, btn, startX: x, startY: y });
    return prev;
  }

  // Cancel the touch if the finger swipes beyond maxMove, moves onto another
  // key, or leaves the starting key's rect (beyond a small move slop).
  // Returns the cancelled button (if any) so the caller can clear its highlight.
  move(id, x, y, currentBtn, startBtnRect) {
    const rec = this.active.get(id);
    if (!rec) return null;
    const movedTooFar = Math.hypot(x - rec.startX, y - rec.startY) > this.maxMove;
    const onOtherBtn = !!currentBtn && currentBtn !== rec.btn;
    const outsideBtn = currentBtn !== rec.btn
      && !pointInRect(x, y, startBtnRect, this.gapSlop * 2);
    if (movedTooFar || onOtherBtn || outsideBtn) {
      this.active.delete(id);
      return rec.btn;
    }
    return null;
  }

  // Finish a touch on touchend. Returns { keyId, btn, fire } or null if unknown.
  // fire === true only when the touch stayed within maxMove and ended on the
  // same key (or on the 1px grid gap immediately adjacent to it, not another key).
  end(id, x, y, endBtn, startBtnRect) {
    const rec = this.active.get(id);
    if (!rec) return null;
    this.active.delete(id);
    const movedTooFar = Math.hypot(x - rec.startX, y - rec.startY) > this.maxMove;
    const onOtherBtn = !!endBtn && endBtn !== rec.btn;
    const stillOnBtn = endBtn === rec.btn
      || (!endBtn && pointInRect(x, y, startBtnRect, this.gapSlop));
    const fire = !movedTooFar && !onOtherBtn && stillOnBtn;
    return { keyId: rec.keyId, btn: rec.btn, fire };
  }

  // System interrupted the touch (e.g. iOS Home Indicator swipe-up -> touchcancel).
  // Never fires; returns the cancelled button (if any).
  cancel(id) {
    const rec = this.active.get(id);
    if (!rec) return null;
    this.active.delete(id);
    return rec.btn;
  }

  // Clear all active touches (e.g. app backgrounded: visibilitychange/pagehide/blur).
  // Returns all buttons that were active so the caller can clear highlights.
  clearAll() {
    const btns = [];
    for (const rec of this.active.values()) btns.push(rec.btn);
    this.active.clear();
    return btns;
  }

  // Is any active touch still holding this button?
  isPressed(btn) {
    for (const rec of this.active.values()) {
      if (rec.btn === btn) return true;
    }
    return false;
  }
}
