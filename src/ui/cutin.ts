import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { GAME_WIDTH } from '../config';
import { EMOTES } from '../world/lifeArt';
import { reducedMotion } from '../world/feel';
import { FX } from '../world/fxKit';

/**
 * Cut-ins: a short comic panel over the screen that acts out a line with the characters' own sprites, drawn large
 * (docs/notes/plan-overlays.md). A slanted strip slides in, plays, slides out. It never blocks: nobody waits for it
 * unless they want to, and it has no input of its own.
 * grace_snack, cats_snack and linux_eat are also what feeding the cats on the map shows (src/world/feeding.ts).
 * Story starts one with `- cutin: <id>` right before the line it shows; the battle calls playCutin itself.
 *
 * `hold: true`: after its act the panel stays, its last picture moving gently, until stopCutin (the player went on). Every
 * panel that belongs to a line does (Netanel: they don't go before the player continues).
 *
 * Everything moves from one update handler (no tweens or timers), so removing the panel stops all of it at once.
 * CUTINS.enabled = false: nothing plays. Reduced motion: the panel fades in, holds one picture and fades out.
 */
export const CUTINS = { enabled: true };

/** Keep this list on one line: scripts/check-content.mjs reads it. */
export const CUTIN_IDS = ['linux_hide', 'linux_ball', 'linux_eat', 'linux_zoom', 'linux_splash', 'grace_bonk', 'grace_stone', 'grace_judge', 'grace_stretch', 'grace_jump', 'cats_dot', 'nati_shiver', 'nati_pose', 'nati_sword', 'grace_snack', 'cats_snack'] as const;
export type CutinId = (typeof CUTIN_IDS)[number];
export const isCutin = (v: string): v is CutinId => (CUTIN_IDS as readonly string[]).includes(v);

export interface CutinOptions {
    /** Default 1700: over a fight's stage, under its HP cards, menus and banner. */
    depth?: number;
    /** The middle of the strip. Default 560: between a fight's banner and its HP cards. It reaches CUTIN_REACH up and down. */
    y?: number;
    /** Stays after its act, gently moving, until stopCutin. Default: it leaves by itself. */
    hold?: boolean;
}
/** How far the strip reaches above and below its middle (it is tilted: these are its outermost points). */
export const CUTIN_REACH = 236;

/** Pixels of the strip's own art are this big on screen. */
const PX = 4;
/** The strip in its own pixels: wider than the screen, so a shaking camera never shows its ends. */
const STRIP = { w: 520, half: 48, tilt: 0.04, floor: 33 };
/** Its two ends lean like a "\\"; they only show while it slides. */
const SLANT = 0.2;
const IN_MS = 210;
const OUT_MS = 190;
const SKIP_MS = 110;
/** Reduced motion: how long the still picture stays. */
const STILL_MS = 1900;

type Pattern = 'speed' | 'burst' | 'calm';
interface Theme {
    base: number;
    light: number;
    floor: number;
    pattern: Pattern;
}

/** Plays a cut-in. Resolves when it is gone (also when it was skipped, replaced, or the scene ended). */
export function playCutin(scene: Phaser.Scene, id: CutinId, opts: CutinOptions = {}): Promise<void> {
    open.get(scene)?.remove();
    const show = SHOWS[id];
    // A script may start one while its scene is still being created.
    const alive = scene.sys.isActive() || scene.sys.settings.status === Phaser.Scenes.CREATING;
    if (!CUTINS.enabled || !FX.enabled || !show || !alive) return Promise.resolve();
    return new Promise((resolve) => {
        const c = new Cutin(scene, show, opts, () => {
            if (open.get(scene) === c) open.delete(scene);
            resolve();
        });
        open.set(scene, c);
    });
}

/** Sends the open cut-in away quickly (the player went on). `now`: it is gone at once, without sliding out. */
export function stopCutin(scene: Phaser.Scene, now = false): void {
    const c = open.get(scene);
    if (now) c?.remove();
    else c?.leave(SKIP_MS);
}

const open = new Map<Phaser.Scene, Cutin>();

// ---------------------------------------------------------------- the panel

/** Anything on the strip: `x` in screen pixels, standing on the strip's slanted floor, `lift` pixels above it. */
class Prop {
    x = 0;
    lift = 0;
    /** Shakes by this many pixels. */
    shake = 0;
    shadow: Phaser.GameObjects.Image | null = null;
    private frames: number[] = [0];
    private ms = 100;
    private loop = false;
    private t = 0;

    constructor(readonly img: Phaser.GameObjects.Image, private readonly still: boolean) {}

    at(x: number, lift = 0): this {
        this.x = x;
        this.lift = lift;
        return this;
    }

    /** Breathes while the panel waits for the player (people and cats, not things). */
    alive = false;
    private dip = 0;
    /** Sinks by that many of its own pixels (its feet stay where they are, as the strip's floor hides them). */
    nod(px = 1): void {
        this.dip = px;
    }

    /** Runs through these frames of a sheet. With reduced motion: stands on the last one. */
    play(key: string, frames: number[], ms: number, loop = false): this {
        if (this.img.scene && this.img.scene.textures.exists(key)) this.img.setTexture(key, this.still ? frames[frames.length - 1] : frames[0]);
        this.frames = this.still ? frames.slice(-1) : frames;
        this.ms = ms;
        this.loop = loop;
        this.t = 0;
        return this;
    }

    hide(hidden = true): this {
        this.img.setVisible(!hidden);
        this.shadow?.setVisible(!hidden);
        return this;
    }

    update(delta: number, clock: number): void {
        this.t += delta;
        const i = Math.floor(this.t / this.ms);
        const f = this.frames[this.loop ? i % this.frames.length : Math.min(i, this.frames.length - 1)];
        if (this.frames.length > 1 && String(f) !== this.img.frame.name) this.img.setFrame(f);
        const jit = this.shake && !this.still ? (Math.floor(clock / 45) % 2 ? this.shake : -this.shake) : 0;
        this.img.setPosition(Math.round(this.x + jit), Math.round(floorAt(this.x) - this.lift + this.dip * this.img.scaleY * 0.5));
        if (!this.shadow) return;
        const k = Phaser.Math.Clamp(1 - this.lift / 500, 0.4, 1);
        this.shadow.setPosition(Math.round(this.x), Math.round(floorAt(this.x))).setAlpha(0.3 * k);
    }
}

interface Bit {
    img: Phaser.GameObjects.Image;
    x: number;
    y: number;
    vx: number;
    vy: number;
    g: number;
    life: number;
    /** Falls no lower than the floor. */
    floor: boolean;
}

interface Job {
    ms: number;
    t: number;
    step?: (k: number) => void;
    done: () => void;
}

/** The floor's height at a screen x, from the strip's middle. */
const floorAt = (x: number) => (STRIP.floor + 3) * PX - (x - GAME_WIDTH / 2) * STRIP.tilt;

const EASE = Phaser.Math.Easing;

class Cutin {
    readonly still = reducedMotion();
    private readonly root: Phaser.GameObjects.Container;
    private readonly streaks: { img: Phaser.GameObjects.Image; v: number; speed: number }[] = [];
    private readonly props: Prop[] = [];
    private readonly bits: Bit[] = [];
    private jobs: Job[] = [];
    private ticks: ((clock: number, delta: number) => void)[] = [];
    private clock = 0;
    private state: 'in' | 'on' | 'out' | 'gone' = 'in';
    private t = 0;
    private outMs = OUT_MS;
    private outFrom = { x: 0, alpha: 1 };
    private jolt = 0;

