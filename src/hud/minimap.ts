import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { SCRIPTS, type NpcDef } from '../content/content';
import { has, isRtl, t } from '../i18n/i18n';
import { clearTaps, onInput } from '../input/Controls';
import { addButtonGlyph, loadGlyphAtlas } from '../input/glyphs';
import { inputPrefs, MINIMAP_ENABLED, MINIMAP_STYLE } from '../input/prefs';
import { PH_SOLID, PH_TILES, type Facing } from '../placeholder/placeholderArt';
import { hasFlag } from '../state/gameState';
import { addLabel } from '../ui/Label';
import { reducedMotion } from '../world/feel';
import { objectiveTargetOn } from './minimapObjective';
import { BITMAPS, drawBitmap, drawPixelFrame, PAINT, paintedMapTexture, quarterOf, type PaintSource } from './minimapPainted';

/**
 * Round 2 item 9: a small rounded minimap in the top-right corner (top-left in right-to-left languages) and a
 * full-screen area map on X (pad) / M (keyboard). Drawn from the map grid, no art needed; Assets' icons can
 * replace the code-drawn markers later.
 *
 * It is its own scene, added at runtime by installMinimap(), and only *reads* the Overworld (map, player,
 * npcs, objects, locked), the same way Hud reads it: no hooks inside Overworld.
 */

// ---------------------------------------------------------------- what we read from the Overworld

interface WorldActor {
    tx: number;
    ty: number;
    facing: Facing;
}
interface WorldObject {
    type: string;
    x: number;
    y: number;
    props: Record<string, string | number | boolean>;
}
interface WorldNpc {
    actor: WorldActor;
    id: string;
    def: NpcDef;
    trainer?: { battle: string };
    cond?: string;
}
type World = Phaser.Scene & {
    map?: Phaser.Tilemaps.Tilemap;
    mapId?: string;
    solid?: boolean[];
    objects?: WorldObject[];
    npcs?: WorldNpc[];
    player?: WorldActor;
    locked?: boolean;
};

/** Scenes that hide the minimap while they run (battles: any scene key starting with "Battle"). */
const HIDING_SCENES = ['Dialogue', 'Cinematic', 'Title', 'Epilogue', 'Pause', 'Travel'];

// ---------------------------------------------------------------- look (the game's navy, gold and cream)

const PANEL = 0x0c0e1c;
const GOLD = 0xf2b53c;
const CREAM = 0xfdf6e6;
const INK = 0x141a3a;

const P = PH_TILES;
const TILE_COLOURS: Partial<Record<number, number>> = {
    [P.grass]: 0x6f9a4a,
    [P.flowers]: 0x79a553,
    [P.tallGrass]: 0x55803d,
    [P.cucumbers]: 0x55803d,
    [P.path]: 0xd8bf88,
    [P.door]: 0xd8bf88,
    [P.gate]: 0xd8bf88,
    [P.stairs]: 0xd8bf88,
    [P.sand]: 0xe4cf92,
    [P.wadi]: 0xc6aa70,
    [P.boardwalk]: 0xb08758,
    [P.floor]: 0xc8a676,
    [P.carpet]: 0xa75a4a,
    [P.stone]: 0xaaa396,
    [P.water]: 0x3d7db0,
    [P.fountain]: 0x5d9cc8,
    [P.tree]: 0x2e5a2c,
    [P.fruitTree]: 0x2e5a2c,
    [P.palm]: 0x3f6a2e,
    [P.cactus]: 0x4f7a3a,
    [P.wall]: 0x6a5560,
    [P.brokenWindow]: 0x6a5560,
    [P.stoneWall]: 0x6d6670,
    [P.roof]: 0x9a4a3a,
    [P.fence]: 0x8a6a48,
    [P.rock]: 0x7d776e
};
const SOLID_COLOUR = 0x7a5a3e; // furniture, crates, the rest
const OPEN_COLOUR = 0xc9b48a;
const DECOR_COLOUR = 0x8f5a44; // houses and props placed as objects

