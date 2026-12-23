import Phaser from 'phaser';
import { GAME_WIDTH } from '../config';
import { reducedMotion } from '../world/feel';

/**
 * The Red Dot in a fight: a laser pointer's dot on the ground, with its beam coming from somewhere off screen.
 * Drawn above the stage's time-of-day tint, so it stays bright red at night. The cats can't leave it alone: they
 * turn after it and pounce where it just was.
 */
const DEPTH = 950; // over the area's tint and atmosphere (900, 910), under names and text
const RED = 0xff1a1a;
/** Where the pointer is held: past the top right corner. */
const HAND = { x: GAME_WIDTH + 60, y: -40 };
/** How far it roams from its spot, and how often it runs over to the cats. */
const ROAM = { x: 190, y: 46, toCats: 0.3 };
export const LASER_ROAM = ROAM.x;

interface Cat {
    sprite: Phaser.GameObjects.Sprite;
    home: { x: number; y: number };
    /** The way its art faces untouched. */
    flip: boolean;
    out: boolean;
}

export class LaserDot {
    readonly at: { x: number; y: number };
    private readonly beam: Phaser.GameObjects.Graphics;
    private readonly halo: Phaser.GameObjects.Image;
    private readonly core: Phaser.GameObjects.Graphics;
    private cats: Cat[] = [];
    private free: Cat[] = [];
    private held = true;
    private wait = 0;
    private clock = 0;
    private on = true;
    private readonly still = reducedMotion();

    constructor(private readonly scene: Phaser.Scene, private readonly home: { x: number; y: number }, glowKey: string) {
        this.at = this.still ? { ...home } : { x: GAME_WIDTH + 80, y: home.y - 60 };
        this.beam = scene.add.graphics().setDepth(DEPTH);
        this.halo = scene.add.image(0, 0, glowKey).setTint(RED).setDepth(DEPTH);
        this.core = scene.add.graphics().setDepth(DEPTH + 1);
        this.draw();
    }

    watch(cats: { sprite: Phaser.GameObjects.Sprite; home: { x: number; y: number } }[]): void {
        this.cats = cats.map((c) => ({ ...c, flip: c.sprite.flipX, out: false }));
    }

    /** Lets it play, with the cats listed free to chase it. */
    play(sprites: Phaser.GameObjects.Sprite[]): void {
        if (!this.on) return;
        this.held = false;
        this.free = this.still ? [] : this.cats.filter((c) => sprites.includes(c.sprite));
    }

    /** The cats come back to their places, ready for a turn. */
    async calm(): Promise<void> {
        const back = this.free;
        this.free = [];
        const away = back.filter((c) => c.out);
        for (const c of back) {
            if (c.out) this.scene.tweens.killTweensOf(c.sprite);
            c.out = false;
            c.sprite.setFlipX(c.flip).setAngle(0);
        }
        if (away.length) await Promise.all(away.map((c) => this.tween({ targets: c.sprite, x: c.home.x, y: c.home.y, duration: 120 })));
    }

    /** Runs to a point and stays there until play(). */
    hold(x: number, y: number, ms = 150): Promise<void> {
        this.held = true;
        return this.run(x, y, ms);
    }

    holdHome(): Promise<void> {
        return this.hold(this.home.x, this.home.y);
    }

    /** Skips away from a paw. */
    dodge(): void {
        if (!this.still) void this.run(this.at.x + Phaser.Math.Between(260, 380), this.home.y + Phaser.Math.Between(-30, 30), 110);
    }

    /** Somebody lets go of the button. */
    clickOff(): void {
        this.on = false;
        this.held = true;
        void this.calm();
        this.scene.tweens.killTweensOf(this.at);
        for (const o of [this.beam, this.halo, this.core]) o.setVisible(false);
    }

    /** How far its name plate should be from home (it follows, but never over to the party). */
    get plateShift(): number {
        return Phaser.Math.Clamp(this.at.x - this.home.x, -ROAM.x, ROAM.x);
    }

