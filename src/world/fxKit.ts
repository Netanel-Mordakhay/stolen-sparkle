import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { playSfx } from '../audio/sfx';
import { reducedMotion } from './feel';
import { addClip, EMOTES, hasClip, showEmote } from './lifeArt';

/**
 * Round 3: "show what the text says". Small reactions built in code (tweens, pixel dots, the emote sheet), started by
 * Story with `- fx: <who> <effect>` and free to call from any scene (the battle too).
 * FX.enabled = false: the steps do nothing and the text carries on as before.
 * The effect names and the two signatures below are frozen (plan-round3.md "New content steps").
 */
export const FX = { enabled: true };

export const FX_EFFECTS = ['hop', 'shake', 'hide', 'ball', 'bonk', 'sigh', 'sweat', 'heart', 'anger', 'alert', 'question', 'zzz', 'frost', 'splash', 'crumbs', 'notes', 'glow', 'stage'] as const;
export type FxEffect = (typeof FX_EFFECTS)[number];
export const isFxEffect = (v: string): v is FxEffect => (FX_EFFECTS as readonly string[]).includes(v);

export interface ActorFxOptions {
    /** Notes: start here from the feet (an instrument) and bigger, not over the head. */
    from?: { x: number; y: number };
    /** How big the sprite's pixels are against the map's (1 on the map; about 4 for a battle sprite in screen pixels). */
    size?: number;
    /** Who `hide` ducks behind, and who `bonk` bumps into. */
    other?: Phaser.GameObjects.Sprite | null;
    /** Plays one of the character's own one-off animations if it has it (Actor.playOnce). */
    playOnce?: (anim: string) => Promise<boolean>;
}

/** Sprites in the middle of an effect that moves or squashes them: a second one waits its turn out (it is skipped). */
const moving = new WeakSet<Phaser.GameObjects.Sprite>();

/** A character's reaction. Resolves when it is over; nobody has to wait for it. */
export async function actorFx(scene: Phaser.Scene, s: Phaser.GameObjects.Sprite, effect: FxEffect, opts: ActorFxOptions = {}): Promise<void> {
    if (!FX.enabled || !s.active) return;
    const k = opts.size ?? 1;
    const still = reducedMotion();
    const top = () => s.y - 40 * k;
    switch (effect) {
        case 'alert':
            playSfx(scene, 'alert', 0.8);
            return void (await emote(scene, s, 'alert', k, 700));
        case 'question':
            return void (await emote(scene, s, 'question', k, 900));
        case 'sweat':
            return void (await emote(scene, s, 'sweat', k, 900));
        case 'anger':
            if (!still) void wiggle(scene, s, 1.5 * k, 5);
            return void (await emote(scene, s, 'anger', k, 900));
        case 'hop':
            if (still) return;
            return pose(s, { y: 1 }, () => tween(scene, { targets: s, y: s.y - 9 * k, duration: 120, yoyo: true, repeat: 1, ease: 'Quad.easeOut' }));
        case 'shake':
            if (still) return;
            return wiggle(scene, s, 2 * k, 9);
        case 'sigh':
            void emote(scene, s, 'ellipsis', k, 900);
            if (still) return;
            return pose(s, { scaleY: 1 }, () => tween(scene, { targets: s, scaleY: s.scaleY * 0.88, duration: 420, hold: 260, yoyo: true, ease: 'Sine.easeInOut' }));
        case 'hide':
            return hide(scene, s, opts, k, still);
        case 'ball':
            dust(scene, s, k);
            if (still) return;
            return pose(s, { scaleX: 1, scaleY: 1 }, async () => {
                const [sx, sy] = [s.scaleX, s.scaleY];
                await tween(scene, { targets: s, scaleX: sx * 1.28, scaleY: sy * 0.78, duration: 110, ease: 'Back.easeOut' });
                await wait(scene, 1500);
                await tween(scene, { targets: s, scaleX: sx, scaleY: sy, duration: 220, ease: 'Back.easeOut' });
            });
        case 'bonk': {
            if (await opts.playOnce?.('bonk')) return;
            if (still) return;
            const dir = opts.other && opts.other.x < s.x ? -1 : 1;
            return pose(s, { x: 1 }, async () => {
                await tween(scene, { targets: s, x: s.x + dir * 9 * k, duration: 90, yoyo: true, ease: 'Quad.easeIn' });
                playSfx(scene, 'bump', 0.5);
            });
        }
        case 'heart':
            return rise(scene, heartKey(scene), s.x, top(), k, 3, undefined, s.depth, undefined, s.y);
        case 'zzz':
            return rise(scene, zKey(scene), s.x + 8 * k, top() + 8 * k, k, 5, undefined, s.depth, undefined, s.y);
        case 'notes':
            return rise(scene, noteKey(scene), s.x + (opts.from?.x ?? 0) * k, opts.from ? s.y - opts.from.y * k : top(), opts.from ? 1.5 * k : k, opts.from ? 3 : 5, [0xffd35c, 0x8fd4ff, 0xff9ab0], s.depth, opts.from ? 5 * k : undefined, s.y);
        case 'crumbs':
            void opts.playOnce?.('eat');
            return burst(scene, s.x, s.y - 12 * k, k, [0xd9a860, 0xb57a3a, 0xf0d090], 12, { up: 10, spread: 14, floor: s.y, depth: s.depth + 2, over: 900 });
        case 'splash':
            playSfx(scene, 'hit-weak', 0.5);
            if (!still) void wiggle(scene, s, 1.5 * k, 8);
            return burst(scene, s.x, s.y - 34 * k, k, [0x8fd4ff, 0xd8f2ff, 0x5aa8e6], 26, { up: 18, spread: 24, floor: s.y, depth: s.depth + 2, over: 500 });
        case 'frost': {
            s.setTint(0xa8d8ff);
            void burst(scene, s.x, s.y - 30 * k, k, [0xffffff, 0xcfeaff], 10, { up: 4, spread: 18, floor: s.y, depth: s.depth + 2, over: 900 });
            if (still) await wait(scene, 1200);
            else await wiggle(scene, s, 1 * k, 22);
            if (s.active) s.clearTint();
            return;
        }
        case 'glow':
        case 'stage': {
            const g = scene.add
                .image(s.x, effect === 'stage' ? s.y + 4 * k : s.y - 18 * k, effect === 'stage' ? coneKey(scene) : glowKey(scene))
                .setOrigin(0.5, effect === 'stage' ? 1 : 0.5)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setTint(0xffd890)
                .setDepth(s.depth - 1)
                .setData('groundY', s.y)
                .setAlpha(0);
            g.setDisplaySize(70 * k, (effect === 'stage' ? 120 : 70) * k);
            await tween(scene, { targets: g, alpha: 0.6, duration: 260, hold: 1300, yoyo: true });
            g.destroy();
            return;
        }
    }
}