const shade = (c: number, f: number) => {
    const col = Phaser.Display.Color.IntegerToColor(c);
    const k = (v: number) => Phaser.Math.Clamp(Math.round(v * f), 0, 255);
    return Phaser.Display.Color.GetColor(k(col.red), k(col.green), k(col.blue));
};

// ---------------------------------------------------------------- layout

/** Right-to-left layout; `?rtl` forces it in dev, for testing before the Hebrew text exists. */
const rtl = () => isRtl() || (import.meta.env.DEV && new URLSearchParams(location.search).has('rtl'));

const PAINTED = MINIMAP_STYLE === 'painted';
/** Painted: a square on the game's 3-px pixel grid (94 × 94 game pixels). Flat: the first rounded box. */
const BOX = PAINTED ? { w: 282, h: 282, margin: 36, radius: 0 } : { w: 312, h: 216, margin: 36, radius: 22 };
/** Painted look: texture pixels per tile, shown at the game's pixel size (×3), so a tile is 12 canvas px. */
const PAINT_P = 4;
const PIXEL = 3;
/** Corner minimap: pixels per tile, as big as fits (small maps fill the box), never below MIN_CELL (big maps scroll). */
const MIN_CELL = 8;
const MAX_CELL = 12;
const FULL = { w: 1500, h: 730, top: 260 };

export default class MinimapScene extends Phaser.Scene {
    private frame: Phaser.GameObjects.Container;
    private grid: Phaser.GameObjects.Graphics;
    private marks: Phaser.GameObjects.Graphics;
    private content: Phaser.GameObjects.Container;
    private full: Phaser.GameObjects.Container | null = null;
    private builtFor: Phaser.Tilemaps.Tilemap | null = null;
    private exits: { x: number; y: number; map: string; dx: number; dy: number }[] = [];
    private cell = MIN_CELL;
    private shown = 0;
    private fullOpen = false;
    private time0 = 0;
    private maskShape: Phaser.GameObjects.Graphics;
    private rtlPlaced: boolean | null = null;
    /** Icon sprites that go with each marks Graphics (corner and full map). */
    private pools = new Map<Phaser.GameObjects.Graphics, IconPool>();
    private mapImage: Phaser.GameObjects.Image;
    /** Where the map window starts inside the frame (the painted frame's border width). */
    private inset = 0;

    constructor() {
        super('Minimap');
    }

    /** Assets' button icons for prompts everywhere (glyphs.ts). This scene starts with the game, so it loads them once. */
    preload(): void {
        loadGlyphAtlas(this);
        // Assets' painted-style markers and frame (1× pixel art); the code-drawn ones stand in if it's missing.
        if (PAINTED && !this.textures.exists(ICONS)) {
            this.load.atlas(ICONS, 'assets/hud/minimap-icons.png', 'assets/hud/minimap-icons.json');
            this.load.once(`filecomplete-atlasjson-${ICONS}`, () => this.textures.get(ICONS).setFilter(Phaser.Textures.FilterMode.NEAREST));
        }
    }

    /** True when Assets' icon atlas is loaded and has this frame. */
    private hasIcon(frame: string): boolean {
        return this.textures.exists(ICONS) && this.textures.get(ICONS).has(frame);
    }

    /**
     * The painted frame at (x, y), w×h: Assets' 9-slice (6 px border at the game's ×3) when loaded, else code-drawn.
     * Returns the object and the content inset.
     */
    private paintedFrame(x: number, y: number, w: number, h: number): [Phaser.GameObjects.GameObject, number] {
        if (this.hasIcon('frame')) {
            const slice = this.add.nineslice(x, y, ICONS, 'frame', w / PIXEL, h / PIXEL, 6, 6, 6, 6).setOrigin(0).setScale(PIXEL);
            return [slice, 6 * PIXEL];
        }
        const g = this.add.graphics().setPosition(x, y);
        return [g, drawPixelFrame(g, w, h, PIXEL)];
    }

