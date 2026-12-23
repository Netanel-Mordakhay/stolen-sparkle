import Phaser from 'phaser';

/**
 * Placeholder art drawn in code, so the game runs before Assets delivers sprites and tiles.
 * Everything here is replaced by real files listed in src/assets/manifest.ts.
 */
export const TILE = 32;

/** Placeholder tileset: one row of 32×32 tiles. Index = Tiled local id (gid - 1). */
export const PH_TILES = {
    grass: 0,
    path: 1,
    tallGrass: 2,
    water: 3,
    tree: 4,
    wall: 5,
    roof: 6,
    door: 7,
    fence: 8,
    sign: 9,
    flowers: 10,
    treetop: 11,
    sand: 12,
    boardwalk: 13,
    floor: 14,
    stone: 15,
    fountain: 16,
    bench: 17,
    crate: 18,
    cactus: 19,
    palm: 20,
    rock: 21,
    stoneWall: 22,
    bed: 23,
    table: 24,
    counter: 25,
    container: 26,
    crane: 27,
    gate: 28,
    carpet: 29,
    stairs: 30,
    hoard: 31,
    lantern: 32,
    wadi: 33,
    brokenWindow: 34,
    catTree: 35,
    laundry: 36,
    fruitTree: 37,
    cucumbers: 38,
    lighthouse: 39,
    throne: 40,
    canopy: 41,
    jukebox: 42,
    palmTop: 43,
    tv: 44,
    mirror: 45
} as const;
export const PH_TILE_COUNT = 46;
export const PH_TILESET_KEY = 'ph-tiles';
/** Tiles that block walking (Tiled tile property `collides`). */
export const PH_SOLID: number[] = [
    PH_TILES.water, PH_TILES.tree, PH_TILES.wall, PH_TILES.roof, PH_TILES.fence, PH_TILES.sign,
    PH_TILES.fountain, PH_TILES.bench, PH_TILES.crate, PH_TILES.cactus, PH_TILES.palm, PH_TILES.rock, PH_TILES.stoneWall,
    PH_TILES.bed, PH_TILES.table, PH_TILES.counter, PH_TILES.container, PH_TILES.crane, PH_TILES.hoard, PH_TILES.lantern,
    PH_TILES.brokenWindow, PH_TILES.catTree, PH_TILES.laundry, PH_TILES.fruitTree, PH_TILES.cucumbers, PH_TILES.lighthouse,
    PH_TILES.throne, PH_TILES.canopy, PH_TILES.jukebox, PH_TILES.tv, PH_TILES.mirror
];

export type Facing = 'south' | 'north' | 'east' | 'west';
export const FACINGS: Facing[] = ['south', 'north', 'east', 'west'];

interface Look {
    kind: 'human' | 'cat';
    body: number;
    accent: number;
    head: number;
    hair: number;
    eyes: number;
}

/** Placeholder looks per character id (overworld). */
const LOOKS: Record<string, Look> = {
    nati: { kind: 'human', body: 0x2c4fa3, accent: 0xb3262b, head: 0xe9b98f, hair: 0x5a3720, eyes: 0x3a2412 },
    anastasia: { kind: 'human', body: 0xdfe8c4, accent: 0xe0b43c, head: 0xf0c8a6, hair: 0xe6cf9c, eyes: 0x2f7a3a },
    grace: { kind: 'cat', body: 0x8b8f99, accent: 0x6f727b, head: 0x9a9ea8, hair: 0x6f727b, eyes: 0xf0a21c },
    linux: { kind: 'cat', body: 0x1e1e24, accent: 0x111114, head: 0x26262d, hair: 0x111114, eyes: 0xe8e04a },
    villager_a: { kind: 'human', body: 0x4f8a3c, accent: 0x7a5a2e, head: 0xe2b48c, hair: 0x3b2a1c, eyes: 0x2a1a0e },
    villager_b: { kind: 'human', body: 0x7a4c9b, accent: 0xd9c27a, head: 0xd7a27c, hair: 0xb8b8b8, eyes: 0x2a1a0e },
    trainer: { kind: 'human', body: 0xd9772b, accent: 0x2b2b2b, head: 0xe9b98f, hair: 0x1b1b1b, eyes: 0x1b1b1b }
};

