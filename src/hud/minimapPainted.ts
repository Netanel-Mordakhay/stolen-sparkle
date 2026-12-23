import Phaser from 'phaser';
import { PH_TILES } from '../placeholder/placeholderArt';

/**
 * The painted minimap look (Netanel's reference, docs/notes/refs-lighting/minimap-style-ref.png): each map's grid
 * is rendered once into a small pixel-art texture (P pixels per tile) with noise patches, ordered dither, soft
 * wobbly edges, water streaks and round blob trees, then cached by key, so drawing it costs nothing per frame.
 * Also the red pixel frame and the chunky pixel markers ("!" objective, "?" not talked to, arrow, chevron).
 */

// ---------------------------------------------------------------- terrain kinds

const enum K {
    Void,
    Grass,
    Tall,
    Flowers,
    Path,
    Sand,
    Wadi,
    Wood,
    Carpet,
    Stone,
    Water,
    Wall,
    StoneWall,
    Roof,
    Furniture,
    Fence
}

/** Things drawn on top of the ground as blobs. */
type Blob = 'tree' | 'fruit' | 'palm' | 'cactus' | 'rock' | 'bush' | 'brown';

const T = PH_TILES;
const GROUND: Partial<Record<number, K>> = {
    [T.grass]: K.Grass,
    [T.flowers]: K.Flowers,
    [T.tallGrass]: K.Tall,
    [T.cucumbers]: K.Tall,
    [T.path]: K.Path,
    [T.door]: K.Path,
    [T.gate]: K.Path,
    [T.stairs]: K.Stone,
    [T.sand]: K.Sand,
    [T.wadi]: K.Wadi,
    [T.boardwalk]: K.Wood,
    [T.floor]: K.Wood,
    [T.carpet]: K.Carpet,
    [T.stone]: K.Stone,
    [T.water]: K.Water,
    [T.fountain]: K.Water,
    [T.wall]: K.Wall,
    [T.brokenWindow]: K.Wall,
    [T.stoneWall]: K.StoneWall,
    [T.roof]: K.Roof,
    [T.fence]: K.Fence,
    [T.tree]: K.Grass,
    [T.fruitTree]: K.Grass,
    [T.palm]: K.Sand,
    [T.cactus]: K.Sand,
    [T.rock]: K.Grass,
    [T.treetop]: K.Grass,
    [T.palmTop]: K.Sand
};
const BLOBS: Partial<Record<number, Blob>> = { [T.tree]: 'tree', [T.fruitTree]: 'fruit', [T.palm]: 'palm', [T.cactus]: 'cactus', [T.rock]: 'rock' };
const DECOR_BLOBS: Record<string, Blob> = { bush: 'bush', stump: 'brown', barrel: 'brown', well: 'rock', pebble: 'rock', flowerpot: 'brown' };
/** Grass, paths, sand and water blend into each other with wobbly edges; walls and floors stay crisp. */
const SOFT = new Set<K>([K.Grass, K.Tall, K.Flowers, K.Path, K.Sand, K.Wadi, K.Water]);

/** Three shades per kind: dark, mid, light (picked by low-frequency noise + dither). */
const SHADES: Record<K, [number, number, number]> = {
    [K.Void]: [0x1e2a22, 0x1e2a22, 0x1e2a22],
    [K.Grass]: [0x2d6a35, 0x3a7c3b, 0x4a8e45],
    [K.Tall]: [0x245a2d, 0x2e6a33, 0x3a7a3a],
    [K.Flowers]: [0x316e37, 0x3e823e, 0x4e9448],
    [K.Path]: [0xc4b088, 0xd5c49c, 0xe2d4ae],
    [K.Sand]: [0xd4bd84, 0xe2cd96, 0xecdcaa],
    [K.Wadi]: [0xb39460, 0xc2a46e, 0xcfb27c],
    [K.Wood]: [0x93693f, 0xa6794b, 0xb48756],
    [K.Carpet]: [0x87393a, 0x99463f, 0xa6534a],
    [K.Stone]: [0x8a8478, 0x9a9488, 0xaaa496],
    [K.Water]: [0x3a7b93, 0x488da3, 0x579caf],
    [K.Wall]: [0x5a5060, 0x675d6e, 0x72687a],
    [K.StoneWall]: [0x575760, 0x63636c, 0x6f6f78],
    [K.Roof]: [0x843a30, 0x95463a, 0xa35242],
    [K.Furniture]: [0x6a4a30, 0x795739, 0x856341],
    [K.Fence]: [0x2d6a35, 0x3a7c3b, 0x4a8e45]
};