    create(): void {
        let back: Phaser.GameObjects.GameObject = this.add.graphics();
        const rim = this.add.graphics();
        if (PAINTED) {
            back.destroy();
            [back, this.inset] = this.paintedFrame(0, 0, BOX.w, BOX.h);
            rim.fillStyle(0x000000, 0.35).fillRect(PIXEL * 2, PIXEL * 2, BOX.w, BOX.h); // drop shadow, moved behind below
        } else {
            const g = back as Phaser.GameObjects.Graphics;
            g.fillStyle(0x000000, 0.3).fillRoundedRect(4, 6, BOX.w, BOX.h, BOX.radius);
            g.fillStyle(PANEL, 0.62).fillRoundedRect(0, 0, BOX.w, BOX.h, BOX.radius);
            rim.lineStyle(3, GOLD, 0.9).strokeRoundedRect(1.5, 1.5, BOX.w - 3, BOX.h - 3, BOX.radius);
            rim.lineStyle(1.5, CREAM, 0.35).strokeRoundedRect(6, 6, BOX.w - 12, BOX.h - 12, BOX.radius - 5);
        }
        this.grid = this.add.graphics();
        this.mapImage = this.add.image(0, 0, '__WHITE').setOrigin(0).setVisible(false);
        this.marks = this.add.graphics();
        const sprites = this.add.container(0, 0);
        this.pools.set(this.marks, new IconPool(this, sprites));
        this.content = this.add.container(0, 0, [this.grid, this.mapImage, this.marks, sprites]);
        this.maskShape = this.make.graphics({}, false);
        this.content.setMask(this.maskShape.createGeometryMask());
        // Painted: the drop shadow (rim) goes behind the frame; flat: the rim lines go on top.
        const layers = PAINTED ? [rim, back, this.content] : [back, this.content, rim];
        this.frame = this.add.container(0, BOX.margin, layers).setAlpha(0);
        this.placeCorner();

        onInput(this, (action) => {
            if (this.fullOpen) {
                if (action === 'map' || action === 'b' || action === 'a' || action === 'menu') this.closeFull();
                return;
            }
            if (action === 'map' && this.worldFree()) this.openFull();
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.closeFull(true));
        if (import.meta.env.DEV) (window as unknown as { __minimap: unknown }).__minimap = this;
    }

    /** Top-right, or top-left in right-to-left languages (follows a language change in Options). */
    private placeCorner(): void {
        const r = rtl();
        if (r === this.rtlPlaced) return;
        this.rtlPlaced = r;
        const x = r ? BOX.margin : GAME_WIDTH - BOX.margin - BOX.w;
        this.frame.setX(x);
        this.maskShape.clear().fillStyle(0xffffff);
        if (PAINTED) this.maskShape.fillRect(x + this.inset, BOX.margin + this.inset, BOX.w - 2 * this.inset, BOX.h - 2 * this.inset);
        else this.maskShape.fillRoundedRect(x + 5, BOX.margin + 5, BOX.w - 10, BOX.h - 10, BOX.radius - 4);
    }

    // ---------------------------------------------------------------- reading the world

    private world(): World | null {
        const w = this.scene.get('Overworld') as World | undefined;
        return w && w.map && w.player ? w : null;
    }

    /** True while the player walks freely: Overworld running, nothing else in charge. */
    private worldFree(): boolean {
        const w = this.world();
        if (!w || !w.sys.isActive() || w.locked) return false;
        const mgr = this.scene.manager;
        return !mgr.getScenes(true).some((s) => HIDING_SCENES.includes(s.sys.settings.key) || s.sys.settings.key.startsWith('Battle'));
    }

    /** Hud's area-name card (on entering an area) sits in a top corner too: the minimap waits until it's gone. */
    private nameCardShowing(): boolean {
        const hud = this.scene.get('Hud') as (Phaser.Scene & { card?: Phaser.GameObjects.Container; banner?: Phaser.GameObjects.Container }) | undefined;
        return !!hud?.sys.isActive() && ((hud.card?.alpha ?? 0) > 0.02 || (hud.banner?.alpha ?? 0) > 0.02);
    }

    private groundAt(map: Phaser.Tilemaps.Tilemap, x: number, y: number): number {
        const tile = map.getTileAt(x, y, false, 'ground');
        return tile ? tile.index - 1 : -1;
    }

    private isSolid(w: World, x: number, y: number): boolean {
        const map = w.map!;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) return true;
        return !!w.solid?.[y * map.width + x] || PH_SOLID.includes(this.groundAt(map, x, y));
    }