    constructor(readonly scene: Phaser.Scene, show: Show, private readonly opts: CutinOptions, private readonly over: () => void) {
        this.root = scene.add
            .container(this.still ? 0 : -GAME_WIDTH - 160, opts.y ?? 560)
            .setDepth(opts.depth ?? 1700)
            .setScrollFactor(0, 0, true);
        this.add(scene.add.image(GAME_WIDTH / 2, 0, stripKey(scene, show.theme)).setScale(PX));
        if (this.still) this.root.setAlpha(0);
        else if (show.theme.pattern === 'speed') this.addStreaks();
        scene.sys.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
        // A scene that stops or sleeps takes its panel with it: nothing frozen on screen when it comes back.
        for (const e of [Phaser.Scenes.Events.SHUTDOWN, Phaser.Scenes.Events.SLEEP, Phaser.Scenes.Events.DESTROY]) scene.sys.events.once(e, this.remove, this);
        if (this.still) {
            show.pose(this);
            if (!opts.hold) void this.wait(STILL_MS).then(() => this.leave(OUT_MS));
        } else void show.act(this).then(() => (opts.hold ? this.rest(show.rest) : this.leave(OUT_MS)));
        this.place(0);
    }

    private add(o: Phaser.GameObjects.Image): void {
        this.root.add(o.setScrollFactor(0));
    }

    /** The act is over and the line isn't: something small goes on. leave() and remove() drop the jobs, which ends this too. */
    private async rest(again?: Show['rest']): Promise<void> {
        for (;;) {
            if (again) await again(this, this.props.filter((p) => p.img.visible));
            else await this.breathe();
        }
    }

    /** Everyone on the strip breathes: one pixel of their own size, one after the other. */
    async breathe(): Promise<void> {
        const who = this.props.filter((p) => p.alive && p.img.visible);
        for (const [i, p] of who.entries()) void this.wait(i * 260).then(() => p.nod()).then(() => this.wait(420)).then(() => p.nod(0));
        await this.wait(1500);
    }

    // ------------------------------------------------ what a show can use

    /** A sprite standing on the floor. `feet`: the row its feet stand on. */
    prop(key: string, frame: number, scale: number, feet: number, shadow = true): Prop {
        const s = this.scene;
        const ok = s.textures.exists(key);
        const img = s.add.image(0, 0, ok ? key : '__DEFAULT', ok ? frame : undefined);
        img.setOrigin(0.5, feet / img.height).setScale(scale);
        const p = new Prop(img, this.still);
        if (shadow) {
            p.shadow = s.add.image(0, 0, ovalKey(s)).setScale(scale);
            this.add(p.shadow);
        }
        this.add(img);
        this.props.push(p);
        return p;
    }

    /** Someone from the overworld (48 px frames). */
    walker(who: string, anim: string, frame: number, scale: number): Prop {
        return this.living(this.prop(`${who}-${anim}`, frame, scale, 42));
    }

    /** Someone from the battle's side view (64 px frames, facing right). */
    fighter(who: string, anim: string, frame: number, scale: number): Prop {
        return this.living(this.prop(`side-${who}-${anim}`, frame, scale, 50));
    }

    private living(p: Prop): Prop {
        p.alive = true;
        return p;
    }

    wait(ms: number): Promise<void> {
        return new Promise((done) => this.jobs.push({ ms, t: 0, done }));
    }

    /** Moves something (or anything with numbers) there; resolves on arrival. */
    to<T extends object>(target: T, want: Partial<Record<keyof T, number>>, ms: number, ease: (k: number) => number = EASE.Sine.InOut): Promise<void> {
        const keys = Object.keys(want) as (keyof T)[];
        const from = keys.map((k) => Number(target[k]));
        const step = (k: number) => keys.forEach((key, i) => ((target[key] as number) = from[i] + (Number(want[key]) - from[i]) * ease(k)));
        return new Promise((done) => this.jobs.push({ ms, t: 0, step, done }));
    }

    /** A jump: up and back down to the floor while x goes to `x`. */
    jump(p: Prop, x: number, height: number, ms: number): Promise<void> {
        const from = p.x;
        const step = (k: number) => p.at(from + (x - from) * k, height * 4 * k * (1 - k));
        return new Promise((done) => this.jobs.push({ ms, t: 0, step, done }));
    }

    /** Runs every frame until the panel is gone. */
    tick(run: (clock: number, delta: number) => void): void {
        this.ticks.push(run);
    }

    /** The whole strip jumps. */
    hit(px = 16): void {
        if (!this.still) this.jolt = px;
    }

    /** Square pixels flying: from (x, lift), up and out, down to the floor. */
    puff(x: number, lift: number, colors: number[], n: number, o: { up?: number; out?: number; wind?: number; g?: number; size?: number; life?: number } = {}): void {
        if (this.still) return;
        const { up = 420, out = 260, wind = 0, g = 1500, size = 12, life = 700 } = o;
        for (let i = 0; i < n; i++) {
            const s = size * (i % 3 ? 1 : 1.5);
            const img = this.scene.add.image(0, 0, dotKey(this.scene)).setDisplaySize(s, s).setTint(colors[i % colors.length]);
            this.add(img);
            this.bits.push({ img, x, y: floorAt(x) - lift, vx: wind + Phaser.Math.FloatBetween(-out, out), vy: -Phaser.Math.FloatBetween(0.25, 1) * up, g, life: life * Phaser.Math.FloatBetween(0.7, 1.2), floor: g > 0 });
        }
    }

    dust(x: number, n = 8): void {
        this.puff(x, 8, [0xfff6e0, 0xe6d8bc, 0xcbb896], n, { up: 170, out: 240, g: 320, size: 16, life: 420 });
    }

    /** One of the emote bubbles over somebody's head. */
    emote(p: Prop, name: 'alert' | 'question' | 'ellipsis' | 'anger' | 'sweat', up: number, side = 60): Phaser.GameObjects.Image | null {
        if (!this.scene.textures.exists(EMOTES.key)) return null;
        const row = { alert: 0, question: 1, ellipsis: 2, anger: 5, sweat: 6 }[name];
        const e = this.scene.add.image(0, 0, EMOTES.key, row * 3 + 2).setOrigin(0.5, 1);
        this.add(e);
        const size = { k: this.still ? 1 : 0.2 };
        if (!this.still) void this.to(size, { k: 1 }, 170, EASE.Back.Out);
        this.tick(() => e.setScale(6 * size.k).setPosition(Math.round(p.x + side), Math.round(floorAt(p.x) - p.lift - up)));
        return e;
    }

    /** Plays one of the battle's effect strips once, its anchor at (x, lift). */
    effect(move: string, x: number, lift: number, scale: number, ms: number): void {
        const key = `bfx-${move}`;
        const def = (this.scene.cache.json.get('battle-fx') as Record<string, { frames: number; anchor_px: [number, number]; frame_w: number; frame_h: number }> | undefined)?.[move];
        if (!def || !this.scene.textures.exists(key)) return;
        const img = this.scene.add
            .image(x, floorAt(x) - lift, key, this.still ? Math.floor(def.frames / 2) : 0)
            .setOrigin(def.anchor_px[0] / def.frame_w, def.anchor_px[1] / def.frame_h)
            .setScale(scale);
        this.add(img);
        if (this.still) return;
        const run = { f: 0 };
        void this.to(run, { f: def.frames }, def.frames * ms, EASE.Linear).then(() => img.destroy());
        this.tick(() => void (img.active && img.setFrame(Math.min(def.frames - 1, Math.floor(run.f)))));
    }

    /** A picture that isn't standing on the floor (a glow, a star). */
    picture(key: string, x: number, lift: number, scale: number): Phaser.GameObjects.Image {
        const img = this.scene.add.image(x, floorAt(x) - lift, key).setScale(scale);
        this.add(img);
        return img;
    }

    /** Draws `p` over (or under) everything so far. */
    front(p: Prop): void {
        this.root.bringToTop(p.img);
    }

    sound(name: string, volume = 0.5): void {
        playSfx(this.scene, name, volume);
    }

    // ------------------------------------------------ life

