import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { PHOTOS } from '../content/content';
import { t } from '../i18n/i18n';
import { onInput, type Action } from '../input/Controls';
import { ALBUM, foundCount, isFound } from '../state/album';
import { addLabel } from '../ui/Label';
import { showMemory } from '../ui/memoryView';
import { drawPanel } from '../ui/panel';
import { reducedMotion } from '../world/feel';

/**
 * The memory album: a framed picture per memory found, an empty frame for the others (no name, nothing given away).
 * Choosing a picture shows it large with its text. Opens over the pause menu and the title (openAlbum).
 */
const KEY = 'Album';
const FRAME = { full: 'album-frame', empty: 'album-frame-empty' };
/** The frame's window in its own pixels (docs/design/asset-list.md, "Memory album"). */
const WINDOW = { w: 88, h: 56 };
const SCALE = 4;
const CELL = { w: 100 * SCALE, h: 68 * SCALE };
const GAP = { x: 32, y: 48 };
const PER_ROW = 4;
const TOP = 206;
const BACK = { y: 978, w: 280, h: 76 };
const CREAM = '#f3e6c8';
const GOLD = '#ffd35c';

export class Album extends Phaser.Scene {
    private cells: { id: string; x: number; y: number; found: boolean; box: Phaser.GameObjects.Container }[] = [];
    /** The frame the cursor is on; ALBUM.length is the Back button. */
    private at = 0;
    private lastCell = 0;
    private cursor: Phaser.GameObjects.Graphics;
    private note: Phaser.GameObjects.Text;
    private drawBack: (on: boolean) => void;
    private large: Phaser.GameObjects.Container | null = null;
    private largeSince = 0;
    private closing = false;
    private onClose: () => void = () => undefined;

    constructor() {
        super(KEY);
    }

    preload(): void {
        for (const key of Object.values(FRAME)) if (!this.textures.exists(key)) this.load.image(key, `assets/ui/${key}.png`);
    }

    create(data: { onClose?: () => void }): void {
        this.onClose = data?.onClose ?? (() => undefined);
        this.closing = false;
        this.large = null;
        this.cells = [];
        for (const key of Object.values(FRAME)) if (this.textures.exists(key)) this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);