    /** Draws the map grid at `cell` pixels per tile into g, with a little height: lit tops and dark front faces. */
    private drawGrid(w: World, g: Phaser.GameObjects.Graphics, cell: number): void {
        const map = w.map!;
        g.clear();
        const decor = new Set((w.objects ?? []).filter((o) => o.type === 'decor' && o.props.blocks).map((o) => o.y * map.width + o.x));
        for (let y = 0; y < map.height; y++) {
            for (let x = 0; x < map.width; x++) {
                const id = this.groundAt(map, x, y);
                if (id < 0) continue;
                const solid = this.isSolid(w, x, y) || decor.has(y * map.width + x);
                const colour = decor.has(y * map.width + x) ? DECOR_COLOUR : TILE_COLOURS[id] ?? (solid ? SOLID_COLOUR : OPEN_COLOUR);
                const water = id === P.water || id === P.fountain;
                g.fillStyle(colour, 1).fillRect(x * cell, y * cell, cell, cell);
                if (!solid || water) continue;
                // 2.5D cue: a lit top edge where the tile above is open, a darker front face where the tile below is open.
                const lip = Math.max(1, Math.round(cell / 4));
                if (!this.isSolid(w, x, y - 1)) g.fillStyle(shade(colour, 1.3), 1).fillRect(x * cell, y * cell, cell, lip);
                if (!this.isSolid(w, x, y + 1)) g.fillStyle(shade(colour, 0.6), 1).fillRect(x * cell, (y + 1) * cell - lip, cell, lip);
            }
        }
    }

    /** Exits: warps grouped per destination (a two-tile gate is one marker), with the direction they lead off the map. */
    private findExits(w: World): void {
        const map = w.map!;
        const groups = new Map<string, { xs: number[]; ys: number[] }>();
        for (const o of w.objects ?? []) {
            if (o.type !== 'warp') continue;
            const key = `${o.props.map}`;
            const g = groups.get(key) ?? { xs: [], ys: [] };
            g.xs.push(o.x);
            g.ys.push(o.y);
            groups.set(key, g);
        }
        this.exits = [...groups.entries()].map(([dest, g]) => {
            const x = g.xs.reduce((a, b) => a + b, 0) / g.xs.length;
            const y = g.ys.reduce((a, b) => a + b, 0) / g.ys.length;
            // Point the chevron at the nearest edge (doors inside a map point down, like a doorway).
            const d = [
                { dx: 0, dy: -1, dist: y },
                { dx: 0, dy: 1, dist: map.height - 1 - y },
                { dx: -1, dy: 0, dist: x },
                { dx: 1, dy: 0, dist: map.width - 1 - x }
            ].sort((a, b) => a.dist - b.dist)[0];
            const edge = d.dist <= 1;
            return { x, y, map: dest, dx: edge ? d.dx : 0, dy: edge ? d.dy : 1 };
        });
    }

    private warpGraph = new Map<string, string[]>();

    /** The maps a map's warps lead to, read from the loaded Tiled JSON (cached). */
    private warpsFrom(map: string): string[] {
        let list = this.warpGraph.get(map);
        if (list) return list;
        type TiledObject = { type?: string; class?: string; properties?: { name: string; value: unknown }[] };
        const data = this.cache.tilemap.get(map)?.data as { layers?: { objects?: TiledObject[] }[] } | undefined;
        const objects = (data?.layers ?? []).flatMap((l) => l.objects ?? []);
        list = [...new Set(objects.filter((o) => (o.type || o.class) === 'warp').map((o) => String(o.properties?.find((p) => p.name === 'map')?.value ?? '')))].filter(Boolean);
        this.warpGraph.set(map, list);
        return list;
    }

    private npcHere(n: WorldNpc): boolean {
        return !n.cond || hasFlag(n.cond);
    }

