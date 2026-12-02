// Keyboard and pointer input. Held keys give steering and throttle; one-shot presses (menu
// confirm, pause, restart, mute) are queued as bit flags and taken once by the loop, so a
// press between two frames is never lost and never counted twice.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;
export const ACTION_LEFT = 16;
export const ACTION_RIGHT = 32;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const DRIFT = new Set(['Space']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const RESTART = new Set(['KeyR']);
const MUTE = new Set(['KeyM']);

export function createInput(target) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  let drift = false;
  let actions = 0;

  function keydown(event) {
    if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (DRIFT.has(event.code)) {
      drift = true;
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (RESTART.has(event.code)) {
      if (!event.repeat) actions |= ACTION_RESTART;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else return;
    event.preventDefault();
  }

  function keyup(event) {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (DRIFT.has(event.code)) drift = false;
  }

  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    up = false;
    down = false;
    left = false;
    right = false;
    drift = false;
  });
  // Clicks count as confirm (menu buttons, starting the race, restarting).
  target.addEventListener('pointerdown', (event) => {
    actions |= ACTION_CONFIRM;
    target.__clickX = event.clientX;
    target.__clickY = event.clientY;
  });

  return {
    /** Driving input for the player car: throttle -1..1, steer -1..1, drift bool. */
    drive() {
      return {
        throttle: (up ? 1 : 0) - (down ? 1 : 0),
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        drift,
      };
    },
    /** -1 for left, 1 for right, 0 for neither or both (menu navigation). */
    menuDirection() {
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
    menuUpDown() {
      return (down ? 1 : 0) - (up ? 1 : 0);
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** Last pointer click in canvas CSS pixels, or null. */
    takeClick() {
      if (target.__clickX === undefined) return null;
      const click = { x: target.__clickX, y: target.__clickY };
      target.__clickX = undefined;
      target.__clickY = undefined;
      return click;
    },
  };
}
