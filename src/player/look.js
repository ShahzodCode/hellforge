// What a player's marine looks like: which mask pieces, and the paint on them. Saved with the settings, chosen in
// ui/customize.js, worn in player/avatar.js. In co-op everyone wears DEFAULT_LOOK with stripes in their player colour.
//
// A look is a flat object: { mouth, eyes, band: a style, maskColor, mouthColor, eyesColor, bandColor, armorColor,
// stripesColor: a colour's name }. The pieces come from scripts/blender/marine_masks.py, which has the same names.
import { settings } from '../core/settings.js';

export const STYLES = ['recluse', 'razor', 'gravedigger', 'halfblind', 'mantis', 'bulldog'];

// Linear light, as in marine_masks.py. Bare steel shines, everything else is paint.
export const PAINT = {
  tan: [0.24, 0.17, 0.095], steel: [0.075, 0.08, 0.088], black: [0.014, 0.014, 0.016], bone: [0.5, 0.45, 0.35], olive: [0.07, 0.075, 0.035],
  red: [0.24, 0.014, 0.01], rust: [0.3, 0.075, 0.015], gold: [0.42, 0.24, 0.03], blue: [0.012, 0.1, 0.36], violet: [0.1, 0.03, 0.24],
};
export const GLOW = {
  amber: [1, 0.2, 0.006], crimson: [1, 0.012, 0.008], toxic: [0.2, 1, 0.03], ice: [0.05, 0.5, 1], violet: [0.42, 0.06, 1], white: [0.9, 0.85, 0.75],
};
export const FINISH = { paint: [0.1, 0.58], steel: [0.75, 0.45] }; // metalness, roughness

const SHAPES = ['mouth', 'eyes', 'band'];
const COLORS = ['maskColor', 'mouthColor', 'bandColor', 'armorColor', 'stripesColor', 'eyesColor'];
const KEYS = [...SHAPES, ...COLORS];
export const colorsFor = (key) => (key === 'eyesColor' ? GLOW : PAINT);

export const DEFAULT_LOOK = {
  mouth: 'recluse', eyes: 'recluse', band: 'recluse', maskColor: 'steel', mouthColor: 'tan', eyesColor: 'amber', bandColor: 'tan', armorColor: 'tan', stripesColor: 'blue',
};

// The six finished masks: all their pieces and colours at once. Armour and eye colour stay as they are
const MASKS = { recluse: ['steel', 'tan', 'tan'], razor: ['steel', 'steel', 'tan'], gravedigger: ['tan', 'steel', 'steel'], halfblind: ['steel', 'steel', 'tan'], mantis: ['tan', 'steel', 'steel'], bulldog: ['steel', 'tan', 'tan'] };
export const maskSet = (style) => { const [maskColor, mouthColor, bandColor] = MASKS[style]; return { mouth: style, eyes: style, band: style, maskColor, mouthColor, bandColor }; };

// Anything unknown, for example from an older version, becomes the standard piece or colour
export function tidyLook(from) {
  const look = {};
  for (const k of KEYS) {
    const v = from?.[k], known = SHAPES.includes(k) ? STYLES.includes(v) : typeof v === 'string' && Object.hasOwn(colorsFor(k), v);
    look[k] = known ? v : DEFAULT_LOOK[k];
  }
  return look;
}

export const myLook = () => tidyLook(settings.data.look);

export function changeLook(changes) {
  Object.assign(settings.data.look, tidyLook({ ...settings.data.look, ...changes }));
  settings.save();
  settings.emit('look.*');
}

export function randomLook() {
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  return Object.fromEntries(KEYS.map((k) => [k, any(SHAPES.includes(k) ? STYLES : Object.keys(colorsFor(k)))]));
}
