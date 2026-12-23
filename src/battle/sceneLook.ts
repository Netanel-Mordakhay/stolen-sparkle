import Phaser from 'phaser';
import { sideKey } from './sideArt';
import { reducedMotion } from '../world/feel';
import { battleAreaFor, type ParallaxStage } from './parallax';

/**
 * The battle as one drawn scene (docs/notes/plan-battle-look.md): every fighter on one pixel grid, feet on their shadows,
 * light from where the stage's own picture has it, and small solid menus.
 * on = false: every fight looks as before.
 */
export const SCENE_LOOK = {
    on: true,
    /** '*' = every fight, or a list of battle ids. */
    fights: '*' as '*' | string[],
    /** Screen pixels per art pixel, for everyone and for the stage. */
    pixel: 6,
    /** Where everyone stands (feet): Sir Nati, Grace, Linux, and one or two foes. */
    party: [
        { x: 800, y: 934 },
        { x: 615, y: 898 },
        { x: 450, y: 832 }
    ],
    foes: {
        1: [{ x: 1400, y: 928 }],
        2: [
            { x: 1180, y: 846 },
            { x: 1540, y: 952 }
        ]
    } as Record<number, { x: number; y: number }[]>,
    /** Almost no bloom, no blur; a light vignette. */
    bloom: 0.25,
    vignette: 0.3,
    /** Motes in the air, at most. */
    motes: 7,
    /** Cast shadows lie on the floor: `flat` is how much the floor is seen from the side, `length` their share of the body. */
    shadow: { colour: 0x07040f, alpha: 0.46, length: 0.75, flat: 0.4 },
    rim: { alpha: 0.6, width: 3 }
};

/** The stage sets (Assets: public/assets/battle/stage/<area>6.json and its pieces). */
export type StageArea = 'tower' | 'meadow' | 'harbour' | 'dunes' | 'city' | 'kitchen';
const FIGHT_STAGE: Record<string, StageArea> = { water_bowl_fight: 'kitchen' };
const MAP_STAGE: Record<string, StageArea> = { pizza_oasis: 'city' };
export const stageAreaFor = (battle: string, map: string | undefined): StageArea => FIGHT_STAGE[battle] ?? MAP_STAGE[map ?? ''] ?? battleAreaFor(map);

export interface StagePiece {
    key: string;
    x: number;
    y: number;
    parallax: number;
    blend?: 'ADD';
}
export interface StageSet {
    canvas: [number, number];
    view_offset: [number, number];
    light: { x: number; y: number; tint: string; shadow_dir: [number, number] };
    layers: StagePiece[];
    /** Puddles, small to large: one at a time (the kitchen). */
    wet?: StagePiece[];
}
const jsonKey = (area: StageArea) => `stage6-${area}`;

/** Redrawn at this pixel size; the old sprites stay for the old look. */
const ART: Record<string, string> = { manager_gastro: 'manager_gastro_6', volt_boys: 'volt_boys_6' };
export const sceneArt = (id: string) => ART[id] ?? id;
/** Art pixels between a foe and the floor (Assets). The red dot lies on it: the middle of the spot is on the floor line. */
export const HOVERS: Record<string, number> = { grumpy_moth: 20, freezing_sea_wind: 10, red_dot: -8 };

export const sceneLookFor = (battle: string): boolean => SCENE_LOOK.on && (SCENE_LOOK.fights === '*' || SCENE_LOOK.fights.includes(battle));

// ---------------------------------------------------------------- files

const MENU = { panel: 'frame-panel', active: 'frame-active', foe: 'frame-foe', row: 'row-selected', cursor: 'cursor', hp: 'bar-hp', low: 'bar-hp-low', foeHp: 'bar-foe', empty: 'bar-empty' };
export type MenuArt = keyof typeof MENU;
const menuKey = (id: MenuArt) => `battle-${MENU[id]}`;
const HEADS = 'battle-heads';

