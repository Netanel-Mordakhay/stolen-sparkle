import { PH_SOLID, PH_TILE_COUNT, PH_TILES, TILE } from '../placeholder/placeholderArt';

/**
 * Maps written as text and converted to Tiled JSON, so they load through the same path as maps made in
 * Tiled. When Assets' tileset lands, only LEGEND (and the tileset entry below) change.
 *
 * Legend
 *   .  grass        ,  path        "  tall grass   ~  water       T  tree        *  flowers
 *   W  house wall   R  roof        D  door         F  fence       S  sign        Y  fruit tree
 *   :  sand         =  boardwalk   _  floor        #  stone paving
 *   O  fountain     b  bench       x  crate        y  cactus      P  palm        o  rock
 *   H  stone wall   B  bed         t  table        c  counter     C  container   K  crane
 *   G  garden gate  m  carpet      ^  stairs       h  hoard pile  l  lantern     d  dry wadi
 *   X  broken window  A  cat tree  L  laundry line  u  cucumbers   I  lighthouse  Q  throne
 *   n  canopy       j  jukebox     v  TV          M  mirror
 */
export const LEGEND: Record<string, number> = {
    '.': PH_TILES.grass,
    ',': PH_TILES.path,
    '"': PH_TILES.tallGrass,
    '~': PH_TILES.water,
    T: PH_TILES.tree,
    W: PH_TILES.wall,
    R: PH_TILES.roof,
    D: PH_TILES.door,
    F: PH_TILES.fence,
    S: PH_TILES.sign,
    '*': PH_TILES.flowers,
    Y: PH_TILES.fruitTree,
    ':': PH_TILES.sand,
    '=': PH_TILES.boardwalk,
    _: PH_TILES.floor,
    '#': PH_TILES.stone,
    O: PH_TILES.fountain,
    b: PH_TILES.bench,
    x: PH_TILES.crate,
    y: PH_TILES.cactus,
    P: PH_TILES.palm,
    o: PH_TILES.rock,
    H: PH_TILES.stoneWall,
    B: PH_TILES.bed,
    t: PH_TILES.table,
    c: PH_TILES.counter,
    C: PH_TILES.container,
    K: PH_TILES.crane,
    G: PH_TILES.gate,
    m: PH_TILES.carpet,
    '^': PH_TILES.stairs,
    h: PH_TILES.hoard,
    l: PH_TILES.lantern,
    d: PH_TILES.wadi,
    X: PH_TILES.brokenWindow,
    A: PH_TILES.catTree,
    L: PH_TILES.laundry,
    u: PH_TILES.cucumbers,
    I: PH_TILES.lighthouse,
    Q: PH_TILES.throne,
    n: PH_TILES.canopy,
    j: PH_TILES.jukebox,
    v: PH_TILES.tv,
    M: PH_TILES.mirror
};

/** Crowns drawn over characters, on the tile above (trees and palms). */
const CROWNS: Record<string, number> = { T: PH_TILES.treetop, Y: PH_TILES.treetop, P: PH_TILES.palmTop };

export type Props = Record<string, string | number | boolean>;

/**
 * Object types (see tech-plan §4):
 *   spawn (name)                 warp (map, spawn)                npc (npc, facing, if)
 *   trainer (npc, battle, script, sight, facing)                  inspect / sign (script)
 *   blocker (if, script, look)   trigger (script or battle, if, once)
 *   A blocker's `look` names a placeholder tile (PH_TILES key) shown on it while it blocks.
 */
export interface MapObject {
    type: 'spawn' | 'warp' | 'npc' | 'trainer' | 'sign' | 'inspect' | 'blocker' | 'trigger' | 'decor' | 'foe';
    name?: string;
    x: number;
    y: number;
    props?: Props;
}

export interface AsciiMap {
    id: string;
    rows: string[];
    /** name (for the banner), dialogue, enter_script, enter_if, background … */
    props: Props;
    objects: MapObject[];
}

/** Tiled JSON (orthogonal, embedded tileset) for a text map. */
export function toTiledJson(map: AsciiMap): object {
    const { id } = map;
    const width = map.rows[0].length;
    const height = map.rows.length;
    for (const row of map.rows) if (row.length !== width) throw new Error(`${id}: ragged row "${row}"`);

    const ground: number[] = [];
    const above: number[] = new Array(width * height).fill(0);
    map.rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
            const tile = LEGEND[ch];
            if (tile === undefined) throw new Error(`${id}: unknown tile "${ch}" at ${x},${y}`);
            ground.push(tile + 1);
            // A crown overlaps the tile above, drawn over characters (unless that tile has its own crown).
            const crown = CROWNS[ch];
            if (crown !== undefined && y > 0 && CROWNS[map.rows[y - 1][x]] === undefined) above[(y - 1) * width + x] = crown + 1;
        })
    );
    for (const o of map.objects) {
        if (o.x < 0 || o.y < 0 || o.x >= width || o.y >= height) throw new Error(`${id}: object ${o.type} ${o.name ?? ''} outside the map at ${o.x},${o.y}`);
    }

    const props = (p: Props = {}) =>
        Object.entries(p).map(([name, value]) => ({ name, type: typeof value === 'number' ? 'int' : typeof value === 'boolean' ? 'bool' : 'string', value }));
    const layer = (lid: number, name: string, data: number[]) => ({ id: lid, name, type: 'tilelayer', width, height, x: 0, y: 0, opacity: 1, visible: true, data });

    return {
        type: 'map',
        version: '1.10',
        tiledversion: '1.10.2',
        orientation: 'orthogonal',
        renderorder: 'right-down',
        infinite: false,
        width,
        height,
        tilewidth: TILE,
        tileheight: TILE,
        nextlayerid: 4,
        nextobjectid: map.objects.length + 1,
        properties: props(map.props),
        layers: [
            layer(1, 'ground', ground),
            layer(2, 'above', above),
            {
                id: 3,
                name: 'objects',
                type: 'objectgroup',
                opacity: 1,
                visible: true,
                x: 0,
                y: 0,
                draworder: 'topdown',
                objects: map.objects.map((o, i) => ({
                    id: i + 1,
                    name: o.name ?? '',
                    type: o.type,
                    x: o.x * TILE,
                    y: o.y * TILE,
                    width: TILE,
                    height: TILE,
                    rotation: 0,
                    visible: true,
                    properties: props(o.props)
                }))
            }
        ],
        tilesets: [
            {
                firstgid: 1,
                name: 'placeholder',
                image: 'placeholder.png',
                imagewidth: TILE * PH_TILE_COUNT,
                imageheight: TILE,
                tilewidth: TILE,
                tileheight: TILE,
                tilecount: PH_TILE_COUNT,
                columns: PH_TILE_COUNT,
                margin: 0,
                spacing: 0,
                tiles: [...PH_SOLID, PH_TILES.door].map((tid) => ({ id: tid, properties: [{ name: 'collides', type: 'bool', value: true }] }))
            }
        ]
    };
}

/** Houses (groups of W R D on a map) drawn as one big building, named by their left column and bottom row. */
export interface Building {
    x0: number;
    y1: number;
    prop: string;
}
export const BUILDINGS: Record<string, Building[]> = {
    pizza_oasis: [
        { x0: 22, y1: 4, prop: 'mall' },
        { x0: 5, y1: 18, prop: 'apartments' },
        { x0: 23, y1: 18, prop: 'apartments' }
    ],
    dusty_dunes: [{ x0: 14, y1: 24, prop: 'campus-library' }]
};
