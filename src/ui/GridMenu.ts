import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import type { Action } from '../input/Controls';
import { addLabel, type LabelStyle } from './Label';

export interface GridItem {
    id: string;
    label: string;
    enabled?: boolean;
}

export interface GridMenuOptions {
    columns: number;
    cellWidth: number;
    cellHeight: number;
    style: LabelStyle;
}

const SELECTED_ALPHA = 1;
const UNSELECTED_ALPHA = 0.6;
const DISABLED_ALPHA = 0.25;

/**
 * Items in a grid (e.g. the 2×2 battle menus) with an arrow marker by the selected one.
 * Arrows move, A confirms, B emits 'back'. Hover selects; tap selects and confirms. Emits 'select' (id) on move.
 */
export class GridMenu extends Phaser.Events.EventEmitter {
    readonly container: Phaser.GameObjects.Container;
    private readonly texts: Phaser.GameObjects.Text[] = [];
    private readonly marker: Phaser.GameObjects.Triangle;
    private index = 0;

    constructor(private readonly scene: Phaser.Scene, x: number, y: number, private readonly items: GridItem[], private readonly options: GridMenuOptions) {
        super();
        this.container = scene.add.container(x, y);
        items.forEach((item, i) => {
            const cx = (i % options.columns) * options.cellWidth;
            const cy = Math.floor(i / options.columns) * options.cellHeight;
            const text = addLabel(scene, cx + 40, cy, item.label, options.style).setOrigin(0, 0.5);
            const hit = scene.add.zone(cx, cy, options.cellWidth, options.cellHeight).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
            hit.on('pointerover', () => this.enabled(i) && this.select(i));
            hit.on('pointerup', () => {
                if (!this.enabled(i)) return;
                this.select(i);
                this.emit('confirm', item.id);
            });
            this.texts.push(text);
            this.container.add([hit, text]);
        });
        this.marker = scene.add.triangle(0, 0, 0, 0, 0, 16, 22, 8, 0xf6f1e7).setOrigin(0, 0.5);
        this.container.add(this.marker);
        this.index = Math.max(0, items.findIndex((_, i) => this.enabled(i)));
        this.highlight();
    }

    get selectedId(): string {
        return this.items[this.index].id;
    }

    handle(action: Action | null): void {
        const cols = this.options.columns;
        const n = this.items.length;
        const go = (i: number) => i >= 0 && i < n && this.enabled(i) && this.select(i);
        switch (action) {
            case 'left':
                if (this.index % cols > 0) go(this.index - 1);
                break;
            case 'right':
                if (this.index % cols < cols - 1) go(this.index + 1);
                break;
            case 'up':
                go(this.index - cols);
                break;
            case 'down':
                go(this.index + cols);
                break;
            case 'a':
                playSfx(this.scene, 'menu-confirm');
                this.emit('confirm', this.selectedId);
                break;
            case 'b':
                playSfx(this.scene, 'menu-back');
                this.emit('back');
                break;
        }
    }

    destroy(): void {
        this.removeAllListeners();
        this.container.destroy();
    }

    private select(i: number): void {
        if (i === this.index) return;
        this.index = i;
        this.highlight();
        playSfx(this.scene, 'menu-move', 0.7);
        this.emit('select', this.selectedId);
    }

    private highlight(): void {
        this.texts.forEach((t, i) => t.setAlpha(!this.enabled(i) ? DISABLED_ALPHA : i === this.index ? SELECTED_ALPHA : UNSELECTED_ALPHA));
        const t = this.texts[this.index];
        if (t) this.marker.setPosition(t.x - 34, t.y);
    }

    private enabled(i: number): boolean {
        return this.items[i].enabled ?? true;
    }
}
