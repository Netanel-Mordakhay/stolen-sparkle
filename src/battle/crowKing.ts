import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { fightSound } from './sounds';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { reducedMotion } from '../world/feel';
import { sideDef, sideKey, type SideAnim } from './sideArt';

/**
 * The Crow King's second stage (docs/notes/plan-gameplay.md §2): at half health his crown falls off, he gets angry and
 * throws spoons and buttons, and the last hit becomes a finishing blow by the whole party.
 * stage2 = false: the fight is as before; then set his foe_hp in battles.yaml back to 2.4 (Auto fights: 42 s so, about 69 s with it at 2.9).
 */
export const CROW_KING = {
    stage2: true,
    /** Share of his health at which the crown falls. */
    at: 0.5,
    look: 'crow_king_2',
    moves: ['spoon_storm', 'button_barrage', 'flutter_slap', 'spoon_storm'],
    speed: 1.3,
    attack: 1.1,
    /** His angry lines, each with the move it belongs to, one per turn. */
    rage: [
        { script: 'crow_king_taunt_rage_1', move: 'spoon_storm' },
        { script: 'crow_king_taunt_rage_2', move: 'button_barrage' },
        { script: 'crow_king_taunt_rage_3', move: 'dramatic_speech' }
    ]
};

const THINGS = {
    crown: { key: 'crow-crown', size: 18, frames: 8 },
    spoon_storm: { key: 'crow-spoon', size: 20, frames: 8 },
    button_barrage: { key: 'crow-button', size: 14, frames: 6 }
} as const;
const isThrown = (move: string): move is 'spoon_storm' | 'button_barrage' => move === 'spoon_storm' || move === 'button_barrage';

const FINAL_PICTURE = 'still-leap';

/** Loaded with his fight only. */
export function loadCrowKing(scene: Phaser.Scene): void {
    if (!scene.textures.exists(FINAL_PICTURE)) scene.load.image(FINAL_PICTURE, `assets/cinematics/${FINAL_PICTURE}.jpg`);
    for (const { key, size } of Object.values(THINGS)) if (!scene.textures.exists(key)) scene.load.spritesheet(key, `assets/battle/${key}.png`, { frameWidth: size, frameHeight: size });
}

const crisp = (scene: Phaser.Scene, key: string) => scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
const run = (scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig) => new Promise<void>((done) => scene.tweens.add({ ...config, onComplete: () => done(), onStop: () => done() }));

/** The crown once it is off his head. */
export class FallenCrown {
    private readonly img: Phaser.GameObjects.Image | null = null;

    constructor(private readonly scene: Phaser.Scene, private readonly head: { x: number; y: number }, private readonly floor: { x: number; y: number }, scale: number, depth: number) {
        const { key } = THINGS.crown;
        if (!scene.textures.exists(key)) return;
        crisp(scene, key);
        this.img = scene.add.image(head.x, head.y, key, 0).setScale(scale).setDepth(depth);
    }

    private spin(turns: number, ms: number): void {
        const at = { f: 0 };
        const { frames } = THINGS.crown;
        this.scene.tweens.add({ targets: at, f: turns * frames, duration: ms, onUpdate: () => this.img?.active && this.img.setFrame(Math.floor(at.f) % frames) });
    }

    /** Up, down, two bounces, and a roll across the floor. */
    async fall(): Promise<void> {
        const { img, scene, head, floor } = this;
        if (!img) return;
        if (reducedMotion()) return void img.setPosition(floor.x, floor.y);
        this.spin(4, 1250);
        scene.tweens.add({ targets: img, x: floor.x, duration: 1250, ease: 'Sine.easeOut' });
        await run(scene, { targets: img, y: head.y - 90, duration: 220, ease: 'Quad.easeOut' });
        await run(scene, { targets: img, y: floor.y, duration: 380, ease: 'Quad.easeIn' });
        if (!fightSound(scene, 'crow_king.crown-bounce')) playSfx(scene, 'hit-weak');
        await run(scene, { targets: img, y: floor.y - 70, duration: 150, yoyo: true, ease: 'Quad.easeOut' });
        if (!fightSound(scene, 'crow_king.crown-bounce', 0.6)) playSfx(scene, 'hit-weak', 0.5);
        fightSound(scene, 'crow_king.crown-roll');
        await run(scene, { targets: img, y: floor.y - 22, duration: 100, yoyo: true, ease: 'Quad.easeOut' });
        img.setFrame(0);
    }