const BLOB_LOOK: Record<Blob, { r: number; shades: [number, number, number]; hi: number; edge: number }> = {
    tree: { r: 0.66, shades: [0x1d4a27, 0x295c30, 0x37713a], hi: 0x4f8c48, edge: 0x123620 },
    fruit: { r: 0.62, shades: [0x1d4a27, 0x295c30, 0x37713a], hi: 0x4f8c48, edge: 0x123620 },
    palm: { r: 0.6, shades: [0x2f6a2a, 0x3c7d31, 0x4b8f3a], hi: 0x6aa64c, edge: 0x1d4320 },
    cactus: { r: 0.36, shades: [0x3a7334, 0x47843c, 0x559546], hi: 0x6fad58, edge: 0x24502a },
    rock: { r: 0.42, shades: [0x777168, 0x8d877c, 0xa29c90], hi: 0xbdb7a8, edge: 0x4a463f },
    bush: { r: 0.44, shades: [0x234f2a, 0x2f6233, 0x3c763d], hi: 0x548f4a, edge: 0x153a22 },
    brown: { r: 0.3, shades: [0x5e4029, 0x6e4c31, 0x7c5839], hi: 0x957049, edge: 0x3a2618 }
};

// ---------------------------------------------------------------- noise

function hash(x: number, y: number, seed: number): number {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, seed);
    const b = hash(ix + 1, iy, seed);
    const c = hash(ix, iy + 1, seed);
    const d = hash(ix + 1, iy + 1, seed);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const fbm = (x: number, y: number, seed: number) => valueNoise(x, y, seed) * 0.65 + valueNoise(x * 2.3, y * 2.3, seed + 7) * 0.35;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);

// ---------------------------------------------------------------- the texture

export interface PaintSource {
    width: number;
    height: number;
    /** Placeholder tile id of the ground layer (-1 = nothing). */
    ground(x: number, y: number): number;
    /** Decor objects (props.prop) to draw as small blobs. */
    decor: { x: number; y: number; prop: string }[];
}

