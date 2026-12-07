// doorlabel2d (backlog 29): the 2D door label ("Smugglers' Cave" over "Cave, levels ...") was centred over the door with
// only a top clamp, so a door near a phone's right edge cut the label off (390x844: 234 px HUD layer; 375x667: 225).
// drawDoorLabels2d now places the box with labelSpot (src/ui/layout.js, same as the 3D renderer since hudfix2): whole on
// the layer, still centred over the door when it fits, text centred on the box.
import { assert, eq } from './_helpers.mjs';
import { drawDoorLabels2d } from '../../src/render/dungeon2d.js';

const font = { lineHeight: 9, measure: (s) => s.length * 5, draw() {} };
const zone = { doors: [{ id: 'd1', x: 0, y: 0, w: 1, name: "Smugglers' Cave", kind: 'cave', levels: [8, 10] }], joins: [] };

/** Draw the one door label with the door's HUD x at `hx`; return the box and the two text spots. */
function draw(hx, W, top = 30) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ({}) }) };
  const rects = [], imgs = [];
  const ctx = { fillRect: (x, y, w, h) => rects.push({ x, y, w, h }), drawImage: (c, x, y) => imgs.push({ x, y, w: c.width }) };
  try {
    drawDoorLabels2d(ctx, zone, font, () => [hx, 120], { w: W, h: 400, top });
  } finally {
    if (had) globalThis.document = prev; else delete globalThis.document;   // other test files run in this process
  }
  return { box: rects[0], imgs };
}

export const tests = [
  {
    name: 'doorlabel2d: a 2D door label near a phone edge stays whole on the layer',
    fn() {
      for (const W of [234, 225]) {
        for (const hx of [-60, 0, 10, W / 2, W - 10, W, W + 60]) {
          const { box, imgs } = draw(hx, W);
          assert(box, `W ${W} hx ${hx}: label drawn`);
          assert(box.x >= 0 && box.x + box.w <= W, `W ${W} hx ${hx}: box ${box.x}..${box.x + box.w} off the layer`);
          eq(imgs.length, 2, `W ${W} hx ${hx}: two lines`);
          for (const m of imgs) assert(m.x >= box.x && m.x + m.w <= box.x + box.w, `W ${W} hx ${hx}: text ${m.x}..${m.x + m.w} outside its box`);
        }
      }
    },
  },
  {
    name: 'doorlabel2d: with room to spare the 2D label is centred over the door as before',
    fn() {
      const { box, imgs } = draw(117, 234);
      eq(box.x, Math.round(117 - box.w / 2), 'box centred over the door');
      eq(box.y, 120 - box.h, 'box ends above the door');
      for (const m of imgs) eq(m.x, Math.round(117 - m.w / 2), 'text centred over the door');
      eq(draw(117, 234, 130).box.y, 130, 'near the top: below the phone buttons as before');
    },
  },
];