/** Called from the fight's preload: the menus (once) and this fight's stage. Only one stage is kept in memory. */
export function loadScene(scene: Phaser.Scene, area: StageArea): void {
    for (const [id, file] of Object.entries(MENU)) if (!scene.textures.exists(menuKey(id as MenuArt))) scene.load.image(menuKey(id as MenuArt), `assets/battle/menu/${file}.png`);
    if (!scene.textures.exists(HEADS)) scene.load.spritesheet(HEADS, 'assets/battle/menu/heads.png', { frameWidth: 24, frameHeight: 24 });
    if (!scene.cache.json.exists(HEADS)) scene.load.json(HEADS, 'assets/battle/menu/heads.json');
    const pieces = (set: StageSet) => [...set.layers, ...(set.wet ?? [])];
    for (const other of ['tower', 'meadow', 'harbour', 'dunes', 'city', 'kitchen'] as StageArea[]) {
        if (other === area || !scene.cache.json.exists(jsonKey(other))) continue;
        for (const p of pieces(scene.cache.json.get(jsonKey(other)))) if (scene.textures.exists(p.key)) scene.textures.remove(p.key);
    }
    const load = (set: StageSet) => pieces(set).forEach((p) => !scene.textures.exists(p.key) && scene.load.image(p.key, `assets/battle/stage/${p.key}.png`));
    if (scene.cache.json.exists(jsonKey(area))) load(scene.cache.json.get(jsonKey(area)));
    else {
        scene.load.once(`filecomplete-json-${jsonKey(area)}`, (_k: string, _t: string, set: StageSet) => load(set));
        scene.load.json(jsonKey(area), `assets/battle/stage/${area}6.json`);
    }
}

/** The stage, when every piece of it and of the menus is there (else the fight falls back to the old look). */
export function sceneReady(scene: Phaser.Scene, area: StageArea): StageSet | null {
    const set = scene.cache.json.get(jsonKey(area)) as StageSet | undefined;
    const keys = [HEADS, ...(Object.keys(MENU) as MenuArt[]).map(menuKey), ...(set?.layers ?? []).map((p) => p.key), ...(set?.wet ?? []).map((p) => p.key)];
    if (!set || !scene.cache.json.exists(HEADS) || !keys.every((k) => scene.textures.exists(k))) return null;
    for (const k of keys) scene.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
    return set;
}

// ---------------------------------------------------------------- menus

/** Menu art is drawn at 3 screen pixels per art pixel, half the scene's: thin edges, readable text. */
const UI = 3;
const CORNER: Record<string, number> = { row: 4, hp: 2, low: 2, foeHp: 2, empty: 2 };

/** A frame, row or bar stretched to w × h screen pixels. */
export function menuArt(scene: Phaser.Scene, id: MenuArt, x: number, y: number, w: number, h: number): Phaser.GameObjects.NineSlice {
    const c = CORNER[id] ?? 7;
    return scene.add.nineslice(x, y, menuKey(id), undefined, w / UI, h / UI, c, c, c, c).setOrigin(0).setScale(UI);
}
export const sizeMenuArt = (o: Phaser.GameObjects.NineSlice, w: number, h: number) => o.setSize(w / UI, h / UI);
export const menuCursor = (scene: Phaser.Scene) => scene.add.image(0, 0, menuKey('cursor')).setOrigin(0, 0.5).setScale(UI);

export const HEAD = 24 * UI;
/** Somebody's pixel head, in its own small frame; null when there is none. */
export function sceneHead(scene: Phaser.Scene, id: string, x: number, y: number): Phaser.GameObjects.Image | null {
    const frame = (scene.cache.json.get(HEADS) as { frames?: Record<string, number> } | undefined)?.frames?.[id];
    return frame === undefined ? null : scene.add.image(x, y, HEADS, frame).setOrigin(0).setScale(UI);
}

// ---------------------------------------------------------------- light