    leave(ms: number): void {
        if (this.state === 'out' || this.state === 'gone') {
            this.outMs = Math.min(this.outMs, ms);
            return;
        }
        this.outFrom = { x: this.root.x, alpha: this.root.alpha };
        this.state = 'out';
        this.t = 0;
        this.outMs = ms;
        this.jobs = [];
    }

    remove(): void {
        if (this.state === 'gone') return;
        this.state = 'gone';
        this.jobs = [];
        this.ticks = [];
        const ev = this.scene.sys.events;
        ev.off(Phaser.Scenes.Events.UPDATE, this.update, this);
        for (const e of [Phaser.Scenes.Events.SHUTDOWN, Phaser.Scenes.Events.SLEEP, Phaser.Scenes.Events.DESTROY]) ev.off(e, this.remove, this);
        this.root.destroy();
        this.over();
    }

    private update(_time: number, rawDelta: number): void {
        // A long frame must not swallow the whole gag; a fight that runs fast (hold B) runs this fast too.
        const delta = Math.min(rawDelta, 50) * this.scene.tweens.timeScale;
        this.clock += delta;
        this.t += delta;
        if (this.state === 'in') {
            const k = Math.min(1, this.t / IN_MS);
            if (this.still) this.root.setAlpha(k);
            else this.root.setX(Math.round((-GAME_WIDTH - 160) * (1 - EASE.Cubic.Out(k))));
            if (k === 1) this.state = 'on';
        } else if (this.state === 'out') {
            const k = Math.min(1, this.t / this.outMs);
            if (this.still) this.root.setAlpha(this.outFrom.alpha * (1 - k));
            else this.root.setX(Math.round(this.outFrom.x + (GAME_WIDTH + 160 - this.outFrom.x) * EASE.Quadratic.In(k)));
            if (k === 1) return this.remove();
        }
        for (const j of [...this.jobs]) {
            j.t += delta;
            const k = Math.min(1, j.t / Math.max(1, j.ms));
            j.step?.(k);
            if (k < 1) continue;
            this.jobs.splice(this.jobs.indexOf(j), 1);
            j.done();
        }
        for (const run of this.ticks) run(this.clock, delta);
        this.place(delta);
    }

    private place(delta: number): void {
        this.jolt = this.jolt > 1 ? this.jolt * Math.pow(0.988, delta) : 0;
        this.root.setY((this.opts.y ?? 560) + Math.round(this.jolt ? Math.sin(this.clock / 14) * this.jolt : 0));
        for (const p of this.props) p.update(delta, this.clock);
        for (const s of this.streaks) {
            s.img.x -= (s.speed * delta) / 1000;
            if (s.img.x < -300) s.img.x += GAME_WIDTH + 600;
            // Never past the strip's ends, which show while it slides in and out.
            const reach = s.img.displayWidth / 2;
            s.img.setVisible(this.state === 'on' || (s.img.x - reach > 0 && s.img.x + reach < GAME_WIDTH));
            s.img.y = Math.round((s.v * PX - (s.img.x - GAME_WIDTH / 2) * STRIP.tilt) / PX) * PX;
        }
        for (const b of [...this.bits]) {
            b.life -= delta;
            b.vy += (b.g * delta) / 1000;
            b.x += (b.vx * delta) / 1000;
            b.y += (b.vy * delta) / 1000;
            if (b.floor && b.vy > 0 && b.y > floorAt(b.x)) {
                b.y = floorAt(b.x);
                b.vx *= 0.8;
            }
            b.img.setPosition(Math.round(b.x), Math.round(b.y)).setAlpha(Phaser.Math.Clamp(b.life / 160, 0, 1));
            if (b.life > 0) continue;
            b.img.destroy();
            this.bits.splice(this.bits.indexOf(b), 1);
        }
    }

    /** Speed lines: they run backwards, behind everyone, along the strip's slant. */
    private addStreaks(): void {
        for (let i = 0; i < 16; i++) {
            const v = -42 + ((i * 29) % 70);
            const img = this.scene.add
                .image(((i * 587) % (GAME_WIDTH + 600)) - 300, 0, dotKey(this.scene))
                .setDisplaySize(160 + ((i * 67) % 240), PX * (i % 3 ? 1 : 2))
                .setAlpha(i % 2 ? 0.55 : 0.3)
                .setRotation(-Math.atan(STRIP.tilt));
            this.add(img);
            this.streaks.push({ img, v, speed: 1500 + ((i * 373) % 1100) });
        }
    }
}

// ---------------------------------------------------------------- the shows

interface Show {
    theme: Theme;
    act: (c: Cutin) => Promise<void>;
    /** While the panel waits for the player: one round of something small, over and over. Default: they breathe. */
    rest?: (c: Cutin, props: Prop[]) => Promise<void>;
    /** Reduced motion: the one picture that says it. */
    pose: (c: Cutin) => void;
}

const run = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const MID = GAME_WIDTH / 2;
const ORANGE: Theme = { base: 0xf2a541, light: 0xffc45e, floor: 0xb9662f, pattern: 'speed' };
const GOLD: Theme = { base: 0xf0b93a, light: 0xffdf7a, floor: 0xb27a2c, pattern: 'burst' };
const RED: Theme = { base: 0xe8604c, light: 0xff9468, floor: 0x9c3440, pattern: 'burst' };
const TEAL: Theme = { base: 0x55b8a6, light: 0x8bdcc0, floor: 0x2f7c7c, pattern: 'speed' };
const ICE: Theme = { base: 0x8fc4e8, light: 0xd2ecfa, floor: 0x5a8cbc, pattern: 'speed' };
const WARM: Theme = { base: 0xe89a5a, light: 0xffd08a, floor: 0xa05a44, pattern: 'calm' };
const ROSE: Theme = { base: 0xd9a0b4, light: 0xf8d4d6, floor: 0x94607e, pattern: 'calm' };
const DUSK: Theme = { base: 0x6f6aa8, light: 0x9c96cc, floor: 0x423f74, pattern: 'burst' };

const CAT = 9;

