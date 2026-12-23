import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { playMusic, stopMusic } from '../audio/music';
import { MAP_MUSIC, MUSIC } from '../assets/manifest';
import type { Actor } from './Actor';
import { reducedMotion } from './feel';
import { actorFx } from './fxKit';

/** Round 3 set pieces on the map. false = the plain text version. */
export const STAGE = { band: true, beam: true };

/** Who plays what (Assets: characters/<key>.png, 9 frames of 64 × 64, facing south, feet at row 56). */
export const BAND_ART = { nati: 'nati-guitar-south', eli: 'eli-guitar-south', yonatan: 'yonatan-drums-south' } as const;
export type Player = keyof typeof BAND_ART;

/**
 * The jam in Be'er Sheva: Johnny always sits at his drums; in `band_join` Sir Nati and Eli pick up guitars, and riff,
 * drum fill and riff play one after another (all three are in the same key and tempo) while the town's music waits.
 */
export class Band {
    private readonly on = new Map<Player, Phaser.GameObjects.Sprite>();
    private readonly timers: Phaser.Time.TimerEvent[] = [];
    private jamming = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly mapId: string,
        private readonly actor: (id: Player) => Actor | undefined
    ) {
        this.show('yonatan', false);
    }

    /** The playing sprite stands in for the walking one. */
    private show(id: Player, playing: boolean): void {
        const key = BAND_ART[id];
        const a = this.actor(id);
        if (!STAGE.band || !a || !this.scene.textures.exists(key)) return;
        let s = this.on.get(id);
        if (!s) {
            s = this.scene.add.sprite(a.sprite.x, a.sprite.y, key, 0).setOrigin(0.5, 56 / 64).setDepth(a.sprite.y);
            this.on.set(id, s);
            a.sprite.setAlpha(0);
        }
        if (!this.scene.anims.exists(key)) this.scene.anims.create({ key, frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 8 }), frameRate: 9, repeat: -1 });
        if (playing && !reducedMotion()) s.play(key);
        else s.stop().setFrame(0);
    }

    /** `recordings` false: the playable jam (src/world/jam.ts) makes the sound and calls `beat`. */
    start(recordings = true): void {
        if (this.jamming) return;
        this.jamming = true;
        stopMusic(300);
        for (const id of ['nati', 'eli', 'yonatan'] as Player[]) this.show(id, true);
        if (!recordings) return;
        let at = 250;
        for (const [name, ms] of [['riff-1', 3300], ['drum-fill', 2900], ['riff-2', 2800]] as const) {
            this.timers.push(this.scene.time.delayedCall(at, () => playSfx(this.scene, name, 0.9)));
            // Notes keep rising from whatever is being played.
            for (let ms2 = 0; ms2 < ms - 400; ms2 += 950)
                this.timers.push(this.scene.time.delayedCall(at + ms2, () => [...this.on.values()].forEach((s) => void actorFx(this.scene, s, 'notes', { from: { x: 20, y: 22 } }))));
            at += ms;
        }
    }

    /** A note was hit: it rises from whoever plays, from everyone in a good streak. */
    beat(streak: number): void {
        for (const [id, s] of this.on) if (id === 'nati' || streak >= 4) void actorFx(this.scene, s, 'notes', { from: { x: 20, y: 22 } });
    }

    stop(): void {
        if (!this.jamming) return;
        this.jamming = false;
        this.timers.splice(0).forEach((t) => t.remove());
        for (const name of ['riff-1', 'drum-fill', 'riff-2']) this.scene.sound.stopByKey(`sfx-${name}`);
        for (const id of ['nati', 'eli'] as Player[]) {
            this.on.get(id)?.destroy();
            this.on.delete(id);
            this.actor(id)?.sprite.setAlpha(1);
        }
        this.show('yonatan', false);
        const music = MAP_MUSIC[this.mapId];
        if (music) playMusic(this.scene, MUSIC[music], 1500);
    }

    destroy(): void {
        this.timers.splice(0).forEach((t) => t.remove());
        this.on.forEach((s) => s.destroy());
        this.on.clear();
    }
}

/** The laser's thin beam, from off the right edge of the screen to the dot. Drawn new every frame, because the dot never rests. */
export class LaserBeam {
    private readonly g: Phaser.GameObjects.Graphics;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly dot: () => Phaser.GameObjects.Sprite | null,
        /** Where a ground point is drawn (the 2.5D view moves it). */
        private readonly drawnAt: (x: number, y: number) => [number, number]
    ) {
        this.g = scene.add.graphics().setDepth(140000);
    }

    update(): void {
        this.g.clear();
        const d = this.dot();
        if (!STAGE.beam || !d?.active || !d.visible) return;
        const [x, y] = this.drawnAt(d.x, d.y);
        const view = this.scene.cameras.main.worldView;
        const [fx, fy] = [view.right + 30, view.top + view.height * 0.12];
        this.g.lineStyle(3, 0xff0000, 0.2).lineBetween(fx, fy, x, y - 12);
        this.g.lineStyle(1, 0xff1010, 0.75).lineBetween(fx, fy, x, y - 12);
    }

    destroy(): void {
        this.g.destroy();
    }
}
