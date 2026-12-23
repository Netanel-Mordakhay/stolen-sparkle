import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { playBark } from '../audio/sfx';
import { getSettings } from '../state/settings';

/**
 * Round 2 item 2: the title screen, more alive (Netanel's picks c, d, e, f, g).
 * - c parallax: the art layers shift a little with the mouse or a stick (far art least, falling leaves most).
 * - d idle moment: after ~30 s with no input, a gold mote drifts to Linux's paw and gets batted away.
 * - e ambient sound: soft wind gusts and distant birds under the music, made in WebAudio (no audio files).
 * - f logo moments: the letters catch a sparkle one by one on first load; on confirm the sword slides out a little.
 * - g slow sky: the whole picture warms and cools over about a minute.
 * Each part is switched in Title.ts (TITLE_LIFE). Nothing here runs heavy work per frame.
 */
export interface TitleLifeSwitches {
    parallax: boolean;
    idle: boolean;
    ambient: boolean;
    logo: boolean;
    sky: boolean;
}

/** An art layer and how far (px, at full tilt) it shifts. */
export interface ParallaxLayer {
    target: Phaser.GameObjects.Components.Transform;
    depth: number;
}

/** Where Linux's outstretched front paw is on the 1920×1080 art, and his head (for the emote). */
const LINUX_PAW = { x: 1158, y: 756 };
const LINUX_HEAD = { x: 1122, y: 584 };
/** Seconds without input before the idle moment, then again every this many (plus a little) while still idle. */
const IDLE_AFTER = 30;

/** The sword in `title-logo-hd` (722×140): tip left of the S, the hilt right of the E, plain blade between. */
const SWORD = { tipEnd: 110, hiltStart: 606, slide: 14 };
/** One sparkle per letter on `title-logo-hd` (local px): STOLEN on top, then SPARKLE. Upper-left highlight spots. */
const LETTER_SPARKS = [
    [170, 52], [238, 50], [306, 48], [374, 50], [440, 50], [505, 50], [562, 52],
    [280, 12], [314, 12], [348, 12], [382, 12], [414, 12], [448, 12]
] as const;

/** Sky tint: warm and cool ends, very close to white so it's barely there. */
const SKY = { warm: 0xfff0dc, cool: 0xe6ecff, seconds: 60 };

let sparkledOnce = false;

function reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class TitleLife {
    private lastInput = 0;
    private nextIdleAt = IDLE_AFTER * 1000;
    private idleBusy = false;
    private ambient: TitleAmbience | null = null;
    private still = reducedMotion();

    constructor(
        private scene: Phaser.Scene,
        private on: TitleLifeSwitches
    ) {
        this.lastInput = scene.time.now;
        if (on.ambient) this.ambient = TitleAmbience.start(scene);
        scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.poke, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.poke, this);
            this.ambient?.stop(600);
        });
    }

    /** Any key, button, tap or mouse move: the player is here. */
    poke(): void {
        this.lastInput = this.scene.time.now;
        this.nextIdleAt = IDLE_AFTER * 1000;
    }

    /** The player picked New Game or Continue: draw the sword and let the wind die down with the music. */
    leave(): void {
        this.ambient?.stop(900);
        this.slideSword?.();
    }

    // ------------------------------------------------------------------ c: parallax

    /** Layers shift toward the pointer (or the right stick, else the left stick); when nothing points, a slow drift. */
    addParallax(layers: ParallaxLayer[]): void {
        if (!this.on.parallax || this.still || layers.length === 0) return;
        const base = layers.map((l) => ({ ...l, x: l.target.x, y: l.target.y }));
        const pointer = { x: 0, y: 0, at: -1e9 };
        const tilt = { x: 0, y: 0 };
        const move = (p: Phaser.Input.Pointer) => {
            pointer.x = Phaser.Math.Clamp((p.x / GAME_WIDTH) * 2 - 1, -1, 1);
            pointer.y = Phaser.Math.Clamp((p.y / GAME_HEIGHT) * 2 - 1, -1, 1);
            pointer.at = this.scene.time.now;
        };
        this.scene.input.on(Phaser.Input.Events.POINTER_MOVE, move);
        const step = (time: number, delta: number) => {
            let tx = 0;
            let ty = 0;
            const stick = readStick();
            if (stick) [tx, ty] = stick;
            else if (time - pointer.at < 6000) [tx, ty] = [pointer.x, pointer.y];
            else [tx, ty] = [Math.sin(time / 9000) * 0.35, Math.sin(time / 13000) * 0.25]; // nobody pointing: breathe
            const k = 1 - Math.exp(-delta / 600); // smooth, frame-rate independent
            tilt.x += (tx - tilt.x) * k;
            tilt.y += (ty - tilt.y) * k;
            // Layers move against the pointer, nearer ones more. Whole pixels keep the pixel art crisp.
            for (const l of base) l.target.setPosition(Math.round(l.x - tilt.x * l.depth), Math.round(l.y - tilt.y * l.depth * 0.6));
        };
        this.scene.events.on(Phaser.Scenes.Events.UPDATE, step);
        this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.scene.events.off(Phaser.Scenes.Events.UPDATE, step);
            this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, move);
        });
    }

    // ------------------------------------------------------------------ d: idle moment

    /** Checks idle time twice a second (no per-frame work). */
    addIdleMoment(canRun: () => boolean): void {
        if (!this.on.idle || this.still) return;
        this.scene.time.addEvent({
            delay: 500,
            loop: true,
            callback: () => {
                if (this.idleBusy || !canRun()) return;
                if (this.scene.time.now - this.lastInput < this.nextIdleAt) return;
                this.nextIdleAt += Phaser.Math.Between(30, 45) * 1000; // again a while later if still idle
                this.linuxBatsAMote();
            }
        });
    }

    /** A mote floats down to Linux's paw; he swats it, it flies off with a twinkle, and he's pleased with himself. */
    linuxBatsAMote(): void {
        const s = this.scene;
        if (!s.textures.exists('title-mote')) return;
        this.idleBusy = true;
        const mote = s.add.image(LINUX_PAW.x + 170, LINUX_PAW.y - 220, 'title-mote').setScale(1.4).setTint(0xffd98a).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
        const path = { t: 0 };
        s.tweens.add({ targets: mote, alpha: 1, duration: 600 });
        s.tweens.add({
            targets: path,
            t: 1,
            duration: 2600,
            ease: 'Sine.easeInOut',
            onUpdate: () => {
                // A lazy, wobbly fall toward the paw.
                const t = path.t;
                mote.setPosition(
                    Phaser.Math.Linear(LINUX_PAW.x + 170, LINUX_PAW.x + 6, t) + Math.sin(t * 9) * 14 * (1 - t),
                    Phaser.Math.Linear(LINUX_PAW.y - 220, LINUX_PAW.y - 4, t)
                );
            },
            onComplete: () => {
                // Swat! The mote flies up and away, a twinkle where the paw hit it.
                this.twinkle(LINUX_PAW.x, LINUX_PAW.y - 6, 4);
                playBark(s, 'linux');
                this.emote(LINUX_HEAD.x, LINUX_HEAD.y, 3); // ♪
                s.tweens.add({
                    targets: mote,
                    x: LINUX_PAW.x + 260,
                    y: LINUX_PAW.y - 330,
                    scale: 0.6,
                    duration: 900,
                    ease: 'Cubic.easeOut'
                });
                s.tweens.add({
                    targets: mote,
                    alpha: 0,
                    delay: 500,
                    duration: 500,
                    onComplete: () => {
                        mote.destroy();
                        this.idleBusy = false;
                    }
                });
            }
        });
    }

    /** One row of the emote sheet (16 px frames, 3 per row): pop in, play, hold, fade. */
    private emote(x: number, y: number, row: number): void {
        const s = this.scene;
        if (!s.textures.exists('emotes')) return;
        const key = `title-emote-${row}`;
        if (!s.anims.exists(key)) s.anims.create({ key, frames: s.anims.generateFrameNumbers('emotes', { start: row * 3, end: row * 3 + 2 }), frameRate: 6 });
        const e = s.add.sprite(x, y, 'emotes', row * 3).setScale(4).setOrigin(0.5, 1).setAlpha(0);
        e.play(key);
        s.tweens.add({ targets: e, alpha: 1, y: y - 10, duration: 220, ease: 'Back.easeOut' });
        s.tweens.add({ targets: e, alpha: 0, delay: 1500, duration: 400, onComplete: () => e.destroy() });
    }

    /** Assets' 4-frame twinkle (fx-sparkle, 8×8), played once at a whole-number scale. */
    private twinkle(x: number, y: number, scale = 3, delay = 0): void {
        const s = this.scene;
        if (!s.textures.exists('fx-sparkle')) return;
        if (!s.anims.exists('title-twinkle')) s.anims.create({ key: 'title-twinkle', frames: s.anims.generateFrameNumbers('fx-sparkle', { start: 0, end: 3 }), frameRate: 12 });
        const run = () => {
            const sp = s.add.sprite(Math.round(x), Math.round(y), 'fx-sparkle', 0).setScale(scale).setBlendMode(Phaser.BlendModes.ADD);
            sp.play('title-twinkle');
            sp.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => sp.destroy());
        };
        if (delay > 0) s.time.delayedCall(delay, run);
        else run();
    }

    // ------------------------------------------------------------------ f: logo moments

    private slideSword: (() => void) | null = null;

    /**
     * `logo`: the English HD logo, origin (1, 0). The letters twinkle left to right on the first title of the session,
     * and the logo is split into tip / letters / hilt so the sword can slide right on confirm, as if drawn.
     */
    addLogoMoments(logo: Phaser.GameObjects.Image): void {
        if (!this.on.logo || logo.texture.key !== 'title-logo-hd') return;
        const s = this.scene;
        const left = logo.x - logo.displayWidth;
        const top = logo.y;

        if (!sparkledOnce && !this.still) {
            sparkledOnce = true;
            LETTER_SPARKS.forEach(([x, y], i) => this.twinkle(left + x, top + y, 3, 900 + i * 110));
        }

        if (this.still) return;
        const w = logo.width;
        const h = logo.height;
        const piece = (x0: number, x1: number) =>
            s.add.image(logo.x, logo.y, logo.texture.key).setOrigin(1, 0).setCrop(x0, 0, x1 - x0, h).setDepth(logo.depth);
        // Behind the letters: the tip (slides in under the S). In front: the hilt, and a stretch of plain blade for the gap.
        const tip = piece(0, SWORD.tipEnd);
        s.children.moveBelow(tip as never, logo as never);
        logo.setCrop(SWORD.tipEnd, 0, SWORD.hiltStart - SWORD.tipEnd, h);
        const blade = s.add
            .image(left + SWORD.hiltStart, top, logo.texture.key)
            .setOrigin(0, 0)
            .setCrop(SWORD.hiltStart - 1, 0, 1, h) // columns 604–607 are plain blade
            .setDepth(logo.depth);
        blade.setDisplayOrigin(SWORD.hiltStart - 1, 0).setScale(0, 1); // grows to fill the gap the hilt leaves
        const hilt = piece(SWORD.hiltStart, w);

        this.slideSword = () => {
            this.slideSword = null;
            const d = SWORD.slide;
            s.tweens.add({ targets: [tip, hilt], x: `+=${d}`, duration: 320, ease: 'Back.easeOut' });
            s.tweens.add({ targets: blade, scaleX: d, duration: 320, ease: 'Back.easeOut' });
            this.twinkle(left + SWORD.hiltStart - 20, top + 80, 3, 120);
        };
    }

    // ------------------------------------------------------------------ g: slow sky

    /** Tints the given images between warm and cool, once a minute; one setTint per frame while the tween runs. */
    addSlowSky(targets: Phaser.GameObjects.Components.Tint[]): void {
        if (!this.on.sky || targets.length === 0) return;
        const warm = Phaser.Display.Color.ValueToColor(SKY.warm);
        const cool = Phaser.Display.Color.ValueToColor(SKY.cool);
        const apply = (t: number) => {
            const c = Phaser.Display.Color.Interpolate.ColorWithColor(warm, cool, 1000, Math.round(t * 1000));
            const v = Phaser.Display.Color.GetColor(c.r, c.g, c.b);
            for (const g of targets) g.setTint(v);
        };
        apply(0.5);
        const phase = { t: 0.5 };
        this.scene.tweens.add({
            targets: phase,
            t: { from: 0, to: 1 },
            duration: (SKY.seconds / 2) * 1000,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            onUpdate: () => apply(phase.t)
        });
    }
}

