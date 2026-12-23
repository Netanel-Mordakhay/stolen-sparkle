import Phaser from 'phaser';
import { characterSheet } from '../assets/manifest';
import { placeholderCharacterKey, TILE, type Facing } from '../placeholder/placeholderArt';

/** Sprite origin: feet 6 px above the bottom of the 48 px frame. */
const ORIGIN_Y = 42 / 48;
/** Feet sit a little above the tile's bottom edge, so characters look centred in their tile. */
const FEET_OFFSET = TILE - 4;
export const STEP_MS = 200;
/** Running (Sir Nati and the cats): about 1.7 times as fast. Just under 7 frames, as a step ends on a whole frame (12 for walking). */
export const RUN_MS = 112;

const DELTA: Record<Facing, [number, number]> = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };

export function ahead(x: number, y: number, facing: Facing): [number, number] {
    const [dx, dy] = DELTA[facing];
    return [x + dx, y + dy];
}

export function facingBetween(fromX: number, fromY: number, toX: number, toY: number): Facing {
    if (toX > fromX) return 'east';
    if (toX < fromX) return 'west';
    return toY < fromY ? 'north' : 'south';
}

export const OPPOSITE: Record<Facing, Facing> = { south: 'north', north: 'south', east: 'west', west: 'east' };

/**
 * A character on the tile grid. Uses the real animations `<id>-walk-<facing>` / `<id>-idle-<facing>`
 * when Assets has delivered them, otherwise the placeholder drawing.
 */
export class Actor {
    readonly sprite: Phaser.GameObjects.Sprite;
    tx: number;
    ty: number;
    facing: Facing;
    moving = false;
    /** Timer for the next idle variation (yawn, hop), if this character has one. */
    private fidgetTimer?: Phaser.Time.TimerEvent;

    constructor(private readonly scene: Phaser.Scene, readonly id: string, tx: number, ty: number, facing: Facing = 'south') {
        this.tx = tx;
        this.ty = ty;
        this.facing = facing;
        const feetRow = characterSheet(id)?.feetRow;
        this.sprite = scene.add.sprite(0, 0, placeholderCharacterKey(id, facing)).setOrigin(0.5, feetRow === undefined ? ORIGIN_Y : (feetRow + 1) / 48);
        this.place(tx, ty);
        this.show(false);
    }

    /** Riders (the Volt Boys): one side-view animation for everything, flipped to look east. */
    private ride: string | null = null;
    rideOn(anim: string, scale: number, feet: number): void {
        this.ride = anim;
        this.sprite.setOrigin(0.5, feet).setScale(scale);
        this.show(false);
    }

    /** A local with loops of their own (locals.ts): which one to play, by walking and facing. */
    private own: ((walking: boolean, facing: Facing) => string) | null = null;
    useOwn(own: (walking: boolean, facing: Facing) => string, origin: [number, number]): void {
        this.own = own;
        this.sprite.setOrigin(...origin);
        this.show(false);
    }

    /** Plays one of their gestures once, then goes back to the loop. */
    playOwn(key: string): void {
        if (!this.own || this.moving || this.busy || !this.sprite.active) return;
        this.busy = true;
        const event = Phaser.Animations.Events.ANIMATION_COMPLETE_KEY + key;
        const finish = () => {
            if (this.interrupt !== finish) return;
            this.interrupt = undefined;
            this.busy = false;
            this.sprite.off(event, done);
        };
        const done = () => {
            finish();
            if (this.sprite.active) this.show(this.moving);
        };
        this.interrupt = finish;
        this.sprite.play(key).once(event, done);
    }

    place(tx: number, ty: number): void {
        this.tx = tx;
        this.ty = ty;
        this.sprite.setPosition(tx * TILE + TILE / 2, ty * TILE + FEET_OFFSET);
        this.sprite.setDepth(this.sprite.y);
    }

    face(facing: Facing): void {
        if (facing === this.facing) return;
        this.facing = facing;
        this.show(this.moving);
    }

