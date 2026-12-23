import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { reducedMotion } from './feel';

/**
 * Lighting and atmosphere (round 2, item 11; docs/notes/plan-round2.md §11). Everything is additive or plain alpha
 * sprites in screen space: no per-object blur, capped particles. The lowest 2.5D quality drops the shafts and bokeh.
 *   flicker: torches, lanterns and braziers waver (the ground pools and the lit characters follow; depth25d.ts)
 *   halos:   a soft glow on every light source (the bloom pass picks it up)
 *   shafts:  angled god-rays through the tower's back windows / the dawn canopy
 *   motes:   embers rising from fires, dust and pollen drifting in the light
 *   bokeh:   big soft out-of-focus dots in the near foreground
 *   haze:    distance haze at the far edge and low fog on the ground, tinted per area
 *   grade:   a split tone per area (shadows/highlights) and a stronger vignette (DepthLook post pass)
 */
export const LIGHTING = {
    on: true,
    flicker: true,
    halos: true,
    shafts: true,
    motes: true,
    bokeh: true,
    haze: true,
    grade: true,
    /** Mote cap per quality level (0 = best). */
    maxMotes: [40, 22, 10]
};

type Tint = [number, number, number];

export interface Mood {
    /** Far haze colour and strength (0 = none). */
    haze: number;
    hazeA: number;
    /** Low ground fog colour and strength. */
    fog: number;
    fogA: number;
    /** What drifts in the air. */
    motes: 'dust' | 'pollen' | 'sand' | 'embers' | 'none';
    moteColor: number;
    /** Foreground bokeh colour (0 = none). */
    bokeh: number;
    /** God-rays: through the back windows (interiors) or the canopy (outdoors at dawn). */
    shafts: 'windows' | 'canopy' | null;
    shaftColor: number;
    /** Split tone: multipliers for the shadows and for the highlights. */
    shadow: Tint;
    high: Tint;
    vignette: number;
}

const NIGHT_TOWER: Mood = {
    haze: 0x5a68b0,
    hazeA: 0.26,
    fog: 0x8494d0,
    fogA: 0.2,
    motes: 'embers',
    moteColor: 0xffa040,
    bokeh: 0xff9a48,
    shafts: 'windows',
    shaftColor: 0x9cb4ff,
    shadow: [0.86, 1.0, 1.1],
    high: [1.05, 0.98, 1.0],
    vignette: 0.48
};
const DAY: Mood = {
    haze: 0xd8e6ff,
    hazeA: 0.16,
    fog: 0xffffff,
    fogA: 0,
    motes: 'pollen',
    moteColor: 0xfff4c0,
    bokeh: 0xfff0c8,
    shafts: null,
    shaftColor: 0xfff0c0,
    shadow: [0.97, 0.99, 1.04],
    high: [1.03, 1.01, 0.97],
    vignette: 0.4
};
const NOON: Mood = {
    ...DAY,
    haze: 0xffe6b8,
    hazeA: 0.22,
    motes: 'sand',
    moteColor: 0xf0d090,
    bokeh: 0,
    shadow: [1.0, 0.97, 0.95],
    high: [1.06, 1.02, 0.93],
    vignette: 0.4
};
const DUSK: Mood = {
    haze: 0xffa868,
    hazeA: 0.26,
    fog: 0xe8b8a0,
    fogA: 0.14,
    motes: 'dust',
    moteColor: 0xffd090,
    bokeh: 0xffb060,
    shafts: null,
    shaftColor: 0xffc080,
    shadow: [0.88, 0.9, 1.1],
    high: [1.14, 1.0, 0.84],
    vignette: 0.54
};

/** The harbour: dusk, with the orange held back. */
const PORT: Mood = { ...DUSK, haze: 0xffc8a0, hazeA: 0.16, fogA: 0.08, shadow: [0.95, 0.97, 1.06], high: [1.04, 1.0, 0.96], vignette: 0.44 };

