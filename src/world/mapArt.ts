import { BUILDINGS } from './asciiMap';
import Phaser from 'phaser';
import { CAR_SHEET, carSheet } from './cars';
import { PH_TILES, PH_TILESET_KEY, TILE } from '../placeholder/placeholderArt';
import { reducedMotion } from './feel';
import { addClip, clipAnim, hasClip } from './lifeArt';

/**
 * Assets' map art drawn over the text maps (feel pass, 2026-12-18).
 *
 * The placeholder tilemap stays the logic: collision, objects, NPCs and the 2.5D shadows still come from it.
 * This reads each cell's placeholder tile and draws the real art instead:
 *   - ground: corner-matched terrain from tiles-overworld and tiles-terrain2, baked into one texture;
 *   - stone walls (H): the tall wall set (grey stone on green maps, sandstone in the desert), with the cell's
 *     own ground redrawn over the wall tile's grass/sand corners when the wall stands on cobble or carpet;
 *   - props: Assets' objects, feet on the cell, y-sorted with the characters; tall ones split so their top
 *     (tree crowns, crane jib, lighthouse lamp) is drawn over the player;
 *   - houses (W R D) and stairs keep the placeholder tiles until the building kits are in.
 *
 * Every part has a switch here; `enabled: false` brings back the placeholder look exactly.
 */
export const MAP_ART = {
    enabled: true,
    terrain: true,
    walls: true,
    props: true,
    /** Assets' looping versions of fountain, lantern, laundry line, palm and fruit tree. */
    animatedProps: true,
    /** Outdoor houses (W R D with a roof, 3 tiles per house: see reshapeHouses in worldMaps.ts) as house objects. */
    houses: true,
    /** Walls of rooms seen from inside (W without a roof) drawn with Assets' plain stone wall (tiles-walls row 2). */
    indoorWalls: true,
    /** Water ripples and tall grass sways (Assets' tiles-water-anim, tiles-grass-anim). */
    animatedTiles: true,
    /** Crow Tower rooms built from Assets' kit-tower (y-sorted wall pieces, slate wall tops) instead of flat wall tiles. */
    towerKit: true,
    /** Desert surface: dark-sand patches, dune ridges, textured cliff tops with pebbles, uneven edge rocks. */
    desertSurface: true,
    /** Harbour water: darker deep water away from the shore and a soft foam line where it meets the quay. */
    waterDepth: true,
    /** Outdoor stone walls (H): paving joints on the wall top and battlements along its rims. */
    wallTops: true
};

/** Maps that get the deep-water shading and foam. */
const SEA_MAPS = new Set(['harbor_road', 'port_ashdod_tavern']);

/** Assets' Crow Tower kit: 80 cells of 52×98 on kit-tower.png; kit-tower-pieces.json says where to cut and draw each. */
export const TOWER_KIT = {
    key: 'map-kit-tower',
    url: 'assets/tiles/kit-tower.png',
    json: 'map-kit-tower-pieces',
    jsonUrl: 'assets/tiles/kit-tower-pieces.json',
    roofKey: 'map-kit-tower-floor-roof',
    roofUrl: 'assets/tiles/kit-tower-floor-roof.png',
    maps: new Set(['crow_tower_1', 'crow_tower_2', 'crow_tower_3'])
};
/** The outside of the Crow Tower at the end of Tower Trail: a front built from the same kit, its doorway lit. Cells. */
export const TOWER_FRONT = { map: 'tower_trail', x0: 22, x1: 26, y1: 5, door: 24 };
interface KitPiece {
    name: string;
    box_in_cell: [number, number, number, number];
    offset_from_cell: [number, number];
    layer: 'floor' | 'ysort' | 'above';
    sort_y?: number;
}

/** Looping versions of overworld tiles: `map` gives base frame -> its frames in the anim sheet. */
export const GROUND_ANIMS = [
    { key: 'map-tiles-water-anim', url: 'assets/tiles/tiles-water-anim.png', json: 'map-tiles-water-anim-json', jsonUrl: 'assets/tiles/tiles-water-anim.json' },
    { key: 'map-tiles-grass-anim', url: 'assets/tiles/tiles-grass-anim.png', json: 'map-tiles-grass-anim-json', jsonUrl: 'assets/tiles/tiles-grass-anim.json' }
];

/** Which house object each map's outdoor houses use. */
const HOUSE_OBJECT: Record<string, string> = { port_ashdod_tavern: 'harbour-house', harbor_road: 'harbour-house', pizza_oasis: 'adobe-house' };
const DEFAULT_HOUSE = 'cottage';

export const MAP_TILESETS = {
    overworld: { key: 'map-tiles-overworld', url: 'assets/tiles/tiles-overworld.png' },
    terrain2: { key: 'map-tiles-terrain2', url: 'assets/tiles/tiles-terrain2.png' },
    walls: { key: 'map-tiles-walls', url: 'assets/tiles/tiles-walls.png', json: 'map-tiles-walls-json', jsonUrl: 'assets/tiles/tiles-walls.json' }
};
/** Object tables; a prefix is part of the file name and of the name we use (objects-tower: tower-<name>.png). */
export const MAP_OBJECT_JSONS: { key: string; url: string; prefix?: string }[] = [
    { key: 'map-objects', url: 'assets/tiles/objects/objects.json' },
    { key: 'map-objects-maps', url: 'assets/tiles/objects/objects-maps.json' },
    { key: 'map-objects-props', url: 'assets/tiles/objects/objects-props.json' },
    { key: 'map-objects-city', url: 'assets/tiles/objects/objects-city.json' },
    { key: 'map-objects-tower', url: 'assets/tiles/objects/objects-tower.json', prefix: 'tower-' }
];
/** Looping props (`<name>-anim`). objects-anim-2 also lists its own statics (rowboat, pennant, market stall). */
export const MAP_OBJECT_ANIMS_JSONS = [
    { key: 'map-objects-anim', url: 'assets/tiles/objects/objects-anim.json' },
    { key: 'map-objects-anim-2', url: 'assets/tiles/objects/objects-anim-2.json' }
];
export const mapObjectKey = (name: string) => `mapobj-${name}`;
/** Single props Assets made outside the object sheets (placed as map decor objects; origin bottom centre). */
/** Round 2: stained-glass windows on the Crow Tower's north walls (Assets' tower-window-stained). */
export const TOWER_WINDOWS = true;

export const LOOSE_PROPS: Record<string, string> = {
    'tower-window-stained': 'assets/tiles/objects/tower-window-stained.png',
    'bar-table-candle': 'assets/tiles/objects/bar-table-candle.png',
    ...Object.fromEntries(
        // Round 3: signs, the tower's hoard, the laser pointer.
        ['sign-ben-gurion-university', 'apartments-lady', 'coin', 'student-card', 'laser-pointer', 'hoard-candle-jar', 'hoard-pizza-sign', 'hoard-guitar-pick', 'hoard-clipboard', 'hoard-sunglasses', 'hoard-wooden-spoon', 'pizza-sign-frame', 'pizza-slice-sign'].map((n) => [n, `assets/tiles/objects/${n}.png`])
    )
};
/** Three of the pigeon's folded notes, pinned in a row (drawn from `note-folded`). */
const PINNED_NOTES = 'pinned-notes';
function pinNotes(s: Phaser.Scene, key: string): void {
    const note = mapObjectKey('note-folded');
    if (s.textures.exists(key) || !s.textures.exists(note)) return;
    const c = s.textures.createCanvas(key, 28, 27)!;
    const img = s.textures.get(note).getSourceImage() as HTMLImageElement;
    [[1, 1], [15, 3], [7, 14]].forEach(([x, y]) => {
        c.context.drawImage(img, x, y + 2);
        c.context.fillStyle = '#d8404a';
        c.context.fillRect(x + 5, y, 2, 3);
    });
    c.refresh();
}
export const mapObjectAnimKey = (name: string) => `mapobj-${name}-anim`;

export interface MapObjectDef {
    canvas: [number, number];
    origin_px: [number, number];
    split_row?: number;
    footprint?: [number, number, number, number];
}
export interface MapObjectAnimDef {
    file: string;
    frame_w: number;
    frame_h: number;
    frames: number;
    fps: number;
    origin_px: [number, number];
    replaces?: string;
}

// ------------------------------------------------------------------------------------------- terrain

type Terrain = 'grass' | 'path' | 'tallgrass' | 'water' | 'sand' | 'boardwalk' | 'cobble' | 'flagstone' | 'carpet' | 'wadi' | 'planks';

/** Corner-Wang sets: column = NW*8 + NE*4 + SW*2 + SE*1, a corner is 1 when it is the upper terrain. */
const SETS: { tex: keyof typeof MAP_TILESETS; row: number; lower: Terrain; upper: Terrain }[] = [
    { tex: 'overworld', row: 0, lower: 'path', upper: 'grass' },
    { tex: 'overworld', row: 1, lower: 'water', upper: 'grass' },
    { tex: 'overworld', row: 2, lower: 'grass', upper: 'tallgrass' },
    { tex: 'overworld', row: 3, lower: 'sand', upper: 'grass' },
    { tex: 'overworld', row: 4, lower: 'water', upper: 'boardwalk' },
    { tex: 'terrain2', row: 0, lower: 'cobble', upper: 'grass' },
    { tex: 'terrain2', row: 1, lower: 'flagstone', upper: 'carpet' },
    { tex: 'terrain2', row: 2, lower: 'wadi', upper: 'sand' },
    { tex: 'terrain2', row: 3, lower: 'flagstone', upper: 'planks' }
];

