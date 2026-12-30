// Keyboard + mouse state. Gameplay code asks about actions (held('dash'), pressed('fire')); the
// codes behind them come from the player's key bindings in settings. Mouse buttons are tracked
// as codes Mouse0..Mouse4, so they can be bound like keys.
import { settings } from './settings.js';

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { dx: 0, dy: 0, wheel: 0 };
    this.locked = false;

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing a name or a room code
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      // Keep bound keys (and Tab) from scrolling the page or moving focus while playing
      if (this.active() && (e.code === 'Tab' || Object.values(settings.data.keys).includes(e.code))) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    addEventListener('mousedown', (e) => {
      if (!this.active()) return;
      const code = `Mouse${e.button}`;
      if (!this.keys.has(code)) this.pressed.add(code);
      this.keys.add(code);
      if (e.button === 1) e.preventDefault(); // middle-click autoscroll
    });
    addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    addEventListener('mousemove', (e) => {
      if (!this.active()) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.active()) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === dom;
      if (!this.locked) this.keys.clear(); // releases made while unlocked never arrive
    });
  }

  // `debug` lets the game run without pointer lock (useful for automated testing).
  active() { return this.locked || this.debug; }

  // Action state from the current bindings
  held(action) { return this.keys.has(settings.binding(action)); }
  hit(action) { return this.pressed.has(settings.binding(action)); }

  endFrame() {
    this.pressed.clear();
    this.mouse.dx = this.mouse.dy = 0;
    this.mouse.wheel = 0;
  }
}
