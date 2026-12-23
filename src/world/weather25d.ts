import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { reducedMotion } from './feel';
import type { Weather } from './depth25d';
import { DEPTH_HAZE } from './lighting25d';

/**
 * Weather per area for the 2.5D view (round 2, item 10e). Everything is screen-space and cheap:
 * - mist: a pale fog that thickens toward the far edge, plus big soft puffs drifting slowly sideways (the harbour);
 * - heat: a warm haze at the far edge, and a shimmer amount the camera pass turns into a gentle wobble (the dunes);
 * - wind: dark feathers tumbling across the screen on gusts (the tower).
 * Reduced motion keeps only the still layers.
 */
export class Weather25D {
    private readonly objects: Phaser.GameObjects.GameObject[] = [];
    private readonly puffs: { img: Phaser.GameObjects.Image; x: number; y: number; v: number; k: number }[] = [];
    private readonly feathers: { img: Phaser.GameObjects.Image; x: number; y: number; vx: number; vy: number; spin: number; phase: number }[] = [];
    private readonly far: [Phaser.GameObjects.Image, number][] = [];
    private time = 0;
    private lastCam = { x: NaN, y: NaN };
    /** Heat shimmer strength for the camera pass (0 = none). */
    shimmer = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        readonly kind: Weather,
        private readonly strength: number,
        private readonly interior: boolean
    ) {
        const still = reducedMotion();
        if (kind === 'mist') {
            this.objects.push(this.farGradient('wx-mist-far', [214, 222, 232], 0.55 * strength, 0.62));
            if (!still) for (let i = 0; i < Math.round(7 * strength + 1); i++) this.addPuff(i);
        } else if (kind === 'heat') {
            this.objects.push(this.farGradient('wx-heat-far', [255, 236, 196], 0.32 * strength, 0.45));
            this.shimmer = still ? 0 : strength;
        } else if (kind === 'wind') {
            if (!still) for (let i = 0; i < Math.round((interior ? 10 : 18) * strength + 2); i++) this.addFeather(i);
        }
    }

    destroy(): void {
        this.objects.forEach((o) => o.destroy());
    }

    /** A screen-space image (scroll factor 0, so the camera zoom is undone about the screen centre). */
    private screenImage(key: string): Phaser.GameObjects.Image {
        const z = this.scene.cameras.main.zoom;
        const img = this.scene.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, key).setScrollFactor(0).setDepth(200000);
        img.setScale(1 / z);
        this.objects.push(img);
        return img;
    }

    private toView(img: Phaser.GameObjects.Image, sx: number, sy: number): void {
        const z = this.scene.cameras.main.zoom;
        img.setPosition(GAME_WIDTH / 2 + (sx - GAME_WIDTH / 2) / z, GAME_HEIGHT / 2 + (sy - GAME_HEIGHT / 2) / z);
    }

    /** A colour fading from `alpha` at the top of the screen to nothing at `reach` (fraction of the height). */
    private farGradient(key: string, rgb: [number, number, number], alpha: number, reach: number): Phaser.GameObjects.Image {
        if (!this.scene.textures.exists(key)) {
            const tex = this.scene.textures.createCanvas(key, 4, 256)!;
            const ctx = tex.getContext();
            const g = ctx.createLinearGradient(0, 0, 0, 256);
            g.addColorStop(0, `rgba(${rgb.join(',')},1)`);
            g.addColorStop(0.55, `rgba(${rgb.join(',')},0.35)`);
            g.addColorStop(1, `rgba(${rgb.join(',')},0)`);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 4, 256);
            tex.refresh();
        }
        const img = this.screenImage(key).setOrigin(0.5, 0).setAlpha(alpha).setDepth(DEPTH_HAZE);
        this.far.push([img, reach]);
        this.objects.pop();
        return img;
    }

    private addPuff(i: number): void {
        const key = 'wx-puff';
        if (!this.scene.textures.exists(key)) {
            const tex = this.scene.textures.createCanvas(key, 256, 128)!;
            const ctx = tex.getContext();
            const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
            g.addColorStop(0, 'rgba(230,236,244,0.9)');
            g.addColorStop(1, 'rgba(230,236,244,0)');
            ctx.setTransform(2, 0, 0, 1, 0, 0); // a wide, flat puff
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 128, 128);
            tex.refresh();
        }
        const img = this.screenImage(key).setAlpha(0.1 + 0.08 * Math.random());
        const z = this.scene.cameras.main.zoom;
        img.setScale((2.2 + Math.random() * 1.8) / z);
        this.puffs.push({ img, x: Math.random() * (GAME_WIDTH + 800) - 400, y: 120 + i * 120 + Math.random() * 60, v: 14 + Math.random() * 20, k: 0.3 + Math.random() * 0.5 });
    }

    private addFeather(i: number): void {
        const key = 'wx-feather';
        if (!this.scene.textures.exists(key)) {
            const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
            g.fillStyle(0x15121c, 1);
            g.fillEllipse(12, 5, 22, 7);
            g.fillStyle(0x2a2436, 1);
            g.fillEllipse(10, 4, 12, 3);
            g.lineStyle(1, 0x0a080e, 1);
            g.lineBetween(0, 5, 24, 5);
            g.generateTexture(key, 25, 10);
            g.destroy();
        }
        const img = this.screenImage(key);
        const z = this.scene.cameras.main.zoom;
        img.setScale((1.6 + Math.random() * 1.6) / z).setAlpha(0.85);
        this.feathers.push({
            img,
            x: Math.random() * GAME_WIDTH,
            y: Math.random() * GAME_HEIGHT,
            vx: (this.interior ? 90 : 220) + Math.random() * 160,
            vy: 30 + Math.random() * 60,
            spin: (Math.random() - 0.5) * 6,
            phase: i * 1.7
        });
    }

    /** Per frame: delta in ms, and the camera centre in screen pixels (for a little parallax). */
    update(delta: number, camX: number, camY: number): void {
        const dt = delta / 1000;
        this.time += dt;
        const dx = Number.isNaN(this.lastCam.x) ? 0 : camX - this.lastCam.x;
        const dy = Number.isNaN(this.lastCam.y) ? 0 : camY - this.lastCam.y;
        this.lastCam.x = camX;
        this.lastCam.y = camY;
        const z = this.scene.cameras.main.zoom;
        for (const [img, reach] of this.far) img.setDisplaySize(GAME_WIDTH / z, (GAME_HEIGHT * reach) / z).setPosition(GAME_WIDTH / 2, GAME_HEIGHT / 2 - GAME_HEIGHT / 2 / z);
        for (const p of this.puffs) {
            p.x += p.v * dt - dx * p.k;
            p.y -= dy * p.k * 0.5;
            if (p.x > GAME_WIDTH + 500) p.x = -500;
            if (p.x < -500) p.x = GAME_WIDTH + 500;
            this.toView(p.img, p.x, p.y);
        }
        // Gusts: the wind swells and drops over a few seconds.
        const gust = 0.55 + 0.45 * Math.sin(this.time * 0.7) * Math.sin(this.time * 0.23 + 1);
        for (const f of this.feathers) {
            f.x += (f.vx * gust * this.strength + 20) * dt - dx * 1.2;
            f.y += (f.vy + Math.sin(this.time * 2.4 + f.phase) * 80) * dt - dy * 1.2;
            if (f.x > GAME_WIDTH + 40) {
                f.x = -40;
                f.y = Math.random() * GAME_HEIGHT * 0.8;
            }
            if (f.x < -60) f.x = GAME_WIDTH + 40;
            if (f.y > GAME_HEIGHT + 30) f.y = -30;
            if (f.y < -40) f.y = GAME_HEIGHT;
            f.img.rotation += f.spin * dt * gust;
            this.toView(f.img, f.x, f.y);
        }
    }
}