/** The mood of each map (the moodiest: the tower at night, the harbour at dusk). */
export const MOODS: Record<string, Mood> = {
    hadera_hearth: { ...DAY, haze: 0xffd2bc, hazeA: 0.2, motes: 'dust', moteColor: 0xffe2a8, bokeh: 0xffd8a8, shafts: 'canopy', shaftColor: 0xffd8a0, shadow: [0.95, 0.97, 1.08], high: [1.07, 1.0, 0.93], vignette: 0.46 },
    meadow_road: DAY,
    gatt_gate: DAY,
    dusty_dunes: NOON,
    pizza_oasis: { ...NOON, bokeh: 0xfff0c0 },
    harbor_road: PORT,
    port_ashdod_tavern: { ...PORT, fogA: 0.06 },
    tower_trail: { ...NIGHT_TOWER, shafts: null, hazeA: 0.16, fogA: 0.1, vignette: 0.5 },
    crow_tower_1: NIGHT_TOWER,
    crow_tower_2: NIGHT_TOWER,
    crow_tower_3: { ...NIGHT_TOWER, shadow: [0.84, 0.98, 1.12], high: [1.07, 0.97, 1.02], vignette: 0.48 }
};

/** What the 2.5D view tells the lighting each frame. */
export interface LightingFrame {
    delta: number;
    /** World → screen (game pixels): x, y, distance scale. */
    project: (wx: number, wy: number) => [number, number, number];
    /** Screen pixels per world pixel at scale 1. */
    zoom: number;
    /** The lights near the camera this frame: world position, flame height (world px), radius, strength × flicker. */
    lamps: { x: number; y: number; h: number; r: number; k: number }[];
    lampColor: number;
    /** Camera centre in world pixels, and the world size. */
    cx: number;
    cy: number;
    world: [number, number];
    level: number;
    interior: boolean;
    /** Sun or moon direction on the ground (unit vector it comes FROM). */
    sun: [number, number];
}

const DEPTH = 199000; // under the weather (200000), over the world
/** Haze at the far edge lies on the ground picture, behind everything that stands: it must never veil a person. */
export const DEPTH_HAZE = -900;

interface Mote {
    img: Phaser.GameObjects.Image;
    x: number;
    y: number;
    h: number;
    vx: number;
    vy: number;
    vh: number;
    life: number;
    max: number;
    size: number;
}

export class Lighting25D {
    private readonly objects: Phaser.GameObjects.GameObject[] = [];
    private readonly halos: Phaser.GameObjects.Image[] = [];
    private readonly shafts: { img: Phaser.GameObjects.Image; wx: number; wy: number; phase: number }[] = [];
    private readonly motes: Mote[] = [];
    private readonly bokeh: { img: Phaser.GameObjects.Image; x: number; y: number; k: number; phase: number }[] = [];
    private readonly fog: { img: Phaser.GameObjects.Image; dx: number; dy: number; v: number }[] = [];
    private time = 0;
    private spawnAcc = 0;
    private lastCam = { x: NaN, y: NaN };
    private readonly still = reducedMotion();

    constructor(
        private readonly scene: Phaser.Scene,
        readonly mood: Mood
    ) {
        makeTextures(scene);
        if (!LIGHTING.on) return;
        if (LIGHTING.haze && mood.hazeA > 0) this.farHaze();
        if (LIGHTING.haze && mood.fogA > 0) for (let i = 0; i < 7; i++) this.addFog(i);
        if (LIGHTING.bokeh && mood.bokeh && !this.still) for (let i = 0; i < 6; i++) this.addBokeh(i);
    }

    /** The split tone and vignette for the post pass (null when grading is off). */
    get split(): { shadow: Tint; high: Tint } | null {
        return LIGHTING.on && LIGHTING.grade ? { shadow: this.mood.shadow, high: this.mood.high } : null;
    }
    get vignette(): number | null {
        return LIGHTING.on && LIGHTING.grade ? this.mood.vignette : null;
    }

    destroy(): void {
        this.objects.forEach((o) => o.destroy());
    }

    update(f: LightingFrame): void {
        if (!LIGHTING.on) return;
        this.time += f.delta;
        const z = this.scene.cameras.main.zoom;
        this.placeHaze(z);
        this.updateHalos(f, z);
        this.updateShafts(f, z);
        this.updateMotes(f, z);
        this.updateFog(f, z);
        this.updateBokeh(f, z);
        this.lastCam.x = f.cx;
        this.lastCam.y = f.cy;
    }

    // ---------------------------------------------------------------- helpers

    private image(key: string): Phaser.GameObjects.Image {
        const img = this.scene.add.image(0, 0, key).setScrollFactor(0).setDepth(DEPTH);
        this.objects.push(img);
        return img;
    }