/** At a corner where terrains meet, the higher one wins, so narrow paths, piers and rugs keep their width. */
const PRIORITY: Record<Terrain, number> = {
    grass: 0,
    flagstone: 0,
    sand: 1,
    carpet: 1,
    planks: 1,
    water: 2,
    tallgrass: 3,
    wadi: 3,
    path: 4,
    cobble: 4,
    boardwalk: 5
};

const P = PH_TILES;
const INDOOR_FLOORS = new Set<Terrain>(['planks', 'carpet', 'flagstone']);
const PLAIN_WALL_MAPS = new Set(['harbor_road', 'port_ashdod_tavern', 'crow_tower_1', 'crow_tower_2', 'crow_tower_3']);
const GROUND: Partial<Record<number, Terrain>> = {
    [P.grass]: 'grass',
    [P.path]: 'path',
    [P.tallGrass]: 'tallgrass',
    [P.water]: 'water',
    [P.sand]: 'sand',
    [P.boardwalk]: 'boardwalk',
    [P.stone]: 'cobble',
    // Indoor floors (Nati's home, the tavern): Assets' warm planks.
    [P.floor]: 'planks',
    [P.carpet]: 'carpet',
    [P.wadi]: 'wadi'
};

/** Placeholder tile → Assets' object. Objects stand on the terrain around them. */
const PROPS: Partial<Record<number, string>> = {
    [P.tree]: 'tree',
    [P.fruitTree]: 'fruit-tree',
    [P.palm]: 'palm',
    [P.cactus]: 'cactus',
    [P.rock]: 'rock',
    [P.fence]: 'fence',
    [P.sign]: 'sign',
    [P.flowers]: 'flowers',
    [P.fountain]: 'fountain',
    [P.bench]: 'bench',
    [P.crate]: 'crate',
    [P.container]: 'container',
    [P.crane]: 'crane',
    [P.gate]: 'garden-gate',
    [P.hoard]: 'hoard-pile',
    [P.lantern]: 'lantern',
    [P.brokenWindow]: 'window-bird',
    [P.catTree]: 'cat-tree',
    [P.laundry]: 'laundry-line',
    [P.cucumbers]: 'cucumbers',
    [P.lighthouse]: 'lighthouse',
    [P.throne]: 'throne',
    [P.canopy]: 'canopy',
    [P.jukebox]: 'jukebox',
    [P.tv]: 'tv',
    [P.mirror]: 'mirror',
    [P.bed]: 'bed',
    [P.table]: 'table',
    [P.counter]: 'counter'
};

/** Props drawn once per group of touching cells (a 2×2 fountain is one fountain), spread across its width. */
/** Grouped props drawn once, scaled up (whole pixels) to fill their group: the plaza fountain. */
const FILL = new Set(['fountain']);
const GROUPED = new Set(['fountain', 'laundry-line', 'table', 'container', 'bench', 'crane', 'bed', 'garden-gate', 'canopy', 'lighthouse']);

/** Placeholder tiles still drawn as they are (houses, stairs) until their art is in. */
const KEEP = new Set<number>([P.wall, P.roof, P.door, P.stairs]);

/** The column of the stairs that lead up, in each tower room (the other ones lead back down). */
const STAIRS_UP: Record<string, number> = { crow_tower_1: 14, crow_tower_2: 1 };

/** Maps drawn with the desert pieces (sandstone cliffs, sand rocks). */
export const DESERT_MAPS = new Set(['dusty_dunes', 'pizza_oasis', 'tower_trail']);

const DEPTH_GROUND = -10;

/**
 * A copy of a 32 px tile sheet with every tile's edge pixels repeated one pixel outward (34 px cells), same frame
 * numbers. Copying a tile on the GPU can pick up the next tile's edge row on some rows (thin seams across the ground:
 * the sand drew grass and water lines); with the padding, that neighbour row is the tile's own edge.
 */
function padded(scene: Phaser.Scene, key: string): string {
    const out = `${key}--padded`;
    if (scene.textures.exists(out)) return out;
    const src = scene.textures.get(key);
    if (!src || src.key === '__MISSING') return key;
    const names = src.getFrameNames().filter((n) => n !== '__BASE');
    if (!names.length) return key;
    const img = src.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    const cols = Math.max(1, Math.floor(img.width / TILE));
    const rows = Math.ceil(names.length / cols);
    const C = TILE + 2;
    const tex = scene.textures.createCanvas(out, cols * C, rows * C);
    if (!tex) return key;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    for (const name of names) {
        const f = src.get(name);
        const i = Number(name);
        const dx = (i % cols) * C;
        const dy = Math.floor(i / cols) * C;
        const [sx, sy, w, h] = [f.cutX, f.cutY, f.cutWidth, f.cutHeight];
        ctx.drawImage(img, sx, sy, w, h, dx + 1, dy + 1, w, h);
        // Edges, then corners, one pixel out.
        ctx.drawImage(img, sx, sy, w, 1, dx + 1, dy, w, 1);
        ctx.drawImage(img, sx, sy + h - 1, w, 1, dx + 1, dy + h + 1, w, 1);
        ctx.drawImage(img, sx, sy, 1, h, dx, dy + 1, 1, h);
        ctx.drawImage(img, sx + w - 1, sy, 1, h, dx + w + 1, dy + 1, 1, h);
        ctx.drawImage(img, sx, sy, 1, 1, dx, dy, 1, 1);
        ctx.drawImage(img, sx + w - 1, sy, 1, 1, dx + w + 1, dy, 1, 1);
        ctx.drawImage(img, sx, sy + h - 1, 1, 1, dx, dy + h + 1, 1, 1);
        ctx.drawImage(img, sx + w - 1, sy + h - 1, 1, 1, dx + w + 1, dy + h + 1, 1, 1);
        tex.add(name, 0, dx + 1, dy + 1, w, h);
    }
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return out;
}

/** A stable pseudo-random integer per cell (placement variety that is the same every visit). */
function hash2(x: number, y: number): number {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}
/** Smooth 0..1 noise from hash2 at integer points. */
function valueNoise(x: number, y: number, seed: number): number {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const sx = (x - x0) * (x - x0) * (3 - 2 * (x - x0));
    const sy = (y - y0) * (y - y0) * (3 - 2 * (y - y0));
    const v = (ix: number, iy: number) => (hash2(ix + seed * 101, iy - seed * 57) % 1000) / 1000;
    const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
    const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
}
const DEPTH_ABOVE = 100000;

type WallCorner = 'lower' | 'upper' | 'trans';
interface WallTile {
    corners: { NW: WallCorner; NE: WallCorner; SW: WallCorner; SE: WallCorner };
    inner: [number, number, number, number];
}

/** The middle of the topmost opaque run of pixels in a texture (a chimney's top), cached per texture. */
const topCache = new Map<string, [number, number] | null>();
function topOpaque(scene: Phaser.Scene, key: string): [number, number] | null {
    if (topCache.has(key)) return topCache.get(key)!;
    const img = scene.textures.get(key).getSourceImage() as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let found: [number, number] | null = null;
    for (let y = 0; y < c.height && !found; y++) {
        let x0 = -1;
        let x1 = -1;
        for (let x = 0; x < c.width; x++) {
            if (data[(y * c.width + x) * 4 + 3] < 128) {
                if (x0 >= 0) break;
                continue;
            }
            if (x0 < 0) x0 = x;
            x1 = x;
        }
        if (x0 >= 0) found = [Math.round((x0 + x1) / 2), y];
    }
    topCache.set(key, found);
    return found;
}

export class MapArt {
    private readonly made: Phaser.GameObjects.GameObject[] = [];
    private readonly timers: Phaser.Time.TimerEvent[] = [];
    /** Desert rock cells drawn as sandstone cliff instead of boulders (part of a solid 2×2 of rock). */
    private readonly cliff = new Set<number>();
    /** Cells of outdoor houses drawn as house objects (their placeholder tiles are not drawn). */
    private readonly houseCells = new Set<number>();
    /** Indoor W cells drawn with the plain stone wall set (their placeholder tiles are not drawn). */
    private readonly indoorWallCells = new Set<number>();

