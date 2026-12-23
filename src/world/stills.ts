import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { hasFlag } from '../state/gameState';
import { reducedMotion } from './feel';

/**
 * Painted stills for a few big moments (Cinematics: docs/cinematics/painted-stills.md). They fill the screen under the
 * text box while the script's own lines go on, so A, and holding B, work as always. A still that didn't load is simply
 * not shown and the scene plays on the map. `to` = the line that takes it away ('' = the end of the script).
 *
 * `clip`: the painting comes alive first (5 s, no sound), then its last picture stays. A goes on at once. Reduced motion, or a
 * clip that doesn't start, keeps the painting. `says`: lines the picture already tells, skipped while it shows.
 */
export const CLIPS_ON = true;
/** See above. */
export const STILLS_ON = true;

interface StillDef {
    map: string;
    script: string;
    from: string;
    to: string;
    key: string;
    /** Zoom from → to, toward a point of the 1920 × 1080 picture; `pan` = that point moves there too. */
    zoom: [number, number];
    focus: [number, number];
    pan?: [number, number];
    act?: (s: Phaser.Scene, c: Phaser.GameObjects.Container, timers: Phaser.Time.TimerEvent[]) => void;
    clip?: string;
    says?: string[];
    /** Its clip isn't fetched any more once this flag is set. */
    once?: string;
}

// Positions are pixels of the picture. `script`, `from` and `to` are checked by scripts/check-content.mjs.
const STILLS: StillDef[] = [
    // The near miss in Kiryat Gat: three of them, hiding badly.
    { map: 'gatt_gate', script: 'near_miss_1', from: 'kg_hide', to: 'kg_leave', key: 'still-market', zoom: [1.02, 1.07], focus: [960, 480] },
    { map: 'port_ashdod_tavern', script: 'port_arrival', from: 'wind', to: 'really', key: 'still-water-night', clip: 'clip-water-night', says: ['wind'], once: 'port_arrived', zoom: [1, 1], focus: [960, 540] },
    // Her evening at the cottage.
    { map: 'hadera_hearth', script: 'nastia_open', from: 'nastia_title', to: 'n_pigeon_back', key: 'still-window-dusk', clip: 'clip-window-dusk', says: ['n_open'], once: 'nastia_opened', zoom: [1, 1], focus: [960, 540] },
    { map: 'hadera_hearth', script: 'nastia_conclusion', from: 'n_c1', to: '', key: 'still-cottage-table', says: ['n_c1'], zoom: [1.02, 1.07], focus: [960, 480] },
    { map: 'pizza_oasis', script: 'gastro_shift', from: 'g_again', to: 'g_wait', key: 'still-mall-doors', clip: 'clip-mall-doors', once: 'boss_shutdown', zoom: [1, 1], focus: [960, 540] },
    { map: 'crow_tower_3', script: 'crow_king_throne', from: 'throne', to: 'vain', key: 'still-throne', clip: 'clip-throne', says: ['throne'], once: 'crow_king_beaten', zoom: [1, 1], focus: [960, 540] },
    {
        map: 'port_ashdod_tavern', script: 'corner_table', from: 'sigh', to: '',
        key: 'still-water-night', zoom: [1.04, 1.1], focus: [930, 480],
        act: (s, c, timers) => {
            flicker(s, c, 930, 645, 150);
            flicker(s, c, 462, 199, 220);
            every(s, timers, 420, () => drift(s, c, -80, Phaser.Math.Between(80, 900), 1100, 0, { w: Phaser.Math.Between(90, 220), h: 3, color: 0xdfeaff, alpha: 0.22, ms: 1500 }));
            for (const [x, y] of [[828, 705], [1042, 718]]) every(s, timers, 520, () => drift(s, c, x, y, 90, -60, { w: 26, h: 14, color: 0xffffff, alpha: 0.2, ms: 1500 }));
        }
    },
    {
        map: 'pizza_oasis', script: 'band_join', from: 'solo', to: 'cheer',
        key: 'still-band', zoom: [1.02, 1.07], focus: [930, 480],
        act: (s, c, timers) => {
            for (const [x, y] of [[515, 65], [722, 108], [937, 118], [1140, 95], [1330, 65], [1695, 165], [1880, 110]]) flicker(s, c, x, y, 110);
            flicker(s, c, 1831, 593, 190);
            for (const [x, y] of [[760, 330], [1730, 300], [1150, 420]]) every(s, timers, 700, () => note(s, c, x, y));
            // A small bump on the beat (126 bpm).
            s.tweens.add({ targets: c.getData('shift'), bump: 3, duration: 90, yoyo: true, repeat: -1, repeatDelay: 296, ease: 'Quad.easeOut' });
        }
    },
    {
        map: 'crow_tower_3', script: 'crow_king_defeated', from: 'hands_back', to: 'button',
        key: 'still-tower-top', clip: 'clip-tower-top', zoom: [1.08, 1.08], focus: [760, 420], pan: [1040, 500],
        act: (s, c, timers) => {
            flicker(s, c, 1034, 539, 220, 1600);
            every(s, timers, 380, () => drift(s, c, 1034 + Phaser.Math.Between(-130, 130), 600, Phaser.Math.Between(-30, 30), -220, { w: 6, h: 6, color: 0xffe08a, alpha: 0.9, ms: 2200 }));
        }
    }
];