interface Lit {
    s: Phaser.GameObjects.Sprite;
    floor: Phaser.GameObjects.Container;
    cast: Phaser.GameObjects.Image;
    rim: Phaser.GameObjects.Image;
    light: boolean;
}

/** The stage's light on the fighters: shadows lying on the floor away from it, and a thin bright edge toward it. */
export class SceneLight {
    private readonly lit: Lit[] = [];
    private readonly glow = { left: 0, colour: 0 };
    private readonly from: { x: number; y: number };
    private readonly tint: number;
    private readonly turn: number;

    constructor(private readonly scene: Phaser.Scene, private readonly stage: ParallaxStage, private readonly glowKey: string, set: StageSet, sprites: Phaser.GameObjects.Sprite[]) {
        const { light, view_offset: view } = set;
        this.from = { x: (light.x - view[0]) * SCENE_LOOK.pixel, y: (light.y - view[1]) * SCENE_LOOK.pixel };
        this.tint = Phaser.Display.Color.HexStringToColor(light.tint).color;
        // On the floor itself (before it is seen from the side), the way the shadows fall.
        this.turn = Math.atan2(-light.shadow_dir[0], light.shadow_dir[1] / SCENE_LOOK.shadow.flat);
        for (const s of sprites) {
            const light = s.texture.key === sideKey('red_dot', 'idle'); // a spot of light throws no shadow
            const cast = scene.add.image(0, 0, s.texture.key, s.frame.name).setTintFill(SCENE_LOOK.shadow.colour).setFlipY(true);
            const floor = scene.add.container(s.x, s.y, [cast]).setScale(1, SCENE_LOOK.shadow.flat);
            const rim = scene.add.image(s.x, s.y, s.texture.key, s.frame.name);
            stage.addBehindActors(floor);
            stage.addJustBehind(s, rim);
            this.lit.push({ s, floor, cast, rim, light });
        }
        // After the scene's own tweens and animations, so nothing trails a frame behind.
        scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.update, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.update, this));
        this.update(0, 0);
    }

    /** A hit or a skill lights the floor and everyone's edges in its colour for a moment. */
    flash(x: number, y: number, colour: number, big: boolean): void {
        if (reducedMotion()) return;
        const img = this.scene.add
            .image(x, y, this.glowKey)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(colour)
            .setAlpha(big ? 0.6 : 0.45)
            .setDisplaySize(big ? 1300 : 820, big ? 380 : 240);
        this.stage.addBehindActors(img);
        this.scene.tweens.add({ targets: img, alpha: 0, duration: big ? 560 : 380, ease: 'Quad.easeOut', onComplete: () => img.destroy() });
        this.glow.left = big ? 420 : 240;
        this.glow.colour = colour;
    }

    private update(_t: number, delta: number): void {
        const { shadow, rim } = SCENE_LOOK;
        this.glow.left = Math.max(0, this.glow.left - delta);
        const lit = this.glow.left > 0;
        for (const { s, floor, cast, rim: edge, light } of this.lit) {
            if (!s.active) continue;
            for (const o of [cast, edge]) {
                if (o.texture !== s.texture || o.frame !== s.frame) o.setTexture(s.texture.key, s.frame.name);
                o.setFlipX(s.flipX).setVisible(s.visible && !light);
            }
            floor.setPosition(s.x, s.y - 6);
            cast.setOrigin(s.originX, 1 - s.originY)
                .setScale(s.scaleX, s.scaleY * shadow.length)
                .setRotation(this.turn + s.rotation)
                .setAlpha(shadow.alpha * s.alpha);
            const toward = Phaser.Math.Clamp((this.from.x - s.x) / 200, -1, 1);
            edge.setOrigin(s.originX, s.originY)
                .setPosition(s.x + Math.round(toward * rim.width), s.y - rim.width)
                .setScale(s.scaleX, s.scaleY)
                .setRotation(s.rotation)
                .setTintFill(lit ? this.glow.colour : this.tint)
                .setAlpha((lit ? 1 : rim.alpha) * s.alpha);
        }
    }
}