    /** Walks one tile; resolves on arrival. */
    stepTo(tx: number, ty: number, ms = STEP_MS): Promise<void> {
        this.face(facingBetween(this.tx, this.ty, tx, ty));
        this.moving = true;
        this.sprite.anims.timeScale = ms <= RUN_MS ? STEP_MS / ms : 1;
        this.show(true);
        this.tx = tx;
        this.ty = ty;
        return new Promise((resolve) => {
            this.scene.tweens.add({
                targets: this.sprite,
                x: tx * TILE + TILE / 2,
                y: ty * TILE + FEET_OFFSET,
                duration: ms,
                onUpdate: () => this.sprite.setDepth(this.sprite.y),
                onComplete: () => {
                    this.moving = false;
                    resolve();
                }
            });
            if (!this.hasAnim('walk') && !this.hasAnim('idle')) {
                // Placeholder: a small hop per step.
                this.scene.tweens.add({ targets: this.sprite, scaleY: 0.9, duration: ms / 2, yoyo: true });
            }
        });
    }

    /** Stops the walk animation (call when no further step follows). */
    idle(): void {
        // Standing still is called every frame; it mustn't cut short a one-off (bonk, stretch, shrug).
        if (!this.moving && !this.busy) this.show(false);
    }

    private hasAnim(kind: 'walk' | 'idle'): boolean {
        return this.scene.anims.exists(`${this.id}-${kind}-${this.facing}`);
    }

    private show(walking: boolean): void {
        this.interrupt?.();
        if (!walking) this.sprite.anims.timeScale = 1;
        if (this.ride) {
            if (this.facing === 'east' || this.facing === 'west') this.sprite.setFlipX(this.facing === 'east');
            this.sprite.play(this.ride, true);
            return;
        }
        if (this.own) {
            this.sprite.play(this.own(walking, this.facing), true);
            return;
        }
        const kind = walking && this.hasAnim('walk') ? 'walk' : 'idle'; // idle-only characters slide while idling
        if (this.hasAnim(kind)) this.sprite.play(`${this.id}-${kind}-${this.facing}`, true);
        else {
            this.sprite.stop();
            this.sprite.setTexture(placeholderCharacterKey(this.id, this.facing));
        }
        if (walking) this.cancelFidget();
        else this.scheduleFidget();
    }

    private cancelFidget(): void {
        this.fidgetTimer?.remove();
        this.fidgetTimer = undefined;
    }

    /** While standing still, now and then play the idle variation once, then go back to idle. */
    private scheduleFidget(): void {
        const fidget = characterSheet(this.id)?.fidget;
        if (!fidget || this.fidgetTimer) return;
        this.fidgetTimer = this.scene.time.delayedCall(Phaser.Math.Between(...fidget.every), () => {
            this.fidgetTimer = undefined;
            const options = (Array.isArray(fidget.anim) ? fidget.anim : [fidget.anim]).filter((a) => this.scene.anims.exists(`${this.id}-${a}-${this.facing}`));
            if (this.moving || !this.sprite.active || this.busy || !options.length) return this.scheduleFidget();
            this.playOnce(Phaser.Utils.Array.GetRandom(options)).then(() => this.scheduleFidget());
        });
    }

    /** Playing a one-off animation (playOnce); fidgets wait for it. */
    busy = false;

    /**
     * Plays a one-off animation for the current facing, then returns to idle. Resolves false if there's no such
     * sheet (north for the party's variations) or the character is walking. `loops` repeats a looping one.
     */
    playOnce(anim: string, loops = 1): Promise<boolean> {
        const key = `${this.id}-${anim}-${this.facing}`;
        if (this.moving || this.busy || !this.sprite.active || !this.scene.anims.exists(key)) return Promise.resolve(false);
        this.busy = true;
        return new Promise((resolve) => {
            const event = Phaser.Animations.Events.ANIMATION_COMPLETE_KEY + key;
            const finish = (completed: boolean) => {
                if (this.interrupt !== cancel) return;
                this.interrupt = undefined;
                this.busy = false;
                this.sprite.off(event, onComplete);
                resolve(completed);
            };
            const onComplete = () => {
                finish(true);
                if (!this.moving && this.sprite.active) this.show(false);
            };
            // Walking, turning or another animation cuts it short (show() calls this).
            const cancel = () => finish(false);
            this.interrupt = cancel;
            this.sprite.play({ key, repeat: loops > 1 ? loops - 1 : undefined });
            this.sprite.once(event, onComplete);
            // A looping sheet (zoom) never completes by itself.
            const anim = this.scene.anims.get(key);
            if (anim.repeat === -1 && loops <= 1) this.scene.time.delayedCall(anim.duration, () => this.interrupt === cancel && onComplete());
        });
    }

    private interrupt?: () => void;
}
