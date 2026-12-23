import Phaser from 'phaser';

/**
 * One input layer for keyboard, the touch pad (Hud) and gamepads (Gamepad.ts): scenes react to actions, never to raw keys.
 * A = confirm / talk, B = back / cancel. Directions can also be held (for walking).
 * Run is held, not pressed: Shift, a pad trigger, or the touch stick pushed all the way out; see runHeld().
 * map = the full area map (pad X, key M), menu = pause (pad Start, key P), snack = a treat for the cats on the map (pad Y, key F), pageLeft / pageRight = pad LB / RB.
 */
export type Direction = 'up' | 'down' | 'left' | 'right';
export type Action = Direction | 'a' | 'b' | 'map' | 'menu' | 'snack' | 'pageLeft' | 'pageRight';
/** What the player last used: button prompts follow it. */
export type InputMode = 'keys' | 'pad' | 'touch';

export const KEYS: Record<string, Action> = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'a',
    Enter: 'a',
    NumpadEnter: 'a',
    KeyZ: 'a',
    Escape: 'b',
    KeyX: 'b',
    Backspace: 'b',
    KeyM: 'map',
    KeyP: 'menu',
    KeyF: 'snack'
};
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];
const isDirection = (a: Action | null): a is Direction => a !== null && (DIRECTIONS as string[]).includes(a);

/** Fires 'action' (Action | null) for every press; null = a key with no action ("press any key"). */
export const inputBus = new Phaser.Events.EventEmitter();

/** Held directions, most recent last, from keyboard and touch pad together. */
const heldKeys: Direction[] = [];
const heldTouch: Direction[] = [];
let heldPad: Direction | null = null;

/** A and B while they are down, from any device (hold to skip, hold to confirm). */
const heldButtons = new Map<'a' | 'b', Set<string>>([['a', new Set()], ['b', new Set()]]);

export function isHeld(button: 'a' | 'b'): boolean {
    return heldButtons.get(button)!.size > 0;
}

/** A device reports that its A or B went down or up (`source` keeps devices and keys apart). */
export function setHeld(button: Action | null, down: boolean, source: string): void {
    if (button !== 'a' && button !== 'b') return;
    if (down) heldButtons.get(button)!.add(source);
    else heldButtons.get(button)!.delete(source);
}

let mode: InputMode = 'keys';

/** The device the player used last. */
export function inputMode(): InputMode {
    return mode;
}

/** Fires 'mode' (InputMode) on inputBus when it changes. */
export function setInputMode(next: InputMode): void {
    if (next === mode) return;
    mode = next;
    inputBus.emit('mode', mode);
}

/** Calls handler now and whenever the input device changes, while the scene lives (for button prompts). */
export function onInputMode(scene: Phaser.Scene, handler: (mode: InputMode) => void): void {
    inputBus.on('mode', handler);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => inputBus.off('mode', handler));
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => inputBus.off('mode', handler));
    handler(mode);
}

/** Gamepad.ts reports its held direction here (stick or D-pad), or null. */
export function setPadDirection(dir: Direction | null): void {
    if (dir && dir !== heldPad) tapped = dir;
    heldPad = dir;
}

/** Who is holding run right now. */
const running = new Set<'keys' | 'pad' | 'touch'>();

/** Run is being held on any device. Only what the player holds: the map decides who may run and when. */
export function runHeld(): boolean {
    return running.size > 0;
}

/** A device reports that its run control is held or let go. */
export function setRun(source: 'keys' | 'pad' | 'touch', on: boolean): void {
    if (on) running.add(source);
    else running.delete(source);
}

/** A direction pressed and released before the game looked: still counts as one step. */
let tapped: Direction | null = null;

/** The direction to walk now: a held one, or a quick tap since the last call. */
export function takeDirection(): Direction | null {
    const dir = heldTouch[heldTouch.length - 1] ?? heldPad ?? heldKeys[heldKeys.length - 1] ?? tapped;
    tapped = null;
    return dir;
}

/** Forget pending taps (e.g. when a dialogue closes, so a tap meant for it doesn't also walk). */
export function clearTaps(): void {
    tapped = null;
}

/** Touch pad (Hud) reports its held direction here, or null when released. */
export function setTouchDirection(dir: Direction | null): void {
    heldTouch.length = 0;
    if (dir) {
        heldTouch.push(dir);
        tapped = dir;
    }
}

/** Touch pad buttons and direction taps go through here, like key presses. */
export function pressAction(action: Action): void {
    inputBus.emit('action', action);
}

let installed = false;

/** Installs the window keyboard listeners once. */
export function installKeyboard(): void {
    if (installed) return;
    installed = true;
    window.addEventListener('keydown', (event) => {
        setInputMode('keys');
        setRun('keys', event.shiftKey);
        if (event.key === 'Shift') return; // only held: it answers no screen
        const action = KEYS[event.code] ?? null;
        if (action || event.code === 'Space') event.preventDefault();
        if (isDirection(action)) {
            const i = heldKeys.indexOf(action);
            if (i >= 0) heldKeys.splice(i, 1);
            heldKeys.push(action);
            if (!event.repeat) tapped = action;
        }
        setHeld(action, true, event.code);
        if (event.repeat && !isDirection(action)) return;
        inputBus.emit('action', action);
    });
    window.addEventListener('keyup', (event) => {
        setRun('keys', event.shiftKey);
        const action = KEYS[event.code];
        setHeld(action ?? null, false, event.code);
        if (isDirection(action ?? null)) {
            const i = heldKeys.indexOf(action as Direction);
            if (i >= 0) heldKeys.splice(i, 1);
        }
    });
    window.addEventListener('blur', () => {
        heldKeys.length = 0;
        heldTouch.length = 0;
        heldPad = null;
        running.clear();
        heldButtons.forEach((s) => s.clear());
    });
    // Touching the screen switches prompts to touch; a mouse counts as keyboard-and-mouse.
    window.addEventListener('pointerdown', (event) => setInputMode(event.pointerType === 'touch' ? 'touch' : 'keys'));
}

/** Calls handler for every press while the scene runs (not while it sleeps or is paused). Cleaned up with the scene. */
export function onInput(scene: Phaser.Scene, handler: (action: Action | null) => void): void {
    const listener = (action: Action | null) => {
        if (scene.sys.isActive()) handler(action);
    };
    inputBus.on('action', listener);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => inputBus.off('action', listener));
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => inputBus.off('action', listener));
}
