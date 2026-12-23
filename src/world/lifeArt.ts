import Phaser from 'phaser';
import { reducedMotion } from './feel';

/**
 * Assets' overworld-life art (docs/design/asset-list.md, "Overworld life"): creature clips (fx/creatures*.json),
 * ambient loops and small FX (fx/ambient.json), and the emote sheet (ui/emotes.png).
 * Every clip is loaded as a spritesheet keyed by its file name without ".png" (crt-gull-fly, amb-torch, fx-dust).
 * LIFE_ART.enabled = false falls back to the tiny code-drawn sprites in life.ts and the single "!" bubble.
 */
export const LIFE_ART = { enabled: true };

export const LIFE_SHEET_JSONS = [
    { key: 'life-creatures', url: 'assets/fx/creatures.json' },
    { key: 'life-creatures-2', url: 'assets/fx/creatures-2.json' },
    { key: 'life-ambient', url: 'assets/fx/ambient.json' }
];

export const EMOTES = { key: 'emotes', url: 'assets/ui/emotes.png', size: 16 };
/** Rows of the emote sheet, 3 frames each. (No hearts in the world: the game keeps its secret.) */
const EMOTE_ROWS = { alert: 0, question: 1, ellipsis: 2, note: 3, anger: 5, sweat: 6 } as const;
export type Emote = keyof typeof EMOTE_ROWS;

interface ClipDef {
    file: string;
    frame_w: number;
    frame_h: number;
    frames: number;
    fps: number;
    loop: boolean;
    origin_px?: [number, number];
    anchor_px?: [number, number];
}

const isClip = (v: unknown): v is ClipDef => !!v && typeof v === 'object' && typeof (v as ClipDef).file === 'string' && !!(v as ClipDef).frame_w;

/** Every clip in a creatures or ambient table (creatures nest their clips one level down). */
function clipsIn(data: unknown): ClipDef[] {
    const out: ClipDef[] = [];
    for (const [k, v] of Object.entries((data ?? {}) as Record<string, unknown>)) {
        if (k.startsWith('_')) continue;
        if (isClip(v)) out.push(v);
        else if (v && typeof v === 'object') for (const c of Object.values(v as Record<string, unknown>)) if (isClip(c)) out.push(c);
    }
    return out;
}

const sheetKey = (file: string) => file.replace(/\.png$/, '');

export function queueLifeArt(load: Phaser.Loader.LoaderPlugin): void {
    load.spritesheet(EMOTES.key, EMOTES.url, { frameWidth: EMOTES.size, frameHeight: EMOTES.size });
    for (const j of LIFE_SHEET_JSONS) {
        load.once(`filecomplete-json-${j.key}`, (_k: string, _t: string, data: unknown) => {
            for (const c of clipsIn(data)) load.spritesheet(sheetKey(c.file), `assets/fx/${c.file}`, { frameWidth: c.frame_w, frameHeight: c.frame_h });
        });
        load.json(j.key, j.url);
    }
}

const defs = new Map<string, ClipDef>();
function clipDef(scene: Phaser.Scene, name: string): ClipDef | undefined {
    if (!defs.size) for (const j of LIFE_SHEET_JSONS) for (const c of clipsIn(scene.cache.json.get(j.key))) defs.set(sheetKey(c.file), c);
    return defs.get(name);
}

/** Is this clip (e.g. 'crt-songbird-peck') loaded and switched on? */
export function hasClip(scene: Phaser.Scene, name: string): boolean {
    return LIFE_ART.enabled && scene.textures.exists(name) && !!clipDef(scene, name);
}

/** The animation for a clip; `loop` overrides the table (a fly-away clip loops while it crosses the sky). */
export function clipAnim(scene: Phaser.Scene, name: string, loop?: boolean): string {
    const def = clipDef(scene, name)!;
    const repeat = loop ?? def.loop ? -1 : 0;
    const key = `${name}:${repeat}`;
    if (!scene.anims.exists(key)) scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(name, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat });
    return key;
}

/** A sprite playing a clip, standing on its feet point (origin_px or anchor_px). Plays once unless it loops. */
export function addClip(scene: Phaser.Scene, name: string, x: number, y: number, opts: { loop?: boolean; randomStart?: boolean; destroyOnEnd?: boolean } = {}): Phaser.GameObjects.Sprite {
    const def = clipDef(scene, name)!;
    const [ox, oy] = def.origin_px ?? def.anchor_px ?? [def.frame_w / 2, def.frame_h - 1];
    const s = scene.add.sprite(Math.round(x), Math.round(y), name, 0).setOrigin(ox / def.frame_w, oy / def.frame_h);
    const key = clipAnim(scene, name, opts.loop);
    s.play({ key, startFrame: opts.randomStart ? Phaser.Math.Between(0, def.frames - 1) : 0 });
    if (opts.destroyOnEnd) s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.destroy());
    return s;
}

/**
 * An emote bubble above and right of a head (feet at x, y), the way Assets drew them: the row plays 0, 1, 2 and holds,
 * then it fades. Resolves when it is gone. Returns null when the sheet isn't there.
 */
export function showEmote(scene: Phaser.Scene, x: number, y: number, emote: Emote, holdMs = 900, groundY = y): Promise<void> | null {
    if (!LIFE_ART.enabled || !scene.textures.exists(EMOTES.key)) return null;
    const row = EMOTE_ROWS[emote];
    const key = `emote:${emote}`;
    if (!scene.anims.exists(key)) scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(EMOTES.key, { start: row * 3, end: row * 3 + 2 }), frameRate: 6, repeat: 0 });
    const s = scene.add.sprite(Math.round(x + 8), Math.round(y - 40), EMOTES.key, row * 3).setOrigin(0.5, 1).setDepth(200000).setData('groundY', groundY);
    const still = reducedMotion();
    if (still) s.setFrame(row * 3 + 2);
    else {
        s.setScale(0.2).play(key);
        scene.tweens.add({ targets: s, scale: 1, duration: 200, ease: 'Back.easeOut' });
    }
    return new Promise((resolve) => {
        scene.time.delayedCall(still ? holdMs : holdMs + 330, () => {
            if (!s.active) return resolve();
            scene.tweens.add({ targets: s, alpha: 0, y: s.y - 4, duration: 180, onComplete: () => (s.destroy(), resolve()) });
        });
    });
}