    /** NPCs you still need to talk to: an unbeaten trainer, or someone whose current main talk you haven't heard. */
    private unspoken(n: WorldNpc): boolean {
        if (!this.npcHere(n)) return false;
        if (n.trainer) return !hasFlag(`beat_${n.trainer.battle}`);
        const rule = n.def.talk?.find((r) => !r.if || hasFlag(r.if));
        return !!rule && !!SCRIPTS[rule.say] && !hasFlag(`heard_${rule.say}`);
    }

    private objectivePoint(w: World): [number, number] | null {
        const target = objectiveTargetOn(w.mapId ?? '', (map) => this.warpsFrom(map));
        if (!target) return null;
        if (target.kind === 'warp') {
            const exit = this.exits.find((e) => e.map === target.map);
            return exit ? [exit.x, exit.y] : null;
        }
        const npc = (w.npcs ?? []).find((n) => n.id === target.id && this.npcHere(n));
        if (npc) return [npc.actor.tx, npc.actor.ty];
        const obj = (w.objects ?? []).find((o) => o.props.script === target.id && (!o.props.if || hasFlag(String(o.props.if))));
        return obj ? [obj.x, obj.y] : null;
    }

    // ---------------------------------------------------------------- markers

    /** The painted look's map source: ground tiles and decor props. */
    private paintSource(w: World): PaintSource {
        const map = w.map!;
        return {
            width: map.width,
            height: map.height,
            ground: (x, y) => this.groundAt(map, x, y),
            decor: (w.objects ?? []).filter((o) => o.type === 'decor').map((o) => ({ x: o.x, y: o.y, prop: String(o.props.prop ?? '') }))
        };
    }

    /** Painted markers on a q-pixel grid: exit chevrons, yellow "?" over people not talked to, a bobbing "!" objective, the red arrow. */
    private drawPaintedMarks(w: World, g: Phaser.GameObjects.Graphics, cell: number, q: number, pulse: number): void {
        g.clear();
        // Assets' icons when loaded (pooled sprites next to g), else the same shapes drawn into g.
        const pool = this.hasIcon('player') ? this.pools.get(g) : undefined;
        pool?.begin();
        const mark = (frame: string, x: number, y: number, rows: string[], fill: number, quarter = 0, light?: number) => {
            if (pool) pool.put(frame, x, y, q, quarter);
            else drawBitmap(g, x, y, rows, q, fill, quarter, light);
        };
        const map = w.map!;
        const c = (v: number) => (v + 0.5) * cell;
        // Keep a marker (about 10 marker pixels tall) inside the map, so one at an edge isn't cut off.
        const inX = (x: number) => Phaser.Math.Clamp(x, 5 * q, map.width * cell - 5 * q);
        const inY = (y: number) => Phaser.Math.Clamp(y, 5 * q, map.height * cell - 5 * q);
        const star = this.objectivePoint(w);
        const isStar = (x: number, y: number) => !!star && Math.abs(star[0] - x) < 0.01 && Math.abs(star[1] - y) < 0.01;
        for (const e of this.exits) if (!isStar(e.x, e.y)) mark('exit', inX(c(e.x)), inY(c(e.y)), BITMAPS.chevron, PAINT.cream, quarterOf(e.dx, e.dy));
        for (const n of w.npcs ?? []) {
            if (!this.unspoken(n) || isStar(n.actor.tx, n.actor.ty)) continue;
            mark(n.trainer ? 'npc-trainer' : 'npc', inX(c(n.actor.tx)), inY(c(n.actor.ty) - cell * 0.35), BITMAPS.question, n.trainer ? 0xf08a3a : PAINT.yellow, 0, 0xfff3a0);
        }
        // Memories; paler once seen, like their frames on the map (only with Assets' icon; it has no drawn stand-in).
        if (pool && this.hasIcon('memory'))
            for (const o of w.objects ?? []) {
                if (!o.props.memory || isStar(o.x, o.y)) continue;
                pool.put('memory', inX(c(o.x)), inY(c(o.y)), q, 0, hasFlag(`photo_${o.props.memory}`) ? 0.45 : 1);
            }
        if (star) mark('objective', inX(c(star[0])), inY(c(star[1]) - cell * 0.4) - Math.round(pulse * 1.5) * q, BITMAPS.bang, PAINT.yellow, 0, 0xfff3a0);
        // The player last, so nothing ever covers the arrow.
        const p = w.player!;
        const quarter = { north: 0, east: 1, south: 2, west: 3 }[p.facing];
        mark('player', c(p.tx), c(p.ty), BITMAPS.arrow, PAINT.player, quarter, PAINT.playerLight);
        pool?.end();
    }