export function placeholderCharacterKey(id: string, facing: Facing): string {
    return `ph-${id}-${facing}`;
}

export function makePlaceholderArt(scene: Phaser.Scene): void {
    makeTiles(scene);
    for (const [id, look] of Object.entries(LOOKS)) {
        for (const facing of FACINGS) makeCharacter(scene, placeholderCharacterKey(id, facing), look, facing);
    }
}

function makeTiles(scene: Phaser.Scene): void {
    if (scene.textures.exists(PH_TILESET_KEY)) return;
    const g = scene.add.graphics();
    const T = TILE;
    const at = (i: number) => i * T;
    const grass = (i: number) => {
        g.fillStyle(0x6cbf4f).fillRect(at(i), 0, T, T);
        g.fillStyle(0x5aa843);
        for (const [x, y] of [[5, 6], [20, 4], [12, 18], [26, 22], [7, 26]]) g.fillRect(at(i) + x, y, 2, 3);
    };
    grass(PH_TILES.grass);
    g.fillStyle(0xd8c08a).fillRect(at(PH_TILES.path), 0, T, T);
    g.fillStyle(0xc6ab72).fillRect(at(PH_TILES.path) + 6, 8, 3, 2).fillRect(at(PH_TILES.path) + 20, 22, 4, 2);
    // tall grass
    g.fillStyle(0x4e9e3a).fillRect(at(PH_TILES.tallGrass), 0, T, T);
    g.fillStyle(0x2f7a26);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 2; j++) g.fillTriangle(at(PH_TILES.tallGrass) + k * 8, 16 + j * 16, at(PH_TILES.tallGrass) + k * 8 + 4, 2 + j * 16, at(PH_TILES.tallGrass) + k * 8 + 8, 16 + j * 16);
    // water
    g.fillStyle(0x3d8fd6).fillRect(at(PH_TILES.water), 0, T, T);
    g.fillStyle(0x8cc8f2).fillRect(at(PH_TILES.water) + 4, 8, 10, 2).fillRect(at(PH_TILES.water) + 18, 20, 9, 2);
    // tree (trunk + crown on grass)
    grass(PH_TILES.tree);
    g.fillStyle(0x6b4423).fillRect(at(PH_TILES.tree) + 13, 18, 6, 14);
    g.fillStyle(0x2e7d32).fillCircle(at(PH_TILES.tree) + 16, 13, 13);
    g.fillStyle(0x43a047).fillCircle(at(PH_TILES.tree) + 12, 10, 6);
    // wall
    g.fillStyle(0xe8dcc0).fillRect(at(PH_TILES.wall), 0, T, T);
    g.fillStyle(0x8a6d4b).fillRect(at(PH_TILES.wall), 0, T, 3).fillRect(at(PH_TILES.wall), 0, 3, T);
    g.fillStyle(0x7fb3d5).fillRect(at(PH_TILES.wall) + 10, 9, 12, 10);
    // roof
    g.fillStyle(0xb5473a).fillRect(at(PH_TILES.roof), 0, T, T);
    g.fillStyle(0x8f3429);
    for (let y = 4; y < T; y += 8) g.fillRect(at(PH_TILES.roof), y, T, 2);
    // door
    g.fillStyle(0xe8dcc0).fillRect(at(PH_TILES.door), 0, T, T);
    g.fillStyle(0x6b4423).fillRect(at(PH_TILES.door) + 7, 4, 18, 28);
    g.fillStyle(0xe0b43c).fillRect(at(PH_TILES.door) + 20, 18, 3, 3);
    // fence
    grass(PH_TILES.fence);
    g.fillStyle(0xa47a4a).fillRect(at(PH_TILES.fence), 10, T, 4).fillRect(at(PH_TILES.fence), 20, T, 4);
    g.fillRect(at(PH_TILES.fence) + 4, 6, 5, 22).fillRect(at(PH_TILES.fence) + 22, 6, 5, 22);
    // sign
    grass(PH_TILES.sign);
    g.fillStyle(0x6b4423).fillRect(at(PH_TILES.sign) + 14, 16, 4, 14);
    g.fillStyle(0xc69c5d).fillRect(at(PH_TILES.sign) + 5, 5, 22, 14);
    g.fillStyle(0x6b4423).fillRect(at(PH_TILES.sign) + 8, 9, 16, 2).fillRect(at(PH_TILES.sign) + 8, 13, 12, 2);
    // flowers
    grass(PH_TILES.flowers);
    for (const [x, y, c] of [[8, 8, 0xf06292], [22, 12, 0xffeb3b], [12, 22, 0xffffff], [25, 25, 0xf06292]] as const) {
        g.fillStyle(c).fillCircle(at(PH_TILES.flowers) + x, y, 3);
    }
    // treetop (drawn above characters)
    g.fillStyle(0x2e7d32).fillCircle(at(PH_TILES.treetop) + 16, 22, 14);
    g.fillStyle(0x43a047).fillCircle(at(PH_TILES.treetop) + 11, 18, 6);

    drawWorldTiles(g, at, grass);

    g.generateTexture(PH_TILESET_KEY, T * PH_TILE_COUNT, T);
    g.destroy();
    const tex = scene.textures.get(PH_TILESET_KEY);
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    // One frame per tile, so a single tile can be shown as an image (a blocker's look, e.g. the Closed Door).
    for (let i = 0; i < PH_TILE_COUNT; i++) tex.add(i, 0, i * T, 0, T, T);
}

