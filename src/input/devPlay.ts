/** Play-test helpers (dev server only, imported by hand from the console). */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const game = () => (window as Any).__game;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const key = (type: string, code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
export async function tap(code = 'Enter'): Promise<void> {
    key('keydown', code);
    await wait(50);
    key('keyup', code);
    await wait(120);
}
export async function until(test: () => unknown, ms = 20000): Promise<boolean> {
    const t = performance.now();
    while (!test()) {
        if (performance.now() - t > ms) return false;
        await wait(40);
    }
    return true;
}
export const scene = (k: string): Any => game().scene.getScene(k);
/** To a map from anywhere. */
export async function go(map: string): Promise<Any> {
    await until(() => scene('Title')?.sys.isActive() || scene('Overworld')?.sys.isActive());
    if (scene('Title').sys.isActive()) game().scene.stop('Title');
    game().scene.start('Overworld', { map });
    await wait(3000);
    return scene('Overworld');
}
export async function fight(battle: string, auto = false): Promise<Any> {
    const ow = scene('Overworld');
    ow.locked = true;
    ow.scene.launch('BattleParty', { battle, done: () => undefined });
    game().scene.bringToTop('BattleParty');
    await wait(400);
    const b = scene('BattleParty');
    b.auto = auto;
    return b;
}
/** The jump chord. */
export async function chord(): Promise<Any> {
    for (const c of ['KeyJ', 'KeyK', 'KeyL']) key('keydown', c);
    await wait(1900);
    for (const c of ['KeyJ', 'KeyK', 'KeyL']) key('keyup', c);
    await until(() => scene('Epilogue')?.sys.isActive());
    return scene('Epilogue');
}
/** Freezes everything for a picture. */
export function freeze(on: boolean): void {
    if (on) game().loop.sleep();
    else game().loop.wake();
}