    private drawMarks(w: World, g: Phaser.GameObjects.Graphics, cell: number, pulse: number): void {
        if (PAINTED) return this.drawPaintedMarks(w, g, cell, Phaser.Math.Clamp(Math.round(cell / 6), PIXEL, 8), pulse); // on the full map a marker is about a tile tall
        g.clear();
        const c = (v: number) => (v + 0.5) * cell;
        const s = cell / 8; // marker scale

        for (const e of this.exits) {
            // A gold chevron pointing out of the map.
            const x = c(e.x);
            const y = c(e.y);
            const a = Math.atan2(e.dy, e.dx);
            const pt = (r: number, ang: number) => [x + Math.cos(a + ang) * r * s, y + Math.sin(a + ang) * r * s] as const;
            const [ax, ay] = pt(7, 0);
            const [bx, by] = pt(6, 2.4);
            const [cx, cy] = pt(6, -2.4);
            g.fillStyle(INK, 0.8).fillCircle(x, y, 7 * s);
            g.fillStyle(GOLD, 1).fillTriangle(ax, ay, bx, by, cx, cy);
        }

        for (const n of w.npcs ?? []) {
            if (!this.unspoken(n)) continue;
            const x = c(n.actor.tx);
            const y = c(n.actor.ty);
            g.fillStyle(INK, 0.9).fillCircle(x, y, 5 * s);
            g.fillStyle(n.trainer ? 0xe0603c : CREAM, 1).fillCircle(x, y, 3.4 * s);
        }

        const star = this.objectivePoint(w);
        if (star) {
            const r = (6.5 + pulse * 1.5) * s;
            const pts: Phaser.Math.Vector2[] = [];
            for (let i = 0; i < 10; i++) {
                const ang = -Math.PI / 2 + (i * Math.PI) / 5;
                const rr = i % 2 ? r * 0.45 : r;
                pts.push(new Phaser.Math.Vector2(c(star[0]) + Math.cos(ang) * rr, c(star[1]) + Math.sin(ang) * rr));
            }
            g.fillStyle(INK, 0.85).fillCircle(c(star[0]), c(star[1]), r + 1.5 * s);
            g.fillStyle(0xffd54a, 1).fillPoints(pts, true);
        }

        // The player: a cream arrow with an ink outline, pointing where they face.
        const p = w.player!;
        const ang = { north: -Math.PI / 2, south: Math.PI / 2, east: 0, west: Math.PI }[p.facing];
        const px = c(p.tx);
        const py = c(p.ty);
        const tri = (r: number) => {
            const v = (k: number, rr: number) => [px + Math.cos(ang + k) * rr, py + Math.sin(ang + k) * rr];
            const [x1, y1] = v(0, r);
            const [x2, y2] = v(2.5, r * 0.85);
            const [x3, y3] = v(-2.5, r * 0.85);
            return [x1, y1, x2, y2, x3, y3] as const;
        };
        g.fillStyle(INK, 1).fillTriangle(...tri(9.5 * s));
        g.fillStyle(0xffffff, 1).fillTriangle(...tri(6.5 * s));
    }

    // ---------------------------------------------------------------- frame update