/** The tiles the real maps need beyond the first test set. Simple shapes, readable at 3×. */
function drawWorldTiles(g: Phaser.GameObjects.Graphics, at: (i: number) => number, grass: (i: number) => void): void {
    const T = TILE;
    const P = PH_TILES;
    const sand = (i: number) => {
        g.fillStyle(0xe8cf8f).fillRect(at(i), 0, T, T);
        g.fillStyle(0xd6b974).fillRect(at(i) + 6, 9, 3, 2).fillRect(at(i) + 21, 20, 3, 2).fillRect(at(i) + 13, 27, 2, 2);
    };
    const floor = (i: number) => {
        g.fillStyle(0xb07a4a).fillRect(at(i), 0, T, T);
        g.fillStyle(0x99663b);
        for (let y = 0; y < T; y += 8) g.fillRect(at(i), y, T, 1);
        g.fillRect(at(i) + 12, 0, 1, 8).fillRect(at(i) + 24, 8, 1, 8).fillRect(at(i) + 6, 16, 1, 8).fillRect(at(i) + 20, 24, 1, 8);
    };
    const stone = (i: number) => {
        g.fillStyle(0xc9c3b6).fillRect(at(i), 0, T, T);
        g.fillStyle(0xaba496).fillRect(at(i), 15, T, 2).fillRect(at(i) + 15, 0, 2, 15).fillRect(at(i) + 7, 17, 2, 15).fillRect(at(i) + 24, 17, 2, 15);
    };
    const water = (i: number) => {
        g.fillStyle(0x3d8fd6).fillRect(at(i), 0, T, T);
        g.fillStyle(0x8cc8f2).fillRect(at(i) + 4, 8, 10, 2).fillRect(at(i) + 18, 20, 9, 2);
    };
    sand(P.sand);
    // boardwalk: planks over water
    g.fillStyle(0xa8794a).fillRect(at(P.boardwalk), 0, T, T);
    g.fillStyle(0x7d5631);
    for (let x = 0; x < T; x += 8) g.fillRect(at(P.boardwalk) + x, 0, 1, T);
    g.fillStyle(0x5e3f22).fillRect(at(P.boardwalk) + 3, 4, 2, 2).fillRect(at(P.boardwalk) + 27, 26, 2, 2);
    floor(P.floor);
    stone(P.stone);
    // fountain: basin with a spout
    stone(P.fountain);
    g.fillStyle(0x8f8a80).fillCircle(at(P.fountain) + 16, 16, 14);
    g.fillStyle(0x58a6e0).fillCircle(at(P.fountain) + 16, 16, 11);
    g.fillStyle(0xd6eefc).fillCircle(at(P.fountain) + 16, 14, 4).fillRect(at(P.fountain) + 15, 4, 2, 10);
    // bench
    grass(P.bench);
    g.fillStyle(0x7a4f2a).fillRect(at(P.bench) + 3, 10, 26, 5).fillRect(at(P.bench) + 3, 17, 26, 5);
    g.fillStyle(0x4a2f18).fillRect(at(P.bench) + 5, 22, 3, 8).fillRect(at(P.bench) + 24, 22, 3, 8);
    // crate
    stone(P.crate);
    g.fillStyle(0xb5884e).fillRect(at(P.crate) + 3, 3, 26, 26);
    g.lineStyle(2, 0x7a5a2e).strokeRect(at(P.crate) + 4, 4, 24, 24).lineBetween(at(P.crate) + 4, 4, at(P.crate) + 28, 28);
    // cactus
    sand(P.cactus);
    g.fillStyle(0x3f8f3a).fillRoundedRect(at(P.cactus) + 12, 4, 8, 26, 4).fillRoundedRect(at(P.cactus) + 4, 12, 6, 10, 3).fillRoundedRect(at(P.cactus) + 22, 9, 6, 10, 3);
    // palm (trunk; crown on the above layer)
    sand(P.palm);
    g.fillStyle(0x8a6a3c).fillRect(at(P.palm) + 14, 8, 5, 24);
    g.fillStyle(0x6e522c).fillRect(at(P.palm) + 14, 14, 5, 2).fillRect(at(P.palm) + 14, 22, 5, 2);
    // rock
    sand(P.rock);
    g.fillStyle(0x9a8f80).fillEllipse(at(P.rock) + 16, 19, 26, 20);
    g.fillStyle(0xb8ad9c).fillEllipse(at(P.rock) + 12, 15, 10, 6);
    // stone wall
    g.fillStyle(0x8d8576).fillRect(at(P.stoneWall), 0, T, T);
    g.fillStyle(0x6f6859);
    for (let y = 0; y < T; y += 8) g.fillRect(at(P.stoneWall), y, T, 2);
    g.fillRect(at(P.stoneWall) + 10, 2, 2, 6).fillRect(at(P.stoneWall) + 24, 10, 2, 6).fillRect(at(P.stoneWall) + 6, 18, 2, 6).fillRect(at(P.stoneWall) + 20, 26, 2, 6);
    // bed
    floor(P.bed);
    g.fillStyle(0x6b4423).fillRect(at(P.bed) + 2, 2, 28, 28);
    g.fillStyle(0xf1ece0).fillRect(at(P.bed) + 4, 4, 24, 8);
    g.fillStyle(0x5b7fc7).fillRect(at(P.bed) + 4, 12, 24, 16);
    // table
    floor(P.table);
    g.fillStyle(0x7a4f2a).fillRect(at(P.table) + 3, 6, 26, 18);
    g.fillStyle(0x5e3c20).fillRect(at(P.table) + 5, 24, 3, 6).fillRect(at(P.table) + 24, 24, 3, 6);
    g.fillStyle(0xf1ece0).fillRect(at(P.table) + 10, 10, 8, 6);
    // counter (bar, stall)
    floor(P.counter);
    g.fillStyle(0x5e3c20).fillRect(at(P.counter), 8, T, 22);
    g.fillStyle(0x8a5a30).fillRect(at(P.counter), 6, T, 6);
    // shipping container
    g.fillStyle(0xb5473a).fillRect(at(P.container), 0, T, T);
    g.fillStyle(0x8f3429);
    for (let x = 2; x < T; x += 6) g.fillRect(at(P.container) + x, 0, 2, T);
    // crane (base and mast)
    stone(P.crane);
    g.fillStyle(0xe0a826).fillRect(at(P.crane) + 12, 0, 8, T).fillRect(at(P.crane) + 4, 24, 24, 6);
    g.lineStyle(2, 0x8a6510).lineBetween(at(P.crane) + 12, 4, at(P.crane) + 20, 12).lineBetween(at(P.crane) + 12, 14, at(P.crane) + 20, 22);
    // garden gate (walkable, open)
    g.fillStyle(0xd8c08a).fillRect(at(P.gate), 0, T, T);
    g.fillStyle(0x6b4423).fillRect(at(P.gate), 0, 4, T).fillRect(at(P.gate) + 28, 0, 4, T);
    // carpet
    g.fillStyle(0x8e2a3a).fillRect(at(P.carpet), 0, T, T);
    g.fillStyle(0xd4a63a).fillRect(at(P.carpet), 2, T, 2).fillRect(at(P.carpet), 28, T, 2);
    // stairs
    g.fillStyle(0x8d8576).fillRect(at(P.stairs), 0, T, T);
    g.fillStyle(0xc9c3b6);
    for (let y = 2; y < T; y += 8) g.fillRect(at(P.stairs) + 2, y, 28, 5);
    // hoard pile: shiny junk
    g.fillStyle(0x8e2a3a).fillRect(at(P.hoard), 0, T, T);
    for (const [x, y, r, c] of [[10, 22, 8, 0xd4a63a], [22, 20, 7, 0xc0c0c8], [16, 12, 6, 0xf2d675], [6, 12, 4, 0x9ad0f5], [25, 9, 4, 0xe86a8a]] as const) {
        g.fillStyle(c).fillCircle(at(P.hoard) + x, y, r);
    }
    // lantern post
    g.fillStyle(0xa8794a).fillRect(at(P.lantern), 0, T, T);
    g.fillStyle(0x3b2a1c).fillRect(at(P.lantern) + 14, 10, 4, 22);
    g.fillStyle(0xffd36b).fillRoundedRect(at(P.lantern) + 10, 2, 12, 10, 3);
    // wadi: dry, cracked riverbed (walkable)
    g.fillStyle(0xc9a874).fillRect(at(P.wadi), 0, T, T);
    g.lineStyle(1, 0x9c7f52).lineBetween(at(P.wadi) + 3, 8, at(P.wadi) + 14, 12).lineBetween(at(P.wadi) + 14, 12, at(P.wadi) + 12, 24).lineBetween(at(P.wadi) + 18, 4, at(P.wadi) + 28, 18);
    // broken window (in a cottage wall)
    g.fillStyle(0xe8dcc0).fillRect(at(P.brokenWindow), 0, T, T);
    g.fillStyle(0x2a3a4a).fillRect(at(P.brokenWindow) + 8, 6, 16, 16);
    g.fillStyle(0x9ad0f5).fillTriangle(at(P.brokenWindow) + 8, 6, at(P.brokenWindow) + 18, 6, at(P.brokenWindow) + 8, 16);
    // cat tree
    floor(P.catTree);
    g.fillStyle(0xd2b48c).fillRect(at(P.catTree) + 14, 6, 5, 24);
    g.fillStyle(0x8e6b4a).fillRect(at(P.catTree) + 6, 4, 20, 5).fillRect(at(P.catTree) + 8, 16, 16, 4).fillRect(at(P.catTree) + 4, 27, 24, 4);
    // laundry line
    grass(P.laundry);
    g.fillStyle(0x6b4423).fillRect(at(P.laundry) + 2, 4, 3, 26).fillRect(at(P.laundry) + 27, 4, 3, 26);
    g.lineStyle(1, 0xffffff).lineBetween(at(P.laundry) + 4, 7, at(P.laundry) + 28, 7);
    g.fillStyle(0xf06292).fillRect(at(P.laundry) + 8, 8, 6, 9);
    g.fillStyle(0x7fb3d5).fillRect(at(P.laundry) + 17, 8, 7, 12);
    // fruit tree
    grass(P.fruitTree);
    g.fillStyle(0x6b4423).fillRect(at(P.fruitTree) + 13, 18, 6, 14);
    g.fillStyle(0x388e3c).fillCircle(at(P.fruitTree) + 16, 13, 13);
    g.fillStyle(0xff8f3a).fillCircle(at(P.fruitTree) + 10, 10, 3).fillCircle(at(P.fruitTree) + 21, 15, 3).fillCircle(at(P.fruitTree) + 16, 6, 3);
    // cucumber patch
    grass(P.cucumbers);
    g.fillStyle(0x2f7a26).fillEllipse(at(P.cucumbers) + 16, 18, 28, 20);
    g.fillStyle(0x6cc061).fillRoundedRect(at(P.cucumbers) + 7, 14, 10, 4, 2).fillRoundedRect(at(P.cucumbers) + 16, 21, 10, 4, 2);
    // lighthouse (far out in the sea)
    water(P.lighthouse);
    g.fillStyle(0xf4f1ea).fillRect(at(P.lighthouse) + 12, 6, 8, 22);
    g.fillStyle(0xb3262b).fillRect(at(P.lighthouse) + 12, 12, 8, 4).fillRect(at(P.lighthouse) + 12, 22, 8, 4);
    g.fillStyle(0xffd36b).fillRect(at(P.lighthouse) + 13, 2, 6, 5);
    // crow throne
    g.fillStyle(0x8e2a3a).fillRect(at(P.throne), 0, T, T);
    g.fillStyle(0xd4a63a).fillRect(at(P.throne) + 6, 4, 20, 26);
    g.fillStyle(0x1b1b24).fillRect(at(P.throne) + 10, 12, 12, 14);
    // canopy (stall roof, striped)
    for (let x = 0; x < T; x += 8) g.fillStyle(x % 16 === 0 ? 0xd94b3b : 0xf4f1ea).fillRect(at(P.canopy) + x, 0, 8, T);
    // jukebox
    floor(P.jukebox);
    g.fillStyle(0x7a3b8f).fillRoundedRect(at(P.jukebox) + 6, 2, 20, 28, 8);
    g.fillStyle(0xffd36b).fillRect(at(P.jukebox) + 10, 10, 12, 8);
    // old TV on a crate
    sand(P.tv);
    g.fillStyle(0xb5884e).fillRect(at(P.tv) + 5, 22, 22, 9);
    g.fillStyle(0x3b3b44).fillRoundedRect(at(P.tv) + 4, 4, 24, 19, 3);
    g.fillStyle(0x7fd4c8).fillRect(at(P.tv) + 7, 7, 15, 12);
    g.fillStyle(0xe0b43c).fillCircle(at(P.tv) + 25, 10, 1.5);
    // mirror with a tiny crown on top
    g.fillStyle(0x8e2a3a).fillRect(at(P.mirror), 0, T, T);
    g.fillStyle(0xd4a63a).fillEllipse(at(P.mirror) + 16, 18, 20, 24);
    g.fillStyle(0xcde6f5).fillEllipse(at(P.mirror) + 16, 18, 14, 18);
    g.fillStyle(0xf2d675).fillTriangle(at(P.mirror) + 10, 6, at(P.mirror) + 13, 1, at(P.mirror) + 16, 6).fillTriangle(at(P.mirror) + 16, 6, at(P.mirror) + 19, 1, at(P.mirror) + 22, 6);
    // palm crown (drawn above characters)
    g.fillStyle(0x2e8b3a).fillEllipse(at(P.palmTop) + 8, 24, 18, 7).fillEllipse(at(P.palmTop) + 24, 24, 18, 7).fillEllipse(at(P.palmTop) + 16, 20, 10, 16);
}