const SHOWS: Record<CutinId, Show> = {
    /** He dives behind the cape; only a tail sticks out, and the cape wobbles. */
    linux_hide: {
        theme: ORANGE,
        async act(c) {
            const linux = c.walker('linux', 'zoom-east', 3, CAT);
            const nati = c.walker('nati', 'idle-south', 0, 8).at(MID + 60).play('nati-idle-south', run(4), 150, true);
            linux.at(-180).play('linux-zoom-east', run(6, 3), 55, true);
            await c.wait(140);
            await c.to(linux, { x: nati.x - 330 }, 420, EASE.Linear);
            c.dust(linux.x);
            linux.play('side-linux-attack', [4], 100);
            linux.img.setOrigin(0.5, 50 / 64);
            await c.jump(linux, nati.x - 10, 120, 230);
            c.sound('bump', 0.4);
            c.dust(nati.x, 10);
            tailOnly(linux, nati.x);
            nati.shake = 8;
            await c.wait(220);
            nati.shake = 0;
            c.emote(nati, 'question', 330, 130);
            await c.wait(430);
            nati.shake = 4;
            linux.shake = 4;
            await c.wait(650);
            nati.shake = linux.shake = 0;
            await c.wait(350);
        },
        async rest(c, props) {
            // The tail swishes by itself; now and then the cape trembles.
            await c.wait(1100);
            for (const p of props) p.shake = 4;
            await c.wait(260);
            for (const p of props) p.shake = 0;
        },
        pose(c) {
            const linux = c.walker('linux', 'idle-east', 0, CAT);
            const nati = c.walker('nati', 'idle-south', 0, 8).at(MID + 60);
            tailOnly(linux, nati.x);
            c.emote(nati, 'question', 330, 130);
        }
    },

    /** Puffs up into a furry ball and rolls into the wall. */
    linux_ball: {
        theme: TEAL,
        async act(c) {
            const wall = c.prop(wallKey(c.scene), 0, 8, 40, false).at(1560);
            const linux = c.walker('linux', 'idle-south', 0, CAT).at(420).play('linux-idle-south', run(8), 80, true);
            await c.wait(280);
            const alarm = c.emote(linux, 'alert', 300, 90);
            linux.shake = 8;
            await c.wait(260);
            const ball = c.prop(ballKey(c.scene), 0, CAT, 34).at(linux.x);
            linux.hide();
            alarm?.setVisible(false);
            c.puff(linux.x, 130, [0x2b2b3d, 0x44445c, 0x1a1a28], 18, { up: 360, out: 420 });
            const size = { k: 0.6 };
            c.tick(() => void ball.img.setScale(CAT * size.k));
            await c.to(size, { k: 1 }, 170, EASE.Back.Out);
            await c.wait(120);
            const from = ball.x;
            ball.img.setOrigin(0.5, 0.5);
            ball.lift = 120;
            c.tick(() => void ball.img.setAngle(Math.round((((ball.x - from) / 125) * 180) / Math.PI / 22.5) * 22.5));
            await c.to(ball, { x: wall.x - 175 }, 620, EASE.Quadratic.In);
            c.hit(22);
            c.sound('bump', 0.9);
            c.effect('knock_it_over', ball.x + 110, 130, 5, 60);
            wall.shake = 6;
            void c.wait(160).then(() => (wall.shake = 0));
            await c.to(ball, { x: ball.x - 150 }, 330, EASE.Quadratic.Out);
            await c.to(ball, { x: ball.x + 40 }, 280);
            await c.wait(520);
        },
        async rest(c, props) {
            const ball = props[props.length - 1];
            await c.to(ball, { x: ball.x - 26 }, 700);
            await c.to(ball, { x: ball.x + 26 }, 700);
        },
        pose(c) {
            c.prop(wallKey(c.scene), 0, 8, 40, false).at(1260);
            c.prop(ballKey(c.scene), 0, CAT, 34).at(1060);
            c.effect('knock_it_over', 1180, 130, 5, 60);
        }
    },

    /** Munching, fast, with crumbs. */
    linux_eat: {
        theme: GOLD,
        async act(c) {
            const linux = c.walker('linux', 'eat-east', 0, 11).at(MID - 60);
            const food = c.prop(snackKey(c.scene), 0, 9, 8).at(MID + 130);
            c.front(linux);
            await c.wait(260);
            linux.play('linux-eat-east', run(5), 60);
            await c.wait(300);
            for (let i = 0; i < 4; i++) {
                linux.play('linux-eat-east', [5, 6, 4, 6], 70);
                c.puff(food.x - 20, 30, [0xe8b04c, 0xb57a3a, 0xf8dc98], 7, { up: 480, out: 330, size: 11 });
                c.sound('text-blip', 0.5);
                if (i === 1) food.play(snackKey(c.scene), [1], 100);
                if (i === 3) food.hide();
                await c.wait(290);
            }
            linux.play('linux-eat-east', [3, 2, 0], 80);
            await c.wait(260);
            await c.jump(linux, linux.x, 50, 230);
            await c.wait(260);
        },
        async rest(c, props) {
            const linux = props[0];
            if (linux.img.texture.key !== 'linux-idle-east') linux.play('linux-idle-east', run(8), 110, true);
            await c.wait(900);
        },
        pose(c) {
            const linux = c.walker('linux', 'eat-east', 5, 11).at(MID - 60);
            c.prop(snackKey(c.scene), 1, 9, 8).at(MID + 130);
            c.front(linux);
        }
    },

    /** Past one way, back the other, and once more right in front of the camera. */
    linux_zoom: {
        theme: ORANGE,
        async act(c) {
            const linux = c.walker('linux', 'zoom-east', 3, 7).at(-240);
            linux.play('linux-zoom-east', run(6, 3), 45, true);
            const puffing = { at: 0 };
            c.tick((clock) => {
                if (clock < puffing.at || linux.x < 0 || linux.x > GAME_WIDTH) return;
                puffing.at = clock + 55;
                c.dust(linux.x, 2);
            });
            await c.wait(120);
            await c.to(linux, { x: GAME_WIDTH + 240 }, 560, EASE.Linear);
            linux.img.setFlipX(true).setScale(9);
            await c.to(linux, { x: -280 }, 520, EASE.Linear);
            linux.img.setFlipX(false).setScale(12);
            await c.to(linux, { x: MID - 120 }, 330, EASE.Linear);
            // Skids, looks, and is off again.
            linux.play('linux-sit-east', [3], 100);
            c.dust(linux.x + 120, 14);
            await c.to(linux, { x: MID + 60 }, 240, EASE.Quadratic.Out);
            linux.play('linux-idle-south', run(8), 70, true);
            await c.wait(480);
            linux.play('linux-zoom-east', run(6, 3), 45, true);
            await c.to(linux, { x: GAME_WIDTH + 340 }, 420, EASE.Quadratic.In);
        },
        async rest(c, props) {
            // Off he went. There he is again.
            const linux = props[0];
            await c.wait(700);
            linux.img.setFlipX(true).setScale(9);
            await c.to(linux.at(GAME_WIDTH + 280), { x: -280 }, 620, EASE.Linear);
            await c.wait(700);
            linux.img.setFlipX(false).setScale(9);
            await c.to(linux.at(-280), { x: GAME_WIDTH + 280 }, 620, EASE.Linear);
        },
        pose(c) {
            c.walker('linux', 'zoom-east', 6, 11).at(MID);
        }
    },

    /** A bucketful from above. */
    linux_splash: {
        theme: ICE,
        async act(c) {
            const linux = c.walker('linux', 'idle-south', 0, 10).at(MID).play('linux-idle-south', run(8), 90, true);
            await c.wait(330);
            c.effect('soak', MID, 210, 8, 75);
            await c.wait(140);
            c.sound('hit-weak', 0.6);
            c.hit(12);
            c.puff(MID, 280, [0x8fd4ff, 0xe8f8ff, 0x3f8fe0], 34, { up: 520, out: 620, size: 15, life: 900 });
            linux.play('linux-flinch-south', run(9), 70);
            linux.img.setTint(0x9cc4ff);
            await c.wait(620);
            linux.play('linux-sit-south', [7], 100);
            // Drips, then one good shake.
            const drip = { at: 0 };
            c.tick((clock) => {
                if (clock < drip.at) return;
                drip.at = clock + 120;
                c.puff(MID + Phaser.Math.Between(-70, 70), 130, [0x3f8fe0], 1, { up: 10, out: 20, size: 10, life: 500 });
            });
            await c.wait(420);
            linux.shake = 12;
            c.puff(MID, 150, [0x8fd4ff, 0xe8f8ff, 0x3f8fe0], 26, { up: 560, out: 760, size: 13 });
            await c.wait(380);
            linux.shake = 0;
            linux.img.clearTint();
            await c.wait(380);
        },
        pose(c) {
            c.walker('linux', 'sit-south', 7, 10).at(MID).img.setTint(0x9cc4ff);
            c.effect('soak', MID, 210, 8, 75);
        }
    },

    /** One tap on the head. He forgets what he was doing. */
    grace_bonk: {
        theme: RED,
        async act(c) {
            const linux = c.walker('linux', 'meow-east', 0, CAT).at(MID + 130);
            linux.img.setFlipX(true);
            const grace = c.walker('grace', 'bonk-east', 0, CAT).at(MID - 330);
            linux.play('linux-meow-east', [0, 1, 2, 3, 4, 5, 6, 5, 6], 80);
            grace.play('grace-walk-east', run(6), 90, true);
            await c.to(grace, { x: MID - 120 }, 480, EASE.Linear);
            grace.play('grace-bonk-east', run(5), 65);
            await c.wait(300);
            c.sound('bump', 0.9);
            c.hit(20);
            c.effect('knock_it_over', linux.x - 50, 215, 5, 55);
            linux.play('linux-sit-south', [7], 100);
            linux.img.setFlipX(false);
            const squash = { k: 0.6 };
            c.tick(() => void linux.img.setScale(CAT * (2 - squash.k), CAT * squash.k));
            grace.play('grace-bonk-east', run(4, 5), 90);
            await c.to(squash, { k: 1 }, 260, EASE.Back.Out);
            c.emote(linux, 'question', 280, 70);
            await c.wait(1000);
        },
        pose(c) {
            c.walker('grace', 'bonk-east', 4, CAT).at(MID - 120);
            const linux = c.walker('linux', 'sit-south', 7, CAT).at(MID + 130);
            c.effect('knock_it_over', MID + 70, 250, 5, 55);
            c.emote(linux, 'question', 280, 70);
        }
    },

    /** The one warm stone. Linux pushes; she stays. */
    grace_stone: {
        theme: WARM,
        async act(c) {
            const { grace } = stoneSet(c);
            grace.play('grace-sit-south', run(8), 85);
            const linux = c.walker('linux', 'zoom-east', 3, CAT).at(GAME_WIDTH + 200);
            linux.img.setFlipX(true);
            linux.play('linux-zoom-east', run(6, 3), 60, true);
            await c.wait(420);
            await c.to(linux, { x: MID + 290 }, 520, EASE.Linear);
            c.sound('bump', 0.4);
            c.dust(linux.x, 8);
            const push = { at: 0 };
            const pushing = { on: true };
            c.tick((clock) => {
                if (!pushing.on || clock < push.at) return;
                push.at = clock + 110;
                c.dust(linux.x + 120, 2);
            });
            await c.wait(380);
            await blink(c, grace, 'grace-sit-south', 7);
            await c.wait(260);
            pushing.on = false;
            linux.play('linux-sit-east', run(8), 60);
            await c.wait(720);
        },
        async rest(c, props) {
            await c.wait(1500);
            await blink(c, props[1], 'grace-sit-south', 7);
            await c.wait(900);
        },
        pose(c) {
            stoneSet(c).grace.play('grace-sit-south', [7], 100);
            c.walker('linux', 'sit-east', 7, CAT).at(MID + 290).img.setFlipX(true);
        }
    },

    /** Very close. One very slow blink. */
    grace_judge: {
        theme: DUSK,
        async act(c) {
            const grace = c.walker('grace', 'sit-south', 7, 9).at(MID);
            await c.wait(420);
            grace.img.setScale(13);
            c.hit(8);
            await c.wait(380);
            await blink(c, grace, 'grace-sit-south', 7, 620);
            c.emote(grace, 'ellipsis', 250, 190);
            await c.wait(850);
        },
        async rest(c, props) {
            await c.wait(1500);
            await blink(c, props[0], 'grace-sit-south', 7, 620);
        },
        pose(c) {
            const grace = c.walker('grace', 'sit-south', 7, 13).at(MID);
            grace.play(lidKey(c.scene, 'grace-sit-south', 7, 1), [0], 100);
            c.emote(grace, 'ellipsis', 250, 190);
        }
    },

    /** A long, long stretch. */
    grace_stretch: {
        theme: ROSE,
        async act(c) {
            const grace = c.walker('grace', 'stretch-east', 0, 11).at(MID);
            await c.wait(300);
            grace.play('grace-stretch-east', [0, 1, 2, 3, 4, 5, 6, 5, 6, 5, 6, 7, 8, 9, 10], 130);
            await c.wait(1980);
            c.puff(MID + 160, 220, [0xffffff, 0xfff0c0], 6, { up: 120, out: 120, g: 0, size: 10, life: 500 });
            await c.wait(420);
        },
        async rest(c, props) {
            if (props[0].img.texture.key !== 'grace-idle-east') props[0].play('grace-idle-east', run(8), 180, true);
            await c.wait(900);
        },
        pose(c) {
            c.walker('grace', 'stretch-east', 5, 11).at(MID);
        }
    },

    /** A cucumber. She is now four feet in the air. */
    grace_jump: {
        theme: RED,
        async act(c) {
            const grace = c.walker('grace', 'idle-south', 0, CAT).at(MID - 130).play('grace-idle-south', run(8), 170, true);
            const cuke = c.prop(cucumberKey(c.scene), 0, 8, 8).at(GAME_WIDTH + 120);
            await c.wait(220);
            await c.to(cuke, { x: MID + 130 }, 420, EASE.Quadratic.Out);
            grace.play('grace-idle-east', [0], 100);
            await c.wait(330);
            c.sound('alert', 0.7);
            c.hit(14);
            c.dust(grace.x, 12);
            grace.play('side-grace-hurt', [2, 3, 4], 50);
            grace.img.setOrigin(0.5, 50 / 64);
            await c.to(grace, { lift: 250 }, 190, EASE.Cubic.Out);
            const alarm = c.emote(grace, 'alert', 190, 150);
            grace.shake = 8;
            await c.wait(760);
            grace.shake = 0;
            alarm?.setVisible(false);
            await c.to(grace, { lift: 0, x: MID - 380 }, 260, EASE.Quadratic.In);
            c.dust(grace.x, 10);
            grace.play('side-grace-guard', run(4, 3), 60);
            await c.wait(480);
        },
        pose(c) {
            const grace = c.fighter('grace', 'hurt', 4, CAT).at(MID - 130, 210);
            c.prop(cucumberKey(c.scene), 0, 8, 8).at(MID + 130);
            c.emote(grace, 'alert', 190, 150);
        }
    },

    /** Two cats, one dot. Two heads turn. */
    cats_dot: {
        theme: DUSK,
        async act(c) {
            const grace = c.walker('grace', 'idle-south', 0, CAT);
            const linux = c.walker('linux', 'idle-south', 0, CAT);
            grace.at(MID - 280);
            linux.at(MID + 280);
            const dot = addDot(c);
            const look = (p: Prop, who: string) => {
                const dx = dot.x - p.x;
                const side = Math.abs(dx) > 110;
                const key = `${who}-idle-${side ? 'east' : 'south'}`;
                if (p.img.texture.key !== key) p.play(key, run(8), 120, true);
                p.img.setFlipX(side && dx < 0);
            };
            const watching = { on: true };
            c.tick(() => {
                if (!watching.on) return;
                look(grace, 'grace');
                look(linux, 'linux');
            });
            dot.x = GAME_WIDTH + 60;
            await c.wait(200);
            await c.to(dot, { x: 300 }, 620);
            await c.wait(140);
            await c.to(dot, { x: 1640 }, 560);
            await c.wait(140);
            await c.to(dot, { x: MID }, 380);
            grace.shake = linux.shake = 4;
            await c.wait(420);
            grace.shake = linux.shake = 0;
            watching.on = false;
            grace.play('side-grace-attack', [3, 4, 5], 80);
            linux.play('side-linux-attack', [3, 4, 5], 80);
            for (const p of [grace, linux]) p.img.setOrigin(0.5, 50 / 64);
            linux.img.setFlipX(true);
            void c.to(dot, { x: GAME_WIDTH + 500 }, 260, EASE.Quadratic.In);
            await Promise.all([c.jump(grace, MID - 120, 130, 260), c.jump(linux, MID + 120, 130, 260)]);
            c.sound('bump', 0.7);
            c.hit(16);
            c.effect('knock_it_over', MID, 130, 5, 55);
            grace.play('grace-idle-east', [0], 100).img.setOrigin(0.5, 42 / 48);
            linux.play('linux-idle-east', [0], 100).img.setOrigin(0.5, 42 / 48);
            await c.wait(620);
        },
        async rest(c, props) {
            // It's gone. They look for it.
            const [grace, linux] = props;
            grace.play('grace-idle-east', run(8), 180, true);
            linux.play('linux-idle-east', run(8), 110, true);
            await c.wait(1300);
            for (const p of [grace, linux]) p.img.setFlipX(!p.img.flipX);
        },
        pose(c) {
            c.walker('grace', 'idle-east', 0, CAT).at(MID - 280);
            c.walker('linux', 'idle-east', 0, CAT).at(MID + 280).img.setFlipX(true);
            addDot(c).x = MID;
        }
    },

    /** Cold, in metal. */
    nati_shiver: {
        theme: ICE,
        async act(c) {
            const nati = c.walker('nati', 'idle-south', 0, 8).at(MID);
            const snow = { at: 0 };
            c.tick((clock) => {
                if (clock < Math.max(250, snow.at)) return;
                snow.at = clock + 34;
                c.puff(Phaser.Math.Between(300, GAME_WIDTH), Phaser.Math.Between(40, 320), [0xffffff, 0xeaf6ff], 1, { up: 0, out: 160, wind: -1000, g: 60, size: 11, life: 800 });
            });
            await c.wait(350);
            nati.img.setTint(0xd6eaff);
            nati.shake = 5;
            await c.wait(900);
            c.emote(nati, 'sweat', 320, 110)?.setTint(0xcfeaff);
            nati.shake = 9;
            await c.wait(900);
            nati.shake = 4;
            await c.wait(250);
        },
        async rest(c, props) {
            await c.wait(1000);
            for (const p of props) p.shake = 8;
            await c.wait(350);
            for (const p of props) p.shake = 4;
        },
        pose(c) {
            const nati = c.walker('nati', 'idle-south', 0, 8).at(MID);
            nati.img.setTint(0xd6eaff);
            c.emote(nati, 'sweat', 320, 110)?.setTint(0xcfeaff);
        }
    },

    /** Sword up, cape out, and his reflection does it better. */
    nati_pose: {
        theme: GOLD,
        async act(c) {
            const nati = c.fighter('nati', 'victory', 0, 8).at(MID - 190);
            const glass = mirrorSet(c);
            await c.wait(320);
            nati.play('side-nati-victory', [0, 1, 2, 3], 90);
            glass.play('side-nati-victory', [0, 0, 1, 2, 3], 90);
            await c.wait(470);
            twinkle(c, nati.x + 70, 300);
            await c.wait(420);
            twinkle(c, glass.x - 50, 290);
            twinkle(c, glass.x + 50, 190);
            c.sound('menu-confirm', 0.5);
            c.hit(6);
            await c.wait(260);
            twinkle(c, glass.x - 10, 240);
            await c.wait(850);
        },
        async rest(c) {
            await c.wait(900);
            twinkle(c, MID + 140, 290);
            await c.wait(500);
            twinkle(c, MID - 120, 300);
        },
        pose(c) {
            c.fighter('nati', 'victory', 3, 8).at(MID - 190);
            mirrorSet(c).play('side-nati-victory', [3], 100);
            twinkle(c, MID + 180, 280);
        }
    },

    /** Wipes the sword on the cape. It gleams; the cape doesn't. */
    nati_sword: {
        theme: RED,
        async act(c) {
            const nati = c.fighter('nati', 'attack', 5, 8).at(MID);
            await c.wait(280);
            for (let i = 0; i < 3; i++) {
                nati.play('side-nati-attack', [6, 7, 8, 7], 75);
                c.puff(nati.x - 40, 170, [0x8a7a5a, 0x6a5a48], 3, { up: 120, out: 160, size: 10, life: 420 });
                c.sound('step-grass-1', 0.5);
                await c.wait(310);
            }
            nati.play('side-nati-attack', [7], 100);
            twinkle(c, nati.x - 70, 190);
            c.sound('menu-confirm', 0.4);
            await c.wait(220);
            twinkle(c, nati.x - 20, 150);
            await c.wait(800);
        },
        async rest(c, props) {
            await c.wait(900);
            twinkle(c, props[0].x - 70, 190);
            await c.wait(500);
        },
        pose(c) {
            const nati = c.fighter('nati', 'attack', 7, 8).at(MID);
            twinkle(c, nati.x - 70, 190);
        }
    },

    /** Feeding the cats on the map: Grace dines. Small bites, and a look to say it will do. */
    grace_snack: {
        theme: ROSE,
        async act(c) {
            const fish = c.prop(fishKey(c.scene), 0, 8, 9).at(MID + 150);
            const grace = c.fighter('grace', 'snack', 0, 10).at(MID - 70);
            await c.wait(420);
            for (let i = 0; i < 3; i++) {
                grace.play('side-grace-snack', [1, 2, 3, 4, 3, 4, 3], 95);
                await c.wait(480);
                c.puff(fish.x - 50, 30, [0xbfe0ea, 0x7fb4c8], 3, { up: 240, out: 160, size: 9 });
                c.sound('text-blip', 0.35);
                fish.play(fishKey(c.scene), [i + 1], 100);
                await c.wait(200);
            }
            grace.play('side-grace-snack', [5, 6, 0], 110);
            await c.wait(420);
            c.picture(heartKey(c.scene), grace.x + 190, 270, 7);
            await c.wait(560);
        },
        pose(c) {
            c.prop(fishKey(c.scene), 1, 8, 9).at(MID + 150);
            c.fighter('grace', 'snack', 4, 10).at(MID - 70);
        }
    },

    /** Both of them. Linux is done in a second, and then looks at hers. */
    cats_snack: {
        theme: GOLD,
        async act(c) {
            const hers = c.prop(fishKey(c.scene), 0, 7, 9).at(MID - 220);
            const his = c.prop(snackKey(c.scene), 0, 8, 8).at(MID + 170);
            const grace = c.fighter('grace', 'snack', 0, CAT).at(MID - 420);
            const linux = c.fighter('linux', 'snack', 0, CAT).at(MID + 360);
            linux.img.setFlipX(true);
            await c.wait(300);
            grace.play('side-grace-snack', [1, 2, 3, 4, 3, 4, 3, 4], 120);
            linux.play('side-linux-snack', [2, 3, 4, 3, 4], 60, true);
            for (let i = 0; i < 3; i++) {
                c.puff(his.x + 20, 30, [0xe8b04c, 0xb57a3a, 0xf8dc98], 7, { up: 460, out: 320, size: 11 });
                c.sound('text-blip', 0.5);
                if (i === 1) his.play(snackKey(c.scene), [1], 100);
                await c.wait(260);
            }
            his.hide();
            hers.play(fishKey(c.scene), [1], 100);
            linux.play('side-linux-snack', [5, 6, 0], 70);
            await c.wait(420);
            // He comes over. She looks up. He sits down again.
            linux.play('linux-walk-east', run(6), 70, true).img.setOrigin(0.5, 42 / 48);
            await c.to(linux, { x: MID + 60 }, 380, EASE.Linear);
            linux.play('linux-idle-east', [0], 100);
            grace.play('side-grace-snack', [5, 6, 0], 60);
            c.hit(5);
            await c.wait(330);
            linux.play('linux-sit-east', run(8), 45);
            await c.wait(850);
        },
        pose(c) {
            c.prop(fishKey(c.scene), 1, 7, 9).at(MID - 220);
            c.prop(snackKey(c.scene), 1, 8, 8).at(MID + 170);
            c.fighter('grace', 'snack', 4, CAT).at(MID - 420);
            c.fighter('linux', 'snack', 4, CAT).at(MID + 360).img.setFlipX(true);
        }
    }
};