    /** True when the art is switched on and loaded, so the placeholder layers can be hidden. */
    static ready(scene: Phaser.Scene): boolean {
        return MAP_ART.enabled && scene.textures.exists(MAP_TILESETS.overworld.key) && scene.textures.exists(MAP_TILESETS.terrain2.key);
    }

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly mapId: string,
        private readonly width: number,
        private readonly height: number,
        /** The placeholder tile id of each cell (ground layer), -1 for none. */
        private readonly cells: number[]
    ) {
        if (DESERT_MAPS.has(mapId)) this.findCliffs();
        const houses = MAP_ART.houses ? this.findHouses() : [];
        this.drawGround();
        if (MAP_ART.props) this.placeProps();
        for (const h of houses) this.placeHouse(h);
    }

    /** Part of an outdoor house, which has its own picture (so the 2.5D view must not stand its ground up). */
    isHouse(x: number, y: number): boolean {
        return this.houseCells.has(y * this.width + x);
    }

    destroy(): void {
        this.timers.forEach((t) => t.remove());
        this.made.forEach((o) => o.destroy());
        this.made.length = 0;
    }

    /** Groups of W/R/D that have a roof (rooms seen from inside have none), with their bounds. */
    private findHouses(): { x0: number; x1: number; y1: number }[] {
        const isHouse = (id: number) => id === P.wall || id === P.roof || id === P.door;
        const seen = new Set<number>();
        const out: { x0: number; x1: number; y1: number }[] = [];
        for (let i = 0; i < this.cells.length; i++) {
            if (!isHouse(this.cells[i]) || seen.has(i)) continue;
            const group: number[] = [];
            const stack = [i];
            seen.add(i);
            while (stack.length) {
                const j = stack.pop()!;
                group.push(j);
                const jx = j % this.width;
                const jy = Math.floor(j / this.width);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = jx + dx;
                    const ny = jy + dy;
                    const k = ny * this.width + nx;
                    if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height || seen.has(k) || !isHouse(this.cells[k])) continue;
                    seen.add(k);
                    stack.push(k);
                }
            }
            if (!group.some((j) => this.cells[j] === P.roof)) continue;
            group.forEach((j) => this.houseCells.add(j));
            const xs = group.map((j) => j % this.width);
            out.push({ x0: Math.min(...xs), x1: Math.max(...xs), y1: Math.max(...group.map((j) => Math.floor(j / this.width))) });
        }
        return out;
    }

    /** One house object per 3 tiles of the group, feet on its bottom edge (houses side by side share a group). */
    private placeHouse(h: { x0: number; x1: number; y1: number }): void {
        const width = h.x1 - h.x0 + 1;
        const building = BUILDINGS[this.mapId]?.find((b) => b.x0 === h.x0 && b.y1 === h.y1);
        if (building) return this.placeOne(building.prop, (h.x0 + width / 2) * TILE, (h.y1 + 1) * TILE - 2, h.x0);
        const name = HOUSE_OBJECT[this.mapId] ?? DEFAULT_HOUSE;
        const n = Math.max(1, Math.round(width / 3));
        for (let k = 0; k < n; k++) this.placeOne(name, (h.x0 + (width * (k + 0.5)) / n) * TILE, (h.y1 + 1) * TILE - 2, h.x0 + k);
    }

    private findCliffs(): void {
        const rock = (x: number, y: number) => x >= 0 && y >= 0 && x < this.width && y < this.height && this.cells[y * this.width + x] === P.rock;
        for (let y = 0; y < this.height - 1; y++)
            for (let x = 0; x < this.width - 1; x++)
                if (rock(x, y) && rock(x + 1, y) && rock(x, y + 1) && rock(x + 1, y + 1))
                    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.cliff.add((y + dy) * this.width + x + dx);
    }

    // ------------------------------------------------------------------ ground

    /** The terrain each cell shows: its own, or for props, walls and houses the terrain around it. */
    private terrains(): Terrain[] {
        const own = this.cells.map((id) => GROUND[id] ?? null);
        const fallback: Terrain = DESERT_MAPS.has(this.mapId) ? 'sand' : 'grass';
        const out: Terrain[] = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const mine = own[y * this.width + x];
                if (mine) {
                    out.push(mine);
                    continue;
                }
                // Most common terrain in the 3×3 around (then 5×5), else the map's base.
                // Walls never borrow an indoor floor (it would leak outside along the wall's top).
                const isWallCell = [P.stoneWall, P.wall, P.roof, P.door, P.brokenWindow].includes(this.cells[y * this.width + x] as never);
                const count = new Map<Terrain, number>();
                for (const r of [1, 2]) {
                    for (let dy = -r; dy <= r; dy++)
                        for (let dx = -r; dx <= r; dx++) {
                            const nx = x + dx;
                            const ny = y + dy;
                            if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
                            const t = own[ny * this.width + nx];
                            if (t && t !== 'water' && !(isWallCell && INDOOR_FLOORS.has(t))) count.set(t, (count.get(t) ?? 0) + 1);
                        }
                    if (count.size) break;
                }
                let best: Terrain = fallback;
                let n = 0;
                for (const [t, c] of count) if (c > n) [best, n] = [t, c];
                out.push(best);
            }
        }
        return out;
    }

    private drawGround(): void {
        const s = this.scene;
        const rt = s.add.renderTexture(0, 0, this.width * TILE, this.height * TILE).setOrigin(0).setDepth(DEPTH_GROUND);
        this.made.push(rt);
        const terrain = this.terrains();
        const at = (x: number, y: number) => terrain[Phaser.Math.Clamp(y, 0, this.height - 1) * this.width + Phaser.Math.Clamp(x, 0, this.width - 1)];
        // Corner (vx, vy) is shared by the cells (vx-1..vx, vy-1..vy); the highest-priority terrain wins.
        const corner = (vx: number, vy: number): Terrain => {
            const four = [at(vx - 1, vy - 1), at(vx, vy - 1), at(vx - 1, vy), at(vx, vy)];
            return four.reduce((a, b) => (PRIORITY[b] > PRIORITY[a] ? b : a));
        };

        const groundFrames: { key: string; frame: number }[] = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const own = terrain[y * this.width + x];
                const c = [corner(x, y), corner(x + 1, y), corner(x, y + 1), corner(x + 1, y + 1)]; // NW NE SW SE
                const pick = this.pickTile(own, c);
                groundFrames.push(pick);
                rt.drawFrame(padded(s, pick.key), pick.frame, x * TILE, y * TILE);
            }
        }

        const kit = this.towerKitReady();
        if (kit) this.buildTowerKit(rt, kit);
        const front = this.mapId === TOWER_FRONT.map;
        if (front) this.towerFront();
        if (this.mapId === 'pizza_oasis') this.pizzaSign();
        if (MAP_ART.walls && !kit) {
            this.drawWalls(rt, groundFrames, (i) => (!front && this.cells[i] === P.stoneWall) || this.cliff.has(i));
            // Rooms seen from inside (W without a roof: Nati's home, the tavern) get the plain stone wall.
            const inside = (i: number) => (this.cells[i] === P.wall || this.cells[i] === P.brokenWindow) && !this.houseCells.has(i);
            if (MAP_ART.indoorWalls && this.cells.some((_, i) => inside(i)) && this.drawWalls(rt, groundFrames, inside, 2)) {
                this.cells.forEach((_, i) => inside(i) && this.cells[i] === P.wall && this.indoorWallCells.add(i));
            }
        }

        if (MAP_ART.desertSurface && DESERT_MAPS.has(this.mapId)) this.desertSurface(rt, terrain);
        if (MAP_ART.waterDepth && SEA_MAPS.has(this.mapId)) this.seaSurface(terrain);

        for (let y = 0; y < this.height; y++)
            for (let x = 0; x < this.width; x++) {
                const id = this.cells[y * this.width + x];
                if (id === P.stairs && y < this.height - 1) {
                    this.stairwell(x, y);
                    continue;
                }
                if (KEEP.has(id) && !this.houseCells.has(y * this.width + x) && !this.indoorWallCells.has(y * this.width + x)) rt.drawFrame(padded(s, PH_TILESET_KEY), id, x * TILE, y * TILE);
            }
        if (MAP_ART.animatedTiles && !reducedMotion()) this.animateGround(rt, groundFrames);
    }

    /**
     * Stairs through the back wall of a tower room: an archway with steps in it. Going up they climb into warm light,
     * going down they sink into the dark (STAIRS_UP says which). He walks in front of it, onto the first step.
     */
    private stairwell(x: number, y: number): void {
        const s = this.scene;
        const up = STAIRS_UP[this.mapId] === x;
        const key = `map-stairs-${up ? 'up' : 'down'}`;
        const [w, h] = [44, 66];
        if (!s.textures.exists(key)) {
            const t = s.textures.createCanvas(key, w, h)!;
            const c = t.context;
            const box = (color: string, bx: number, by: number, bw: number, bh: number) => ((c.fillStyle = color), c.fillRect(bx, by, bw, bh));
            const mix = (a: number[], b: number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
            // The arch: light stones round a dark opening, rounded at the top.
            const rowIn = (r: number) => (r < 4 ? 9 - r * 2 : r < 7 ? 2 : r < 9 ? 1 : 0);
            for (let r = 0; r < h; r++) {
                const a = Math.max(0, rowIn(r));
                box(r % 11 === 10 ? '#4c4a5c' : '#8b889c', a, r, w - 2 * a, 1);
                if (r >= 5) {
                    const b = 5 + Math.max(0, rowIn(r - 5));
                    box(up ? mix([255, 214, 140], [60, 40, 40], Math.min(1, (r - 5) / 34)) : '#07060c', b, r, w - 2 * b, 1);
                }
            }
            box('#b7b4c6', 9, 0, w - 18, 1);
            // Seven steps, each a light tread over its darker face, narrower the further in they are.
            const n = 7;
            for (let i = n - 1; i >= 0; i--) {
                const k = i / (n - 1);
                const [sy, sw] = [h - 7 - i * 6, w - 8 - i * 3];
                const sx = Math.round((w - sw) / 2);
                const far = up ? [255, 226, 160] : [16, 14, 24];
                box(mix([206, 202, 216], far, k * 0.85), sx, sy, sw, 3);
                box(mix([104, 100, 120], up ? [176, 116, 70] : [8, 7, 14], k * 0.9), sx, sy + 3, sw, 4);
            }
            t.refresh();
            t.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        const foot = y * TILE + 18;
        this.made.push(s.add.image(x * TILE + TILE / 2, foot, key).setOrigin(0.5, 1).setDepth(foot).setData('groundY', foot));
    }

    private towerKitReady(): Record<string, KitPiece> | null {
        const s = this.scene;
        if (!MAP_ART.towerKit || !TOWER_KIT.maps.has(this.mapId) || !s.textures.exists(TOWER_KIT.key) || !s.textures.exists(TOWER_KIT.roofKey)) return null;
        const data = s.cache.json.get(TOWER_KIT.json) as { pieces?: Record<string, KitPiece>; cell: [number, number]; per_row: number } | undefined;
        if (!data?.pieces) return null;
        // One frame per piece, cut at its box in the 52×98 cell.
        const tex = s.textures.get(TOWER_KIT.key);
        for (const [id, p] of Object.entries(data.pieces)) {
            if (tex.has(`p${id}`)) continue;
            const i = Number(id);
            const [x0, y0, x1, y1] = p.box_in_cell;
            tex.add(`p${id}`, 0, (i % data.per_row) * data.cell[0] + x0, Math.floor(i / data.per_row) * data.cell[1] + y0, x1 - x0, y1 - y0);
        }
        tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
        return data.pieces;
    }

    /**
     * The tower rooms: the stone ring (H) becomes slate wall tops, and every floor cell along it carries the kit's wall
     * piece on that side (north walls behind the player, east/west wall tops and south walls in front), y-sorted.
     */
    private buildTowerKit(rt: Phaser.GameObjects.RenderTexture, pieces: Record<string, KitPiece>): void {
        const s = this.scene;
        const W = this.width;
        const isWall = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= this.height || this.cells[y * W + x] === P.stoneWall;
        for (let y = 0; y < this.height; y++) for (let x = 0; x < W; x++) if (isWall(x, y)) rt.drawFrame(TOWER_KIT.roofKey, undefined, x * TILE, y * TILE);
        /** `flat`: lies on the wall's top edge, behind anyone on the floor. `foot`: the ground line the piece is drawn from. */
        const put = (id: number, x: number, y: number, dy = 0, how: { flat?: boolean; foot?: number } = {}) => {
            const p = pieces[id];
            if (!p) return;
            const spr = s.add.image(x * TILE + p.offset_from_cell[0], y * TILE + p.offset_from_cell[1] + dy, TOWER_KIT.key, `p${id}`).setOrigin(0);
            spr.setDepth(how.flat ? 2 : p.layer === 'above' ? DEPTH_ABOVE : y * TILE + (p.sort_y ?? 0));
            if (how.foot !== undefined) spr.setData('groundY', how.foot);
            this.made.push(spr);
        };
        for (let y = 0; y < this.height; y++)
            for (let x = 0; x < W; x++) {
                if (isWall(x, y)) continue;
                const n = isWall(x, y - 1), e = isWall(x + 1, y), so = isWall(x, y + 1), w = isWall(x - 1, y);
                if (n) put(1, x, y);
                // The south wall stands in the stone row below, its top at that row's top edge, so the room's last
                // floor row stays in view (the kit's own spot would hide a player walking along it). Its top edge is what
                // the tilted view holds in place: from its foot, the wall would stand up over that row.
                const foot = { foot: (y + 1) * TILE };
                if (so) put(3, x, y + 1, 26, foot);
                // The way out (stairs in the south wall): nothing over it, or over whoever steps in from it.
                if (this.cells[y * W + x] === P.stairs && y === this.height - 1) continue;
                // The side wall tops; where they meet the north wall, the matching corner piece.
                if (e) put(n ? 5 : 2, x, y, 0, { flat: true });
                if (w) put(n ? 8 : 4, x, y, 0, { flat: true });
                if (so && e) put(6, x, y + 1, 26, foot);
                if (so && w) put(7, x, y + 1, 26, foot);
                // A torch in an iron sconce every few tiles along the north wall (Assets' tower-wall-sconce + amb-torch).
                if (n && !e && !w && x % 4 === 2) this.hangSconce(x * TILE + TILE / 2, y * TILE + 6, y * TILE + 13);
                // Assets' stained-glass window between the sconces (it glows at night through its _e mask).
                if (TOWER_WINDOWS && n && !e && !w && x % 4 === 0) this.hangWindow(x * TILE + TILE / 2, y * TILE + 2, y * TILE + 12);
            }
    }

    /**
     * The tower seen from the road: five tiles wide and taller than the picture, in the kit's own stone, with windows,
     * banners, torches and one open door full of light (the warp stands in it).
     */
    private towerFront(): void {
        const s = this.scene;
        const { x0, x1, y1, door } = TOWER_FRONT;
        if (!s.textures.exists(TOWER_KIT.key)) return;
        const data = s.cache.json.get(TOWER_KIT.json) as { pieces: Record<string, KitPiece>; cell: [number, number]; per_row: number };
        const kit = s.textures.get(TOWER_KIT.key).getSourceImage() as HTMLImageElement;
        const cut = (id: number, dy: number, h: number): [number, number, number, number] => {
            const [bx, by, bx1] = data.pieces[String(id)].box_in_cell;
            return [(id % data.per_row) * data.cell[0] + bx, Math.floor(id / data.per_row) * data.cell[1] + by + dy, bx1 - bx, h];
        };
        const W = (x1 - x0 + 1) * TILE;
        const H = 252;
        const key = 'map-tower-front';
        const [dw, dh] = [38, 54];
        if (!s.textures.exists(key)) {
            const t = s.textures.createCanvas(key, W, H)!;
            const c = t.context;
            c.imageSmoothingEnabled = false;
            const brick = cut(1, 12, 32); // the dark face of a wall piece
            const cap = cut(3, 0, 11); // its light top
            const lay = (src: [number, number, number, number], x: number, y: number) => c.drawImage(kit, ...src, x, y, src[2], src[3]);
            for (let y = H - 32; y > 24 - 32; y -= 32) for (let x = 0; x < W; x += TILE) if (y >= 24) lay(brick, x, y);
            // Battlements, and a light ledge under them and at mid height.
            for (let x = 0; x < W; x += TILE) lay(cap, x, 24);
            for (let x = 4; x < W - 8; x += 26) {
                c.drawImage(kit, cap[0], cap[1], 18, 11, x, 2, 18, 11);
                c.drawImage(kit, brick[0], brick[1], 18, 12, x, 13, 18, 12);
            }
            for (let x = 0; x < W; x += TILE) lay(cap, x, 128);
            c.fillStyle = 'rgba(0,0,0,0.35)';
            c.fillRect(0, 35, W, 5);
            c.fillRect(0, 139, W, 5);
            // Corner piers: lighter stone down both sides.
            for (let y = 36; y < H; y += 11) for (const x of [0, W - 14]) c.drawImage(kit, cap[0], cap[1], 14, 11, x, y, 14, 11);
            c.fillStyle = 'rgba(0,0,0,0.3)';
            c.fillRect(14, 36, 3, H - 36);
            c.fillRect(W - 17, 36, 3, H - 36);
            // The door's stone frame, two steps wider than the opening.
            const dx = (door - x0 + 0.5) * TILE - dw / 2;
            c.fillStyle = '#17131c';
            c.fillRect(dx - 9, H - dh - 4, dw + 18, dh + 4);
            c.fillRect(dx - 4, H - dh - 9, dw + 8, 6);
            for (let y = H - 11; y > H - dh - 2; y -= 11) for (const x of [dx - 8, dx + dw]) c.drawImage(kit, cap[0], cap[1], 8, 10, x, y, 8, 10);
            for (let x = dx - 4; x < dx + dw + 4; x += 12) c.drawImage(kit, cap[0], cap[1], 11, 8, x, H - dh - 8, 11, 8);
            t.refresh();
            t.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        const lit = 'map-tower-door-light';
        if (!s.textures.exists(lit)) {
            // Warm light in whole-pixel steps, brightest low in the middle, and a stair going up in it.
            const t = s.textures.createCanvas(lit, dw, dh)!;
            const c = t.context;
            const tones = ['#7a3a1c', '#a8542a', '#d68038', '#f2ac50', '#ffd888'];
            tones.forEach((col, i) => {
                c.fillStyle = col;
                const inset = i * 3;
                c.fillRect(inset, (i ? inset + 4 : 4), dw - inset * 2, dh);
                c.fillRect(inset + 4, i ? inset + 1 : 0, dw - inset * 2 - 8, 4);
            });
            c.fillStyle = 'rgba(122,58,28,0.55)';
            for (let i = 0; i < 4; i++) c.fillRect(12 - i * 2, dh - 4 - (3 - i) * 6, dw - 24 + i * 4, 2);
            t.refresh();
            t.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        // Its foot lies inside the door's row, so whoever steps into the doorway stands in front of it.
        const foot = y1 * TILE + 8;
        const mid = ((x0 + x1 + 1) / 2) * TILE;
        const doorX = (door + 0.5) * TILE;
        const add = (o: Phaser.GameObjects.Image) => {
            this.made.push(o);
            return o;
        };
        add(s.add.image(mid, foot, key).setOrigin(0.5, 1).setDepth(foot));
        add(s.add.image(doorX, foot, lit).setOrigin(0.5, 1).setDepth(foot + 0.1).setData('ownLight', true));
        const hung = (name: string, dx: number, up: number) => {
            if (s.textures.exists(mapObjectKey(name))) add(s.add.image(doorX + dx, foot - up, mapObjectKey(name)).setOrigin(0.5, 1).setDepth(foot + 0.2).setData('groundY', foot));
        };
        hung('tower-banner', -56, 62);
        hung('tower-banner', 56, 62);
        for (const dx of [-34, 34]) {
            this.hangSconce(doorX + dx, foot - 30, foot + 0.3, foot);
            hung('tower-window-stained', dx, 136);
        }
    }

    /** The slice on chains above Caldo's middle stall (its posts stand behind the canopy), swaying a little. */
    private pizzaSign(): void {
        const s = this.scene;
        const [frame, slice] = [mapObjectKey('pizza-sign-frame'), mapObjectKey('pizza-slice-sign')];
        if (!s.textures.exists(frame) || !s.textures.exists(slice)) return;
        const [x, bottom, groundY] = [6 * TILE, 86, 127];
        const posts = s.add.image(x, bottom, frame).setOrigin(0.5, 1).setDepth(groundY - 1.2).setData('groundY', groundY);
        const sign = s.add.image(x, bottom - 48, slice).setOrigin(0.5, 0).setDepth(groundY - 1.1).setData('groundY', groundY);
        this.made.push(posts, sign);
        if (!reducedMotion()) s.tweens.add({ targets: sign, angle: { from: -3, to: 3 }, duration: 1250, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
    }

    private hangWindow(fx: number, fy: number, depth: number): void {
        const key = mapObjectKey('tower-window-stained');
        if (!this.scene.textures.exists(key)) return;
        this.made.push(this.scene.add.image(fx, fy, key).setOrigin(0.5, 1).setScale(1.4).setDepth(depth));
    }

    private hangSconce(fx: number, fy: number, depth: number, ground?: number): void {
        const s = this.scene;
        const key = mapObjectKey('tower-wall-sconce');
        if (!s.textures.exists(key)) return;
        const sconce = s.add.image(fx, fy, key).setOrigin(6 / 12, 26 / 27).setDepth(depth);
        this.made.push(sconce);
        if (ground !== undefined) sconce.setData('groundY', ground);
        if (reducedMotion() || !hasClip(s, 'amb-torch')) return;
        const flame = addClip(s, 'amb-torch', fx, fy - 26, { loop: true, randomStart: true }).setDepth(depth + 0.5);
        if (ground !== undefined) flame.setData('groundY', ground);
        this.made.push(flame);
    }

    /** Redraws only the water and tall-grass cells from their anim sheets, frame by frame. */
    private animateGround(rt: Phaser.GameObjects.RenderTexture, ground: { key: string; frame: number }[]): void {
        const s = this.scene;
        // Cells with a wall, a cliff, a kept placeholder or a house on or next to them keep their picture.
        const touched = (x: number, y: number) => {
            for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++) {
                    const cx = x + dx;
                    const cy = y + dy;
                    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) continue;
                    const i = cy * this.width + cx;
                    const id = this.cells[i];
                    if (id === P.stoneWall || this.cliff.has(i) || this.houseCells.has(i) || (KEEP.has(id) && (dx === 0 && dy === 0))) return true;
                }
            return false;
        };
        for (const a of GROUND_ANIMS) {
            const data = s.cache.json.get(a.json) as { frames: number; frame_ms: number; map: Record<string, number[]> } | undefined;
            if (!data || !s.textures.exists(a.key)) continue;
            const cells: { x: number; y: number; frames: number[] }[] = [];
            ground.forEach((g, i) => {
                const frames = g.key === MAP_TILESETS.overworld.key ? data.map[String(g.frame)] : undefined;
                const x = i % this.width;
                const y = Math.floor(i / this.width);
                if (frames && !touched(x, y)) cells.push({ x, y, frames });
            });
            if (!cells.length) continue;
            let k = 0;
            this.timers.push(
                s.time.addEvent({
                    delay: data.frame_ms,
                    loop: true,
                    callback: () => {
                        if (!rt.active) return;
                        k = (k + 1) % data.frames;
                        rt.beginDraw();
                        for (const c of cells) rt.batchDrawFrame(padded(this.scene, a.key), c.frames[k], c.x * TILE, c.y * TILE);
                        rt.endDraw();
                    }
                })
            );
        }
    }

    /** The tile for a cell whose corners are `c`, from a set that holds the cell's terrain. */
    private pickTile(own: Terrain, c: Terrain[]): { key: string; frame: number } {
        const others = [...new Set(c.filter((t) => t !== own))].sort((a, b) => PRIORITY[b] - PRIORITY[a]);
        for (const other of others) {
            const set = SETS.find((st) => (st.lower === own && st.upper === other) || (st.upper === own && st.lower === other));
            if (!set) continue;
            // Corners of a third terrain fall back to the cell's own.
            const bits = c.map((t) => (t === other ? other : own)).map((t) => (t === set.upper ? 1 : 0));
            return this.frameOf(set, bits[0] * 8 + bits[1] * 4 + bits[2] * 2 + bits[3]);
        }
        const set = SETS.find((st) => st.lower === own || st.upper === own)!;
        return this.frameOf(set, set.upper === own ? 15 : 0);
    }

    private frameOf(set: (typeof SETS)[number], column: number): { key: string; frame: number } {
        return { key: MAP_TILESETS[set.tex].key, frame: set.row * 16 + column };
    }

    // ------------------------------------------------------------------ walls

    /** Draws one wall set over the cells `isWallCell` picks; false when the sheet (or that row) isn't there. */
    private drawWalls(rt: Phaser.GameObjects.RenderTexture, ground: { key: string; frame: number }[], isWallCell: (i: number) => boolean, forceRow?: number): boolean {
        const s = this.scene;
        const table = s.cache.json.get(MAP_TILESETS.walls.json) as { columns: number; tiles: Record<string, WallTile> } | undefined;
        if (!table || !s.textures.exists(MAP_TILESETS.walls.key)) return false;
        // Sandstone in the desert; plain stone (no moss) in the tower and on the harbour quay, when the sheet has it.
        const row = forceRow !== undefined ? forceRow : DESERT_MAPS.has(this.mapId) ? 1 : PLAIN_WALL_MAPS.has(this.mapId) && (table as { rows?: number }).rows! > 2 ? 2 : 0;
        const cols = table.columns;
        const isWall = (x: number, y: number) => {
            const cx = Phaser.Math.Clamp(x, 0, this.width - 1);
            const cy = Phaser.Math.Clamp(y, 0, this.height - 1);
            return isWallCell(cy * this.width + cx);
        };
        if (!this.cells.some((_, i) => isWallCell(i))) return false;
        if (forceRow !== undefined && (table as { rows?: number }).rows! <= forceRow) return false;

        // A corner touching a wall is wall top; on the wall's lower edge it is the front face instead.
        const vertex = (vx: number, vy: number): WallCorner => {
            const above = isWall(vx - 1, vy - 1) || isWall(vx, vy - 1);
            const below = isWall(vx - 1, vy) || isWall(vx, vy);
            if (!above && !below) return 'lower';
            if (above && !below && vy < this.height) return 'trans';
            return 'upper';
        };
        const lookup = new Map<string, WallTile & { id: number }>();
        for (let i = 0; i < cols; i++) {
            const t = table.tiles[String(row * cols + i)];
            if (!t) continue;
            const norm = (v: string) => (v.startsWith('trans') ? 'trans' : v); // the table spells it "transition"
            const k = [t.corners.NW, t.corners.NE, t.corners.SW, t.corners.SE].map(norm).join('');
            if (!lookup.has(k)) lookup.set(k, { ...t, id: row * cols + i });
        }

        const crop = s.make.image({ x: 0, y: 0, key: PH_TILESET_KEY, add: false }).setOrigin(0);
        const sandTop = row === 1 ? this.pickTile('sand', ['sand', 'sand', 'sand', 'sand']) : null;
        /** Upper (wall-top) quarters, as "qx,qy" on the 16 px grid. */
        const tops = new Set<string>();
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const c: WallCorner[] = [vertex(x, y), vertex(x + 1, y), vertex(x, y + 1), vertex(x + 1, y + 1)];
                if (c.every((v) => v === 'lower')) continue;
                const tile = lookup.get(c.join('')) ?? lookup.get(c.map((v) => (v === 'trans' ? 'upper' : v)).join(''));
                if (!tile) continue;
                rt.drawFrame(padded(s, MAP_TILESETS.walls.key), tile.id, x * TILE, y * TILE);
                if (row === 0) tile.inner.forEach((v, q) => v === 1 && tops.add(`${x * 2 + (q % 2)},${y * 2 + (q >> 1)}`));
                // Desert cliff tops: warm sand instead of the set's striped top.
                if (row === 1 && MAP_ART.desertSurface && sandTop) {
                    tile.inner.forEach((v, q) => {
                        if (v !== 1) return;
                        const qx = (q % 2) * (TILE / 2);
                        const qy = Math.floor(q / 2) * (TILE / 2);
                        // From a random quarter of the sand tile, sometimes mirrored, so its ripple marks don't line up
                        // into rows across the whole plateau.
                        const h = hash2(x * 2 + (q % 2), y * 2 + (q >> 1));
                        const sq = h % 4;
                        const sx = (sq % 2) * (TILE / 2);
                        const sy = Math.floor(sq / 2) * (TILE / 2);
                        const flip = (h >> 3) % 2 === 1;
                        crop.setTexture(padded(s, sandTop.key), sandTop.frame).setCrop(sx, sy, TILE / 2, TILE / 2).setTint(0xd09868).setFlipX(flip);
                        // A crop keeps its frame position, so move the image to land that quarter on this cell's quarter.
                        rt.draw(crop, x * TILE + qx - (flip ? TILE / 2 - sx : sx), y * TILE + qy - sy);
                        crop.clearTint().setFlipX(false);
                    });
                }
                // The wall tile's own ground is grass (or sand); put this cell's ground back in those quarters.
                const own = ground[y * this.width + x];
                const setGround = row === 1 ? 'sand' : row === 2 ? 'flagstone' : 'grass';
                if (this.terrainOfFrame(own) === setGround && forceRow === undefined && !this.cells.some((id) => GROUND[id] && INDOOR_FLOORS.has(GROUND[id]!))) continue;
                tile.inner.forEach((v, q) => {
                    if (v !== 0) return;
                    const qx = (q % 2) * (TILE / 2);
                    const qy = Math.floor(q / 2) * (TILE / 2);
                    // A wall cell's own guess of ground is wrong on one side (a floor would leak outside):
                    // take the quarter from the nearest non-wall cell on that side.
                    const g = this.quarterSource(x, y, q, isWall, ground);
                    if (this.terrainOfFrame(g) === setGround) return;
                    crop.setTexture(padded(s, g.key), g.frame).setCrop(qx, qy, TILE / 2, TILE / 2);
                    rt.draw(crop, x * TILE, y * TILE);
                });
            }
        }
        // A one-tile gap in a wall line (a doorway) can't be shown by corner-matched walls: clear it and the
        // face below it back to their ground.
        if (forceRow !== undefined) {
            for (let y = 0; y < this.height; y++)
                for (let x = 0; x < this.width; x++) {
                    if (isWall(x, y) || !GROUND[this.cells[y * this.width + x]]) continue;
                    const gapH = isWall(x - 1, y) && isWall(x + 1, y);
                    const gapV = isWall(x, y - 1) && isWall(x, y + 1);
                    if (!gapH && !gapV) continue;
                    for (const dy of gapH ? [0, 1] : [0]) {
                        if (y + dy >= this.height || (dy && isWall(x, y + dy))) continue;
                        const g = ground[(y + dy) * this.width + x];
                        rt.drawFrame(padded(s, g.key), g.frame, x * TILE, (y + dy) * TILE);
                    }
                }
        }
        crop.destroy();
        if (row === 0 && MAP_ART.wallTops && tops.size) this.wallTopDetail(rt, tops);
        return true;
    }

    /** Wall tops: paving slabs (joints) and a row of merlons along each rim that faces outward. */
    private wallTopDetail(rt: Phaser.GameObjects.RenderTexture, tops: Set<string>): void {
        const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
        const top = (qx: number, qy: number) => tops.has(`${qx},${qy}`);
        const Q = TILE / 2;
        for (const k of tops) {
            const [qx, qy] = k.split(',').map(Number);
            const px = qx * Q;
            const py = qy * Q;
            // Slabs 16×16, joints staggered every other row.
            g.fillStyle(0x1c2418, 0.22).fillRect(px, py, Q, 1);
            if ((qx + qy) % 2 === 0) g.fillRect(px, py, 1, Q);
            g.fillStyle(0xe8f0d8, 0.1).fillRect(px, py + 1, Q, 1);
            // Merlons along a rim: a raised block every other 16 px step, lit on top, shadowed below and to the right.
            const merlon = (mx: number, my: number, w: number, h: number) => {
                g.fillStyle(0x10160e, 0.32).fillRect(mx + 2, my + 2, w, h);
                g.fillStyle(0xb8c4a8, 0.75).fillRect(mx, my, w, h);
                g.fillStyle(0xf0f6e4, 0.6).fillRect(mx, my, w, 2);
            };
            if (!top(qx - 1, qy) && qy % 2 === 0) merlon(px + 1, py + 3, 6, 10);
            if (!top(qx + 1, qy) && qy % 2 === 0) merlon(px + Q - 8, py + 3, 6, 10);
            if (!top(qx, qy - 1) && qx % 2 === 0) merlon(px + 3, py + 1, 10, 6);
        }
        rt.draw(g);
        g.destroy();
    }

    /** The ground to show in quarter q of wall cell (x, y): from the nearest non-wall cell on that quarter's side. */
    private quarterSource(x: number, y: number, q: number, isWall: (x: number, y: number) => boolean, ground: { key: string; frame: number }[]): { key: string; frame: number } {
        const sx = q % 2 ? 1 : -1;
        const sy = q < 2 ? -1 : 1;
        for (const [dx, dy] of [[sx, 0], [0, sy], [sx, sy], [-sx, 0], [0, -sy]]) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height || isWall(nx, ny)) continue;
            const id = this.cells[ny * this.width + nx];
            if (id === P.stoneWall || KEEP.has(id)) continue;
            return ground[ny * this.width + nx];
        }
        return ground[y * this.width + x];
    }

    /** Which terrain a ground frame mostly shows (for the wall fix-up: only the full tiles matter). */
    private terrainOfFrame(f: { key: string; frame: number }): Terrain | null {
        const tex = (Object.keys(MAP_TILESETS) as (keyof typeof MAP_TILESETS)[]).find((k) => MAP_TILESETS[k].key === f.key);
        const set = SETS.find((st) => st.tex === tex && st.row === Math.floor(f.frame / 16));
        if (!set) return null;
        const col = f.frame % 16;
        return col === 15 ? set.upper : col === 0 ? set.lower : null;
    }

    // ------------------------------------------------------------------ props

    private objectDef(name: string): MapObjectDef | undefined {
        // The anim tables' own statics (objects-anim-2: rowboat, pennant, market stall).
        for (const j of MAP_OBJECT_ANIMS_JSONS) {
            const d = (this.scene.cache.json.get(j.key) as Record<string, MapObjectDef & { frame_w?: number }> | undefined)?.[name];
            if (d?.canvas && !d.frame_w) return d;
        }
        for (const j of MAP_OBJECT_JSONS) {
            if (j.prefix && !name.startsWith(j.prefix)) continue;
            const d = (this.scene.cache.json.get(j.key) as Record<string, MapObjectDef> | undefined)?.[j.prefix ? name.slice(j.prefix.length) : name];
            if (d) return d;
        }
        return undefined;
    }

    /** Decor objects (src/world/decor.ts): one prop each, feet on the bottom of its tile. */
    placeDecor(objects: { x: number; y: number; props: Record<string, string | number | boolean> }[]): void {
        for (const o of objects) {
            const name = String(o.props.prop);
            const fx = (o.x + 0.5) * TILE;
            const fy = (o.y + 1) * TILE - 3;
            if (name.startsWith('crt-')) this.placeCreature(name, fx, fy);
            else if (o.props.lift) this.hang(name, fx, fy, Number(o.props.lift));
            else this.placeOne(name, o.props.wide ? fx + TILE / 2 : fx, fy, o.x * 7 + o.y, 1, !!o.props.flip);
        }
    }

    /**
     * Something hung on a wall, `lift` px above the wall's foot. The picture gets that much empty space under it, so the
     * 2.5D view (which places things by their feet) keeps it on the wall.
     */
    private hang(name: string, fx: number, fy: number, lift: number): void {
        const s = this.scene;
        const src = mapObjectKey(name);
        if (name === PINNED_NOTES) pinNotes(s, src);
        if (!s.textures.exists(src)) return;
        const key = `${src}-hung-${lift}`;
        if (!s.textures.exists(key)) {
            const img = s.textures.get(src).getSourceImage() as HTMLImageElement;
            const c = s.textures.createCanvas(key, img.width, img.height + lift)!;
            c.context.drawImage(img, 0, 0);
            c.refresh();
            c.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        this.made.push(s.add.image(Math.round(fx), Math.round(fy) + 3, key).setOrigin(0.5, 1).setDepth(DEPTH_ABOVE + 2)); // over the roofs; it hangs higher than anyone standing below is tall
    }

    /** A creature that stays put like a prop (camel, pelican on its post): Assets' clip, else its first frame. */
    private placeCreature(name: string, fx: number, fy: number): void {
        const s = this.scene;
        if (!s.textures.exists(name)) return;
        const still = reducedMotion() || !hasClip(s, name);
        // The pelican gulps now and then and holds still between; the camel chews all the time.
        const now = name === 'crt-pelican-idle';
        const spr = still ? s.add.sprite(fx, fy, name, 0).setOrigin(0.5, 1) : addClip(s, name, fx, fy, { loop: !now, randomStart: !now });
        spr.setDepth(fy);
        this.made.push(spr);
        if (still || !now) return;
        spr.anims.stop();
        spr.setFrame(0);
        this.timers.push(s.time.addEvent({ delay: 4200, startAt: (fx * 13) % 4000, loop: true, callback: () => spr.active && spr.play(clipAnim(s, name, false)) }));
    }

    private placeProps(): void {
        const seen = new Set<number>();
        for (let i = 0; i < this.cells.length; i++) {
            const name0 = PROPS[this.cells[i]];
            if (!name0 || seen.has(i) || this.cliff.has(i)) continue;
            const x = i % this.width;
            const y = Math.floor(i / this.width);
            let name = name0;
            if (name === 'rock' && DESERT_MAPS.has(this.mapId)) name = 'rock-sand';
            if (name === 'rock-sand' && MAP_ART.desertSurface && this.placeEdgeRock(x, y)) {
                seen.add(i);
                continue;
            }
            if (!GROUPED.has(name)) {
                seen.add(i);
                this.placeOne(name, (x + 0.5) * TILE, (y + 1) * TILE - 2, x * 7 + y * 13);
                continue;
            }
            // Flood the group of touching cells with the same tile, then spread copies along its bottom row.
            const id = this.cells[i];
            const stack = [i];
            const group: number[] = [];
            seen.add(i);
            while (stack.length) {
                const j = stack.pop()!;
                group.push(j);
                const jx = j % this.width;
                const jy = Math.floor(j / this.width);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = jx + dx;
                    const ny = jy + dy;
                    if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
                    const k = ny * this.width + nx;
                    if (!seen.has(k) && this.cells[k] === id) {
                        seen.add(k);
                        stack.push(k);
                    }
                }
            }
            const xs = group.map((j) => j % this.width);
            const ys = group.map((j) => Math.floor(j / this.width));
            const x0 = Math.min(...xs);
            const x1 = Math.max(...xs) + 1;
            const bottom = (Math.max(...ys) + 1) * TILE - 2;
            const def = this.objectDef(name);
            const w = (x1 - x0) * TILE;
            if (FILL.has(name) && def) {
                this.placeOne(name, x0 * TILE + w / 2, bottom, x0, Math.max(1, Math.round(w / def.canvas[0])));
                continue;
            }
            const n = def ? Math.max(1, Math.round(w / def.canvas[0])) : x1 - x0;
            for (let k = 0; k < n; k++) this.placeOne(name, x0 * TILE + (w * (k + 0.5)) / n, bottom, x0 * 5 + k);
        }
    }

    /** One prop with its feet at (fx, fy). A prop with split_row has its top drawn over the characters. */
    /** Rocks on the map's rim or in a straight line of rocks: mixed sizes, nudged off the grid, now and then a pair, a bush or a cactus instead. */
    private placeEdgeRock(x: number, y: number): boolean {
        const rock = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < this.width && cy < this.height && this.cells[cy * this.width + cx] === P.rock;
        const inLine = (rock(x - 1, y) && rock(x + 1, y)) || (rock(x, y - 1) && rock(x, y + 1));
        if (x > 0 && y > 0 && x < this.width - 1 && y < this.height - 1 && !inLine) return false;
        const h = hash2(x, y);
        const fx = (x + 0.5) * TILE + ((h % 11) - 5);
        const fy = (y + 1) * TILE - 2 - ((h >> 4) % 5);
        const pick = (h >> 8) % 12;
        if (pick === 0) this.placeOne('bush', fx, fy, h, 1.2);
        else if (pick === 1) this.placeOne('cactus', fx, fy, h);
        else if (pick <= 4) {
            // A pair of smaller rocks.
            this.placeOne('rock-sand', fx - 7, fy - 4, h, 0.75);
            this.placeOne('rock-sand', fx + 8, fy, h + 1, 0.6);
        } else this.placeOne('rock-sand', fx, fy, h, 0.8 + ((h >> 12) % 5) * 0.12);
        return true;
    }

    /**
     * The desert's surface, drawn into the ground texture: soft dark-sand patches and a few dune ridges on the open
     * sand, and on the cliff tops a warmer sand (instead of the wall set's striped top) with pebbles and dry scrub.
     */
    private desertSurface(rt: Phaser.GameObjects.RenderTexture, terrain: Terrain[]): void {
        const s = this.scene;
        const W = this.width;
        const sandAt = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < this.height && terrain[y * W + x] === 'sand' && !this.cliff.has(y * W + x);
        const g = s.make.graphics({ x: 0, y: 0 }, false);
        // Patches: value noise on a 5-tile grid, darker sand where it's high.
        for (let y = 0; y < this.height; y++)
            for (let x = 0; x < W; x++) {
                const top = this.cliffTop(x, y);
                if (!sandAt(x, y) && !top) continue;
                const h = hash2(x, y);
                // Four soft dabs per cell, each faint, so overlapping ones blend into a patch without hard rims.
                for (let k = 0; k < 4; k++) {
                    const px = x + 0.25 + (k % 2) * 0.5;
                    const py = y + 0.25 + Math.floor(k / 2) * 0.5;
                    const n = valueNoise(px / 5, py / 5, this.mapId.length);
                    if (n < 0.55) continue;
                    g.fillStyle(top ? 0x5a3412 : 0x9a6420, Math.min(0.07, (n - 0.55) * 0.35));
                    g.fillCircle(px * TILE + (((h >> (k * 3)) % 7) - 3), py * TILE + (((h >> (k * 3 + 9)) % 7) - 3), 20 + ((h >> k) % 8));
                }
            }
        // Where open sand meets the flat top of the cliff in front of it, the darker ground runs up into the sand in uneven
        // tongues: a straight line there looked like a band across the picture.
        for (let y = 1; y < this.height; y++)
            for (let x = 0; x < W; x++) {
                if (!this.cliff.has(y * W + x) || this.cliff.has((y - 1) * W + x)) continue;
                for (let k = 0; k < TILE; k += 2) {
                    const px = x * TILE + k;
                    const wave = 9 + 5 * Math.sin(px * 0.045 + y) + 3.5 * Math.sin(px * 0.13 + 2) + (hash2(px, y) % 4);
                    // (The two grounds meet in the middle of the cell above.)
                    const edge = y * TILE - TILE / 2;
                    g.fillStyle(0x6e4a26, 0.16).fillRect(px, edge - wave, 2, wave);
                    g.fillStyle(0x6e4a26, 0.16).fillRect(px, edge - wave * 0.75, 2, wave * 0.75);
                    g.fillStyle(0x6e4a26, 0.14).fillRect(px, edge - wave * 0.45, 2, wave * 0.45);
                }
            }
        // Dune ridges: a gentle wave with a bright crest and a soft shadow on its lee side, only over open sand.
        if (this.mapId === 'dusty_dunes') {
            const ridges = 7;
            for (let r = 0; r < ridges; r++) {
                const h = hash2(r * 31 + 5, r * 17 + 3);
                const cx = (h % W) * TILE;
                const cy = ((h >> 6) % this.height) * TILE;
                const len = 220 + (h % 160);
                for (let t = -len / 2; t < len / 2; t += 2) {
                    const px = cx + t;
                    const py = cy + Math.sin((t / len) * Math.PI * 1.6 + r) * 10;
                    if (!sandAt(Math.floor(px / TILE), Math.floor(py / TILE)) || !sandAt(Math.floor(px / TILE), Math.floor((py + 6) / TILE))) continue;
                    const fade = 1 - Math.abs(t) / (len / 2);
                    const fadeIn = Math.min(1, fade * 3);
                    g.fillStyle(0x8a5418, 0.22 * fadeIn).fillRect(px, py + 2, 2, 6);
                    g.fillStyle(0xfff4c0, 0.55 * fadeIn).fillRect(px, py, 2, 2);
                }
            }
        }
        rt.draw(g);
        g.destroy();
        // Pebbles and scrub on the cliff tops (never walked on, so they sit at ground depth).
        for (let y = 0; y < this.height; y++)
            for (let x = 0; x < W; x++) {
                if (!this.cliffTop(x, y)) continue;
                const h = hash2(x * 3 + 1, y * 5 + 2);
                if (h % 4 !== 0) continue;
                const name = h % 3 === 0 ? 'bush' : 'rock-sand';
                const key = mapObjectKey(name);
                if (!s.textures.exists(key)) continue;
                const img = s.add.image(x * TILE + 4 + ((h >> 3) % 24), y * TILE + 8 + ((h >> 7) % 20), key)
                    .setOrigin(0.5, 1)
                    .setScale(name === 'bush' ? 0.7 : 0.35 + ((h >> 11) % 3) * 0.1)
                    .setFlipX(h % 2 === 1)
                    .setTint(0xd8b890)
                    .setDepth(DEPTH_GROUND + 1);
                this.made.push(img);
            }
    }

    /**
     * Above the (animated) water: open water darkens with distance from the shore, smoothly (a one-pixel-per-tile
     * map scaled up with linear filtering), and a broken foam line breathes along every edge where water meets land.
     */
    private seaSurface(terrain: Terrain[]): void {
        const s = this.scene;
        const W = this.width;
        const H = this.height;
        const water = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || terrain[y * W + x] === 'water';
        if (!terrain.some((t) => t === 'water')) return;
        // Distance (in tiles) from the nearest land, by breadth-first search from every land cell.
        const dist = new Array<number>(W * H).fill(Infinity);
        const queue: number[] = [];
        for (let i = 0; i < W * H; i++) if (!water(i % W, Math.floor(i / W))) (dist[i] = 0), queue.push(i);
        for (let qi = 0; qi < queue.length; qi++) {
            const i = queue[qi];
            const x = i % W;
            const y = Math.floor(i / W);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
                const k = ny * W + nx;
                if (dist[k] > dist[i] + 1) (dist[k] = dist[i] + 1), queue.push(k);
            }
        }
        const key = `sea-depth-${this.mapId}`;
        if (s.textures.exists(key)) s.textures.remove(key);
        const tex = s.textures.createCanvas(key, W, H);
        if (tex) {
            const ctx = tex.getContext();
            const img = ctx.createImageData(W, H);
            for (let i = 0; i < W * H; i++) {
                const d = dist[i];
                // Land: same blue but clear, so the gradient fades out toward the shore instead of toward black.
                // Shallow, sunlit water along the shore; darker the further out.
                if (d === 1) img.data.set([170, 230, 255, Math.round(0.3 * 255)], i * 4);
                else img.data.set([8, 28, 84, d === 0 ? 0 : Math.round(Math.min(0.55, (d - 1) * 0.16) * 255)], i * 4);
            }
            ctx.putImageData(img, 0, 0);
            tex.refresh();
            tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
            // Half a tile in: the scaled-up texels are centred on their cells.
            const deep = s.add.image(0, 0, key).setOrigin(0).setScale(TILE).setDepth(DEPTH_GROUND + 0.5);
            this.made.push(deep);
        }
        // Foam along water edges that touch land (both water-side of the edge).
        const foam = s.add.graphics().setDepth(DEPTH_GROUND + 0.6);
        this.made.push(foam);
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
                if (!water(x, y)) continue;
                // Foam follows a shore; round a single cell (the lighthouse on its rock) it is just four loose bars.
                const lone = (cx: number, cy: number) => !water(cx, cy) && water(cx - 1, cy) && water(cx + 1, cy) && water(cx, cy - 1) && water(cx, cy + 1);
                if (lone(x - 1, y) || lone(x + 1, y) || lone(x, y - 1) || lone(x, y + 1)) continue;
                // A house wall's picture stops short of its cell: foam at the cell's edge would lie out in the water.
                const wall = (cx: number, cy: number) => !water(cx, cy) && this.cells[cy * W + cx] === P.wall;
                if (wall(x - 1, y) || wall(x + 1, y) || wall(x, y - 1) || wall(x, y + 1)) continue;
                // One cell of water between two boards is boards in the picture (the corners win): no foam on it.
                if ((!water(x - 1, y) && !water(x + 1, y)) || (!water(x, y - 1) && !water(x, y + 1))) continue;
                const px = x * TILE;
                const py = y * TILE;
                // Land with a corner-matched set against water (grass bank, boardwalk) covers the near half of
                // this cell, so its edge is mid-cell; anything else (stone quay) ends at the cell's own edge.
                const inset = (nx: number, ny: number) => (['grass', 'boardwalk'].includes(terrain[ny * W + nx]) ? TILE / 2 : 0);
                const edges: [boolean, (o: number, a: number, b: number) => void][] = [
                    [!water(x, y - 1), (o, a, b) => foam.fillRect(px + a, py + o + inset(x, y - 1), b - a, 2)],
                    [!water(x, y + 1), (o, a, b) => foam.fillRect(px + a, py + TILE - 2 - o - inset(x, y + 1), b - a, 2)],
                    [!water(x - 1, y), (o, a, b) => foam.fillRect(px + o + inset(x - 1, y), py + a, 2, b - a)],
                    [!water(x + 1, y), (o, a, b) => foam.fillRect(px + TILE - 2 - o - inset(x + 1, y), py + a, 2, b - a)]
                ];
                // Where land also lies across the other axis, its half of this cell is land too: keep lines out of it.
                const span = (e: number): [number, number] =>
                    e < 2
                        ? [water(x - 1, y) ? 0 : inset(x - 1, y), TILE - (water(x + 1, y) ? 0 : inset(x + 1, y))]
                        : [water(x, y - 1) ? 0 : inset(x, y - 1), TILE - (water(x, y + 1) ? 0 : inset(x, y + 1))];
                edges.forEach(([on, drawRaw], e) => {
                    if (!on) return;
                    const [lo, hi] = span(e);
                    const draw = (o: number, a: number, b: number) => {
                        const a2 = Math.max(a, lo);
                        const b2 = Math.min(b, hi);
                        if (b2 > a2) drawRaw(o, a2, b2);
                    };
                    const h = hash2(x * 4 + e, y * 3 + 1);
                    // A near line, broken into dashes, and a fainter one a few pixels out.
                    // A solid bright line hugging the edge, a broken one just off it, and faint flecks further out.
                    foam.fillStyle(0xf4fbff, 0.85);
                    draw(0, 0, TILE);
                    foam.fillStyle(0xe8f6ff, 0.6);
                    for (let a = (h % 4); a < TILE; a += 6 + ((h >> a % 7) % 5)) draw(2, a, Math.min(TILE, a + 4 + ((h >> 3) % 3)));
                    foam.fillStyle(0xe8f6ff, 0.3);
                    for (let a = ((h >> 5) % 8); a < TILE; a += 9 + ((h >> 9) % 5)) draw(6, a, Math.min(TILE, a + 3));
                });
            }
        if (!reducedMotion()) {
            const tw = s.tweens.add({ targets: foam, alpha: 0.6, duration: 1700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
            this.made.push({ destroy: () => tw.remove() } as unknown as Phaser.GameObjects.GameObject);
        }
    }

    /** A cliff cell with cliff all around it: the flat top (no edge, no face). */
    private cliffTop(x: number, y: number): boolean {
        const W = this.width;
        const c = (cx: number, cy: number) => cx < 0 || cy < 0 || cx >= W || cy >= this.height || this.cliff.has(cy * W + cx);
        if (!this.cliff.has(y * W + x)) return false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!c(x + dx, y + dy)) return false;
        return true;
    }

    private placeOne(name: string, fx: number, fy: number, seed: number, scale = 1, mirrored = false): void {
        const s = this.scene;
        const def = this.objectDef(name);
        const key = mapObjectKey(name);
        if (name.startsWith('car-') && def) {
            this.placeCar(name, def, fx, fy, mirrored);
            return;
        }
        if (!def && LOOSE_PROPS[name] && s.textures.exists(key)) {
            this.made.push(s.add.image(Math.round(fx), Math.round(fy) + 3, key).setOrigin(0.5, 1).setDepth(fy));
            return;
        }
        if (!def || !s.textures.exists(key)) return;
        const [ox, oy] = def.origin_px;
        const flip = mirrored || (name === 'tree' || name === 'rock' || name === 'rock-sand' || name === 'flowers' || name === 'cactus') && seed % 2 === 1;

        const animDef = MAP_ART.animatedProps
            ? MAP_OBJECT_ANIMS_JSONS.map((j) => (s.cache.json.get(j.key) as Record<string, MapObjectAnimDef> | undefined)?.[`${name}-anim`]).find((d) => d?.frame_w)
            : undefined;
        const animKey = mapObjectAnimKey(name);
        if (animDef && s.textures.exists(animKey) && !def.split_row) {
            if (!s.anims.exists(animKey)) {
                s.anims.create({ key: animKey, frames: s.anims.generateFrameNumbers(animKey, { start: 0, end: animDef.frames - 1 }), frameRate: animDef.fps, repeat: -1 });
            }
            const spr = s.add
                .sprite(Math.round(fx), Math.round(fy), animKey, 0)
                .setOrigin(animDef.origin_px[0] / animDef.frame_w, animDef.origin_px[1] / animDef.frame_h)
                .setDepth(fy)
                .setScale(scale)
                .play({ key: animKey, startFrame: seed % animDef.frames });
            this.made.push(spr);
            return;
        }

        // The window hangs on the wall's upright face (2 px in front of it), a little left, clear of the painting.
        if (name === 'window-bird') [fx, fy] = [fx - 5, fy];
        const ix = Math.round(fx - (flip ? def.canvas[0] - ox : ox) * scale);
        const iy = Math.round(fy - oy * scale);
        const split = def.split_row ?? 0;
        const base = s.add.image(ix, iy, key).setOrigin(0).setScale(scale).setFlipX(flip).setDepth(name === 'window-bird' ? fy + 2 : fy);
        this.made.push(base);
        if (split > 0 && split < def.canvas[1]) {
            base.setCrop(0, split, def.canvas[0], def.canvas[1] - split);
            const top = s.add.image(ix, iy, key).setOrigin(0).setScale(scale).setFlipX(flip).setDepth(DEPTH_ABOVE).setCrop(0, 0, def.canvas[0], split);
            this.made.push(top);
        }
        if (!reducedMotion()) this.addLoops(name, key, ix, iy, fx, seed);
        // Buoys bob a pixel on the water.
        if (name === 'buoy' && !reducedMotion()) s.tweens.add({ targets: base, y: base.y - 1, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: (seed * 97) % 1200 });
    }

    /** A parked car: a still picture from the one car sheet. */
    private placeCar(name: string, def: MapObjectDef, fx: number, fy: number, mirrored: boolean): void {
        if (!carSheet(this.scene, mapObjectKey).has(name)) return;
        const [ox, oy] = def.origin_px;
        const car = this.scene.add.image(Math.round(fx - (mirrored ? def.canvas[0] - ox : ox)), Math.round(fy - oy), CAR_SHEET, name);
        this.made.push(car.setOrigin(0).setFlipX(mirrored).setDepth(fy));
    }

    /** Assets' ambient loops that belong to a prop: smoke from cottage chimneys, leaves drifting from fruit trees. */
    private addLoops(name: string, key: string, ix: number, iy: number, fx: number, seed: number): void {
        const s = this.scene;
        if (name === 'cottage' && hasClip(s, 'amb-chimney-smoke')) {
            const top = topOpaque(s, key);
            if (top) this.made.push(addClip(s, 'amb-chimney-smoke', ix + top[0], iy + top[1] + 2, { loop: true, randomStart: true }).setDepth(DEPTH_ABOVE + 1).setAlpha(0.85));
        } else if (name === 'fruit-tree' && seed % 2 === 0 && hasClip(s, 'amb-leaves')) {
            this.made.push(addClip(s, 'amb-leaves', fx, iy + 16, { loop: true, randomStart: true }).setDepth(DEPTH_ABOVE + 1));
        }
    }
}
