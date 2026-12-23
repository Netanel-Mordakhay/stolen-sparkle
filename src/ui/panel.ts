import Phaser from 'phaser';

/** The game's standard dark rounded panel with a thin light border. */
export function drawPanel(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, alpha = 0.86): Phaser.GameObjects.Graphics {
    g.fillStyle(0x120c18, alpha).fillRoundedRect(x, y, w, h, 22);
    g.lineStyle(3, 0xf6f1e7, 0.55).strokeRoundedRect(x, y, w, h, 22);
    return g;
}
