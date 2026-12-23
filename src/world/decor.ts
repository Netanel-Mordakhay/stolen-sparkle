import { PH_SOLID, PH_TILES } from '../placeholder/placeholderArt';
import { LEGEND, type AsciiMap } from './asciiMap';

/**
 * Decor: Assets' small props (objects-props.json, objects-tower.json) set around each map so Story's look lines
 * (content/locales/en/props.yaml) have something to stand on. Placed by rule, not by hand, and the same every time:
 * on the ground the spec names, next to what it names, never on a door, a warp or someone's spot, and never where it
 * would cut off anything you could reach before. They become 'decor' objects { prop, look, blocks } in the map.
 * DECOR_ON = false: no decor (also used with the placeholder look, where there's no art to draw them).
 */
export const DECOR_ON = true;

const T = PH_TILES;
interface DecorSpec {
    /** Object name in Assets' tables (tower props carry their 'tower-' file prefix). */
    prop: string;
    /** props.<look>.look in props.yaml; none = no line. */
    look?: string;
    n: number;
    on: number[];
    /** Placed next to (8 neighbours) one of these. */
    near?: number[];
    /** Footprints, skulls, buoys … don't block. */
    walkOver?: boolean;
}

const HOUSE = [T.wall, T.roof];
const DECOR: Record<string, DecorSpec[]> = {
    hadera_hearth: [
        { prop: 'mailbox', look: 'mailbox', n: 1, on: [T.grass], near: [T.path] },
        { prop: 'well', look: 'well', n: 1, on: [T.grass], near: [T.flowers] },
        { prop: 'bush', look: 'bush', n: 2, on: [T.grass], near: [T.stoneWall] },
        { prop: 'flowerpot', look: 'flowerpot', n: 2, on: [T.grass], near: [T.wall] },
        { prop: 'bookshelf', look: 'bookshelf', n: 1, on: [T.floor], near: [T.wall] },
        { prop: 'chair', look: 'chair', n: 1, on: [T.floor], near: [T.wall] }
    ],
    meadow_road: [
        { prop: 'scarecrow', look: 'meadow_scarecrow', n: 1, on: [T.grass], near: [T.tallGrass] },
        { prop: 'stump', look: 'meadow_stump', n: 2, on: [T.grass], near: [T.tree] },
        { prop: 'bush', look: 'bush', n: 3, on: [T.grass], near: [T.tree] },
        { prop: 'barrel', look: 'barrel', n: 1, on: [T.grass], near: [T.fence] }
    ],
    gatt_gate: [
        { prop: 'pigeon', look: 'gate_pigeon', n: 3, on: [T.stone], walkOver: true },
        { prop: 'flowerpot', look: 'flowerpot', n: 3, on: [T.grass], near: HOUSE },
        { prop: 'mailbox', look: 'mailbox', n: 1, on: [T.grass], near: HOUSE },
        { prop: 'well', look: 'well', n: 1, on: [T.grass], near: [T.flowers] },
        { prop: 'barrel', look: 'barrel', n: 2, on: [T.grass, T.stone], near: [T.counter] },
        { prop: 'pennant', n: 2, on: [T.grass], near: HOUSE },
        { prop: 'market-stall', n: 1, on: [T.stone], near: [T.grass] }
    ],
    harbor_road: [
        { prop: 'rope-post', look: 'harbor_rope', n: 4, on: [T.boardwalk], near: [T.water] },
        { prop: 'buoy', look: 'harbor_buoy', n: 3, on: [T.water], walkOver: true },
        { prop: 'barrel', look: 'barrel', n: 3, on: [T.stone], near: [T.crate] },
        { prop: 'rowboat', n: 2, on: [T.water], near: [T.boardwalk], walkOver: true },
        { prop: 'crt-pelican-idle', n: 1, on: [T.water], near: [T.boardwalk], walkOver: true },
        { prop: 'pennant', n: 2, on: [T.boardwalk], near: [T.stone] },
        { prop: 'market-stall', n: 2, on: [T.stone], near: [T.boardwalk] }
    ],
    port_ashdod_tavern: [
        { prop: 'menu-board', look: 'tavern_menu', n: 1, on: [T.boardwalk], near: [T.wall] },
        { prop: 'chair', look: 'chair', n: 3, on: [T.floor], near: [T.table] },
        { prop: 'barrel', look: 'barrel', n: 2, on: [T.stone], near: [T.container] },
        { prop: 'rope-post', look: 'harbor_rope', n: 2, on: [T.boardwalk], near: [T.water] },
        { prop: 'buoy', look: 'harbor_buoy', n: 2, on: [T.water], walkOver: true },
        { prop: 'rowboat', n: 1, on: [T.water], near: [T.boardwalk], walkOver: true },
        { prop: 'pennant', n: 1, on: [T.boardwalk], near: [T.water] }
    ],
    dusty_dunes: [
        { prop: 'desert-skull', look: 'dunes_skull', n: 2, on: [T.sand], walkOver: true },
        { prop: 'footprints', look: 'dunes_footprints', n: 3, on: [T.sand], walkOver: true }
    ],
    pizza_oasis: [
        { prop: 'delivery-bike', look: 'oasis_bike', n: 1, on: [T.sand], near: HOUSE },
        { prop: 'pizza-oven', look: 'oasis_oven', n: 1, on: [T.sand], near: [T.canopy, T.counter] },
        { prop: 'barrel', look: 'barrel', n: 1, on: [T.sand], near: HOUSE },
        { prop: 'crt-camel-idle', n: 1, on: [T.sand], near: [T.palm] }
    ],
    tower_trail: [
        { prop: 'pebble', look: 'trail_pebble', n: 2, on: [T.sand], walkOver: true },
        { prop: 'desert-skull', look: 'dunes_skull', n: 1, on: [T.sand], walkOver: true }
    ],
    crow_tower_1: tower(),
    crow_tower_2: tower(),
    crow_tower_3: tower()
};

