import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import type { Action } from '../input/Controls';
import { addLabel, type LabelStyle } from './Label';

export interface MenuItem {
    id: string;
    /** Called on every refresh, so labels can show live values. */
    label: () => string;
    enabled?: () => boolean;
}

export interface TextMenuOptions {
    spacing: number;
    style: LabelStyle;
    markerSize: number;
    /** 'right': items are right-aligned on x and the marker sits left of the selected item's text. 'center': a marker on each side. */
    align: 'left' | 'right' | 'center';
    /** Optional richer look (the title menu): colours instead of dimming, an animated sprite cursor, a glow, a shimmer on confirm. */
    look?: MenuLook;
}

export interface MenuLook {
    color: string;
    selectedColor: string;
    disabledColor: string;
    /** Outline in this colour (keeps thin pixel letters readable on the art). */
    stroke?: string;
    strokeThickness?: number;
    /** Soft glow behind the selected item. */
    glow?: string;
    /** Spritesheet key + frame count + scale for the cursor (an animated sparkle). */
    cursor?: { key: string; frames: number; scale: number };
    /** Calm everything (reduced motion). */
    still?: boolean;
}

const SELECTED_ALPHA = 1;
const UNSELECTED_ALPHA = 0.55;
const DISABLED_ALPHA = 0.25;
const MARKER_COLOR = 0xf6f1e7;
const MARKER_GAP = 22;

/**
 * A vertical list of text items with a small arrow marker by the selected one; the others are dimmed.
 * Keyboard via handle(action); mouse hover selects, a tap or click selects and confirms.
 * Emits 'confirm' (id), 'adjust' (id, -1 | 1) for left/right, and 'back'.
 */
export class TextMenu extends Phaser.Events.EventEmitter {
    readonly container: Phaser.GameObjects.Container;
    private readonly texts: Phaser.GameObjects.Text[] = [];
    private readonly marker: Phaser.GameObjects.Triangle | Phaser.GameObjects.Sprite;
    private markerRight?: Phaser.GameObjects.Sprite;
    private readonly bob = { offset: 0 };
    private index = 0;

    constructor(private readonly scene: Phaser.Scene, x: number, y: number, private readonly items: MenuItem[], private readonly options: TextMenuOptions) {
        super();
        this.container = scene.add.container(x, y);

        items.forEach((item, i) => {
            const text = addLabel(scene, 0, i * options.spacing, item.label(), options.style);
            text.setOrigin(options.align === 'right' ? 1 : options.align === 'center' ? 0.5 : 0, 0.5);
            if (options.look?.stroke) text.setStroke(options.look.stroke, options.look.strokeThickness ?? 6);
            text.setInteractive({ useHandCursor: true });
            text.on('pointerover', () => this.isEnabled(i) && this.select(i));
            text.on('pointerup', () => {
                if (!this.isEnabled(i)) return;
                this.select(i);
                this.shimmer();
                this.emit('confirm', item.id);
            });
            this.texts.push(text);
            this.container.add(text);
        });

        // A small, thin arrow pointing at the item, or the look's animated sparkle (one on each side when centred).
        const s = options.markerSize;
        const cur = options.look?.cursor;
        if (cur && scene.textures.exists(cur.key)) {
            const animKey = `${cur.key}-twinkle`;
            if (!scene.anims.exists(animKey))
                scene.anims.create({ key: animKey, frames: scene.anims.generateFrameNumbers(cur.key, { start: 0, end: cur.frames - 1 }), frameRate: 7, repeat: -1 });
            const make = () => {
                const sp = scene.add.sprite(0, 0, cur.key, 0).setScale(cur.scale);
                if (!options.look?.still) sp.play(animKey);
                this.container.add(sp);
                return sp;
            };
            this.marker = make();
            if (options.align === 'center') this.markerRight = make();
        } else {
            this.marker = scene.add.triangle(0, 0, 0, 0, 0, s * 0.7, s, s * 0.35, MARKER_COLOR).setOrigin(1, 0.5);
            this.container.add(this.marker);
        }
        if (!options.look?.still) scene.tweens.add({
            targets: this.bob,
            offset: -s * 0.3,
            duration: 520,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            onUpdate: () => this.placeMarker()
        });

        this.index = this.firstEnabled();
        this.refresh();
    }