    /** Screen point (game pixels) → where a scroll-factor-0 object must sit under the zoomed camera. */
    private place(img: Phaser.GameObjects.Image, sx: number, sy: number, z: number): void {
        img.setPosition(GAME_WIDTH / 2 + (sx - GAME_WIDTH / 2) / z, GAME_HEIGHT / 2 + (sy - GAME_HEIGHT / 2) / z);
    }

    // ---------------------------------------------------------------- halos

    private updateHalos(f: LightingFrame, z: number): void {
        const want = LIGHTING.halos ? f.lamps.length : 0;
        while (this.halos.length < want) this.halos.push(this.image('lt-glow').setBlendMode(Phaser.BlendModes.ADD));
        this.halos.forEach((img, i) => {
            const l = f.lamps[i];
            if (!l || i >= want) return img.setVisible(false);
            const [sx, sy, s] = f.project(l.x, l.y);
            const px = s * f.zoom; // screen px per world px here
            this.place(img, sx, sy - l.h * px, z);
            // The glow is about a third of the light's reach, a little brighter with the flicker.
            const size = (l.r * 0.5 * px) / 128;
            img.setVisible(true).setTint(f.lampColor).setScale(size / z).setAlpha(Phaser.Math.Clamp(0.4 * l.k, 0, 0.6));
        });
    }

    // ---------------------------------------------------------------- shafts

    private updateShafts(f: LightingFrame, z: number): void {
        const on = LIGHTING.shafts && this.mood.shafts && f.level < 2;
        if (!on) {
            this.shafts.forEach((s) => s.img.setVisible(false));
            return;
        }
        if (!this.shafts.length) this.buildShafts(f);
        const t = this.time / 1000;
        for (const sh of this.shafts) {
            const [sx, sy, s] = f.project(sh.wx, sh.wy);
            const px = s * f.zoom;
            this.place(sh.img, sx, sy, z);
            const breathe = this.still ? 1 : 0.75 + 0.25 * Math.sin(t * 0.5 + sh.phase);
            sh.img
                .setVisible(sy > -200 && sy < GAME_HEIGHT + 200)
                .setScale((px * 0.55) / z, (px * 1.25) / z)
                .setAlpha((this.mood.shafts === 'windows' ? 0.2 : 0.14) * breathe);
        }
    }

    private buildShafts(f: LightingFrame): void {
        const [w, h] = f.world;
        const anchors: [number, number][] = [];
        if (this.mood.shafts === 'windows') {
            // Down from the back wall (the top rows), across the room.
            for (const k of [0.22, 0.5, 0.78]) anchors.push([w * k, 40]);
        } else {
            // Dawn through the canopy: a loose grid over the map.
            for (let y = 160; y < h; y += 360) for (let x = 140 + ((y / 360) % 2) * 180; x < w; x += 420) anchors.push([x, y]);
        }
        // Rays fall away from the light: lean with the sun's direction across the screen.
        const lean = Phaser.Math.Clamp(-f.sun[0], -1, 1) * 0.45;
        for (const [wx, wy] of anchors.slice(0, 12)) {
            const img = this.image('lt-shaft').setBlendMode(Phaser.BlendModes.ADD).setOrigin(0.5, 0).setTint(this.mood.shaftColor).setRotation(lean);
            this.shafts.push({ img, wx, wy, phase: wx * 0.01 + wy * 0.02 });
        }
    }

    // ---------------------------------------------------------------- motes

    private updateMotes(f: LightingFrame, z: number): void {
        if (!LIGHTING.motes || this.mood.motes === 'none' || this.still) return;
        const dt = f.delta / 1000;
        const cap = LIGHTING.maxMotes[Math.min(f.level, 2)] ?? 10;
        // Spawn a few each second, more near fires.
        this.spawnAcc += dt * (this.mood.motes === 'embers' ? 14 : 8);
        while (this.spawnAcc >= 1) {
            this.spawnAcc -= 1;
            if (this.motes.filter((m) => m.life > 0).length < cap) this.spawn(f);
        }
        for (const m of this.motes) {
            if (m.life <= 0) continue;
            m.life -= dt;
            m.x += m.vx * dt;
            m.y += m.vy * dt;
            m.h += m.vh * dt;
            if (this.mood.motes !== 'sand') m.vx += Math.sin(this.time / 700 + m.size * 9) * 6 * dt;
            const [sx, sy, s] = f.project(m.x, m.y);
            const px = s * f.zoom;
            this.place(m.img, sx, sy - m.h * px, z);
            const a = Math.min(1, m.life / 0.6, (m.max - m.life) / 0.4);
            const twinkle = this.mood.motes === 'embers' ? 0.7 + 0.3 * Math.sin(this.time / 90 + m.size * 40) : 1;
            m.img.setVisible(m.life > 0).setAlpha(Math.max(0, a) * twinkle * 0.9).setScale((m.size * px) / 32 / z);
        }
    }