/** The right stick if it's tilted, else the left stick; null when no pad is tilted. */
function readStick(): [number, number] | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        for (const [ax, ay] of [[2, 3], [0, 1]]) {
            const x = pad.axes[ax] ?? 0;
            const y = pad.axes[ay] ?? 0;
            if (Math.hypot(x, y) > 0.25) return [x, y];
        }
    }
    return null;
}

/**
 * e: soft wind and distant birds, synthesized (no files). Wind: looped noise through a band-pass filter whose
 * level and pitch drift to a new gust every few seconds. Birds: a few quick chirps now and then, panned.
 * Follows the Music volume (checked at each gust). Needs WebAudio; silent otherwise.
 */
class TitleAmbience {
    private timers: number[] = [];
    private stopped = false;

    private constructor(
        private ctx: AudioContext,
        private out: GainNode,
        private noise: AudioBufferSourceNode,
        private band: BiquadFilterNode,
        private windGain: GainNode
    ) {}

    static start(scene: Phaser.Scene): TitleAmbience | null {
        const sound = scene.sound as Phaser.Sound.WebAudioSoundManager;
        const ctx = sound.context;
        if (!ctx || !(sound instanceof Phaser.Sound.WebAudioSoundManager)) return null;
        const out = ctx.createGain();
        out.gain.value = 0;
        out.connect(sound.destination); // through Phaser's master, so mute and unlock apply

        const len = ctx.sampleRate * 3;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        let brown = 0;
        for (let i = 0; i < len; i++) {
            brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02; // brownish noise: soft, no hiss
            data[i] = brown * 3.5;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        noise.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 420;
        band.Q.value = 0.8;
        const windGain = ctx.createGain();
        windGain.gain.value = 0.5;
        noise.connect(band).connect(windGain).connect(out);
        noise.start();

        const a = new TitleAmbience(ctx, out, noise, band, windGain);
        a.fadeTo(1, 2.5);
        a.gust();
        a.later(Phaser.Math.Between(4000, 9000), () => a.birds());
        return a;
    }

    private level(): number {
        return 0.16 * (getSettings().music / 100);
    }

    private fadeTo(k: number, seconds: number): void {
        const now = this.ctx.currentTime;
        this.out.gain.cancelScheduledValues(now);
        this.out.gain.setValueAtTime(this.out.gain.value, now);
        this.out.gain.linearRampToValueAtTime(k * this.level(), now + seconds);
    }

    private later(ms: number, fn: () => void): void {
        this.timers.push(window.setTimeout(() => !this.stopped && fn(), ms));
    }

    /** A new gust: level and pitch glide to new values; also picks up a changed Music volume. */
    private gust(): void {
        const now = this.ctx.currentTime;
        const secs = Phaser.Math.FloatBetween(3, 7);
        this.windGain.gain.setTargetAtTime(Phaser.Math.FloatBetween(0.25, 1), now, secs / 3);
        this.band.frequency.setTargetAtTime(Phaser.Math.FloatBetween(300, 650), now, secs / 3);
        this.out.gain.setTargetAtTime(this.level(), now, 0.5);
        this.later(secs * 1000, () => this.gust());
    }

    /** 2–4 quick rising-falling chirps, quiet and a little muffled, from a random side. */
    private birds(): void {
        const ctx = this.ctx;
        const pan = ctx.createStereoPanner();
        pan.pan.value = Phaser.Math.FloatBetween(-0.8, 0.8);
        const soft = ctx.createBiquadFilter();
        soft.type = 'lowpass';
        soft.frequency.value = 3800;
        pan.connect(soft).connect(this.out);
        const base = Phaser.Math.Between(2300, 3200);
        let t = ctx.currentTime + 0.05;
        const n = Phaser.Math.Between(2, 4);
        for (let i = 0; i < n; i++) {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            const len = Phaser.Math.FloatBetween(0.06, 0.11);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(base, t);
            osc.frequency.exponentialRampToValueAtTime(base * 1.45, t + len * 0.4);
            osc.frequency.exponentialRampToValueAtTime(base * 0.9, t + len);
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(0.28, t + 0.01);
            g.gain.exponentialRampToValueAtTime(0.001, t + len);
            osc.connect(g).connect(pan);
            osc.start(t);
            osc.stop(t + len + 0.02);
            t += len + Phaser.Math.FloatBetween(0.05, 0.14);
        }
        this.later((t - ctx.currentTime) * 1000 + 300, () => pan.disconnect());
        this.later(Phaser.Math.Between(6000, 15000), () => this.birds());
    }

    stop(fadeMs: number): void {
        if (this.stopped) return;
        this.stopped = true;
        for (const id of this.timers) clearTimeout(id);
        this.fadeTo(0, fadeMs / 1000);
        window.setTimeout(() => {
            try {
                this.noise.stop();
                this.noise.buffer = null; // Safari keeps the sound's memory until it's emptied
            } catch {
                /* already stopped */
            }
            this.out.disconnect();
        }, fadeMs + 100);
    }
}