/**
 * The same effects for the whole screen (`- fx: screen frost`), drawn in game pixels on `scene` (an overlay, or the
 * battle). Effects that only make sense on a body do nothing here.
 */
export async function screenFx(scene: Phaser.Scene, effect: FxEffect, depth = -10): Promise<void> {
    if (!FX.enabled) return;
    const still = reducedMotion();
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;
    const cover = (key: string, color: number) => scene.add.image(W / 2, H / 2, key).setDisplaySize(W, H).setTint(color).setDepth(depth).setAlpha(0);
    switch (effect) {
        case 'frost': {
            const f = cover(edgeKey(scene), 0xd4eeff);
            void fall(scene, W, H, [0xffffff, 0xd8f0ff], still ? 0 : 60, depth);
            await tween(scene, { targets: f, alpha: 0.85, duration: 450, hold: 1500, yoyo: true });
            return f.destroy();
        }
        case 'splash':
            playSfx(scene, 'hit-weak', 0.5);
            return burst(scene, W / 2, H * 0.25, 5, [0x8fd4ff, 0xd8f2ff, 0x5aa8e6], 60, { up: 30, spread: 160, floor: H, depth, over: 700 });
        case 'glow': {
            const g = cover(edgeKey(scene), 0xffd890).setBlendMode(Phaser.BlendModes.ADD);
            await tween(scene, { targets: g, alpha: 0.7, duration: 500, hold: 700, yoyo: true });
            return g.destroy();
        }
        case 'stage': {
            const cones = [0xff5f7a, 0x6fb4ff, 0xffd35c].map((color, i) => {
                const c = scene.add.image(W * (0.2 + i * 0.3), -60, coneKey(scene)).setOrigin(0.5, 0).setDisplaySize(620, H * 0.95);
                c.setTint(color).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth).setAlpha(0);
                if (!still) scene.tweens.add({ targets: c, angle: { from: -9 + i * 4, to: 9 - i * 4 }, duration: 700 + i * 130, yoyo: true, repeat: 5, ease: 'Sine.easeInOut' });
                return c;
            });
            await tween(scene, { targets: cones, alpha: 0.4, duration: 350, hold: 2600, yoyo: true });
            return cones.forEach((c) => c.destroy());
        }
        case 'notes':
            return rise(scene, noteKey(scene), W / 2, H * 0.6, 4, 10, [0xffd35c, 0x8fd4ff, 0xff9ab0], depth, W * 0.35);
        case 'shake':
            if (!still) scene.cameras.main.shake(300, 0.006);
            return;
        default:
            return;
    }
}