    private spawn(f: LightingFrame): void {
        let m = this.motes.find((x) => x.life <= 0);
        if (!m) {
            const img = this.image('lt-dot').setBlendMode(Phaser.BlendModes.ADD);
            m = { img, x: 0, y: 0, h: 0, vx: 0, vy: 0, vh: 0, life: 0, max: 1, size: 1 };
            this.motes.push(m);
        }
        const kind = this.mood.motes;
        const R = Phaser.Math.FloatBetween;
        const fire = kind === 'embers' && f.lamps.length && Math.random() < 0.75 ? f.lamps[Math.floor(Math.random() * f.lamps.length)] : null;
        if (fire) {
            m.x = fire.x + R(-6, 6);
            m.y = fire.y + R(-3, 3);
            m.h = fire.h + R(-2, 4);
            m.vx = R(-6, 6);
            m.vy = R(-3, 3);
            m.vh = R(14, 30);
            m.max = m.life = R(1.4, 2.6);
            m.size = R(1.6, 2.6);
            m.img.setTint(this.mood.moteColor);
        } else {
            // Dust, pollen or sand in the air around the camera.
            m.x = f.cx + R(-200, 200);
            m.y = f.cy + R(-130, 110);
            m.h = R(4, 40);
            m.vx = kind === 'sand' ? R(30, 60) : R(-5, 5);
            m.vy = R(-3, 3);
            m.vh = kind === 'sand' ? R(-2, 2) : R(-2, 5);
            m.max = m.life = R(2.5, 5);
            m.size = kind === 'pollen' ? R(1.3, 2.2) : R(1, 1.8);
            m.img.setTint(kind === 'embers' ? 0xb8c4ff : this.mood.moteColor);
        }
        m.img.setVisible(true);
    }

    // ---------------------------------------------------------------- haze and fog

    private farHaze(): Phaser.GameObjects.Image {
        const key = `lt-haze-${this.mood.haze.toString(16)}`;
        if (!this.scene.textures.exists(key)) {
            const tex = this.scene.textures.createCanvas(key, 4, 256)!;
            const ctx = tex.getContext();
            const c = Phaser.Display.Color.IntegerToColor(this.mood.haze);
            const g = ctx.createLinearGradient(0, 0, 0, 256);
            g.addColorStop(0, `rgba(${c.red},${c.green},${c.blue},1)`);
            g.addColorStop(0.5, `rgba(${c.red},${c.green},${c.blue},0.3)`);
            g.addColorStop(1, `rgba(${c.red},${c.green},${c.blue},0)`);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 4, 256);
            tex.refresh();
        }
        const img = this.image(key).setOrigin(0.5, 0).setAlpha(this.mood.hazeA).setDepth(DEPTH_HAZE);
        this.hazeBand = img;
        return img;
    }

    private hazeBand?: Phaser.GameObjects.Image;
    /** Over the top of the screen at any camera zoom. */
    private placeHaze(z: number): void {
        this.hazeBand?.setDisplaySize(GAME_WIDTH / z, (GAME_HEIGHT * 0.55) / z).setPosition(GAME_WIDTH / 2, GAME_HEIGHT / 2 - GAME_HEIGHT / 2 / z);
    }

    private addFog(i: number): void {
        const img = this.image('lt-fog').setTint(this.mood.fog).setAlpha(0);
        this.fog.push({ img, dx: (i - 3) * 150 + Phaser.Math.Between(-40, 40), dy: Phaser.Math.Between(-150, 140), v: Phaser.Math.FloatBetween(4, 10) });
    }

    /** Low fog lies on the ground: soft wide puffs at world spots around the camera, drifting slowly. */
    private updateFog(f: LightingFrame, z: number): void {
        const dt = f.delta / 1000;
        for (const p of this.fog) {
            if (!this.still) p.dx += p.v * dt;
            if (p.dx > 560) p.dx -= 1120;
            const [sx, sy, s] = f.project(f.cx + p.dx, f.cy + p.dy);
            const px = s * f.zoom;
            this.place(p.img, sx, sy, z);
            const edge = 1 - Math.min(1, Math.abs(p.dx) / 560);
            p.img.setScale((px * 2.4) / z, (px * 0.7) / z).setAlpha(this.mood.fogA * Math.min(1, edge * 2.2));
        }
    }

    // ---------------------------------------------------------------- bokeh

    private addBokeh(i: number): void {
        const img = this.image('lt-glow').setBlendMode(Phaser.BlendModes.ADD).setTint(this.mood.bokeh).setDepth(DEPTH + 10);
        this.bokeh.push({ img, x: Phaser.Math.Between(0, GAME_WIDTH), y: GAME_HEIGHT * Phaser.Math.FloatBetween(0.72, 1.02), k: Phaser.Math.FloatBetween(0.9, 1.8), phase: i * 1.7 });
    }

    /** Near-foreground dots: they slide against the camera faster than the world (they are closer). */
    private updateBokeh(f: LightingFrame, z: number): void {
        const on = LIGHTING.bokeh && f.level < 2;
        const moved = Number.isNaN(this.lastCam.x) ? 0 : f.cx - this.lastCam.x;
        for (const b of this.bokeh) {
            b.img.setVisible(on);
            if (!on) continue;
            b.x -= moved * f.zoom * 1.6 * b.k;
            if (b.x < -200) b.x += GAME_WIDTH + 400;
            if (b.x > GAME_WIDTH + 200) b.x -= GAME_WIDTH + 400;
            this.place(b.img, b.x, b.y, z);
            const a = 0.07 + 0.05 * Math.sin(this.time / 1800 + b.phase);
            b.img.setScale((b.k * 1.2) / z).setAlpha(a);
        }
    }
}

