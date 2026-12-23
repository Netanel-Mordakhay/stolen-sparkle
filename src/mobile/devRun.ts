import { hasFlag } from '../state/gameState';
import { pageOf, press, tap, scenes } from './devTouch';

/** A whole run by touch alone (dev server only, imported by hand): walks to each objective, talks, fights, to the title. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const game = (): Any => (window as Any).__game;
const sc = (k: string): Any => game().scene.getScene(k);
const on = (k: string): boolean => game().scene.isActive(k);

export const log: string[] = [];
export const state = { running: false, stop: false, auto: true, started: 0, taps: 0, worstFps: 99, gpu: 0, audio: 0, pauseBefore: '' };
const say = (s: string) => log.push(`${Math.round((performance.now() - state.started) / 1000)}s ${s}`);
const t = async (x: number, y: number) => (state.taps++, tap(x, y));

/** The middle of something tappable, in game pixels (menus live in unscrolled scenes). */
function centre(o: Any): [number, number] {
    const b = o.getBounds();
    return [b.centerX, b.centerY];
}
const items = (menu: Any): Any[] => menu.container.list.filter((o: Any) => o.input?.enabled);

const PAD = { x: 250, y: 830 };
const DIRS: [string, number, number][] = [['right', 1, 0], ['left', -1, 0], ['down', 0, 1], ['up', 0, -1]];

function path(ow: Any, to: [number, number], adjacent: boolean): string[] | null {
    const w = ow.map.width;
    const start = [ow.player.tx, ow.player.ty];
    const seen = new Map<number, [number, string]>([[start[1] * w + start[0], [-1, '']]]);
    const queue = [start];
    const goal = (x: number, y: number) => (adjacent ? Math.abs(x - to[0]) + Math.abs(y - to[1]) === 1 : x === to[0] && y === to[1]);
    while (queue.length) {
        const [x, y] = queue.shift()!;
        if (goal(x, y)) {
            const out: string[] = [];
            let k = y * w + x;
            while (seen.get(k)![0] >= 0) {
                out.unshift(seen.get(k)![1]);
                k = seen.get(k)![0];
            }
            return out;
        }
        for (const [d, dx, dy] of DIRS) {
            const [nx, ny] = [x + dx, y + dy];
            const k = ny * w + nx;
            if (nx < 0 || ny < 0 || nx >= w || ny >= ow.map.height || seen.has(k)) continue;
            const isGoal = !adjacent && nx === to[0] && ny === to[1];
            if (!isGoal && (ow.isBlocked(nx, ny) || ow.objectsAt(nx, ny).some((o: Any) => o.type === 'warp'))) continue;
            seen.set(k, [y * w + x, d]);
            queue.push([nx, ny]);
        }
    }
    return null;
}

/** One tile with the thumb on the pad. */
async function step(dir: string): Promise<void> {
    const ow = sc('Overworld');
    const [, dx, dy] = DIRS.find((d) => d[0] === dir)!;
    const was = [ow.player.tx, ow.player.ty, ow.mapId].join();
    const f = press(PAD.x + dx * 110, PAD.y + dy * 110);
    const end = performance.now() + 700;
    while (performance.now() < end && [ow.player.tx, ow.player.ty, ow.mapId].join() === was && on('Hud') && !ow.locked) await wait(16);
    f.up();
    await wait(30);
}

async function world(): Promise<void> {
    const ow = sc('Overworld');
    if (ow.locked || ow.player.moving) return void (await wait(60));
    const mm = sc('Minimap');
    const to = mm.objectivePoint(ow) as [number, number] | null;
    if (!to) return void (say(`no objective on ${ow.mapId}`), await wait(1500));
    const at: [number, number] = [Math.floor(to[0]), Math.floor(to[1])];
    const warp = ow.objectsAt(...at).some((o: Any) => o.type === 'warp');
    const way = path(ow, at, !warp) ?? path(ow, at, false);
    if (!way) return void (say(`no way on ${ow.mapId} to ${at}`), await wait(1500));
    if (way.length) return step(way[0]);
    if (warp) return void (await wait(200));
    const face = DIRS.find(([, dx, dy]) => ow.player.tx + dx === at[0] && ow.player.ty + dy === at[1])!;
    await step(face[0]);
    if (on('Hud') && !ow.locked) await t(1730, 800);
    await wait(200);
}

async function fight(b: Any): Promise<void> {
    if (b.menu) {
        const list = items(b.menu);
        const pick = state.auto && !b.auto ? list[list.length - 1] : list[0];
        if (pick) await t(...centre(pick));
    } else if (!(b.auto && b.fighting)) await t(960, 300);
    await wait(150);
}

let last = '';
async function one(): Promise<void> {
    const now = scenes();
    const where = `${now} @${on('Overworld') ? sc('Overworld').mapId : ''}`;
    if (where !== last) {
        last = where;
        const g = (window as Any).__gpu?.();
        state.gpu = Math.max(state.gpu, g?.total ?? 0);
        let a = 0;
        for (const k of game().cache.audio.getKeys()) {
            const b = game().cache.audio.get(k);
            if (b?.length) a += b.length * b.numberOfChannels * 4;
        }
        state.audio = Math.max(state.audio, Math.round(a / 1e6));
        say(`${where} gpu ${g?.total} audio ${Math.round(a / 1e6)} fps ${Math.round(game().loop.actualFps)}`);
    }
    if (on('Epilogue')) {
        const e = sc('Epilogue');
        if (e.choice) await t(...centre(items(e.choice)[0]));
        else if (hasFlag('finale_done') || e.dim?.alpha >= 1) {
            const f = press(960, 540);
            await wait(2500);
            f.up();
        } else await t(960, 900);
        return void (await wait(200));
    }
    const battle = ['BattleParty', 'Battle'].find(on);
    if (on('Dialogue')) {
        const d = sc('Dialogue');
        if (d.choice) await t(...centre(items(d.choice)[0]));
        else await t(960, 900);
        return;
    }
    if (battle) return fight(sc(battle));
    if (on('Cinematic')) return void (await wait(1500), await t(960, 500));
    if (on('Title')) {
        const m = sc('Title');
        if (hasFlag('finale_done')) return void (say('BACK AT THE TITLE'), (state.stop = true));
        if (m.mode === 'press') await t(960, 500);
        else if (m.mode === 'menu') await t(...centre(m.menu.texts[0]));
        return void (await wait(500));
    }
    if (on('Hud') && on('Overworld')) return world();
    // Anything new (a panel, a travel map): a tap in the middle.
    await t(960, 540);
    await wait(250);
}

export async function run(): Promise<void> {
    if (state.running) return;
    Object.assign(state, { running: true, stop: false, started: performance.now() });
    while (!state.stop) {
        try {
            await one();
        } catch (e) {
            say(`ERROR ${(e as Error).stack?.slice(0, 300)}`);
            await wait(800);
        }
    }
    state.running = false;
}
export { pageOf };