// ---------------------------------------------------------------- pieces of the shows

/** Only his tail: the rest of him is behind Sir Nati. */
function tailOnly(linux: Prop, x: number): void {
    linux.play('linux-idle-east', run(8), 110, true).at(x - 14, -8);
    linux.img.setOrigin(0.5, 42 / 48).setCrop(0, 0, 18, 32);
    linux.shadow?.setVisible(false);
}

function stoneSet(c: Cutin): { grace: Prop } {
    const glow = c.picture(glowKey(c.scene), MID, 110, 1).setTint(0xffe28a).setBlendMode(Phaser.BlendModes.ADD);
    c.tick((clock) => glow.setDisplaySize(720, 300).setAlpha(c.still ? 0.7 : 0.6 + Math.sin(clock / 260) * 0.15));
    c.prop(stoneKey(c.scene), 0, 10, 11).at(MID);
    return { grace: c.prop('grace-sit-south', 0, CAT, 42, false).at(MID, 70) };
}

function mirrorSet(c: Cutin): Prop {
    c.prop('mapobj-mirror', 0, 8, 44).at(MID + 190);
    const glass = c.prop('side-nati-victory', 0, 5, 50, false).at(MID + 190, 70);
    glass.img.setFlipX(true).setTint(0xd8ecff).setAlpha(0.92);
    return glass;
}