/** Renders (once) and returns the key of the painted texture for a map at P pixels per tile. */
export function paintedMapTexture(scene: Phaser.Scene, mapId: string, src: PaintSource, P: number): string {
    const key = `minimap-painted-${mapId}-${P}`;
    if (scene.textures.exists(key)) return key;
    const W = src.width * P;
    const H = src.height * P;
    const tex = scene.textures.createCanvas(key, W, H)!;
    const ctx = tex.getContext();
    const img = ctx.createImageData(W, H);
    const data = img.data;

    const kindAt = (x: number, y: number): K => {
        if (x < 0 || y < 0 || x >= src.width || y >= src.height) return K.Void;
        const id = src.ground(x, y);
        if (id < 0) return K.Void;
        return GROUND[id] ?? K.Furniture;
    };
    const kinds: K[] = [];
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) kinds.push(kindAt(x, y));
    const kind = (x: number, y: number) => (x < 0 || y < 0 || x >= src.width || y >= src.height ? K.Void : kinds[y * src.width + x]);

    /** The kind under a pixel, with soft wobbly edges between soft kinds. */
    const pixelKind = (px: number, py: number): K => {
        const u = (px + 0.5) / P;
        const v = (py + 0.5) / P;
        const k0 = kind(Math.floor(u), Math.floor(v));
        if (!SOFT.has(k0)) return k0;
        const ju = u + (fbm(u * 1.4, v * 1.4, 11) - 0.5) * 0.8;
        const jv = v + (fbm(u * 1.4, v * 1.4, 23) - 0.5) * 0.8;
        const k1 = kind(Math.floor(ju), Math.floor(jv));
        return SOFT.has(k1) ? k1 : k0;
    };

    const kindGrid: K[] = new Array(W * H);
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) kindGrid[py * W + px] = pixelKind(px, py);
    const kAt = (px: number, py: number) => (px < 0 || py < 0 || px >= W || py >= H ? K.Void : kindGrid[py * W + px]);

    const put = (px: number, py: number, c: number) => {
        const i = (py * W + px) * 4;
        data[i] = (c >> 16) & 255;
        data[i + 1] = (c >> 8) & 255;
        data[i + 2] = c & 255;
        data[i + 3] = 255;
    };
    const shadeOf = (shades: [number, number, number], t: number) => shades[Phaser.Math.Clamp(Math.floor(t * 3), 0, 2)];
    const darken = (c: number, f: number) => {
        const r = Math.round(((c >> 16) & 255) * f);
        const g = Math.round(((c >> 8) & 255) * f);
        const b = Math.round((c & 255) * f);
        return (r << 16) | (g << 8) | b;
    };

    for (let py = 0; py < H; py++) {
        for (let px = 0; px < W; px++) {
            const k = kindGrid[py * W + px];
            const u = (px + 0.5) / P;
            const v = (py + 0.5) / P;
            const tx = Math.floor(u);
            const ty = Math.floor(v);
            const dither = BAYER[(py & 3) * 4 + (px & 3)] * 0.35;
            const patches = fbm(u * 0.45, v * 0.45, 3);
            let c = shadeOf(SHADES[k], patches + dither);
            const fy = v - ty; // 0..1 inside the tile
            switch (k) {
                case K.Void:
                    break;
                case K.Tall:
                    if (hash(px, py >> 1, 5) < 0.18) c = 0x1d4c27; // grass blades
                    break;
                case K.Flowers:
                    if (hash(px, py, 9) < 0.07) c = hash(px, py, 10) < 0.5 ? 0xe8a0c0 : 0xf0d860;
                    break;
                case K.Water: {
                    // Sparse diagonal light streaks, broken up by noise (ripples).
                    const s = Math.sin((u * 0.8 - v * 1.6) * 2.4 + fbm(u * 0.6, v * 0.6, 31) * 6);
                    const gate = valueNoise(u * 1.7, v * 1.7, 37);
                    if (s > 0.97 && gate > 0.45) c = 0xb4e0e4;
                    else if (s > 0.9 && gate > 0.35) c = 0x7fc0cc;
                    break;
                }
                case K.Wood:
                    if (Math.floor(fy * 4) !== Math.floor((fy - 1 / P) * 4) || fy < 1 / P) c = darken(c, 0.82); // planks
                    break;
                case K.Roof:
                    if (Math.floor(fy * 3) !== Math.floor((fy - 1 / P) * 3)) c = darken(c, 0.8); // shingles
                    break;
                case K.Stone:
                    if ((px % P === 0 || py % P === 0) && hash(tx, ty, 4) < 0.7) c = darken(c, 0.88);
                    break;
                case K.Wall:
                case K.StoneWall: {
                    // A lit top where the tile above isn't wall, a dark front where the tile below isn't.
                    const wallish = (kk: K) => kk === K.Wall || kk === K.StoneWall || kk === K.Roof;
                    if (!wallish(kind(tx, ty - 1)) && fy < 1.01 / P) c = 0x9a90a0;
                    else if (!wallish(kind(tx, ty + 1)) && fy > 1 - 1.51 / P) c = 0x3e3646;
                    break;
                }
                case K.Fence:
                    if (Math.abs(fy - 0.5) < 0.6 / P || (px % P) === 0) c = 0x7a5a3e;
                    break;
                case K.Furniture:
                    if (px % P === 0 || py % P === 0 || (px + 1) % P === 0 || (py + 1) % P === 0) c = darken(c, 0.7);
                    break;
            }
            // Soft edges get a slightly darker rim on the lower kind (banks, path borders).
            if (SOFT.has(k) && k !== K.Void) {
                const n = [kAt(px - 1, py), kAt(px + 1, py), kAt(px, py - 1), kAt(px, py + 1)];
                if (k === K.Water && n.some((o) => o !== K.Water)) c = 0x2d6478;
                else if ((k === K.Grass || k === K.Tall || k === K.Flowers) && n.some((o) => o === K.Path || o === K.Sand || o === K.Wadi)) c = darken(c, 0.85);
                else if ((k === K.Path || k === K.Sand) && n.some((o) => o === K.Water)) c = 0xb8a47c;
            }
            put(px, py, c);
        }
    }

    // Blobs: trees, palms, rocks and props, top to bottom so lower ones overlap upper ones.
    const blobs: { x: number; y: number; type: Blob }[] = [];
    for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
            const b = BLOBS[src.ground(x, y)];
            if (b) blobs.push({ x: x + 0.5 + (hash(x, y, 41) - 0.5) * 0.22, y: y + 0.5 + (hash(x, y, 42) - 0.5) * 0.22, type: b });
        }
    }
    for (const d of src.decor) {
        const b = DECOR_BLOBS[d.prop];
        if (b) blobs.push({ x: d.x + 0.5, y: d.y + 0.55, type: b });
    }
    blobs.sort((a, b) => a.y - b.y);
    for (const b of blobs) {
        const look = BLOB_LOOK[b.type];
        const r = look.r * (0.92 + hash(Math.floor(b.x * 7), Math.floor(b.y * 7), 43) * 0.16) * P;
        const cx = b.x * P;
        const cy = b.y * P;
        for (let py = Math.floor(cy - r - 1); py <= Math.ceil(cy + r + 1); py++) {
            for (let px = Math.floor(cx - r - 1); px <= Math.ceil(cx + r + 1); px++) {
                if (px < 0 || py < 0 || px >= W || py >= H) continue;
                const dx = px + 0.5 - cx;
                const dy = py + 0.5 - cy;
                const d = Math.hypot(dx, dy);
                // A little lumpiness so clusters read as foliage, not circles.
                const lump = r * (1 + (valueNoise(Math.atan2(dy, dx) * 1.6 + b.x * 3, b.y * 3, 51) - 0.5) * 0.25);
                if (d > lump + 0.6) continue;
                let c: number;
                if (d > lump - 0.6) c = look.edge;
                else {
                    const lit = (-dx - dy) / (r * 1.6) + 0.5; // light from the top-left
                    c = lit > 0.85 && d < r * 0.7 ? look.hi : shadeOf(look.shades, lit + BAYER[(py & 3) * 4 + (px & 3)] * 0.3);
                    if (b.type === 'fruit' && hash(px, py, 61) < 0.08) c = 0xc8443a;
                }
                put(px, py, c);
            }
        }
    }

    ctx.putImageData(img, 0, 0);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}

