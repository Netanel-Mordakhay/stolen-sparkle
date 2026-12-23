import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { reducedMotion } from '../world/feel';

/**
 * The "Got it!" moment: `box` (already drawn, centred on its own 0,0) pops up with gold rays turning behind it, sparks, and
 * a short jingle. The rays belong to the box, so they go when it goes. `calm`: for memories, without the jingle.
 */
export function popUp(scene: Phaser.Scene, box: Phaser.GameObjects.Container, size: { w: number; h: number }, calm = false): void {
    playSfx(scene, 'reveal', calm ? 0.5 : 1);
    if (!calm) scene.time.delayedCall(260, () => playSfx(scene, 'victory', 0.6));
    const still = reducedMotion();
    const rays = scene.add.graphics();
    const reach = Math.hypot(size.w, size.h) / 2 + 170;
    for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        rays.fillStyle(i % 2 ? 0xffe09a : 0xf2b53c, 0.22).fillTriangle(0, 0, Math.cos(a) * reach, Math.sin(a) * reach, Math.cos(a + 0.2) * reach, Math.sin(a + 0.2) * reach);
    }
    box.addAt(rays, 0);
    box.setAlpha(0).setScale(still ? 1 : 0.6);
    scene.tweens.add({ targets: box, alpha: 1, scale: 1, duration: still ? 200 : 380, ease: still ? 'Linear' : 'Back.easeOut' });
    if (still) return;
    scene.tweens.add({ targets: rays, angle: 360, duration: 40000, repeat: -1 });
    for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + Phaser.Math.FloatBetween(-0.15, 0.15);
        const from = { x: (Math.cos(a) * size.w) / 2, y: (Math.sin(a) * size.h) / 2 };
        const far = Phaser.Math.Between(70, 190);
        const spark = scene.add.rectangle(from.x, from.y, 10, 10, i % 3 ? 0xffe09a : 0xffffff).setAngle(45);
        box.addAt(spark, 1);
        scene.tweens.add({ targets: spark, x: from.x + Math.cos(a) * far, y: from.y + Math.sin(a) * far, scale: 0, duration: Phaser.Math.Between(500, 900), delay: 150, ease: 'Quad.easeOut', onComplete: () => spark.destroy() });
    }
}