/** Fetches this map's stills in the background. */
export function loadStills(scene: Phaser.Scene, mapId: string): void {
    const want = STILLS_ON ? STILLS.filter((d) => d.map === mapId && !scene.textures.exists(d.key)) : [];
    if (STILLS_ON && CLIPS_ON && !reducedMotion()) for (const d of STILLS) if (d.map === mapId && d.clip && !(d.once && hasFlag(d.once))) fetchClip(d.clip);
    if (!want.length) return;
    for (const d of want) {
        scene.load.image(d.key, `assets/cinematics/${d.key}.jpg`);
        scene.load.once(`filecomplete-image-${d.key}`, () => scene.textures.get(d.key).setFilter(Phaser.Textures.FilterMode.LINEAR));
    }
    scene.load.start();
}

/** Clips fetched ahead (as a whole, so a slow network can't make one stutter); gone again once it was shown. */
const clips = new Map<string, string>();
function fetchClip(name: string): void {
    if (clips.has(name)) return;
    clips.set(name, '');
    fetch(`assets/cinematics/${name}.mp4`)
        .then((r) => (r.ok && (r.headers.get('content-type') ?? 'video').includes('video') ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then((b) => clips.set(name, URL.createObjectURL(new Blob([b], { type: 'video/mp4' }))))
        .catch(() => clips.delete(name));
}

/** A script that opens a map would start before its picture is here (a slow network, a reload): it waits for it, 5 s at most. */
export async function stillReady(scene: Phaser.Scene, script: string): Promise<void> {
    const def = STILLS_ON ? STILLS.find((d) => d.script === script) : undefined;
    const until = performance.now() + 5000;
    const here = () => !def || (scene.textures.exists(def.key) && (!def.clip || clips.get(def.clip) !== ''));
    while (!here() && performance.now() < until) await new Promise((r) => setTimeout(r, 50));
}

/** The still shown while a script runs; one per Dialogue scene. */
export class Still {
    private video: { v: Phaser.GameObjects.Video; url: string; name: string } | null = null;
    private open: { def: StillDef; box: Phaser.GameObjects.Container; timers: Phaser.Time.TimerEvent[] } | null = null;

    constructor(private readonly scene: Phaser.Scene) {}

    get showing(): boolean {
        return !!this.open;
    }

    /** The picture on the screen already tells this line. */
    says(script: string, line: string): boolean {
        return !!this.open && this.open.def.script === script && !!this.open.def.says?.includes(line);
    }

    /** Called before each spoken line. With a clip: resolves when it has played. */
    onLine(script: string, line: string): Promise<void> | null {
        if (this.open && this.open.def.script === script && this.open.def.to === line) void this.close();
        const def = STILLS_ON ? STILLS.find((d) => d.script === script && d.from === line) : undefined;
        if (def && !this.open && this.scene.textures.exists(def.key)) {
            this.show(def);
            return this.playClip(def);
        }
        return null;
    }

    private playClip(def: StillDef): Promise<void> | null {
        const url = def.clip && CLIPS_ON && !reducedMotion() ? clips.get(def.clip) : '';
        if (!url || !this.open) return null;
        const s = this.scene;
        const { box } = this.open;
        const v = s.add.video(GAME_WIDTH / 2, GAME_HEIGHT / 2).setAlpha(0);
        this.video = { v, url, name: def.clip! };
        return new Promise((done) => {
            const stop = () => (this.dropVideo(), done());
            let running = false;
            v.once(Phaser.GameObjects.Events.VIDEO_CREATED, (_v: Phaser.GameObjects.Video, w: number, h: number) => {
                running = true;
                v.setScale(Math.max(GAME_WIDTH / w, GAME_HEIGHT / h));
                box.addAt(v, 1);
                s.tweens.add({ targets: v, alpha: 1, duration: 250 });
            });
            v.once(Phaser.GameObjects.Events.VIDEO_COMPLETE, () => done());
            for (const e of [Phaser.GameObjects.Events.VIDEO_ERROR, Phaser.GameObjects.Events.VIDEO_UNSUPPORTED, Phaser.GameObjects.Events.VIDEO_LOCKED]) v.once(e, stop);
            s.time.delayedCall(1800, () => !running && stop());
            s.time.delayedCall(8000, () => done());
            v.loadURL(url, true);
            v.play(false);
        });
    }

    /** The player went on: the clip stops where it is. */
    stopClip(): void {
        if (this.video?.v.active && this.video.v.isPlaying()) this.video.v.setPaused(true);
    }

    private dropVideo(): void {
        const o = this.video;
        this.video = null;
        if (!o) return;
        o.v.destroy();
        URL.revokeObjectURL(o.url);
        clips.delete(o.name);
    }

    private show(def: StillDef): void {
        const s = this.scene;
        const still = reducedMotion();
        const box = s.add.container(0, 0).setDepth(-5).setAlpha(0);
        box.add(s.add.image(0, 0, def.key).setOrigin(0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT));
        // A clip begins on the whole painting, at its real size, so the painting waits like that too.
        const live = !still && CLIPS_ON && !!def.clip && !!clips.get(def.clip);
        const view = { z: live ? 1 : def.zoom[0], x: def.focus[0], y: def.focus[1], bump: 0 };
        box.setData('shift', view);
        const timers: Phaser.Time.TimerEvent[] = [];
        // The focus point stays where it is in the picture; a panning one is brought toward the middle. Never past an edge.
        const place = () => {
            const [w, h] = [GAME_WIDTH, GAME_HEIGHT];
            const [ax, ay] = def.pan ? [w / 2, h / 2] : [view.x, view.y];
            box.setScale(view.z).setPosition(Phaser.Math.Clamp(ax - view.x * view.z, w - w * view.z, 0), Phaser.Math.Clamp(ay - view.y * view.z + view.bump, h - h * view.z, 0));
        };
        place();
        s.tweens.add({ targets: box, alpha: 1, duration: 700, ease: 'Sine.easeInOut' });
        if (!still && !live) {
            const [x, y] = def.pan ?? def.focus;
            s.tweens.add({ targets: view, z: def.zoom[1], x, y, duration: 8000, ease: 'Sine.easeInOut' });
            timers.push(s.time.addEvent({ delay: 16, loop: true, callback: place }));
            def.act?.(s, box, timers);
        }
        this.open = { def, box, timers };
    }

    async close(): Promise<void> {
        const o = this.open;
        this.open = null;
        if (!o) return;
        await new Promise<void>((done) => this.scene.tweens.add({ targets: o.box, alpha: 0, duration: 500, onComplete: () => done() }));
        this.dropVideo();
        o.timers.forEach((t) => t.remove());
        this.scene.tweens.killTweensOf([o.box, o.box.getData('shift'), ...o.box.list]);
        o.box.destroy();
    }
}

// ---------------------------------------------------------------- small movements inside a still

const every = (s: Phaser.Scene, timers: Phaser.Time.TimerEvent[], ms: number, fn: () => void) => timers.push(s.time.addEvent({ delay: ms, loop: true, callback: fn }));

/** A soft filled light that breathes. */
function flicker(s: Phaser.Scene, c: Phaser.GameObjects.Container, x: number, y: number, r: number, ms = 260): void {
    const key = 'still-light';
    if (!s.textures.exists(key)) {
        const t = s.textures.createCanvas(key, 128, 128)!;
        const g = t.context.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,200,110,0.8)');
        g.addColorStop(1, 'rgba(255,170,70,0)');
        t.context.fillStyle = g;
        t.context.fillRect(0, 0, 128, 128);
        t.refresh();
    }
    const l = s.add.image(x, y, key).setDisplaySize(r * 2, r * 2).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.28);
    c.add(l);
    s.tweens.add({ targets: l, alpha: 0.46, duration: ms, delay: (x * 7) % 400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
}

function drift(s: Phaser.Scene, c: Phaser.GameObjects.Container, x: number, y: number, dx: number, dy: number, o: { w: number; h: number; color: number; alpha: number; ms: number }): void {
    const r = s.add.rectangle(x, y, o.w, o.h, o.color).setAlpha(0);
    c.add(r);
    s.tweens.add({ targets: r, x: x + dx, y: y + dy, duration: o.ms, onComplete: () => r.destroy() });
    s.tweens.add({ targets: r, alpha: o.alpha, duration: o.ms * 0.4, yoyo: true });
}

function note(s: Phaser.Scene, c: Phaser.GameObjects.Container, x: number, y: number): void {
    if (!s.textures.exists('fxk-note')) return;
    const n = s.add.image(x + Phaser.Math.Between(-30, 30), y, 'fxk-note').setScale(6).setAlpha(0).setTint(Phaser.Utils.Array.GetRandom([0xffe08a, 0xff9ac0, 0x9ad8ff]));
    c.add(n);
    // From the guitars' heads and the cymbal, up through the sky between the players.
    s.tweens.add({ targets: n, x: n.x + Phaser.Math.Between(-25, 25), y: y - 260, duration: 2000, ease: 'Quad.easeOut', onComplete: () => n.destroy() });
    s.tweens.add({ targets: n, alpha: 1, duration: 260, delay: 160, hold: 700, yoyo: true });
}