    get selectedId(): string {
        return this.items[this.index].id;
    }

    handle(action: Action): void {
        switch (action) {
            case 'up':
                this.move(-1);
                playSfx(this.scene, 'menu-move', 0.7);
                break;
            case 'down':
                this.move(1);
                playSfx(this.scene, 'menu-move', 0.7);
                break;
            case 'left':
                this.emit('adjust', this.selectedId, -1);
                break;
            case 'right':
                this.emit('adjust', this.selectedId, 1);
                break;
            case 'a':
                playSfx(this.scene, 'menu-confirm');
                this.shimmer();
                this.emit('confirm', this.selectedId);
                break;
            case 'b':
                playSfx(this.scene, 'menu-back');
                this.emit('back');
                break;
        }
    }

    /** Re-reads labels and enabled states. */
    refresh(): void {
        this.items.forEach((item, i) => this.texts[i].setText(item.label()));
        if (!this.isEnabled(this.index)) this.index = this.firstEnabled();
        this.updateHighlight();
    }

    setVisible(visible: boolean): this {
        this.container.setVisible(visible);
        return this;
    }

    /** Put the cursor on an item by id (ignored if it's missing or disabled). */
    selectId(id: string): this {
        const i = this.items.findIndex((it) => it.id === id);
        if (i >= 0 && this.isEnabled(i)) this.select(i);
        return this;
    }

    private select(i: number): void {
        this.index = i;
        this.updateHighlight();
    }

    private updateHighlight(): void {
        const look = this.options.look;
        this.texts.forEach((text, i) => {
            if (!look) {
                text.setAlpha(!this.isEnabled(i) ? DISABLED_ALPHA : i === this.index ? SELECTED_ALPHA : UNSELECTED_ALPHA);
                return;
            }
            const on = i === this.index;
            text.setColor(!this.isEnabled(i) ? look.disabledColor : on ? look.selectedColor : look.color);
            if (look.glow) text.setShadow(0, 0, look.glow, on ? 18 : 0, on, on);
        });
        this.placeMarker();
    }

    /** A quick light pop on the chosen item (the look only). */
    private shimmer(): void {
        const look = this.options.look;
        const text = this.texts[this.index];
        if (!look || !text || look.still) return;
        this.scene.tweens.add({ targets: text, scale: 1.08, duration: 90, yoyo: true, ease: 'Quad.easeOut' });
        text.setTintFill(0xffffff);
        this.scene.time.delayedCall(110, () => text.clearTint());
    }

    private placeMarker(): void {
        const text = this.texts[this.index];
        if (!text) return;
        if (this.options.align === 'center') {
            // A sparkle each side, bobbing toward the word.
            const half = text.width / 2 + MARKER_GAP + this.marker.displayWidth / 2;
            this.marker.setPosition(-half - this.bob.offset, text.y);
            this.markerRight?.setPosition(half + this.bob.offset, text.y);
            return;
        }
        const left = this.options.align === 'right' ? -text.width : 0;
        this.marker.setPosition(left - MARKER_GAP + this.bob.offset, text.y);
    }

    private move(step: number): void {
        const n = this.items.length;
        for (let k = 1; k <= n; k++) {
            const i = (((this.index + step * k) % n) + n) % n;
            if (this.isEnabled(i)) {
                this.select(i);
                return;
            }
        }
    }

    private isEnabled(i: number): boolean {
        return this.items[i].enabled?.() ?? true;
    }

    private firstEnabled(): number {
        return Math.max(0, this.items.findIndex((_, k) => this.isEnabled(k)));
    }
}