    update(time: number, delta: number): void {
        const w = this.world();
        if (w && w.map !== this.builtFor) {
            this.builtFor = w.map!;
            if (PAINTED) {
                this.cell = PAINT_P * PIXEL;
                this.mapImage.setTexture(paintedMapTexture(this, w.mapId ?? 'map', this.paintSource(w), PAINT_P)).setScale(PIXEL).setVisible(true);
            } else {
                this.cell = Phaser.Math.Clamp(Math.floor(Math.min((BOX.w - 12) / w.map!.width, (BOX.h - 12) / w.map!.height)), MIN_CELL, MAX_CELL);
                this.drawGrid(w, this.grid, this.cell);
            }
            this.findExits(w);
            if (this.fullOpen) this.closeFull(true);
        }
        this.placeCorner();
        const want = !!w && MINIMAP_ENABLED && inputPrefs().minimap && !this.fullOpen && this.worldFree() && !this.nameCardShowing() ? 1 : 0;
        this.shown = Phaser.Math.Clamp(this.shown + (want ? 1 : -1) * (delta / 220), 0, 1);
        this.frame.setAlpha(this.shown);
        this.time0 = time;
        if (!w || this.shown === 0) return;

        // Centre on the player; a map smaller than the window sits in the middle.
        const map = w.map!;
        const fit = (size: number, view: number, at: number) => (size <= view ? (view - size) / 2 : Phaser.Math.Clamp(view / 2 - at, view - size, 0));
        const pulse = reducedMotion() ? 0 : (Math.sin(time / 260) + 1) / 2;
        const cell = this.cell;
        const view = (size: number) => size - 2 * this.inset;
        // Painted: snap to the pixel grid so the art never shimmers.
        const snap = (v: number) => (PAINTED ? Math.round(v / PIXEL) * PIXEL : Math.round(v));
        this.content.setPosition(
            this.inset + snap(fit(map.width * cell, view(BOX.w), (w.player!.tx + 0.5) * cell)),
            this.inset + snap(fit(map.height * cell, view(BOX.h), (w.player!.ty + 0.5) * cell))
        );
        this.drawMarks(w, this.marks, cell, pulse);
    }

    // ---------------------------------------------------------------- full-screen map

    private openFull(): void {
        const w = this.world();
        if (!w || this.fullOpen || !MINIMAP_ENABLED) return;
        this.fullOpen = true;
        this.scene.pause('Overworld');
        this.scene.bringToTop();
        if (this.scene.isActive('Hud')) this.scene.setVisible(false, 'Hud'); // its area card would show through
        const map = w.map!;
        const rtlNow = rtl();
        // Painted: texture pixels per tile chosen so it fits, always shown at the game's pixel size.
        const paintP = Phaser.Math.Clamp(Math.floor(Math.min(FULL.w / map.width, FULL.h / map.height, 48) / PIXEL), 4, 16);
        const cell = PAINTED ? paintP * PIXEL : Math.floor(Math.min(FULL.w / map.width, FULL.h / map.height, 36));
        const mw = map.width * cell;
        const mh = map.height * cell;
        const mx = Math.round((GAME_WIDTH - mw) / 2 / PIXEL) * PIXEL;
        const my = Math.round((FULL.top + (FULL.h - mh) / 2) / PIXEL) * PIXEL;

        const dim = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, PANEL, 0.9).setOrigin(0);
        let panel: Phaser.GameObjects.GameObject = this.add.graphics();
        let grid: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image;
        if (PAINTED) {
            panel.destroy();
            const border = 6 * PIXEL;
            [panel] = this.paintedFrame(mx - border, my - border, mw + 2 * border, mh + 2 * border);
            grid = this.add.image(mx, my, paintedMapTexture(this, id0(w), this.paintSource(w), paintP)).setOrigin(0).setScale(PIXEL);
        } else {
            const g = panel as Phaser.GameObjects.Graphics;
            g.fillStyle(0x000000, 0.35).fillRoundedRect(mx - 26, my - 20, mw + 52, mh + 52, 30);
            g.fillStyle(PANEL, 0.9).fillRoundedRect(mx - 30, my - 30, mw + 60, mh + 60, 30);
            g.lineStyle(4, GOLD, 0.9).strokeRoundedRect(mx - 30, my - 30, mw + 60, mh + 60, 30);
            grid = this.add.graphics().setPosition(mx, my);
            this.drawGrid(w, grid, cell);
        }
        const marks = this.add.graphics().setPosition(mx, my);
        const markSprites = this.add.container(mx, my);
        this.pools.set(marks, new IconPool(this, markSprites));
        // The area name: the map's `name` property (the tower's floors share one), else its id.
        const props = (map.properties ?? []) as { name: string; value: unknown }[];
        const id = String(props.find((p) => p.name === 'name')?.value ?? w.mapId ?? '');
        const nameKey = `names.map.${id}`;
        const tagKey = `areas.${id}.tagline`;
        const tx = rtlNow ? GAME_WIDTH - 120 : 120;
        const name = addLabel(this, tx, 92, has(nameKey) ? t(nameKey) : '', 'logo').setOrigin(rtlNow ? 1 : 0, 0.5).setFontSize(64);
        name.setColor('#ffe9b0').setStroke('#141a3a', 8);
        const tag = addLabel(this, tx, 176, has(tagKey) ? t(tagKey) : '', 'prompt').setOrigin(rtlNow ? 1 : 0, 0.5).setColor('#f3e6c8');
        const rule = this.add.graphics().fillStyle(GOLD, 1).fillRect(rtlNow ? tx - 220 : tx, 138, 220, 3);
        const close = addButtonGlyph(this, rtlNow ? 90 : GAME_WIDTH - 90, 92, 'b', 52);