/** 48×48 frame, feet at y = 42 (6 px above the bottom), like the real sprites. */
function makeCharacter(scene: Phaser.Scene, key: string, look: Look, facing: Facing): void {
    if (scene.textures.exists(key)) return;
    const g = scene.add.graphics();
    const cx = 24;
    const side = facing === 'east' ? 1 : facing === 'west' ? -1 : 0;
    g.fillStyle(0x000000, 0.25).fillEllipse(cx, 42, look.kind === 'cat' ? 24 : 18, 5);

    if (look.kind === 'human') {
        if (facing !== 'south') g.fillStyle(look.accent).fillRect(cx - 9, 20, 18, 18); // cape / back
        g.fillStyle(look.body).fillRect(cx - 8, 20, 16, 16);
        g.fillStyle(0x3a2a1a).fillRect(cx - 7, 36, 5, 6).fillRect(cx + 2, 36, 5, 6);
        g.fillStyle(look.head).fillCircle(cx, 13, 8);
        g.fillStyle(look.hair);
        if (facing === 'north') g.fillCircle(cx, 12, 8);
        else g.fillRect(cx - 8, 5, 16, 5);
        g.fillStyle(look.eyes);
        if (facing === 'south') g.fillRect(cx - 4, 13, 2, 3).fillRect(cx + 2, 13, 2, 3);
        else if (side) g.fillRect(cx + side * 4 - 1, 13, 2, 3);
    } else {
        const bodyW = side ? 24 : 16;
        g.fillStyle(look.body).fillEllipse(cx, 35, bodyW, 12);
        g.fillStyle(look.accent).fillRect(cx - side * 12 - 1, 22, 3, 12); // tail
        const hx = cx + side * 9;
        g.fillStyle(look.head).fillCircle(hx, 27, 7);
        g.fillTriangle(hx - 7, 24, hx - 5, 16, hx - 1, 21).fillTriangle(hx + 7, 24, hx + 5, 16, hx + 1, 21);
        g.fillStyle(look.eyes);
        if (facing === 'south') g.fillRect(hx - 4, 26, 2, 2).fillRect(hx + 2, 26, 2, 2);
        else if (side) g.fillRect(hx + side * 3 - 1, 26, 2, 2);
    }
    g.generateTexture(key, 48, 48);
    g.destroy();
    scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
}