// ---------------------------------------------------------------- pieces

const wait = (scene: Phaser.Scene, ms: number) => new Promise<void>((r) => void scene.time.delayedCall(ms, r));

/** A tween as a promise. It also ends if the scene or the tween goes away. */
function tween(scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
        scene.tweens.add({ ...config, onComplete: () => resolve(), onStop: () => resolve() });
    });
}

/** Runs a move or squash on a sprite and puts exactly those properties back afterwards. */
async function pose(s: Phaser.GameObjects.Sprite, keep: Partial<Record<'x' | 'y' | 'scaleX' | 'scaleY', 1>>, run: () => Promise<void>): Promise<void> {
    if (moving.has(s)) return;
    moving.add(s);
    const was = { x: s.x, y: s.y, scaleX: s.scaleX, scaleY: s.scaleY };
    try {
        await run();
    } finally {
        if (s.active) for (const p of Object.keys(keep) as (keyof typeof was)[]) s[p] = was[p];
        moving.delete(s);
    }
}

function wiggle(scene: Phaser.Scene, s: Phaser.GameObjects.Sprite, by: number, times: number): Promise<void> {
    return pose(s, { x: 1 }, () => tween(scene, { targets: s, x: s.x + by, duration: 35, yoyo: true, repeat: times }));
}

/** Ducks behind `other` (or just down) with half of it still showing, and comes back. */
function hide(scene: Phaser.Scene, s: Phaser.GameObjects.Sprite, opts: ActorFxOptions, k: number, still: boolean): Promise<void> {
    const o = opts.other && opts.other !== s ? opts.other : null;
    return pose(s, { x: 1, y: 1, scaleY: 1 }, async () => {
        const depth = s.depth;
        const [x, y, sy] = [s.x, s.y, s.scaleY];
        const ms = still ? 1 : 220;
        await tween(scene, { targets: s, x: o ? o.x + (s.x <= o.x ? -15 : 15) * k : x, y: o ? o.y - 3 * k : y, scaleY: sy * 0.86, duration: ms, ease: 'Quad.easeOut' });
        if (o) s.setDepth(o.depth - 1);
        await wait(scene, 1700);
        await tween(scene, { targets: s, x, y, scaleY: sy, duration: ms, ease: 'Quad.easeInOut' });
        if (s.active) s.setDepth(depth);
    });
}

async function emote(scene: Phaser.Scene, s: Phaser.GameObjects.Sprite, name: 'alert' | 'question' | 'ellipsis' | 'anger' | 'sweat', k: number, ms: number): Promise<void> {
    if (k === 1) return void (await showEmote(scene, s.x, s.y, name, ms));
    // Bigger sprites (the battle): the same sheet, scaled, over the sprite's real top.
    if (!scene.textures.exists(EMOTES.key)) return;
    const row = { alert: 0, question: 1, ellipsis: 2, anger: 5, sweat: 6 }[name];
    const e = scene.add.sprite(s.x + 8 * k, s.y - 40 * k, EMOTES.key, row * 3 + 2).setOrigin(0.5, 1).setScale(0.2 * k).setDepth(s.depth + 500);
    await tween(scene, { targets: e, scale: k, duration: 200, ease: 'Back.easeOut' });
    await wait(scene, ms);
    await tween(scene, { targets: e, alpha: 0, duration: 180 });
    e.destroy();
}

function dust(scene: Phaser.Scene, s: Phaser.GameObjects.Sprite, k: number): void {
    if (k === 1 && hasClip(scene, 'fx-dust')) addClip(scene, 'fx-dust', s.x, s.y, { destroyOnEnd: true }).setDepth(s.depth + 1);
    else void burst(scene, s.x, s.y - 6 * k, k, [0xe8dcc8, 0xcfc0a8], 8, { up: 4, spread: 16, floor: s.y, depth: s.depth + 1, over: 100 });
}

/** A few little pictures float up one after another, swaying, and fade. */
async function rise(scene: Phaser.Scene, key: string, x: number, y: number, k: number, n: number, tints: number[] | undefined, depth: number, spread = 12 * k, groundY?: number): Promise<void> {
    const still = reducedMotion();
    const all: Promise<void>[] = [];
    for (let i = 0; i < n; i++) {
        const p = scene.add.image(x + (n > 1 ? (((i * 37) % n) / (n - 1) - 0.5) * spread : 0), y, key).setScale(k).setDepth(depth + 500).setAlpha(0);
        if (groundY !== undefined) p.setData('groundY', groundY);
        if (tints) p.setTint(tints[i % tints.length]);
        all.push(
            tween(scene, { targets: p, alpha: { from: 1, to: 0 }, y: still ? y : y - 26 * k, x: still ? p.x : p.x + (i % 2 ? 5 : -5) * k, delay: i * 190, duration: 1250, ease: 'Sine.easeOut' }).then(() => void p.destroy())
        );
    }
    await Promise.all(all);
}