/** A slow blink: the lids come down, rest, and go up. */
async function blink(c: Cutin, p: Prop, key: string, frame: number, shut = 420): Promise<void> {
    p.play(lidKey(c.scene, key, frame, 1), [0], 100);
    await c.wait(150);
    p.play(lidKey(c.scene, key, frame, 2), [0], 100);
    await c.wait(shut);
    p.play(lidKey(c.scene, key, frame, 1), [0], 100);
    await c.wait(170);
    p.play(key, [frame], 100);
}

/** A four-pointed glint that opens and closes. */
function twinkle(c: Cutin, x: number, lift: number): void {
    const s = c.picture(glintKey(c.scene), x, lift, c.still ? 8 : 1);
    if (c.still) return;
    const k = { v: 0 };
    c.tick(() => void (s.active && s.setScale(Math.max(1, Math.round(Math.sin(k.v * Math.PI) * 9)))));
    void c.to(k, { v: 1 }, 420, EASE.Linear).then(() => s.destroy());
}

/** The laser's dot on the floor, with its beam from the top right. */
function addDot(c: Cutin): { x: number } {
    const at = { x: MID };
    const beam = c.picture(dotKey(c.scene), 0, 0, 1).setTint(0xff3a3a).setAlpha(0.55).setOrigin(0, 0.5);
    const glow = c.picture(glowKey(c.scene), 0, 0, 1).setTint(0xff2020).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(230, 110);
    const dot = c.picture(laserKey(c.scene), 0, 0, 8);
    const from = { x: GAME_WIDTH + 60, y: -190 };
    const draw = () => {
        const y = Math.round(floorAt(at.x) - 4);
        dot.setPosition(Math.round(at.x), y);
        glow.setPosition(at.x, y);
        beam.setPosition(at.x, y).setRotation(Math.atan2(from.y - y, from.x - at.x)).setDisplaySize(Math.hypot(from.x - at.x, from.y - y), 5);
    };
    draw();
    c.tick(draw);
    return at;
}

