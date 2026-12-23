import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import { DEPTH_FX } from '../world/depthFx';
import type { StageSet } from './sceneLook';

/**
 * The battle backdrop as a little diorama (2.5D look): Assets' route background (640×360, platforms baked in)
 * cut into sky / hills / ground layers that move at different speeds, a slow idle sway, a push toward the target
 * on each attack, soft shadows under the fighters, softer far layers (depth of field) and a vignette.
 * Knobs: DEPTH_FX.battle (src/world/depthFx.ts). Off → the classic flat backdrop.
 */

export const BATTLE_BG = { key: 'battle-bg-route', url: 'assets/battle/battle-bg-route.png', w: 640, h: 360 };

/**
 * Assets' per-area layered backdrops (2026-12-18): public/assets/battle/layers/battle-<area>-<layer>.png, 256×120
 * native, offsets in battle-layers.json. No platforms painted: the fighters get soft shadows.
 * Switch: AREA_LAYERS_ENABLED (off → the single route backdrop above).
 */
export const AREA_LAYERS_ENABLED = true;
export const BATTLE_AREAS = ['meadow', 'harbour', 'dunes', 'tower'] as const;
export type BattleArea = (typeof BATTLE_AREAS)[number];
export const AREA_LAYER_NAMES = ['sky', 'far', 'floor', 'mid'] as const;
export const AREA_LAYERS_JSON = { key: 'battle-layers', url: 'assets/battle/layers/battle-layers.json' };
export const areaLayerKey = (area: string, layer: string) => `battle-${area}-${layer}`;
export const areaLayerUrl = (area: string, layer: string) => `assets/battle/layers/battle-${area}-${layer}.png`;
/**
 * Animated drop-ins (battle-layers-anim.json): frame 0 is the static layer, so they replace it in place.
 * Switch: AREA_LAYERS_ANIMATED.
 */
export const AREA_LAYERS_ANIMATED = true;
export const AREA_LAYER_ANIMS: { area: BattleArea; layer: string; frames: number; fps: number; w: number; h: number }[] = [
    { area: 'meadow', layer: 'mid', frames: 7, fps: 6, w: 256, h: 96 },
    { area: 'harbour', layer: 'mid', frames: 7, fps: 6, w: 256, h: 96 },
    { area: 'dunes', layer: 'mid', frames: 7, fps: 6, w: 256, h: 96 },
    { area: 'tower', layer: 'far', frames: 7, fps: 6, w: 256, h: 96 }
];
export const areaLayerAnimKey = (area: string, layer: string) => `battle-${area}-${layer}-anim`;
/** Which backdrop each map fights on. */
const MAP_AREA: Record<string, BattleArea> = {
    hadera_hearth: 'meadow', meadow_road: 'meadow', gatt_gate: 'meadow',
    harbor_road: 'harbour', port_ashdod_tavern: 'harbour',
    dusty_dunes: 'dunes', pizza_oasis: 'dunes', tower_trail: 'dunes',
    crow_tower_1: 'tower', crow_tower_2: 'tower', crow_tower_3: 'tower'
};
export function battleAreaFor(mapId: string | undefined): BattleArea {
    return (mapId && MAP_AREA[mapId]) || 'meadow';
}
interface AreaLayout {
    [layer: string]: { y: number } | unknown;
    _notes: { scale: number; center_offset_x: number; parallax_suggestion: Record<string, number>; fighter_spots_native_in_view: { enemy: number[]; party: number[] } };
}
/** 9 = Assets' 3× on our 1920×1080 canvas (a 640×360 design at 3×). */
const AREA_SCALE = 9;

/** Platform centres in the 640×360 art (asset-list.md). */
const PLATFORM = { enemy: { x: 470, y: 196 }, ally: { x: 170, y: 310 } };
/** Where the party's platform centre lands on screen (just above the text box). */
const ALLY_FEET_Y = 822;
/** A little larger than 3× so the layers have room to slide sideways. */
const SCALE = 3.18;
/** Rows of the art for each layer (sky includes everything above the horizon). */
const BANDS = { sky: [0, 126], hills: [112, 152], ground: [148, 360] } as const;

function reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface Layer {
    obj: Phaser.GameObjects.Container;
    factor: number;
}

export class ParallaxStage {
    private readonly layers: Layer[] = [];
    private near!: Phaser.GameObjects.Container;
    private shadowSize = { w: 220, h: 40 };
    private readonly shadows: [Phaser.GameObjects.Image, Phaser.GameObjects.Ellipse][] = [];
    private sky?: Phaser.GameObjects.TileSprite;
    private pushOffset = { x: 0 };
    private time = 0;
    private readonly still = reducedMotion();
    private readonly crisp: boolean;
    private lights: { img: Phaser.GameObjects.Image; alpha: number }[] = [];
    private puddles: Phaser.GameObjects.Image[] = [];

    private readonly bounds: { left: number; right: number; top: number; bottom: number };
    private vignette?: Phaser.FX.Vignette;

    /** A post pipeline on the whole stage (the battle's 2.5D look); the UI above it stays clean. */
    setPost<T extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline>(name: string): T | null {
        if (this.scene.renderer.type !== Phaser.WEBGL) return null;
        this.world.setPostPipeline(name);
        return (this.world.getPostPipeline(name) as T | T[] | undefined) instanceof Array ? null : (this.world.getPostPipeline(name) as T);
    }

    /** A stronger vignette (the lighting's per-area mood). */
    setVignette(strength: number, radius = 0.8): void {
        if (!this.vignette) return;
        this.vignette.strength = strength;
        this.vignette.radius = radius;
    }
    /** The whole backdrop (the Diorama style moves and zooms it like a camera). */
    private readonly world: Phaser.GameObjects.Container;

    static wanted(scene: Phaser.Scene): boolean {
        return DEPTH_FX.enabled && DEPTH_FX.battle.on && ParallaxStage.possible(scene);
    }

    /** The art is there and the renderer can do it (the Diorama style needs only this). */
    static possible(scene: Phaser.Scene): boolean {
        const art = scene.textures.exists(BATTLE_BG.key) || ParallaxStage.areaReady(scene, 'meadow');
        return art && scene.renderer.type === Phaser.WEBGL;
    }

    private static areaReady(scene: Phaser.Scene, area: string): boolean {
        return AREA_LAYERS_ENABLED && scene.cache.json.exists(AREA_LAYERS_JSON.key) && AREA_LAYER_NAMES.every((l) => scene.textures.exists(areaLayerKey(area, l)));
    }