    /** Back onto his head, where his own picture takes over. */
    async back(): Promise<void> {
        const { img, scene, head } = this;
        if (!img) return;
        fightSound(scene, 'crow_king.crown-back');
        if (!reducedMotion()) {
            this.spin(1, 420);
            scene.tweens.add({ targets: img, x: head.x, duration: 420 });
            await run(scene, { targets: img, y: head.y - 60, duration: 280, ease: 'Quad.easeOut' });
            await run(scene, { targets: img, y: head.y, duration: 140, ease: 'Quad.easeIn' });
        }
        img.destroy();
    }

    fade(): void {
        if (this.img?.active) this.scene.tweens.add({ targets: this.img, alpha: 0, duration: 300, onComplete: () => this.img?.destroy() });
    }
}

/** Spoons or buttons, thrown in an arc. Resolves as the first one lands; null when the move isn't one of these. */
export function throwThings(scene: Phaser.Scene, move: string, from: { x: number; y: number }, to: { x: number; y: number }, scale?: number): Promise<void> | null {
    if (!isThrown(move)) return null;
    const { key, frames } = THINGS[move];
    if (!scene.textures.exists(key) || reducedMotion()) return Promise.resolve();
    crisp(scene, key);
    const spoons = move === 'spoon_storm';
    const n = spoons ? 9 : 18;
    return new Promise((landed) => {
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, landed);
        for (let i = 0; i < n; i++) {
            const img = scene.add.image(from.x, from.y, key, i % frames).setScale(scale ?? (spoons ? 4 : 3)).setDepth(1425).setVisible(false);
            const end = { x: to.x + Phaser.Math.Between(-70, 70), y: to.y + Phaser.Math.Between(-80, 80) };
            const high = Phaser.Math.Between(90, spoons ? 260 : 180);
            const at = { k: 0 };
            scene.tweens.add({
                targets: at,
                k: 1,
                delay: i * (spoons ? 55 : 30),
                duration: 380,
                onUpdate: () => {
                    const k = at.k;
                    img.setVisible(true).setPosition(from.x + (end.x - from.x) * k, from.y + (end.y - from.y) * k - high * 4 * k * (1 - k));
                    img.setFrame((i + Math.floor(k * frames * 1.5)) % frames);
                },
                onComplete: () => {
                    if (i === 0) landed();
                    if (i % 4 === 0) playSfx(scene, 'hit-weak', 0.35);
                    scene.tweens.add({ targets: img, x: end.x + Phaser.Math.Between(-130, 130), y: to.y + 150, alpha: 0, duration: 420, ease: 'Quad.easeIn', onComplete: () => img.destroy() });
                }
            });
        }
    });
}

/** The three of them, each in a slanted panel with the pose of their last blow. */
const PANELS: { id: string; anim: SideAnim; frame: number; scale: number; colour: number; light: number }[] = [
    { id: 'linux', anim: 'attack', frame: 0.5, scale: 11, colour: 0xc98a1e, light: 0xffd76a },
    { id: 'grace', anim: 'attack', frame: 0.5, scale: 11, colour: 0x5a5498, light: 0xa39de0 },
    { id: 'nati', anim: 'attack', frame: 0.6, scale: 10, colour: 0xa83a34, light: 0xff9468 }
];
const BAND = { top: 290, bottom: 960, gap: 16, lean: 90 };