function tower(): DecorSpec[] {
    const floor = [T.carpet, T.floor, T.stone];
    return [
        { prop: 'tower-feather-pile', look: 'tower_feather', n: 2, on: floor, walkOver: true },
        { prop: 'tower-banner', look: 'tower_banner', n: 2, on: floor, near: [T.stoneWall], walkOver: true },
        { prop: 'tower-crow-perch', look: 'tower_perch', n: 1, on: floor, near: [T.stoneWall] },
        { prop: 'tower-candles', look: 'tower_candles', n: 1, on: floor, near: [T.stoneWall] },
        { prop: 'tower-junk-shelf', look: 'tower_shelf', n: 1, on: floor, near: [T.stoneWall] },
        { prop: 'tower-sock-pile', look: 'tower_socks', n: 1, on: floor },
        { prop: 'tower-birdcage', look: 'tower_birdcage', n: 1, on: floor, near: [T.stoneWall] },
        { prop: 'tower-broken-chair', look: 'tower_chair', n: 1, on: floor }
    ];
}

/** Things nobody should find a prop next to (or on). */
const KEEP_CLEAR = new Set<number>([T.door, T.stairs, T.gate, T.sign]);
const SOLID = new Set<number>(PH_SOLID);

function rng(seed: string): () => number {
    let h = 1779033703 ^ seed.length;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
    return () => {
        h = Math.imul(h ^ (h >>> 16), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
}

/** The map with its decor objects added (rows are untouched). */
export function withDecor(map: AsciiMap): AsciiMap {
    const specs = DECOR_ON ? DECOR[map.id] : undefined;
    if (!specs) return map;
    const h = map.rows.length;
    const w = map.rows[0].length;
    const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : LEGEND[map.rows[y][x]] ?? -1);
    const blocked = new Set<number>();
    const objectAt = new Set<number>();
    for (const o of map.objects) {
        objectAt.add(o.y * w + o.x);
        if (['sign', 'inspect', 'npc', 'trainer'].includes(o.type) || (o.type === 'decor' && o.props?.blocks)) blocked.add(o.y * w + o.x);
    }
    const walkable = (i: number) => !blocked.has(i) && !SOLID.has(tile(i % w, Math.floor(i / w)));

    /** Every tile you can walk to from the spawns. */
    const reach = (): Set<number> => {
        const seen = new Set<number>();
        const stack = map.objects.filter((o) => o.type === 'spawn').map((o) => o.y * w + o.x);
        stack.forEach((i) => seen.add(i));
        while (stack.length) {
            const i = stack.pop()!;
            const x = i % w;
            const y = Math.floor(i / w);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx;
                const ny = y + dy;
                const j = ny * w + nx;
                if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen.has(j) || !walkable(j)) continue;
                seen.add(j);
                stack.push(j);
            }
        }
        return seen;
    };
    let reachable = reach();
    // The main paths: the shortest way from each way in to every way out and person, one tile wide on each side.
    // Nothing loose that blocks may stand there.
    const main = new Set<number>();
    const goals = map.objects.filter((o) => ['warp', 'npc', 'trainer', 'foe'].includes(o.type) && !o.props?.stroll).map((o) => o.y * w + o.x);
    for (const from of map.objects.filter((o) => o.type === 'spawn')) {
        const start = from.y * w + from.x;
        const came = new Map<number, number>([[start, -1]]);
        const queue = [start];
        for (let q = 0; q < queue.length; q++) {
            const i = queue[q];
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const [nx, ny] = [(i % w) + dx, Math.floor(i / w) + dy];
                const j = ny * w + nx;
                if (nx < 0 || ny < 0 || nx >= w || ny >= h || came.has(j)) continue;
                if (!walkable(j) && !goals.includes(j)) continue;
                came.set(j, i);
                if (walkable(j)) queue.push(j);
            }
        }
        for (const goal of goals) for (let i = came.get(goal) ?? -1; i >= 0; i = came.get(i) ?? -1) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) main.add(i + dy * w + dx);
    }

    const near8 = (x: number, y: number, ids: number[]) => {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && ids.includes(tile(x + dx, y + dy))) return true;
        return false;
    };
    const clearAround = (x: number, y: number) => {
        for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
                if (objectAt.has((y + dy) * w + x + dx)) return false;
                if (KEEP_CLEAR.has(tile(x + dx, y + dy))) return false;
            }
        return true;
    };

    const added: AsciiMap['objects'] = [];
    for (const spec of specs) {
        const rand = rng(`${map.id}:${spec.prop}`);
        const cells: [number, number][] = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (spec.on.includes(tile(x, y))) cells.push([x, y]);
        // A shuffle that is the same on every load.
        for (let i = cells.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [cells[i], cells[j]] = [cells[j], cells[i]];
        }
        const mine: [number, number][] = [];
        for (const [x, y] of cells) {
            if (mine.length >= spec.n) break;
            const i = y * w + x;
            if (spec.near && !near8(x, y, spec.near)) continue;
            if (!spec.walkOver && main.has(i)) continue;
            if (!clearAround(x, y)) continue;
            if (mine.some(([mx, my]) => Math.abs(mx - x) + Math.abs(my - y) < 4)) continue;
            const water = tile(x, y) === T.water;
            // Boats and buoys float: not between two boards, not under the quay's edge.
            const land = (cx: number, cy: number) => tile(cx, cy) !== T.water;
            if (water && ((land(x - 1, y) && land(x + 1, y)) || land(x, y - 1))) continue;
            if (!spec.walkOver && !water) {
                // It may only take its own tile away from where you can walk.
                if (!reachable.has(i)) continue;
                blocked.add(i);
                const after = reach();
                if (after.size !== reachable.size - 1) {
                    blocked.delete(i);
                    continue;
                }
                reachable = after;
            } else if (!water && !reachable.has(i)) continue;
            objectAt.add(i);
            mine.push([x, y]);
            added.push({ type: 'decor', x, y, props: { prop: spec.prop, look: spec.look ?? '', blocks: !spec.walkOver } });
        }
    }
    return { ...map, objects: [...map.objects, ...added] };
}
