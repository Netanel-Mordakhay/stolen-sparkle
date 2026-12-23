import Phaser from 'phaser';
import { addLabel } from '../ui/Label';
import type { SidePanel } from '../scenes/Battle';

/** A small name tag with an HP bar that hangs above a fighter (Stage Play and Diorama styles). */
export class TagPanel implements SidePanel {
    readonly container: Phaser.GameObjects.Container;
    private readonly name: Phaser.GameObjects.Text;
    private readonly bar: Phaser.GameObjects.Rectangle;
    private shown = 0;
    private static readonly W = 240;

    constructor(private readonly scene: Phaser.Scene, opts: { board?: number; ink?: string } = {}) {
        const w = TagPanel.W + 40;
        const board = scene.add.rectangle(0, 0, w, 76, opts.board ?? 0x2a1a12, 0.9).setStrokeStyle(4, 0xe8c27a);
        this.name = addLabel(scene, 0, -16, '', 'small').setOrigin(0.5).setFontSize(26).setColor(opts.ink ?? '#fff4d6');
        const back = scene.add.rectangle(-TagPanel.W / 2, 18, TagPanel.W, 14, 0x140c10).setOrigin(0, 0.5);
        this.bar = scene.add.rectangle(-TagPanel.W / 2, 18, TagPanel.W, 14, 0x6fd16a).setOrigin(0, 0.5);
        this.container = scene.add.container(0, 0, [board, this.name, back, this.bar]).setVisible(false);
    }

    at(x: number, y: number): this {
        this.container.setPosition(Math.round(x), Math.round(y));
        return this;
    }

    show(name: string, _type: string, hp: number, max: number): void {
        this.name.setText(name);
        this.setBar(hp, max);
        this.container.setVisible(true).setAlpha(1);
    }

    hide(): void {
        this.container.setVisible(false);
    }

    setHp(hp: number, max: number): Promise<void> {
        const from = { v: this.shown };
        return new Promise((resolve) =>
            this.scene.tweens.add({ targets: from, v: hp, duration: 450, onUpdate: () => this.setBar(from.v, max), onComplete: () => resolve() })
        );
    }

    private setBar(hp: number, max: number): void {
        this.shown = hp;
        const ratio = Phaser.Math.Clamp(hp / max, 0, 1);
        this.bar.width = TagPanel.W * ratio;
        this.bar.fillColor = ratio > 0.5 ? 0x6fd16a : ratio > 0.2 ? 0xf2c94c : 0xeb5757;
    }
}