    update(delta: number): void {
        if (!this.on) return;
        const ms = delta * this.scene.tweens.timeScale;
        this.clock += ms;
        this.draw();
        for (const c of this.free) {
            const dx = this.at.x - c.sprite.x;
            if (Math.abs(dx) > 30) c.sprite.setFlipX(dx < 0 ? !c.flip : c.flip);
            // Crouching toward it: a little lean, more the closer it is.
            if (!c.out) c.sprite.setAngle(Phaser.Math.Clamp(1600 / dx, -7, 7));
        }
        if (this.held || this.still) return;
        this.wait -= ms;
        if (this.wait > 0) return;
        this.wait = Phaser.Math.Between(420, 900);
        const prey = { ...this.at };
        const cat = Phaser.Utils.Array.GetRandom(this.free.filter((c) => !c.out)) as Cat | null;
        if (cat && Math.random() < ROAM.toCats) {
            const side = Math.random() < 0.35 ? -1 : 1;
            void this.run(cat.home.x + side * Phaser.Math.Between(110, 190), cat.home.y + Phaser.Math.Between(-12, 16));
        } else void this.run(this.home.x + Phaser.Math.Between(-ROAM.x, ROAM.x), this.home.y + Phaser.Math.Between(-ROAM.y, ROAM.y));
        // The cat nearest to where it just was lands on empty ground.
        const near = this.free.filter((c) => !c.out && Math.abs(prey.x - c.home.x) < 240).sort((a, b) => Math.abs(prey.x - a.home.x) - Math.abs(prey.x - b.home.x))[0];
        if (near) void this.pounce(near, prey);
    }

    private async pounce(c: Cat, spot: { x: number; y: number }): Promise<void> {
        c.out = true;
        const s = c.sprite;
        const gone = () => !c.out || !s.active;
        const top = Math.min(c.home.y, spot.y) - 70;
        s.setAngle(0);
        await this.tween({ targets: s, x: (c.home.x + spot.x) / 2, y: top, duration: 130, ease: 'Quad.easeOut' });
        if (gone()) return;
        await this.tween({ targets: s, x: spot.x, y: spot.y, duration: 120, ease: 'Quad.easeIn' });
        if (gone()) return;
        await new Promise<void>((r) => this.scene.time.delayedCall(420, r)); // where did it go?
        if (gone()) return;
        await this.tween({ targets: s, x: c.home.x, y: c.home.y, duration: 320, ease: 'Sine.easeInOut' });
        if (!gone()) c.out = false;
    }

    private run(x: number, y: number, ms = Phaser.Math.Between(90, 170)): Promise<void> {
        this.scene.tweens.killTweensOf(this.at);
        if (this.still) ms = 1;
        return this.tween({ targets: this.at, x, y, duration: ms, ease: 'Quad.easeInOut' });
    }

    private tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
        return new Promise((resolve) => this.scene.tweens.add({ ...config, onComplete: () => resolve(), onStop: () => resolve() }));
    }

    private draw(): void {
        // A hand is never quite steady.
        const x = this.at.x + (this.still ? 0 : Math.sin(this.clock / 61) * 2.5);
        const y = this.at.y + (this.still ? 0 : Math.sin(this.clock / 83) * 1.5);
        const beat = this.still ? 1 : 0.94 + Math.sin(this.clock / 47) * 0.06;
        this.beam.clear();
        this.beam.lineStyle(7, RED, 0.12).lineBetween(HAND.x, HAND.y, x, y);
        this.beam.lineStyle(2, 0xff4a4a, 0.6 * beat).lineBetween(HAND.x, HAND.y, x, y);
        this.halo.setPosition(x, y).setDisplaySize(190 * beat, 104 * beat);
        this.core.clear();
        this.core.fillStyle(RED, 1).fillEllipse(x, y, 40, 26);
        this.core.fillStyle(0xff8a80, 1).fillEllipse(x, y, 22, 14);
        this.core.fillStyle(0xffffff, 1).fillEllipse(x, y, 11, 7);
    }
}
