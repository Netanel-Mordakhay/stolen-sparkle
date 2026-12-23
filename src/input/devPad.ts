/**
 * Dev-only test harness (never imported by the game, so it is not in the build): a fake standard gamepad for
 * checking pad support in the preview. From the console:
 *   const P = await import('/src/input/devPad.ts'); await P.setup();
 *   P.plug(); await P.press(P.B.A); P.stick(0, 1); P.unplug();
 * setup() calls the installers too (no-ops once main.ts has run them).
 */
import type Phaser from 'phaser';

export const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

interface FakePad {
    index: number;
    id: string;
    connected: boolean;
    mapping: string;
    timestamp: number;
    axes: number[];
    buttons: { pressed: boolean; touched: boolean; value: number }[];
    vibrationActuator: { playEffect: (type: string, params: object) => Promise<string> };
}

let pad: FakePad | null = null;
export const rumbles: [string, object][] = [];
export const log: unknown[] = [];

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function setup(): Promise<void> {
    Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: () => [pad] });
    // Use the exact module URL the game loaded (Vite stamps edited modules with ?t=…).
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/input/Controls.ts')) ?? '/src/input/Controls.ts';
    // (Gamepad and minimap below: same rule.)
    const C = await import(/* @vite-ignore */ url);
    const loaded = performance.getEntriesByType('resource').map((e) => e.name);
    const G = await import(/* @vite-ignore */ loaded.find((n) => n.includes('/src/input/Gamepad.ts')) ?? '/src/input/Gamepad.ts');
    const M = await import(/* @vite-ignore */ loaded.find((n) => n.includes('/src/hud/minimap.ts')) ?? '/src/hud/minimap.ts');
    const game = (window as unknown as { __game: Phaser.Game }).__game;
    G.installGamepad(game); // no-op when main.ts already did it (same module instance)
    M.installMinimap(game);
    C.inputBus.on('action', (a: unknown) => log.push(a));
    C.inputBus.on('mode', (m: unknown) => log.push(`mode:${m}`));
    Object.assign(window, { __C: C, __G: G, __P: { plug, unplug, press, stick, wait, B, log, rumbles, gotoMap, zoomShot } });
}

export function plug(): void {
    pad = {
        index: 0,
        id: 'Fake pad (STANDARD GAMEPAD)',
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        vibrationActuator: { playEffect: (type, params) => (rumbles.push([type, params]), Promise.resolve('complete')) }
    };
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
}

export function unplug(): void {
    const old = pad;
    pad = null;
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: old }));
}

export async function press(button: number, ms = 80): Promise<void> {
    if (!pad) return;
    pad.buttons[button] = { pressed: true, touched: true, value: 1 };
    await wait(ms);
    pad.buttons[button] = { pressed: false, touched: false, value: 0 };
    await wait(ms);
}

export function stick(x: number, y: number): void {
    if (pad) pad.axes = [x, y, 0, 0];
}

/** Dev: jump straight to a map from any screen (stops Title), skipping dialogue with A. */
export async function gotoMap(map: string): Promise<void> {
    const game = (window as unknown as { __game: Phaser.Game }).__game;
    if (game.scene.isActive('Title')) game.scene.stop('Title');
    if (game.scene.isActive('Overworld')) game.scene.getScene('Overworld').scene.restart({ map });
    else game.scene.start('Overworld', { map });
    await wait(1200);
    for (let round = 0; round < 3; round++) {
        for (let n = 0; n < 40 && game.scene.isActive('Dialogue'); n++) await press(B.A, 110);
        await wait(400);
    }
}

/** Dev: shows a canvas region enlarged in a page overlay (for screenshots); call with no args to remove it. */
export function zoomShot(x?: number, y?: number, w = 300, h = 300, k = 2.2): Promise<void> {
    document.getElementById('__zoom')?.remove();
    if (x === undefined || y === undefined) return Promise.resolve();
    const game = (window as unknown as { __game: Phaser.Game }).__game;
    return new Promise((res) =>
        game.renderer.snapshotArea(x, y, w, h, (img) => {
            const el = document.createElement('img');
            el.id = '__zoom';
            el.src = (img as HTMLImageElement).src;
            Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: `${w * k}px`, imageRendering: 'pixelated', zIndex: '9999' });
            document.body.appendChild(el);
            res();
        })
    );
}