/** Square pixel drops thrown up and out, falling to the floor. */
async function burst(scene: Phaser.Scene, x: number, y: number, k: number, colors: number[], n: number, o: { up: number; spread: number; floor: number; depth: number; over: number }): Promise<void> {
    if (reducedMotion()) return;
    const all: Promise<void>[] = [];
    for (let i = 0; i < n; i++) {
        const size = (i % 3 ? 2 : 3) * k;
        const d = scene.add.image(x, y, dotKey(scene)).setDisplaySize(size, size).setTint(colors[i % colors.length]).setDepth(o.depth).setData('groundY', o.floor);
        const dx = Phaser.Math.FloatBetween(-o.spread, o.spread) * k;
        const peak = y - Phaser.Math.FloatBetween(0.2, 1) * o.up * k;
        const delay = Math.random() * o.over;
        void tween(scene, { targets: d, x: x + dx, delay, duration: 620 });
        all.push(
            tween(scene, { targets: d, y: peak, delay, duration: 190, ease: 'Quad.easeOut' })
                .then(() => tween(scene, { targets: d, y: o.floor, duration: 430, ease: 'Quad.easeIn' }))
                .then(() => void d.destroy())
        );
    }
    await Promise.all(all);
}

/** Snow across the screen. */
async function fall(scene: Phaser.Scene, w: number, h: number, colors: number[], n: number, depth: number): Promise<void> {
    await Promise.all(
        Array.from({ length: n }, (_, i) => {
            const size = i % 4 ? 8 : 12;
            const x = Math.random() * w;
            const d = scene.add.image(x, -20, dotKey(scene)).setDisplaySize(size, size).setTint(colors[i % colors.length]).setDepth(depth).setAlpha(0.85);
            return tween(scene, { targets: d, x: x - 260, y: h + 20, delay: Math.random() * 1100, duration: 1500 + Math.random() * 900 }).then(() => void d.destroy());
        })
    );
}

// ---------------------------------------------------------------- tiny textures, drawn once

function pixels(scene: Phaser.Scene, key: string, rows: string[], color = '#ffffff', outline = '#141a3a'): string {
    if (scene.textures.exists(key)) return key;
    const c = scene.textures.createCanvas(key, rows[0].length, rows.length)!;
    rows.forEach((r, y) =>
        [...r].forEach((ch, x) => {
            if (ch === '.') return;
            c.context.fillStyle = ch === 'o' ? outline : color;
            c.context.fillRect(x, y, 1, 1);
        })
    );
    c.refresh();
    c.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}
const dotKey = (s: Phaser.Scene) => pixels(s, 'fxk-dot', ['##', '##']);
const zKey = (s: Phaser.Scene) => pixels(s, 'fxk-z', ['ooooooo', 'o#####o', 'ooo##oo', '.o##ooo', 'o#####o', 'ooooooo']);
const noteKey = (s: Phaser.Scene) => pixels(s, 'fxk-note', ['..ooooo', '..o###o', '..o#o#o', '..o#o#o', 'ooo#ooo', 'o##oo..', 'o##o...', 'oooo...']);
function heartKey(s: Phaser.Scene): string {
    return s.textures.exists('ui-note-heart') ? 'ui-note-heart' : pixels(s, 'fxk-heart', ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'], '#d8404a');
}

function painted(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): string {
    if (scene.textures.exists(key)) return key;
    const c = scene.textures.createCanvas(key, w, h)!;
    draw(c.context);
    c.refresh();
    return key;
}
const glowKey = (s: Phaser.Scene) =>
    painted(s, 'fxk-glow', 128, 128, (c) => {
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, 128, 128);
    });
/** A light cone, narrow at the top. */
const coneKey = (s: Phaser.Scene) =>
    painted(s, 'fxk-cone', 128, 256, (c) => {
        const g = c.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(1, 'rgba(255,255,255,0.12)');
        c.fillStyle = g;
        c.filter = 'blur(3px)';
        c.beginPath();
        c.moveTo(58, 2);
        c.lineTo(70, 2);
        c.lineTo(120, 250);
        c.lineTo(8, 250);
        c.fill();
    });
/** Clear in the middle, full at the screen's edges. */
const edgeKey = (s: Phaser.Scene) =>
    painted(s, 'fxk-edge', 256, 144, (c) => {
        const g = c.createRadialGradient(128, 72, 50, 128, 72, 150);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(255,255,255,1)');
        c.fillStyle = g;
        c.fillRect(0, 0, 256, 144);
    });