// ---------------------------------------------------------------- textures, drawn once

function canvas(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, crisp = true): string {
    if (scene.textures.exists(key)) return key;
    const t = scene.textures.createCanvas(key, w, h)!;
    draw(t.context);
    t.refresh();
    if (crisp) t.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}

function pixels(scene: Phaser.Scene, key: string, rows: string[], colors: Record<string, string>): string {
    return canvas(scene, key, rows[0].length, rows.length, (c) =>
        rows.forEach((r, y) =>
            [...r].forEach((ch, x) => {
                if (!colors[ch]) return;
                c.fillStyle = colors[ch];
                c.fillRect(x, y, 1, 1);
            })
        )
    );
}

const dotKey = (s: Phaser.Scene) => canvas(s, 'cut-dot', 4, 4, (c) => ((c.fillStyle = '#fff'), c.fillRect(0, 0, 4, 4)));
const ovalKey = (s: Phaser.Scene) => pixels(s, 'cut-oval', ['....############....', '.##################.', '....############....'], { '#': '#1a1424' });
const glintKey = (s: Phaser.Scene) => pixels(s, 'cut-glint', ['...w...', '...w...', '..www..', 'wwwwwww', '..www..', '...w...', '...w...'], { w: '#ffffff' });
const laserKey = (s: Phaser.Scene) => pixels(s, 'cut-laser', ['.rrrrr.', 'rrpppRr', 'rpwwwpr', 'rrpppRr', '.rrrrr.'], { r: '#ff1a1a', R: '#ff1a1a', p: '#ff8a80', w: '#ffffff' });
const snackKey = (s: Phaser.Scene) => {
    const key = 'cut-snack';
    if (s.textures.exists(key)) return key;
    const full = ['....oo..oo....', '...oyyooyyo...', '..oyyboyybyo..', '.oyybyyoyyyyo.', 'oybyyyobyybyyo', 'oyyyybyyoyyybo', '.oooooooooooo.', '..............'];
    const half = ['..............', '..............', '.....oo.......', '....oyyo......', '...oyybyo.oo..', '..oybyyybooyo.', '..ooooooooooo.', '..............'];
    const t = s.textures.createCanvas(key, 28, 8)!;
    [full, half].forEach((rows, i) =>
        rows.forEach((r, y) =>
            [...r].forEach((ch, x) => {
                if (ch === '.') return;
                t.context.fillStyle = { o: '#3a1e14', y: '#f2c04c', b: '#c47a2c' }[ch]!;
                t.context.fillRect(i * 14 + x, y, 1, 1);
            })
        )
    );
    t.add(0, 0, 0, 0, 14, 8);
    t.add(1, 0, 14, 0, 14, 8);
    t.refresh();
    t.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
};
/** A little fish, eaten from the head down to its bones: four frames. */
const fishKey = (s: Phaser.Scene) => {
    const key = 'cut-fish';
    if (s.textures.exists(key)) return key;
    const art = ['.....ooooooo......oo', '...oobbbbbbboo...obo', '..obbbbbbbbbbbooobbo', '.obwobbcbbcbbbbbobbo', '.obbbbbbcbbcbbbbbbo.', '..owwwwwwwwwwwooobbo', '...oowwwwwwwoo...obo', '.....ooooooo......oo', '....................'];
    const bones = ['....................', '....................', '......o.o.o.o....o..', '......w.w.w.w...ow..', '....owwwwwwwwwwwww..', '......w.w.w.w...ow..', '......o.o.o.o....o..', '....................', '....................'];
    const colors: Record<string, string> = { o: '#1e3448', b: '#7fb4c8', c: '#5a90aa', w: '#f2f0e4' };
    const t = s.textures.createCanvas(key, 80, 9)!;
    [0, 7, 12, 16].forEach((eaten, i) => {
        art.forEach((r, y) =>
            [...r].forEach((ch, x) => {
                const color = colors[x < eaten ? bones[y][x] : ch];
                if (!color) return;
                t.context.fillStyle = color;
                t.context.fillRect(i * 20 + x, y, 1, 1);
            })
        );
        t.add(i, 0, i * 20, 0, 20, 9);
    });
    t.refresh();
    t.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
};
const heartKey = (s: Phaser.Scene) => pixels(s, 'cut-heart', ['.oo.oo.', 'orroRRo', 'orrrrRo', '.orrro.', '..oro..', '...o...'], { o: '#5a1a2c', r: '#f0566a', R: '#ff9aa4' });
const cucumberKey = (s: Phaser.Scene) =>
    pixels(s, 'cut-cucumber', ['..................oo', '....oooooooooooo.ogo', '..oogggLggggLgggoogo', '.ogLLLLLLLLLLLLggggo', '.oggggLggggLgggggoo.', '.odddddddddddddddo..', '..oodddddddddddoo...', '....ooooooooooo.....'], {
        o: '#12301c', g: '#3f9a3c', L: '#8fd45a', d: '#2a6e30'
    });
