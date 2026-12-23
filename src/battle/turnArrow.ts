import Phaser from 'phaser';
import { reducedMotion } from '../world/feel';

/**
 * The arrow over whoever's turn it is (Netanel's note 2): gold for the party, red for a foe. It stays up through the
 * whole turn, choosing and acting alike, and follows them about.
 * on = false: no arrow, as before.
 */
export const TURN_ARROW = {
    on: true,
    /** Screen pixels per art pixel: the scene look's grid. */
    pixel: 6,
    /** How far it bobs, in art pixels, and how often it steps. */
    bob: 2,
    stepMs: 130,
    party: { light: '#fff3b0', fill: '#ffd35c', dark: '#c98a1e' },
    foe: { light: '#ffc0b0', fill: '#f2604c', dark: '#a82c2c' }
};

/** o outline, l light, f fill, d dark. */
const ART = [
    '....ooooooo....',
    '....olfffdo....',
    '....olfffdo....',
    '....olfffdo....',
    'ooooolfffdooooo',
    'olllffffffffddo',
    '.olfffffffffdo.',
    '..olfffffffdo..',
    '...olfffffdo...',
    '....olfffdo....',
    '.....olfdo.....',
    '......odo......',
    '.......o.......'
];
const W = ART[0].length;
const H = ART.length;
/** Two foes have a speech bubble or sound waves over their heads: the arrow goes beside those (from the feet), not up behind the message. */
export const ARROW_AT: Record<string, { x: number; y: number }> = { exam_week: { x: -118, y: -318 }, night_siren: { x: -28, y: -322 } };
/** Its size on screen with the bob: the room it needs over a head. */
export const TURN_ARROW_WIDE = W * TURN_ARROW.pixel;
export const TURN_ARROW_ROOM = TURN_ARROW.on ? (H + TURN_ARROW.bob) * TURN_ARROW.pixel : 0;

function texture(scene: Phaser.Scene, side: 'party' | 'foe'): string {
    const key = `turn-arrow-${side}`;
    if (scene.textures.exists(key)) return key;
    const c = scene.textures.createCanvas(key, W, H);
    if (!c) return key;
    const ink: Record<string, string> = { o: '#120c18', l: TURN_ARROW[side].light, f: TURN_ARROW[side].fill, d: TURN_ARROW[side].dark };
    ART.forEach((row, y) =>
        [...row].forEach((p, x) => {
            if (!ink[p]) return;
            c.context.fillStyle = ink[p];
            c.context.fillRect(x, y, 1, 1);
        })
    );
    c.refresh();
    c.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}

export class TurnArrow {
    private readonly img: Phaser.GameObjects.Image;
    private spot: (() => { x: number; y: number }) | null = null;
    private since = 0;

    constructor(private readonly scene: Phaser.Scene) {
        this.img = scene.add.image(0, 0, texture(scene, 'party')).setOrigin(0.5, 1).setScale(TURN_ARROW.pixel).setDepth(1960).setVisible(false);
        // After the tweens and the animations, so it never trails behind a jump.
        scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.follow, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.follow, this));
    }

    /** spot: where its point goes, asked every frame. */
    show(side: 'party' | 'foe', spot: () => { x: number; y: number }): void {
        this.img.setTexture(texture(this.scene, side)).setVisible(true);
        this.spot = spot;
        this.since = this.scene.time.now;
        this.follow();
    }

    hide(): void {
        this.spot = null;
        this.img.setVisible(false);
    }

    private follow(): void {
        if (!this.spot || !this.img.active) return;
        const { x, y } = this.spot();
        const { pixel, bob, stepMs } = TURN_ARROW;
        const ms = this.scene.time.now - this.since;
        // Drops in over the new one, then bobs in whole art pixels.
        const drop = Math.max(0, 1 - ms / 140) * 8;
        const n = Math.floor(ms / stepMs) % (bob * 2);
        const up = reducedMotion() ? 0 : Math.round(drop + (n <= bob ? n : bob * 2 - n));
        this.img.setPosition(Math.round(x), Math.round(y) - up * pixel);
    }
}