/** Shared soft textures (made once). */
export function makeTextures(scene: Phaser.Scene): void {
    const tx = scene.textures;
    const radial = (key: string, size: number, stops: [number, number][]) => {
        if (tx.exists(key)) return;
        const tex = tx.createCanvas(key, size, size)!;
        const ctx = tex.getContext();
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        tex.refresh();
    };
    radial('lt-glow', 256, [
        [0, 1],
        [0.25, 0.55],
        [0.6, 0.12],
        [1, 0]
    ]);
    radial('lt-dot', 32, [
        [0, 1],
        [0.35, 0.8],
        [1, 0]
    ]);
    radial('lt-fog', 128, [
        [0, 0.9],
        [0.5, 0.45],
        [1, 0]
    ]);
    if (!tx.exists('lt-shaft')) {
        // A ray: soft on both sides, bright at the window, fading toward the floor.
        const w = 64;
        const h = 256;
        const tex = tx.createCanvas('lt-shaft', w, h)!;
        const ctx = tex.getContext();
        const img = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            const v = Math.pow(1 - y / h, 1.4) * Math.min(1, y / 18);
            for (let x = 0; x < w; x++) {
                const u = Math.abs(x / (w - 1) - 0.5) * 2;
                const a = v * Math.pow(Math.max(0, 1 - u * u), 2);
                const i = (y * w + x) * 4;
                img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
                img.data[i + 3] = Math.round(a * 255);
            }
        }
        ctx.putImageData(img, 0, 0);
        tex.refresh();
    }
}

/** The Crow King fight: the moodiest grade of the game (item 11). */
export const CROW_KING_MOOD: Mood = {
    ...NIGHT_TOWER,
    fogA: 0.26,
    shadow: [0.7, 0.9, 1.14],
    high: [1.22, 0.86, 1.1],
    vignette: 0.85
};

/**
 * The same atmosphere on the battle ground (screen space): rising motes or embers, low fog along the floor,
 * foreground bokeh, and the area's split tone as a multiply + a faint additive highlight. `depth` sits between
 * the backdrop and the fighters' UI.
 */
export class BattleAtmosphere {
    private readonly objects: Phaser.GameObjects.GameObject[] = [];
    private readonly drift: { img: Phaser.GameObjects.Image; x: number; v: number; phase: number; a: number }[] = [];
    private time = 0;

