// Where the 3D hand sits on screen, so the turn banner and buttons can stay off the cards.
import * as sceneLayout from '../scene/layout.js';

let layout = null;
let size = '';

/** @returns {{ left: number, right: number, height: number }} CSS pixels; height is measured from the bottom edge */
export function handArea(count, width, height) {
  try {
    layout ??= new sceneLayout.TableLayout();
    if (size !== `${width}x${height}`) {
      size = `${width}x${height}`;
      layout.resize(width, height);
    }
    const slots = layout.handSlots(count);
    if (!slots.length) return { left: width / 2, right: width / 2, height: 0 };
    const lift = 0.1; // playable cards stand a little proud of the fan
    return {
      left: Math.min(...slots.map((s) => s.x - s.cardW / 2)),
      right: Math.max(...slots.map((s) => s.x + s.cardW / 2)),
      height: height - Math.min(...slots.map((s) => s.y - s.cardH * (0.5 + lift) - (Math.abs(Math.sin(s.angle)) * s.cardW) / 2)),
    };
  } catch {
    // The scene owns the hand's geometry. If it changes shape, a rough guess keeps the buttons usable.
    const tall = width < height;
    const cardH = tall ? Math.min(height * 0.185, width * 0.4) : Math.min(260, Math.max(104, height * 0.24));
    const span = Math.min(width * (tall ? 1 : 0.74), cardH * (0.7 + 0.46 * Math.max(0, count - 1)));
    return { left: (width - span) / 2, right: (width + span) / 2, height: cardH * 1.2 + 8 };
  }
}