const stoneKey = (s: Phaser.Scene) =>
    pixels(
        s,
        'cut-stone',
        ['......oooooooooooooooo......', '....oohhhhhhhhhhhhhhhhoo....', '..oohhhhhhhhhhhhhhhhhhhhoo..', '.ohhhhmhhhhhhhhhhmmhhhhhhho.', 'ohhmmmmmmhhhhmmmmmmmmmmhhmmo', 'ommmmmmmmmmmmmmmmmmmdmmmmmmo', 'ommdmmmmmmmdmmmmmmmmmmmmmmdo', 'oddmmmmmmmmmmmmmmmmmmmmdmddo', '.odddddmmmddddmmmmddddddddo.', '..ooddddddddddddddddddddoo..', '....oooooooooooooooooooo....'],
        { o: '#4a2c2a', h: '#ffe2a6', m: '#dba66c', d: '#a8704e' }
    );

const glowKey = (s: Phaser.Scene) =>
    canvas(s, 'cut-glow', 128, 128, (c) => {
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, 128, 128);
    }, false);

/** A piece of wall as high as the strip. */
const wallKey = (s: Phaser.Scene) =>
    canvas(s, 'cut-wall', 22, 40, (c) => {
        c.fillStyle = '#4a3a3c';
        c.fillRect(0, 0, 22, 40);
        for (let y = 0; y < 5; y++)
            for (let x = -1; x < 3; x++) {
                const bx = x * 10 + (y % 2 ? 6 : 1);
                for (const [color, dx, dy, w, h] of [['#d8b48c', 0, 0, 9, 7], ['#f0d4a8', 0, 0, 9, 1], ['#b08a6a', 0, 6, 9, 1]] as const) {
                    const left = Math.max(1, bx + dx);
                    const right = Math.min(21, bx + dx + w);
                    c.fillStyle = color;
                    if (right > left) c.fillRect(left, y * 8 + dy, right - left, h);
                }
            }
    });

/** One frame of a sheet as pixels. */
function grab(s: Phaser.Scene, key: string, frame: number): ImageData | null {
    if (!s.textures.exists(key)) return null;
    const f = s.textures.getFrame(key, frame);
    const el = document.createElement('canvas');
    [el.width, el.height] = [f.cutWidth, f.cutHeight];
    const c = el.getContext('2d')!;
    c.drawImage(f.source.image as HTMLImageElement, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, f.cutWidth, f.cutHeight);
    return c.getImageData(0, 0, f.cutWidth, f.cutHeight);
}

/** The same frame with the cat's yellow eyes half (1) or fully (2) closed. */
function lidKey(s: Phaser.Scene, key: string, frame: number, lids: 1 | 2): string {
    const name = `cut-${key}-${frame}-lid${lids}`;
    const art = s.textures.exists(name) ? null : grab(s, key, frame);
    if (!art) return s.textures.exists(name) ? name : key;
    const { data, width, height } = art;
    const at = (x: number, y: number) => (y * width + x) * 4;
    const all = Array.from({ length: width * height }, (_, n) => ({ x: n % width, y: Math.floor(n / width), i: n * 4 }));
    const iris = all.filter(({ i }) => data[i + 3] > 128 && data[i] > 190 && data[i] - data[i + 2] > 90);
    const rows = iris.map((e) => e.y);
    const [top, low] = [Math.min(...rows), Math.max(...rows)];
    // The eye is the iris and the brown round it, on the iris's rows.
    const eye = all.filter(({ x, y, i }) => y >= top && y <= low && data[i + 3] > 128 && data[i] > 60 && data[i] > data[i + 2] && iris.some((e) => Math.abs(e.x - x) <= 2));
    const fur = [...data.slice(at(iris[0]?.x ?? 0, Math.max(0, top - 1)), at(iris[0]?.x ?? 0, Math.max(0, top - 1)) + 3)];
    // Half: the upper row is fur. Closed: the lower row too, as the lid's dark line.
    for (const e of eye) if (e.y < low || lids === 2) data.set(e.y < low ? fur : [33, 29, 40], e.i);
    else data.set([190, 142, 68], e.i);
    return canvas(s, name, width, height, (c) => c.putImageData(art, 0, 0));
}

/** Linux as a ball: fur in his colours all round, his ears, and two very wide eyes. */
function ballKey(s: Phaser.Scene): string {
    return canvas(s, 'cut-ball', 36, 36, (c) => {
        const [cx, cy] = [17.5, 18];
        const edge = (a: number) => 14 + 1.1 * Math.sin(a * 11) + 0.9 * Math.sin(a * 23 + 1);
        const dot = (color: string, x: number, y: number, w = 1, h = 1) => ((c.fillStyle = color), c.fillRect(x, y, w, h));
        for (const x of [7, 22])
            for (let row = 0; row < 7; row++) {
                const w = Math.min(8, 2 + row);
                const left = x + Math.floor((8 - w) / 2);
                dot('#0c0a14', left, row + 1, w, 1);
                if (w > 3) dot(row > 2 ? '#604c58' : '#333441', left + 1, row + 1, w - 2, 1);
            }
        for (let y = 0; y < 36; y++)
            for (let x = 0; x < 36; x++) {
                const r = Math.hypot(x - cx, y - cy);
                const e = edge(Math.atan2(y - cy, x - cx) + Math.PI);
                if (r > e) continue;
                const tuft = (x * 31 + y * 57 + x * y * 7) % 29 < 2;
                dot(r > e - 1.4 ? '#0c0a14' : tuft ? '#4c4c62' : y < 13 && r < 12 ? '#3c3c4a' : y > 26 ? '#211d28' : '#2d2d3c', x, y);
            }
        for (const x of [10, 20]) {
            dot('#0c0a14', x, 14, 6, 7);
            dot('#d8e07a', x + 1, 15, 4, 5);
            dot('#0c0a14', x + 2, 17, 2, 2);
        }
        dot('#6a505f', 17, 22, 2, 1);
        dot('#0c0a14', 16, 24, 4, 2);
    });
}

const rgb = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/** The slanted strip itself, in chunky pixels. */
function stripKey(s: Phaser.Scene, t: Theme): string {
    const key = `cut-strip-${t.base.toString(16)}-${t.pattern}`;
    const { w, half, tilt, floor } = STRIP;
    const h = Math.ceil(half * 2 + w * tilt) + 4;
    return canvas(s, key, w, h, (c) => {
        const img = c.createImageData(w, h);
        const [base, light, ground, dark, cream] = [t.base, t.light, t.floor, 0x1c1426, 0xfff4dc].map(rgb);
        for (let x = 0; x < w; x++) {
            const mid = h / 2 - Math.round((x - w / 2) * tilt);
            for (let y = 0; y < h; y++) {
                const v = y - mid;
                const d = Math.abs(v);
                if (d > half || x < SLANT * (half + v) || x > w - 1 - SLANT * (half - v)) continue;
                let color = base;
                if (d > half - 2) color = dark;
                else if (d > half - 5) color = cream;
                else if (d > half - 6) color = dark;
                else if (v >= floor) color = v === floor ? dark : ground;
                else {
                    const dx = x - w / 2;
                    const up = v - 8;
                    const chequer = (x + y) % 2 === 0;
                    if (t.pattern === 'burst') {
                        const ray = Math.floor(((Math.atan2(up, dx) + Math.PI) / (Math.PI * 2)) * 36) % 2 === 0;
                        const r = Math.hypot(dx, up);
                        if (r < 34 || (ray && (r < 130 || chequer))) color = light;
                    } else if (t.pattern === 'calm') {
                        const r = Math.hypot(dx * 0.5, up);
                        if (r < 38 || (r < 52 && chequer)) color = light;
                    } else if (v < -16 || (v < -10 && chequer)) color = light;
                }
                img.data.set([...color, 255], (y * w + x) * 4);
            }
        }
        c.putImageData(img, 0, 0);
    });
}