    /** `spots` are updated to the platform centres, so the fighters stand on them. */
    constructor(
        private readonly scene: Phaser.Scene,
        spots: { enemy: { x: number; y: number }; ally: { x: number; y: number } },
        area: BattleArea = 'meadow',
        /** Where the party's spot lands on screen; the party battle lowers it so the art reaches the bottom edge. */
        private readonly allyFeetY = ALLY_FEET_Y,
        /** The scene look: one of Assets' drawn sets (src/battle/sceneLook.ts), sharp, at `pixel` screen pixels each. */
        set: StageSet | null = null,
        pixel = 6
    ) {
        const fx0 = DEPTH_FX.battle;
        // A solid dark base: the vignette fades the edges to transparent, and the map underneath must not show through.
        scene.cameras.main.setBackgroundColor(0x14101c);
        this.world = scene.add.container(0, 0);
        this.crisp = !!set;
        if (set) {
            this.bounds = this.buildSet(set, pixel);
        } else if (ParallaxStage.areaReady(scene, area)) {
            this.bounds = this.buildArea(area, spots);
        } else {
            this.bounds = this.buildRoute(spots);
        }
        if (fx0.vignette > 0 && !set) this.vignette = this.world.postFX.addVignette(0.5, 0.5, 0.88, fx0.vignette);
        // (Phaser's built-in bloom dims the whole picture at gentle strengths, so battles go without it.)

        scene.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.UPDATE, this.update, this));
    }

    private layer(factor: number): Phaser.GameObjects.Container {
        const c = this.scene.add.container(0, 0);
        this.world.add(c);
        this.layers.push({ obj: c, factor });
        return c;
    }

    /** A drawn set: its pieces in the order listed, the fighters under its light. */
    private buildSet(set: StageSet, k: number) {
        const [vx, vy] = set.view_offset;
        const piece = (p: StageSet['layers'][number]) => {
            const img = this.scene.add.image((p.x - vx) * k, (p.y - vy) * k, p.key).setOrigin(0).setScale(k);
            this.layer(p.parallax).add(img);
            return img;
        };
        const fighters = () => {
            for (const p of set.wet ?? []) this.puddles.push(piece(p).setAlpha(0));
            this.near = this.layer(0.6);
        };
        for (const p of set.layers) {
            if (p.blend === 'ADD') {
                if (!this.near) fighters();
                const alpha = p.key.endsWith('shaft') ? 0.75 : 1;
                this.lights.push({ img: piece(p).setBlendMode(Phaser.BlendModes.ADD).setAlpha(alpha), alpha });
            } else piece(p);
        }
        if (!this.near) fighters();
        this.shadowSize = { w: 230, h: 46 };
        const slide = 42;
        return { left: -vx * k + slide, right: (set.canvas[0] - vx) * k - slide, top: -vy * k, bottom: (set.canvas[1] - vy) * k };
    }

    /** How wet the floor is: 0 = dry, then each puddle in turn (the Water Bowl's kitchen). */
    setWet(level: number): void {
        this.puddles.forEach((p, i) => {
            const to = i === level - 1 ? 1 : 0;
            this.scene.tweens.killTweensOf(p);
            if (p.alpha !== to) this.scene.tweens.add({ targets: p, alpha: to, duration: 420 });
        });
    }

    /** Assets' four-layer area backdrop: sky, far, floor (the fighters stand here), mid (framing in front). */
    private buildArea(area: BattleArea, spots: { enemy: { x: number; y: number }; ally: { x: number; y: number } }) {
        const scene = this.scene;
        const json = scene.cache.json.get(AREA_LAYERS_JSON.key) as Record<string, AreaLayout>;
        const notes = json._notes as unknown as AreaLayout['_notes'];
        const layout = json[area] as unknown as Record<string, { y: number; size: [number, number] }>;
        const k = AREA_SCALE;
        const sp = notes.fighter_spots_native_in_view;
        // Party feet just above the text box; the top rows of sky are cropped instead.
        const offY = this.allyFeetY - sp.party[1] * k;
        const offX = notes.center_offset_x * k;
        spots.enemy.x = Math.round(sp.enemy[0] * k);
        spots.enemy.y = Math.round(sp.enemy[1] * k + offY);
        spots.ally.x = Math.round(sp.party[0] * k);
        // A little above the text box (its top is at 820) so the party's shadow shows.
        spots.ally.y = this.allyFeetY - 32;
        const par = notes.parallax_suggestion;
        const fx = DEPTH_FX.battle;
        const place = (name: string, c: Phaser.GameObjects.Container) => {
            const animKey = areaLayerAnimKey(area, name);
            const anim = AREA_LAYERS_ANIMATED && !this.still && scene.anims.exists(animKey);
            const img = anim
                ? scene.add.sprite(offX, offY + layout[name].y * k, animKey, 0).play({ key: animKey, startFrame: 0 })
                : scene.add.image(offX, offY + layout[name].y * k, areaLayerKey(area, name));
            img.setOrigin(0).setScale(k);
            c.add(img);
            return img;
        };
        const sky = this.layer(par.sky ?? 0.1);
        place('sky', sky);
        const far = this.layer(par.far ?? 0.25);
        place('far', far);
        if (fx.farBlur > 0) {
            sky.postFX.addBlur(0, fx.farBlur, fx.farBlur, 1);
            far.postFX.addBlur(0, fx.farBlur * 0.6, fx.farBlur * 0.6, 1);
        }
        const floor = this.layer(par.floor ?? 0.6);
        place('floor', floor);
        place('mid', this.layer(par.mid ?? 1));
        // The fighters move with the floor they stand on, but draw over the framing (its bottom grass would hide their feet).
        this.near = this.layer(par.floor ?? 0.6);
        this.shadowSize = { w: 230, h: 46 };
        const w = layout.sky.size[0] * k;
        return { left: offX + 30, right: offX + w - 30, top: offY, bottom: offY + 120 * k };
    }

    /** The original single route picture, cut into bands. */
    private buildRoute(spots: { enemy: { x: number; y: number }; ally: { x: number; y: number } }) {
        const scene = this.scene;
        const tex = scene.textures.get(BATTLE_BG.key);
        for (const [name, [top, bottom]] of Object.entries(BANDS)) if (!tex.has(name)) tex.add(name, 0, 0, top, BATTLE_BG.w, bottom - top);

        const offX = GAME_WIDTH / 2 - (BATTLE_BG.w / 2) * SCALE;
        const offY = ALLY_FEET_Y - PLATFORM.ally.y * SCALE;
        const at = (p: { x: number; y: number }) => ({ x: Math.round(p.x * SCALE + offX), y: Math.round(p.y * SCALE + offY) });
        Object.assign(spots.enemy, at(PLATFORM.enemy));
        Object.assign(spots.ally, at(PLATFORM.ally));

        const fx = DEPTH_FX.battle;
        const layer = (factor: number) => this.layer(factor);

        // Far: the sky, its baked clouds drifting slowly.
        const far = layer(0.15);
        const skyH = BANDS.sky[1] - BANDS.sky[0];
        this.sky = scene.add.tileSprite(offX, BANDS.sky[0] * SCALE + offY, BATTLE_BG.w, skyH, BATTLE_BG.key, 'sky').setOrigin(0).setScale(SCALE);
        far.add(this.sky);
        // Mid: the hills, a little soft (depth of field).
        const mid = layer(0.4);
        mid.add(scene.add.image(offX, BANDS.hills[0] * SCALE + offY, BATTLE_BG.key, 'hills').setOrigin(0).setScale(SCALE));
        if (fx.farBlur > 0) {
            far.postFX.addBlur(0, fx.farBlur, fx.farBlur, 1);
            mid.postFX.addBlur(0, fx.farBlur * 0.6, fx.farBlur * 0.6, 1);
        }
        // Near: the ground with its platforms; the fighters and their shadows join this layer.
        this.near = layer(1);
        this.near.add(scene.add.image(offX, BANDS.ground[0] * SCALE + offY, BATTLE_BG.key, 'ground').setOrigin(0).setScale(SCALE));
        // Foreground: a few dark grass tufts close to the camera, moving fastest.
        const fore = layer(1.6);
        const g = scene.add.graphics();
        const rnd = new Phaser.Math.RandomDataGenerator(['tufts']);
        for (const cx of [40, 250, 1700, 1880]) {
            for (let i = 0; i < 9; i++) {
                const x = Math.round(cx + rnd.between(-60, 60) / 6) * 6; // on the 3-px art grid
                const h = rnd.between(6, 18) * 3;
                g.fillStyle(rnd.pick([0x2f6b25, 0x3a7d2c, 0x285c20]), 0.95).fillRect(x, 822 - h, 6, h + 6);
            }
        }
        fore.add(g);
        // What the layers cover, less the room the sway and pushes use.
        return { left: offX + 40, right: offX + BATTLE_BG.w * SCALE - 40, top: offY, bottom: offY + BATTLE_BG.h * SCALE };
    }

    /** Fighters stand in the ground layer (they move with it) and get a soft shadow each (`width` overrides its size). */
    addActors(sprites: Phaser.GameObjects.Image[], width?: (s: Phaser.GameObjects.Image) => number | null): void {
        for (const s of sprites) {
            const w = width?.(s) ?? this.shadowSize.w;
            const h = (this.shadowSize.h * w) / this.shadowSize.w;
            const shadow = this.scene.add.ellipse(s.x, s.y, w, h, 0x10081a, DEPTH_FX.battle.shadow);
            this.near.add([shadow, s]);
            this.shadows.push([s, shadow]);
        }
    }

    /** Adds something between a fighter and whatever is behind them. */
    addJustBehind(s: Phaser.GameObjects.GameObject, o: Phaser.GameObjects.GameObject): void {
        this.near.addAt(o, this.near.getIndex(s));
    }

    /** Adds things that stand on the ground (they move with it). */
    addToGround(objects: Phaser.GameObjects.GameObject[]): void {
        this.near.add(objects);
    }

    /** Adds something behind the fighters and their shadows. */
    addBehindActors(o: Phaser.GameObjects.GameObject): void {
        this.near.addAt(o, 0);
    }

    /** The ground must reach at least this far down when zoomed in (the 1-on-1 style hides the rest behind its text box). */
    coverTo = 820;

    /** Moves the "camera": the point (in stage coordinates) to the screen point `to`, at `zoom` (1 = the wide shot). */
    focus(point: { x: number; y: number }, zoom: number, ms: number, to = { x: 960, y: 420 }): Promise<void> {
        const z = this.still ? 1 : zoom;
        // Keep the painted area filling the screen above the text box (no black edges when zoomed in).
        const b = this.bounds;
        const x = z === 1 ? 0 : Phaser.Math.Clamp(to.x - point.x * z, GAME_WIDTH - b.right * z, -b.left * z);
        const y = z === 1 ? 0 : Phaser.Math.Clamp(to.y - point.y * z, this.coverTo - b.bottom * z, -b.top * z);
        this.scene.tweens.killTweensOf(this.world);
        if (ms <= 0) {
            this.world.setScale(z).setPosition(x, y);
            return Promise.resolve();
        }
        return new Promise((resolve) =>
            this.scene.tweens.add({ targets: this.world, scale: z, x, y, duration: ms, ease: 'Sine.easeInOut', onComplete: () => resolve() })
        );
    }

    /** A short camera push in the attack's direction (1 = toward the enemy, -1 = toward the party). */
    push(dir: 1 | -1): void {
        if (this.still) return;
        this.scene.tweens.killTweensOf(this.pushOffset);
        this.scene.tweens.add({ targets: this.pushOffset, x: -26 * dir, duration: 180, yoyo: true, hold: 220, ease: 'Sine.easeInOut' });
    }

    private update(_t: number, delta: number): void {
        this.time += delta;
        const sway = this.still ? 0 : Math.sin(this.time / 2600) * 10;
        // The sets' side pieces have straight outer edges a little beyond the view: 36 px is as far as they all may go.
        for (const l of this.layers) l.obj.x = Math.round(this.crisp ? Phaser.Math.Clamp((sway + this.pushOffset.x) * l.factor, -36, 36) : (sway + this.pushOffset.x) * l.factor);
        if (!this.still) for (const l of this.lights) l.img.setAlpha(l.alpha * (0.94 + 0.06 * Math.sin(this.time / 1900)));
        if (this.sky && !this.still) this.sky.tilePositionX += (delta / 1000) * 1.5;
        for (const [s, shadow] of this.shadows) {
            shadow.setVisible(s.visible && s.alpha > 0.3);
            // Wider for a sprite that floats up (fainting sinks it, a hop lifts it).
            shadow.setPosition(s.x + (this.crisp ? 0 : 14), s.y - 6);
        }
    }
}
