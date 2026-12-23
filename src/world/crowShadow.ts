import Phaser from 'phaser';
import { playBark, playSfx } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { reducedMotion } from './feel';
import { featherArt, pixelArt } from './nastia';

/**
 * The Crow King passes overhead: a big crowned shadow sweeps over the picture, he caws, and one black feather drifts down
 * and stays. Four times before the tower: triggers with a script named crow_shadow_<n> (worldMaps.ts), so only while the
 * player walks freely, never in a talk. CROW_SHADOW.on = false: only Story's lines play.
 */
export const CROW_SHADOW = { on: true };
export const isCrowShadow = (script: unknown) => String(script ?? '').startsWith('crow_shadow_');

const COLORS = { k: '#0a0814' };
const UP = [
    '......................k.k.k.............',
    '......................kkkkk.............',
    '..kk..................kkkkk.......kk....',
    '..kkkk...............kkkkkkk....kkkk....',
    '...kkkkk.............kkkkkkkkk.kkkkk....',
    '....kkkkkkk..........kkkkkkk.kkkkkk.....',
    '.....kkkkkkkkk.......kkkkkkkkkkkkk......',
    '......kkkkkkkkkkk...kkkkkkkkkkkkk.......',
    '........kkkkkkkkkkkkkkkkkkkkkkk.........',
    '...........kkkkkkkkkkkkkkkkk............',
    '..kkkk..kkkkkkkkkkkkkkkkk...............',
    '.kkkkkkkkkkkkkkkkkkkkk..................',
    'kkkkkkkkkkkkk...kkk.....................',
    '.kkk.kkk................................'
];
const DOWN = [
    '......................k.k.k.............',
    '......................kkkkk.............',
    '......................kkkkk.............',
    '.....................kkkkkkk............',
    '.....................kkkkkkkkk..........',
    '..................kkkkkkkkkk............',
    '...........kkkkkkkkkkkkkkkkkkk..........',
    '..kkkk..kkkkkkkkkkkkkkkkkkkkkkkk........',
    '.kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk......',
    'kkkkkkkkkkkkkkkkkkkkkkk..kkkkkkkkkkk....',
    '.kkk.kkk..kkkkkkkkkk.......kkkkkkkkk....',
    '.........kkkkkkkk.............kkkkkkk...',
    '.........kkkkk...................kkkk...',
    '.........kkk.......................kk...'
];

/** Resolves when he is gone (about 1.7 s). `to` = where the feather lands, in world pixels. */
export async function flyCrowShadow(scene: Phaser.Scene, to: { x: number; y: number }): Promise<void> {
    if (!CROW_SHADOW.on) return;
    playSfx(scene, 'pigeon-wings', 0.5);
    scene.time.delayedCall(380, () => playBark(scene, 'crow_king'));
    const feather = scene.add.image(to.x, to.y, featherArt(scene)).setOrigin(0.5, 1).setDepth(to.y).setData('groundY', to.y);
    if (reducedMotion()) {
        feather.setAlpha(0);
        scene.tweens.add({ targets: feather, alpha: 1, duration: 500 });
        return new Promise((done) => void scene.time.delayedCall(1100, done));
    }
    const zoom = scene.cameras.main.zoom;
    const frames = [pixelArt(scene, 'crow-shadow-up', UP, COLORS), pixelArt(scene, 'crow-shadow-down', DOWN, COLORS)];
    // In screen pixels, over the whole picture like a shadow on a wall: scroll factor 0 is still zoomed about the middle.
    const bird = scene.add.image(0, 0, frames[0]).setScrollFactor(0).setDepth(299000).setAlpha(0).setScale(17 / zoom);
    const at = { t: 0 };
    const place = () => {
        const x = Phaser.Math.Linear(-420, GAME_WIDTH + 420, at.t);
        const y = Phaser.Math.Linear(GAME_HEIGHT * 0.3, GAME_HEIGHT * 0.62, at.t) + Math.sin(at.t * Math.PI) * 90;
        bird.setPosition(GAME_WIDTH / 2 + (x - GAME_WIDTH / 2) / zoom, GAME_HEIGHT / 2 + (y - GAME_HEIGHT / 2) / zoom);
        bird.setTexture(frames[Math.floor(at.t * 9) % 2]).setAlpha(0.46 * Math.min(1, Math.sin(at.t * Math.PI) * 3));
    };
    place();
    feather.setPosition(to.x - 26, to.y - 130).setAlpha(0);
    scene.tweens.add({ targets: feather, alpha: 1, duration: 200, delay: 650 });
    scene.tweens.add({ targets: feather, y: to.y, duration: 1500, delay: 650, ease: 'Sine.easeIn' });
    scene.tweens.add({ targets: feather, x: to.x + 14, angle: 24, duration: 380, delay: 650, yoyo: true, repeat: 1, ease: 'Sine.easeInOut', onComplete: () => feather.active && feather.setX(to.x).setAngle(0) });
    await new Promise<void>((done) => scene.tweens.add({ targets: at, t: 1, duration: 1500, ease: 'Sine.easeInOut', onUpdate: place, onComplete: () => done() }));
    bird.destroy();
    await new Promise<void>((done) => void scene.time.delayedCall(250, done));
}