        this.full = this.add.container(0, 0, [dim, panel, grid, marks, markSprites, name, rule, tag, close]).setAlpha(0);
        this.tweens.add({ targets: this.full, alpha: 1, duration: reducedMotion() ? 0 : 200 });
        const redraw = () => this.drawMarks(w, marks, cell, reducedMotion() ? 0 : (Math.sin(this.time0 / 260) + 1) / 2);
        redraw();
        this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
        this.full.once(Phaser.GameObjects.Events.DESTROY, () => {
            this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
            this.pools.delete(marks);
        });
    }

    private closeFull(now = false): void {
        if (!this.fullOpen) return;
        this.fullOpen = false;
        const full = this.full;
        this.full = null;
        if (this.scene.isPaused('Overworld')) this.scene.resume('Overworld');
        if (this.scene.get('Hud')) this.scene.setVisible(true, 'Hud');
        clearTaps();
        if (!full) return;
        if (now || reducedMotion()) return void full.destroy();
        this.tweens.add({ targets: full, alpha: 0, duration: 160, onComplete: () => full.destroy() });
    }
}

const id0 = (w: World) => w.mapId ?? 'map';

/** Assets' minimap icon atlas (painted style): player, objective, npc, npc-trainer, exit (pointing up), frame. */
const ICONS = 'minimap-icons';

/** Reused marker sprites in one container: begin(), put() each marker, end() hides the rest. */
class IconPool {
    private used = 0;

    constructor(private readonly scene: Phaser.Scene, private readonly box: Phaser.GameObjects.Container) {}

    begin(): void {
        this.used = 0;
    }

    /** A marker centred on (x, y) at scale q, turned by quarter turns; snapped so its pixels land on whole canvas pixels. */
    put(frame: string, x: number, y: number, q: number, quarter: number, alpha = 1): void {
        let img = this.box.list[this.used] as Phaser.GameObjects.Image | undefined;
        if (!img) {
            img = this.scene.add.image(0, 0, ICONS, frame);
            this.box.add(img);
        }
        this.used++;
        img.setTexture(ICONS, frame).setScale(q).setAngle(quarter * 90).setAlpha(alpha).setVisible(true);
        const turned = quarter % 2 === 1;
        const w = (turned ? img.frame.height : img.frame.width) * q;
        const h = (turned ? img.frame.width : img.frame.height) * q;
        img.setPosition(Math.round(x - w / 2) + w / 2, Math.round(y - h / 2) + h / 2);
    }

    end(): void {
        for (let i = this.used; i < this.box.list.length; i++) (this.box.list[i] as Phaser.GameObjects.Image).setVisible(false);
    }
}

let installed = false;

/** Adds the minimap scene on top of the game (once). Does nothing when MINIMAP_ENABLED is off. */
export function installMinimap(game: Phaser.Game): void {
    if (installed || !MINIMAP_ENABLED) return;
    installed = true;
    game.scene.add('Minimap', MinimapScene, true);
}
