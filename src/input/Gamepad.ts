import Phaser from 'phaser';
import { inputBus, setHeld, setInputMode, setPadDirection, setRun, type Action, type Direction } from './Controls';
import { INPUT_PAD_ENABLED, inputPrefs } from './prefs';

/**
 * Gamepads (browser Gamepad API, "standard" layout = Xbox positions) feed the same input layer as the keyboard,
 * so every scene works with a pad without knowing about it. PlayStation and Switch Pro pads report the same
 * layout by position: bottom face button = A (confirm), right = B (back), left = X (map), top = Y (snack).
 *
 *   A confirm / talk   B back / cancel   X (or Back/Select) full map   Y snack for the cats   Start menu
 *   RT (or LT), held: run
 *   D-pad or left stick: move (radial dead-zone), held directions repeat in menus   LB / RB: page
 *
 * Polled once per game step, so hot-plugging just works (a pad appears in getGamepads() once a button is pressed).
 */

/** Standard-mapping button index → action. null = "any key". */
export const BUTTONS: Record<number, Action | null> = {
    0: 'a',
    1: 'b',
    2: 'map',
    3: 'snack',
    4: 'pageLeft',
    5: 'pageRight',
    8: 'map',
    9: 'menu'
};
/** Held to run (RT, LT). Not in BUTTONS: a trigger sends no action. Only on standard pads; others number them differently. */
export const RUN_BUTTONS = [7, 6];
export const DPAD: Record<number, Direction> = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

/** Stick dead-zone (radius) and the slightly lower radius that keeps a direction once held. */
const DEAD_ZONE = 0.4;
const KEEP_ZONE = 0.3;
/** A held direction repeats in menus like a held key: first after REPEAT_DELAY, then every REPEAT_EVERY ms. */
const REPEAT_DELAY = 380;
const REPEAT_EVERY = 110;

interface PadMemory {
    pressed: Set<number>;
}

const memory = new Map<number, PadMemory>();
let heldDir: Direction | null = null;
let heldSince = 0;
let lastRepeat = 0;
/** The pad that was used last (for rumble). */
let activePad: number | null = null;

export function gamepadSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
}

/** Connected pads (a fresh snapshot: Chrome hands out new objects each call). */
function pads(): Gamepad[] {
    if (!gamepadSupported()) return [];
    return Array.from(navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
}

/** True while any pad is connected. */
export function padConnected(): boolean {
    return pads().length > 0;
}

function pressed(b: GamepadButton | undefined): boolean {
    return !!b && (b.pressed || b.value > 0.5);
}

/** Non-standard pads (some Switch Pro / older browsers) report the D-pad as a hat on axis 9 (-1 up … clockwise). */
function hatDirection(pad: Gamepad): Direction | null {
    if (pad.mapping === 'standard' || pad.axes.length < 10) return null;
    const v = pad.axes[9];
    if (v === undefined || v > 1.05 || v < -1.05) return null; // resting value is ~1.28
    const step = Math.round((v + 1) / (2 / 7)); // 0 up, 1 up-right, 2 right, … 7 up-left
    return (['up', 'right', 'right', 'down', 'down', 'left', 'left', 'up'] as Direction[])[step] ?? null;
}

function stickDirection(pad: Gamepad, current: Direction | null): Direction | null {
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    const r = Math.hypot(x, y);
    if (r < (current ? KEEP_ZONE : DEAD_ZONE)) return null;
    // Keep the current direction around the diagonal, so walking along a wall doesn't flicker.
    const horizontal = Math.abs(x) > Math.abs(y) * (current === 'up' || current === 'down' ? 1.25 : current ? 0.8 : 1);
    return horizontal ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
}

function poll(time: number): void {
    let dir: Direction | null = null;
    let run = false;
    for (const pad of pads()) {
        const mem = memory.get(pad.index) ?? { pressed: new Set<number>() };
        memory.set(pad.index, mem);
        let used = false;
        for (let i = 0; i < pad.buttons.length; i++) {
            const down = pressed(pad.buttons[i]);
            const was = mem.pressed.has(i);
            if (down && !was) {
                mem.pressed.add(i);
                used = true;
                setHeld(BUTTONS[i] ?? null, true, `pad${pad.index}:${i}`);
                if (i in BUTTONS) {
                    setInputMode('pad');
                    inputBus.emit('action', BUTTONS[i]);
                }
            } else if (!down && was) {
                mem.pressed.delete(i);
                setHeld(BUTTONS[i] ?? null, false, `pad${pad.index}:${i}`);
            }
            if (down && DPAD[i] && !dir) dir = DPAD[i];
        }
        dir ??= hatDirection(pad) ?? stickDirection(pad, heldDir);
        run ||= pad.mapping === 'standard' && RUN_BUTTONS.some((i) => pressed(pad.buttons[i]));
        if (dir || used) activePad = pad.index;
    }
    setRun('pad', run);
    if (dir) setInputMode('pad');
    if (dir !== heldDir) {
        heldDir = dir;
        heldSince = time;
        lastRepeat = time;
        setPadDirection(dir);
        if (dir) inputBus.emit('action', dir);
    } else if (dir && time - heldSince >= REPEAT_DELAY && time - lastRepeat >= REPEAT_EVERY) {
        lastRepeat = time;
        inputBus.emit('action', dir);
    }
}

let installed = false;

/** Starts polling pads on every game step. Safe to call when the browser has no Gamepad API. */
export function installGamepad(game: Phaser.Game): void {
    if (installed || !INPUT_PAD_ENABLED || !gamepadSupported()) return;
    installed = true;
    game.events.on(Phaser.Core.Events.PRE_STEP, (time: number) => poll(time));
    window.addEventListener('gamepaddisconnected', (e) => {
        const gone = (e as GamepadEvent).gamepad.index;
        for (const i of memory.get(gone)?.pressed ?? []) setHeld(BUTTONS[i] ?? null, false, `pad${gone}:${i}`);
        memory.delete(gone);
        if (activePad === (e as GamepadEvent).gamepad.index) activePad = null;
        if (pads().length === 0) {
            heldDir = null;
            setPadDirection(null);
            setRun('pad', false);
        }
    });
    window.addEventListener('blur', () => {
        heldDir = null;
        setPadDirection(null);
    });
}

const RUMBLES = {
    /** An ordinary hit. */
    hit: { duration: 90, strongMagnitude: 0.25, weakMagnitude: 0.45 },
    /** A big hit or a knock-out. */
    big: { duration: 200, strongMagnitude: 0.6, weakMagnitude: 0.6 }
};

/** A light rumble on the pad in use (battle hits). Does nothing without a pad, without support, or with Rumble off. */
export function rumble(kind: keyof typeof RUMBLES = 'hit'): void {
    if (!installed || !inputPrefs().rumble || activePad === null) return;
    const pad = pads().find((p) => p.index === activePad);
    const actuator = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | undefined)?.vibrationActuator;
    actuator?.playEffect?.('dual-rumble', { startDelay: 0, ...RUMBLES[kind] })?.catch(() => undefined);
}