/** The finishing blow's panels: they slam in one by one and stay until leave(). Under the banner, over the stage. */
export function finishPanels(scene: Phaser.Scene): { leave: () => Promise<void> } {
    const still = reducedMotion();
    const root = scene.add.container(0, 0).setDepth(1850);
    root.add(scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x07060f, 0.6).setOrigin(0));
    const w = (GAME_WIDTH + 2 * BAND.lean) / PANELS.length;
    const h = BAND.bottom - BAND.top;
    PANELS.forEach((p, i) => {
        const cx = -BAND.lean + w * (i + 0.5);
        const box = scene.add.container(cx, BAND.top + h / 2);
        const corners = (pad: number) => {
            const x = w / 2 - BAND.gap / 2 - pad;
            const y = h / 2 - pad;
            return [{ x: -x + BAND.lean / 2, y: -y }, { x: x + BAND.lean / 2, y: -y }, { x: x - BAND.lean / 2, y }, { x: -x - BAND.lean / 2, y }];
        };
        const g = scene.add.graphics().fillStyle(0xfff6e0).fillPoints(corners(0), true).fillStyle(p.colour).fillPoints(corners(8), true);
        // Rays from the middle, cut off at the panel's edge by drawing only short ones.
        g.fillStyle(p.light, 0.35);
        for (let r = 0; r < 12; r++) {
            const a = (r / 12) * Math.PI * 2;
            const reach = Math.min(w / 2 - 70, h / 2 - 20);
            g.fillTriangle(0, 0, Math.cos(a) * reach, Math.sin(a) * reach, Math.cos(a + 0.22) * reach, Math.sin(a + 0.22) * reach);
        }
        box.add(g);
        const def = sideDef(scene, p.id, p.anim);
        if (def) box.add(scene.add.image(0, 40, sideKey(p.id, p.anim), Math.min(def.frames - 1, def.hitFrame ?? Math.floor(def.frames * p.frame))).setScale(p.scale));
        root.add(box);
        if (still) return;
        const from = i % 2 ? GAME_HEIGHT + h : -h;
        box.setY(from);
        scene.tweens.add({
            targets: box,
            y: BAND.top + h / 2,
            delay: i * 170,
            duration: 170,
            ease: 'Quad.easeIn',
            onComplete: () => {
                if (!fightSound(scene, 'crow_king.slam')) playSfx(scene, 'hit-super');
                scene.cameras.main.shake(110, 0.006);
            }
        });
    });
    if (still) scene.tweens.add({ targets: root.setAlpha(0), alpha: 1, duration: 200 });
    return {
        leave: async () => {
            if (root.active) await run(scene, { targets: root, alpha: 0, duration: still ? 200 : 110 });
            root.destroy();
        }
    };
}

/** The last hit, painted (Cinematics): a flash, the picture rushing closer for a moment, a flash, gone. Its 8 MB are freed at once. Skipped if it didn't load. */
export async function finalPicture(scene: Phaser.Scene): Promise<void> {
    if (!scene.textures.exists(FINAL_PICTURE)) return;
    const still = reducedMotion();
    const img = scene.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, FINAL_PICTURE).setDepth(3000);
    const fit = Math.max(GAME_WIDTH / img.width, GAME_HEIGHT / img.height);
    img.setScale(fit);
    if (still) {
        await run(scene, { targets: img.setAlpha(0), alpha: 1, duration: 200 });
        await run(scene, { targets: img, alpha: 0, delay: 1300, duration: 200 });
        img.destroy();
        scene.textures.remove(FINAL_PICTURE);
        return;
    }
    const flash = scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0xfff6e0).setOrigin(0).setDepth(3001);
    if (!fightSound(scene, 'crow_king.finish')) playSfx(scene, 'hit-super');
    scene.cameras.main.shake(160, 0.008);
    scene.tweens.add({ targets: flash, alpha: 0, duration: 220 });
    await run(scene, { targets: img, scale: fit * 1.1, duration: 1300, ease: 'Quad.easeOut' });
    await run(scene, { targets: flash, alpha: 1, duration: 90 });
    img.destroy();
    scene.textures.remove(FINAL_PICTURE);
    scene.tweens.add({ targets: flash, alpha: 0, duration: 200, onComplete: () => flash.destroy() });
}
