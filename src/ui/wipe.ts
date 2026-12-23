import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { reducedMotion } from '../world/feel';

/**
 * A quick wipe over everything: a navy band with a gold edge sweeps across, `onCovered` swaps what is behind it while
 * the screen is full, and the band sweeps on. Its own small scene, so it sits over the map, the battle and the minimap.
 */
const KEY = 'Wipe';
const MS = 300;
const SLANT = 320;

class WipeScene extends Phaser.Scene {
    constructor() {
        super(KEY);
    }

    create(data: { onCovered: () => void }): void {
        this.scene.bringToTop();
        const still = reducedMotion();
        const w = GAME_WIDTH + SLANT * 2;
        const g = this.add.graphics();
        // Drawn around x = 0 (its left edge at the bottom), leaning with the sweep.
        const slab = (color: number, pad: number) => g.fillStyle(color).fillPoints([{ x: SLANT - pad, y: 0 }, { x: w + pad, y: 0 }, { x: w - SLANT + pad, y: GAME_HEIGHT }, { x: -pad, y: GAME_HEIGHT }], true);
        slab(0xf2b53c, 14);
        slab(0x0c0e1c, 0);
        const covered = -SLANT;
        const off = w + 40;
        if (still) g.setX(covered).setAlpha(0);
        else g.setX(covered - off);
        this.tweens.add({
            targets: g,
            ...(still ? { alpha: 1 } : { x: covered }),
            duration: MS,
            ease: 'Sine.easeIn',
            onComplete: () => {
                data.onCovered();
                this.scene.bringToTop();
                this.tweens.add({ targets: g, ...(still ? { alpha: 0 } : { x: covered + off }), duration: MS, delay: 60, ease: 'Sine.easeOut', onComplete: () => this.scene.stop() });
            }
        });
    }
}

export function wipe(game: Phaser.Game, onCovered: () => void): void {
    if (!game.scene.getScene(KEY)) game.scene.add(KEY, WipeScene, false);
    game.scene.start(KEY, { onCovered });
    game.scene.bringToTop(KEY);
}