        // Covers the menu underneath: it isn't seen and can't be clicked.
        this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05060e, 0.75).setOrigin(0).setInteractive();
        drawPanel(this.add.graphics(), 40, 30, GAME_WIDTH - 80, GAME_HEIGHT - 60, 0.97);
        addLabel(this, GAME_WIDTH / 2, 88, t('menus.album.title'), 'menu').setOrigin(0.5).setColor(GOLD);
        addLabel(this, GAME_WIDTH / 2, 152, t('menus.album.count', foundCount()), 'small').setOrigin(0.5).setFontSize(32).setColor(CREAM);

        this.cursor = this.add.graphics();
        ALBUM.forEach((id, i) => this.addFrame(id, i));
        this.note = addLabel(this, GAME_WIDTH / 2, 870, '', 'body').setOrigin(0.5).setColor(CREAM);
        this.addBack();
        this.select(Math.max(0, this.cells.findIndex((c) => c.found)));

        onInput(this, (action) => this.handle(action));
        this.input.on(Phaser.Input.Events.POINTER_UP, () => this.large && this.putAway());
        if (!reducedMotion()) this.cameras.main.fadeIn(160, 5, 6, 14);
    }

    private addFrame(id: string, i: number): void {
        const row = Math.floor(i / PER_ROW);
        const inRow = Math.min(PER_ROW, ALBUM.length - row * PER_ROW);
        const x = GAME_WIDTH / 2 + ((i % PER_ROW) - (inRow - 1) / 2) * (CELL.w + GAP.x);
        const y = TOP + CELL.h / 2 + row * (CELL.h + GAP.y);
        const found = isFound(id);
        const box = this.add.container(x, y);
        const picture = PHOTOS[id]?.image;
        if (found && picture && this.textures.exists(picture)) {
            const img = this.add.image(0, 0, picture);
            // A picture of another shape is fitted whole, on dark, as on the large screen.
            img.setScale(Math.min((WINDOW.w * SCALE) / img.width, (WINDOW.h * SCALE) / img.height));
            box.add([this.add.rectangle(0, 0, WINDOW.w * SCALE, WINDOW.h * SCALE, 0x1a1420), img]);
        }
        box.add(this.add.image(0, 0, found ? FRAME.full : FRAME.empty).setScale(SCALE));
        this.add
            .zone(x, y, CELL.w, CELL.h)
            .setInteractive({ useHandCursor: found })
            .on('pointerover', () => !this.large && this.select(i))
            .on('pointerup', () => this.choose(i));
        this.cells.push({ id, x, y, found, box });
    }

    private addBack(): void {
        const g = this.add.graphics();
        const label = addLabel(this, GAME_WIDTH / 2, BACK.y, t('menus.album.back'), 'option').setOrigin(0.5);
        this.drawBack = (on) => {
            const x = (GAME_WIDTH - BACK.w) / 2;
            g.clear().fillStyle(on ? 0x3a2c4a : 0x241a30, 1).fillRoundedRect(x, BACK.y - BACK.h / 2, BACK.w, BACK.h, 14);
            g.lineStyle(3, 0xd8a94a, 1).strokeRoundedRect(x, BACK.y - BACK.h / 2, BACK.w, BACK.h, 14);
            label.setColor(on ? GOLD : CREAM);
        };
        this.add
            .zone(GAME_WIDTH / 2, BACK.y, BACK.w, BACK.h)
            .setInteractive({ useHandCursor: true })
            .on('pointerover', () => !this.large && this.select(ALBUM.length))
            .on('pointerup', () => !this.large && this.close());
    }

    private select(i: number): void {
        this.at = i;
        const cell = this.cells[i];
        this.cursor.clear();
        this.drawBack(!cell);
        if (cell) {
            this.lastCell = i;
            this.cursor.lineStyle(6, 0xffd35c, 1).strokeRoundedRect(cell.x - CELL.w / 2 - 9, cell.y - CELL.h / 2 - 9, CELL.w + 18, CELL.h + 18, 12);
        }
        const { found, total } = foundCount();
        this.note.setText(cell && !cell.found ? t('menus.album.empty') : found < total ? t('menus.album.hint') : '');
    }

    private handle(action: Action | null): void {
        if (this.closing || !action) return;
        if (this.large) {
            if (action === 'a' || action === 'b' || action === 'menu') this.putAway();
            return;
        }
        if (action === 'b' || action === 'menu') return this.close();
        if (action === 'a') return this.at < this.cells.length ? this.choose(this.at) : this.close();
        const next = this.neighbour(action);
        if (next === this.at) return;
        playSfx(this, 'menu-move', 0.7);
        this.select(next);
    }

    /** Where a direction leads: along a row, or to the nearest frame in the row above or below (Back is the last row). */
    private neighbour(action: Action): number {
        const back = this.cells.length;
        const here = this.cells[this.at];
        if (!here) return action === 'up' ? this.lastCell : back;
        if (action === 'left') return Math.max(0, this.at - 1);
        if (action === 'right') return Math.min(back - 1, this.at + 1);
        if (action !== 'up' && action !== 'down') return this.at;
        const row = Math.floor(this.at / PER_ROW) + (action === 'up' ? -1 : 1);
        if (row < 0) return this.at;
        const there = this.cells.filter((_, i) => Math.floor(i / PER_ROW) === row);
        if (!there.length) return back;
        return this.cells.indexOf(there.reduce((a, b) => (Math.abs(b.x - here.x) < Math.abs(a.x - here.x) ? b : a)));
    }

    private choose(i: number): void {
        if (this.closing || this.large) return;
        this.select(i);
        const cell = this.cells[i];
        if (!cell.found) {
            playSfx(this, 'menu-back', 0.5);
            if (!reducedMotion() && !this.tweens.isTweening(cell.box)) this.tweens.add({ targets: cell.box, x: cell.x + 6, duration: 45, yoyo: true, repeat: 2, onComplete: () => cell.box.setX(cell.x) });
            return;
        }
        playSfx(this, 'reveal', 0.5);
        this.large = showMemory(this, cell.id).setDepth(10);
        this.largeSince = performance.now();
    }

    private putAway(): void {
        // The press that opened it doesn't also close it.
        if (!this.large || performance.now() - this.largeSince < 300) return;
        const layer = this.large;
        this.large = null;
        playSfx(this, 'menu-back');
        this.tweens.killTweensOf(layer);
        this.tweens.add({ targets: layer, alpha: 0, duration: 200, onComplete: () => layer.destroy() });
    }

    private close(): void {
        if (this.closing) return;
        this.closing = true;
        playSfx(this, 'menu-back');
        // Next tick, so the press that closes the album isn't read by the menu under it.
        this.time.delayedCall(0, () => {
            this.scene.stop();
            this.onClose();
        });
    }
}

/** Opens the album over `scene`, which stays as it is underneath; `onClose` runs when the player comes back. */
export function openAlbum(scene: Phaser.Scene, onClose: () => void): void {
    if (!scene.scene.get(KEY)) scene.game.scene.add(KEY, Album, false);
    scene.scene.launch(KEY, { onClose });
    scene.scene.bringToTop(KEY);
}