// ---------------------------------------------------------------- frame and markers

export const PAINT = {
    outline: 0x241411,
    red: 0xc4564a,
    redLight: 0xdc7462,
    redDark: 0x9a3c34,
    backing: 0x1c2620,
    yellow: 0xf4dc4a,
    yellowDark: 0xc9a92a,
    player: 0xd8463a,
    playerLight: 0xf07a60,
    ink: 0x1a1210,
    cream: 0xf3ead0
};

/**
 * A square pixel frame at (0,0) size w×h on a u-pixel grid: dark outline, thick warm-red band with a light top
 * and dark bottom, dark inner line, dark backing. Corners are cut by one pixel (slightly rounded).
 * Returns the inset of the content area.
 */
export function drawPixelFrame(g: Phaser.GameObjects.Graphics, w: number, h: number, u: number): number {
    const rect = (inset: number, colour: number, cut = 1) => {
        const x = inset * u;
        const y = inset * u;
        const rw = w - 2 * inset * u;
        const rh = h - 2 * inset * u;
        g.fillStyle(colour, 1);
        g.fillRect(x + cut * u, y, rw - 2 * cut * u, rh);
        g.fillRect(x, y + cut * u, rw, rh - 2 * cut * u);
    };
    g.fillStyle(0x000000, 0.35).fillRect(u * 2, u * 2, w, h); // drop shadow
    rect(0, PAINT.outline, 2);
    rect(1, PAINT.redDark, 1);
    // Light top/left band, dark bottom/right band: a bevel on the red.
    g.fillStyle(PAINT.redLight, 1).fillRect(2 * u, u, w - 4 * u, u).fillRect(u, 2 * u, u, h - 4 * u);
    rect(2, PAINT.red, 1);
    rect(4, PAINT.outline, 0);
    rect(5, PAINT.backing, 0);
    return 5 * u;
}

/** Pixel bitmaps, '#' = fill, drawn with a one-pixel dark outline. */
export const BITMAPS = {
    bang: ['##', '##', '##', '##', '##', '..', '##', '##'],
    question: ['.####.', '##..##', '....##', '...##.', '..##..', '......', '..##..', '..##..'],
    arrow: ['...#...', '..###..', '..###..', '.#####.', '.#####.', '#######'],
    chevron: ['..#..', '.###.', '##.##']
};

/** Rotation in quarter turns clockwise (0 = as drawn, pointing up). */
function rotated(rows: string[], quarter: number): string[] {
    let out = rows;
    for (let i = 0; i < ((quarter % 4) + 4) % 4; i++) {
        const h = out.length;
        const w = out[0].length;
        const next: string[] = [];
        for (let x = 0; x < w; x++) {
            let line = '';
            for (let y = h - 1; y >= 0; y--) line += out[y][x];
            next.push(line);
        }
        out = next;
    }
    return out;
}

/**
 * Draws a bitmap centred on (cx, cy) with pixel size q: dark outline first, then the fill, and optional
 * light pixels on each run's top edge (a highlight).
 */
export function drawBitmap(g: Phaser.GameObjects.Graphics, cx: number, cy: number, rows: string[], q: number, fill: number, quarter = 0, light?: number): void {
    const bm = rotated(rows, quarter);
    const h = bm.length;
    const w = bm[0].length;
    const x0 = Math.round(cx - (w * q) / 2);
    const y0 = Math.round(cy - (h * q) / 2);
    g.fillStyle(PAINT.ink, 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bm[y][x] === '#') g.fillRect(x0 + (x - 1) * q, y0 + (y - 1) * q, q * 3, q * 3);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (bm[y][x] !== '#') continue;
            const top = y === 0 || bm[y - 1][x] !== '#';
            g.fillStyle(light !== undefined && top ? light : fill, 1).fillRect(x0 + x * q, y0 + y * q, q, q);
        }
    }
}

/** Quarter turns for a direction vector (up = 0). */
export function quarterOf(dx: number, dy: number): number {
    if (dy < 0) return 0;
    if (dx > 0) return 1;
    if (dy > 0) return 2;
    return 3;
}