// ---------------------------------------------------------------- battle sprites (96×96, shown at 3×)

export const BATTLE_SIZE = 96;

/** Texture key for a battle sprite: real art `<id>-battle-back` / `<id>-battle-front`, else the placeholder. */
export function battleSpriteKey(scene: Phaser.Scene, id: string, view: 'back' | 'front'): string {
    const real = `${id}-battle-${view}`;
    if (scene.textures.exists(real)) return real;
    const ph = `ph-${id}-battle-${view}`;
    return scene.textures.exists(ph) ? ph : 'ph-unknown-battle'; // a monster nobody has drawn yet
}

export function makeBattlePlaceholders(scene: Phaser.Scene): void {
    const S = BATTLE_SIZE;
    const draw = (key: string, paint: (g: Phaser.GameObjects.Graphics) => void) => {
        if (scene.textures.exists(key)) return;
        const g = scene.add.graphics();
        paint(g);
        g.generateTexture(key, S, S);
        g.destroy();
        scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    };
    const shadow = (g: Phaser.GameObjects.Graphics, w: number) => g.fillStyle(0x000000, 0.22).fillEllipse(S / 2, S - 8, w, 10);

    // Sir Nati from behind: cape, shoulders, hair.
    draw('ph-nati-battle-back', (g) => {
        shadow(g, 60);
        g.fillStyle(0xb3262b).fillRoundedRect(24, 38, 48, 52, 8);
        g.fillStyle(0x2c4fa3).fillRect(20, 40, 12, 26).fillRect(64, 40, 12, 26);
        g.fillStyle(0x9aa3ad).fillRect(22, 36, 52, 8);
        g.fillStyle(0x5a3720).fillCircle(48, 26, 16);
        g.fillStyle(0xe0b43c).fillRect(76, 20, 5, 50); // sword
        g.fillStyle(0x7a5a2e).fillRect(72, 62, 13, 5);
    });
    const catBack = (key: string, body: number, dark: number) =>
        draw(key, (g) => {
            shadow(g, 56);
            g.fillStyle(body).fillEllipse(48, 66, 54, 40);
            g.fillStyle(body).fillCircle(48, 38, 20);
            g.fillTriangle(30, 34, 34, 12, 44, 26).fillTriangle(66, 34, 62, 12, 52, 26);
            g.fillStyle(dark).fillRoundedRect(70, 40, 8, 40, 4); // tail
        });
    catBack('ph-grace-battle-back', 0x8b8f99, 0x6f727b);
    catBack('ph-linux-battle-back', 0x1e1e24, 0x0c0c10);

    draw('ph-puddle_beetle-battle-front', (g) => {
        shadow(g, 70);
        g.fillStyle(0x3b2a1c);
        for (let i = 0; i < 3; i++) g.fillRect(16 + i * 6, 64 + i * 4, 14, 4).fillRect(66 - i * 6, 64 + i * 4, 14, 4);
        g.fillStyle(0x2e6fb0).fillEllipse(48, 56, 64, 46);
        g.fillStyle(0x5aa0e0).fillEllipse(40, 46, 22, 12);
        g.lineStyle(3, 0x1b3f66).lineBetween(48, 34, 48, 78);
        g.fillStyle(0x1b1b1b).fillCircle(48, 30, 13);
        g.fillStyle(0xffffff).fillCircle(42, 28, 4).fillCircle(54, 28, 4);
        g.fillStyle(0x000000).fillCircle(43, 29, 2).fillCircle(55, 29, 2);
    });
    draw('ph-grumpy_moth-battle-front', (g) => {
        shadow(g, 50);
        g.fillStyle(0xb9ad97).fillEllipse(26, 42, 40, 50).fillEllipse(70, 42, 40, 50);
        g.fillStyle(0x8f846f).fillCircle(26, 40, 8).fillCircle(70, 40, 8);
        g.fillStyle(0x6b5f4c).fillEllipse(48, 52, 18, 46);
        g.fillStyle(0x6b5f4c).fillCircle(48, 26, 11);
        g.lineStyle(2, 0x3b3328).lineBetween(44, 18, 36, 6).lineBetween(52, 18, 60, 6);
        g.fillStyle(0xfff3b0).fillRect(41, 24, 5, 3).fillRect(51, 24, 5, 3); // grumpy eyes
    });
    // A speech bubble with a big open mouth.
    draw('ph-loud_voice-battle-front', (g) => {
        shadow(g, 56);
        g.fillStyle(0xf4f1ea).fillRoundedRect(12, 14, 72, 52, 18);
        g.fillTriangle(30, 62, 46, 62, 26, 82);
        g.lineStyle(3, 0x2a2a2a).strokeRoundedRect(12, 14, 72, 52, 18);
        g.fillStyle(0x2a2a2a).fillRect(32, 26, 8, 4).fillRect(56, 26, 8, 4); // angry brows
        g.fillCircle(36, 34, 4).fillCircle(60, 34, 4);
        g.fillStyle(0xb3262b).fillEllipse(48, 50, 26, 14);
    });
    // A green, wobbly, always-behind-you cucumber ghost.
    draw('ph-cucumber_phantom-battle-front', (g) => {
        shadow(g, 44);
        g.fillStyle(0x3f8f3a).fillRoundedRect(30, 10, 36, 72, 18);
        g.fillStyle(0x6cc061).fillRoundedRect(36, 16, 10, 56, 5);
        g.fillStyle(0x2c6b29).fillCircle(40, 30, 2).fillCircle(56, 46, 2).fillCircle(44, 62, 2);
        g.fillStyle(0xffffff).fillCircle(42, 36, 6).fillCircle(56, 36, 6);
        g.fillStyle(0x000000).fillCircle(43, 38, 3).fillCircle(57, 38, 3);
    });
    // A seagull with a stolen chip in its beak.
    draw('ph-seagull_thief-battle-front', (g) => {
        shadow(g, 48);
        g.fillStyle(0xe8edf2).fillEllipse(48, 58, 44, 40);
        g.fillStyle(0xb9c3cc).fillTriangle(8, 40, 30, 52, 30, 66).fillTriangle(88, 40, 66, 52, 66, 66); // wings
        g.fillStyle(0xf4f6f8).fillCircle(48, 32, 15);
        g.fillStyle(0xf2b134).fillTriangle(44, 36, 52, 36, 48, 50); // beak
        g.fillStyle(0xf7d77a).fillRect(50, 44, 12, 5); // the chip
        g.fillStyle(0x000000).fillCircle(42, 28, 2.5).fillCircle(54, 28, 2.5);
        g.fillStyle(0xf2b134).fillRect(40, 76, 4, 10).fillRect(52, 76, 4, 10);
    });
    // A gloomy blob of bath water with bubbles.
    draw('ph-bath_slime-battle-front', (g) => {
        shadow(g, 64);
        g.fillStyle(0x7fc8d8).fillEllipse(48, 62, 68, 44).fillCircle(48, 46, 22);
        g.fillStyle(0xbfe9f2).fillCircle(36, 40, 5).fillCircle(60, 52, 4).fillCircle(30, 62, 3);
        g.fillStyle(0x1d3b44).fillRect(38, 46, 6, 3).fillRect(53, 46, 6, 3); // droopy eyes
        g.fillRect(43, 58, 10, 2);
    });
    draw('ph-unknown-battle', (g) => {
        shadow(g, 50);
        g.fillStyle(0x7a6a9a).fillEllipse(48, 54, 56, 52);
        g.fillStyle(0xffffff).fillCircle(40, 48, 6).fillCircle(58, 48, 6);
        g.fillStyle(0x000000).fillCircle(41, 49, 3).fillCircle(59, 49, 3);
    });
}
