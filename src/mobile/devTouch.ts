/** Play-test helpers for fingers (dev server only, imported by hand from the console). Positions are in the game's 1920×1080. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live = new Map<number, Touch>();
let ids = 1;

/** Where a game point is on the page, turned or not. */
export function pageOf(x: number, y: number): [number, number] {
    const r = document.querySelector('canvas')!.getBoundingClientRect();
    if (document.documentElement.classList.contains('turned')) return [r.right - (y / 1080) * r.width, r.top + (x / 1920) * r.height];
    return [r.left + (x / 1920) * r.width, r.top + (y / 1080) * r.height];
}
function send(type: string, t: Touch): void {
    if (type === 'touchend' || type === 'touchcancel') live.delete(t.identifier);
    else live.set(t.identifier, t);
    t.target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: [...live.values()], targetTouches: [...live.values()], changedTouches: [t] }));
}
/** Raw page position. */
export function pressAt(px: number, py: number) {
    const target = document.elementFromPoint(px, py) ?? document.body;
    const identifier = ids++;
    const make = (x: number, y: number) => new Touch({ identifier, target, clientX: x, clientY: y, pageX: x, pageY: y });
    let last = make(px, py);
    send('touchstart', last);
    return {
        move: (x: number, y: number) => send('touchmove', (last = make(...pageOf(x, y)))),
        up: () => send('touchend', last),
        cancel: () => send('touchcancel', last)
    };
}
export const press = (x: number, y: number) => pressAt(...pageOf(x, y));
export async function tap(x: number, y: number): Promise<void> {
    const f = press(x, y);
    await wait(70);
    f.up();
    await wait(130);
}
export const scenes = (): string => (window as Any).__game.scene.getScenes(true).map((s: Any) => s.sys.settings.key).join(',');