    constructor(
        scene: Phaser.Scene,
        readonly mood: Mood,
        depth: number,
        floorY: number,
        /** False when the stage's post look already grades the picture. */
        grade = true
    ) {
        if (!LIGHTING.on) return;
        makeTextures(scene);
        const still = reducedMotion();
        const W = GAME_WIDTH;
        const H = GAME_HEIGHT;
        if (LIGHTING.shafts && mood.shafts && !still) {
            // Light falling in from the top: window rays (tower) or gaps in the leaves.
            const xs = mood.shafts === 'windows' ? [0.26, 0.5, 0.74] : [0.14, 0.33, 0.58, 0.8];
            xs.forEach((fx, i) => {
                const img = scene.add
                    .image(fx * W, 60, 'lt-shaft')
                    .setOrigin(0.5, 0)
                    .setBlendMode(Phaser.BlendModes.ADD)
                    .setTint(mood.shaftColor)
                    .setScale(mood.shafts === 'windows' ? 3.4 : 2.4, 3.4)
                    .setRotation(0.22)
                    .setDepth(depth + 1);
                this.add(img);
                this.drift.push({ img, x: fx * W, v: 0, phase: i * 1.7, a: mood.shafts === 'windows' ? 0.2 : 0.14 });
            });
        }
        if (LIGHTING.grade && grade) {
            const [r, g, b] = mood.shadow;
            const mul = Phaser.Display.Color.GetColor(Math.min(255, r * 235), Math.min(255, g * 235), Math.min(255, b * 235));
            this.add(scene.add.rectangle(0, 0, W, H, mul).setOrigin(0).setBlendMode(Phaser.BlendModes.MULTIPLY).setDepth(depth));
            const [hr, hg, hb] = mood.high;
            const add = Phaser.Display.Color.GetColor(Math.max(0, (hr - 1) * 255), Math.max(0, (hg - 1) * 255), Math.max(0, (hb - 1) * 255));
            this.add(scene.add.rectangle(0, 0, W, H, add, 0.5).setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth));
        }
        if (LIGHTING.haze && mood.fogA > 0) {
            for (let i = 0; i < 5; i++) {
                const img = scene.add.image(0, floorY + Phaser.Math.Between(-40, 60), 'lt-fog').setTint(mood.fog).setScale(7, 1.6).setDepth(depth + 1);
                this.add(img);
                this.drift.push({ img, x: (i / 5) * (W + 800) - 400, v: Phaser.Math.FloatBetween(8, 18), phase: i, a: mood.fogA * 1.3 });
            }
        }
        if (LIGHTING.motes && mood.motes !== 'none' && !still) {
            const embers = mood.motes === 'embers';
            const p = scene.add.particles(0, 0, 'lt-dot', {
                x: { min: 0, max: W },
                y: { min: floorY - 260, max: H },
                speedY: embers ? { min: -70, max: -30 } : { min: -12, max: 8 },
                speedX: mood.motes === 'sand' ? { min: 30, max: 70 } : { min: -12, max: 12 },
                lifespan: { min: 2600, max: 4800 },
                scale: { min: 0.18, max: 0.4 },
                // Fade in and out over each mote's life.
                alpha: { onUpdate: (_p: Phaser.GameObjects.Particles.Particle, _k: string, t: number) => Math.sin(t * Math.PI) * 0.9 },
                tint: mood.moteColor,
                blendMode: Phaser.BlendModes.ADD,
                frequency: 140,
                maxAliveParticles: LIGHTING.maxMotes[0]
            });
            p.setDepth(depth + 2);
            this.add(p);
        }
        if (LIGHTING.bokeh && mood.bokeh && !still) {
            for (let i = 0; i < 5; i++) {
                const img = scene.add.image(0, H - Phaser.Math.Between(0, 160), 'lt-glow').setBlendMode(Phaser.BlendModes.ADD).setTint(mood.bokeh).setScale(Phaser.Math.FloatBetween(1.2, 2.2)).setDepth(depth + 3);
                this.add(img);
                this.drift.push({ img, x: Phaser.Math.Between(0, W), v: Phaser.Math.FloatBetween(-6, 6), phase: i * 1.3, a: 0.1 });
            }
        }
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            scene.events.off(Phaser.Scenes.Events.UPDATE, this.update, this);
            this.objects.length = 0;
            this.drift.length = 0;
        });
    }

    private add(o: Phaser.GameObjects.GameObject): void {
        this.objects.push(o);
    }

    private update(_t: number, delta: number): void {
        this.time += delta;
        const W = GAME_WIDTH;
        for (const d of this.drift) {
            d.x += (d.v * delta) / 1000;
            if (d.x > W + 500) d.x -= W + 1000;
            if (d.x < -500) d.x += W + 1000;
            d.img.setX(d.x).setAlpha(d.a * (0.75 + 0.25 * Math.sin(this.time / 1600 + d.phase)));
        }
    }
}
