import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { KEYS, inputMode, onInput, onInputMode, runHeld, type Action, type InputMode } from '../input/Controls';
import { BUTTONS, padConnected } from '../input/Gamepad';
import { GLYPH_ATLAS, loadGlyphAtlas } from '../input/glyphs';
import { addLabel } from '../ui/Label';
import { drawPanel } from '../ui/panel';
import { reducedMotion } from '../world/feel';

/**
 * "How to Play" (docs/notes/plan-howto.md): a drawing of the device with a line from each button to what it does.
 * One tab per device. It opens on the device in use and follows it; a tab picked by hand stays until another device is
 * used. Opens over the title menu and the pause menu (openHowTo). Pressing a button lights up its label.
 */
const KEY = 'HowTo';
const TABS: InputMode[] = ['keys', 'pad', 'touch'];
const PANEL = { x: 60, y: 30, w: GAME_WIDTH - 120, h: GAME_HEIGHT - 60 };
const TAB = { y: 176, w: 360, h: 72, gap: 18 };
const ART = { x: GAME_WIDTH / 2, y: 575, scale: 3 };
const ROWS = { top: 340, bottom: 790 };
/** Where the labels end (left column) and start (right column). */
const COLUMN = 470;
const BACK = { y: 978, w: 280, h: 76 };
const CREAM = '#f3e6c8';
const GOLD = '#ffd35c';
const LINE = 0xd8a94a;
const LIT = 0xfff3a0;

const LAYOUT = 'howto-layout';
const LAYOUT_URL = 'assets/howto/howto-layout.json';
const artKey = (mode: InputMode) => `howto-${mode}`;

/** What a label is about: 'move' stands for the four directions; 'run' is held and sends no action (runHeld). */
type Use = 'move' | 'run' | 'a' | 'b' | 'snack' | 'map' | 'menu' | 'auto';
interface Row {
    use: Use;
    side: 'left' | 'right';
    /** Points in the layout file this can be at; the first one found gets the line. */
    points: string[];
    /** Its height, when an even spread would take its line across another button. */
    y?: number;
}
interface Drawing {
    w: number;
    h: number;
    points: Record<string, [number, number]>;
}

/** How far from a button's middle its line stops (canvas px), so the letter on it stays readable. */
const REACH: Record<string, number> = { Enter: 42, wasd: 26, stick: 48, 'touch.move': 50, 'touch.a': 28, minimap: 56, Shift: 24, lt: 17, rb: 10 };
/** A line that goes to a button's side instead of its middle (picture pixels): RB's outer end, clear of RT above it. */
const ASIDE: Record<string, [number, number]> = { rb: [24, 7] };
const REACH_DEFAULT = 22;

/** Top to bottom on each side. Only controls the device really has (a row without a binding is left out). */
const DEVICES: Record<InputMode, Row[]> = {
    keys: [
        { use: 'b', side: 'left', points: ['Escape'] },
        { use: 'move', side: 'left', points: ['wasd', 'arrows'], y: 530 },
        { use: 'run', side: 'left', points: ['Shift'], y: 655 },
        { use: 'snack', side: 'left', points: ['KeyF'] },
        { use: 'menu', side: 'right', points: ['KeyP'] },
        { use: 'a', side: 'right', points: ['Enter'] },
        { use: 'map', side: 'right', points: ['KeyM'] }
    ],
    pad: [
        { use: 'run', side: 'left', points: ['lt'] },
        { use: 'move', side: 'left', points: ['stick', 'dpad'] },
        { use: 'menu', side: 'left', points: ['start'] },
        { use: 'auto', side: 'right', points: ['rb'] },
        { use: 'snack', side: 'right', points: ['y'] },
        { use: 'b', side: 'right', points: ['b'] },
        { use: 'a', side: 'right', points: ['a'] },
        { use: 'map', side: 'right', points: ['x'] }
    ],
    touch: [
        { use: 'menu', side: 'left', points: ['pause'] },
        { use: 'move', side: 'left', points: ['move'] },
        { use: 'run', side: 'left', points: ['move'] },
        { use: 'map', side: 'right', points: ['minimap'] },
        { use: 'snack', side: 'right', points: ['snack'] },
        { use: 'a', side: 'right', points: ['a'] },
        { use: 'b', side: 'right', points: ['b'] }
    ]
};

const ACTION: Record<Exclude<Use, 'run'>, Action> = { move: 'up', a: 'a', b: 'b', snack: 'snack', map: 'map', menu: 'menu', auto: 'pageRight' };
const PAD_ICONS: Record<number, string> = { 0: 'pad-a', 1: 'pad-b', 2: 'pad-x', 3: 'pad-y', 5: 'pad-rb', 9: 'pad-start' };

/** The keys bound to an action, as the player knows them: "Esc or X". Read from the real bindings. */
function keyNames(use: Exclude<Use, 'run'>): string {
    if (use === 'move') return t('menus.howto.keys.move');
    const names = Object.entries(KEYS)
        .filter(([, action]) => action === ACTION[use])
        .map(([code]) => (has(`menus.howto.keys.${code}`) ? t(`menus.howto.keys.${code}`) : code.startsWith('Key') ? code.slice(3) : ''))
        .filter(Boolean);
    return names.length < 2 ? names.join('') : t('menus.howto.or', { first: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

const useOf = (action: Action): Use | null =>
    action === 'up' || action === 'down' || action === 'left' || action === 'right' ? 'move' : ((Object.keys(ACTION) as Exclude<Use, 'run'>[]).find((u) => ACTION[u] === action) ?? null);

export class HowTo extends Phaser.Scene {
    private tab: InputMode = 'keys';
    private tabs = new Map<InputMode, { box: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; x: number }>();
    private page: Phaser.GameObjects.Container | null = null;
    private lit = new Map<Use, (on: boolean) => void>();
    private status: Phaser.GameObjects.Text;
    private switchedAt = 0;
    private closing = false;
    private running = false;
    private onClose: () => void = () => undefined;

    constructor() {
        super(KEY);
    }

    preload(): void {
        loadGlyphAtlas(this);
        for (const mode of TABS) if (!this.textures.exists(artKey(mode))) this.load.image(artKey(mode), `assets/howto/${artKey(mode)}.png`);
        if (!this.cache.json.exists(LAYOUT)) this.load.json(LAYOUT, LAYOUT_URL);
    }

    create(data: { onClose?: () => void }): void {
        this.onClose = data?.onClose ?? (() => undefined);
        this.closing = false;
        this.page = null;
        this.tabs.clear();
        this.switchedAt = 0;
        // Covers the menu underneath: it isn't seen and can't be clicked.
        this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05060e, 0.75).setOrigin(0).setInteractive();
        drawPanel(this.add.graphics(), PANEL.x, PANEL.y, PANEL.w, PANEL.h, 0.97);
        addLabel(this, GAME_WIDTH / 2, 92, t('menus.howto.heading'), 'menu').setOrigin(0.5).setColor(GOLD);
        this.addTabs();
        this.addBack();
        this.status = addLabel(this, GAME_WIDTH / 2, 252, '', 'small').setOrigin(0.5).setFontSize(32);

        this.tab = inputMode();
        onInputMode(this, (mode) => {
            this.switchedAt = performance.now();
            this.show(mode);
        });
        this.switchedAt = 0;
        onInput(this, (action) => this.handle(action));
        const plugged = () => this.refreshStatus();
        window.addEventListener('gamepadconnected', plugged);
        window.addEventListener('gamepaddisconnected', plugged);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            window.removeEventListener('gamepadconnected', plugged);
            window.removeEventListener('gamepaddisconnected', plugged);
        });
        if (!reducedMotion()) this.cameras.main.fadeIn(160, 5, 6, 14);
    }

    /** "Run" is lit for as long as it's held. */
    update(): void {
        const on = runHeld();
        if (on === this.running) return;
        this.running = on;
        this.lit.get('run')?.(on);
    }

    // ---------------------------------------------------------------- tabs and the way back

    private addTabs(): void {
        const total = TABS.length * TAB.w + (TABS.length - 1) * TAB.gap;
        TABS.forEach((mode, i) => {
            const x = (GAME_WIDTH - total) / 2 + i * (TAB.w + TAB.gap);
            const box = this.add.graphics();
            const label = addLabel(this, x + TAB.w / 2, TAB.y, t(`menus.howto.tabs.${mode}`), 'option').setOrigin(0.5);
            this.add
                .zone(x, TAB.y - TAB.h / 2, TAB.w, TAB.h)
                .setOrigin(0)
                .setInteractive({ useHandCursor: true })
                .on('pointerup', () => this.pick(mode));
            this.tabs.set(mode, { box, label, x });
        });
        // Which buttons turn the tabs, while a pad is used.
        const ends: Phaser.GameObjects.Image[] = [];
        if (this.textures.exists(GLYPH_ATLAS))
            for (const [frame, x] of [['pad-lb', (GAME_WIDTH - total) / 2 - 50], ['pad-rb', (GAME_WIDTH + total) / 2 + 50]] as const) ends.push(this.add.image(x, TAB.y, GLYPH_ATLAS, frame).setScale(3));
        onInputMode(this, (mode) => ends.forEach((e) => e.setVisible(mode === 'pad')));
    }

    private addBack(): void {
        const g = this.add.graphics();
        const label = addLabel(this, GAME_WIDTH / 2, BACK.y, t('menus.howto.back'), 'option').setOrigin(0.5);
        const draw = (over: boolean) => {
            g.clear().fillStyle(over ? 0x3a2c4a : 0x241a30, 1).fillRoundedRect((GAME_WIDTH - BACK.w) / 2, BACK.y - BACK.h / 2, BACK.w, BACK.h, 14);
            g.lineStyle(3, LINE, 1).strokeRoundedRect((GAME_WIDTH - BACK.w) / 2, BACK.y - BACK.h / 2, BACK.w, BACK.h, 14);
            label.setColor(over ? GOLD : CREAM);
        };
        draw(false);
        this.add
            .zone(GAME_WIDTH / 2, BACK.y, BACK.w, BACK.h)
            .setInteractive({ useHandCursor: true })
            .on('pointerover', () => draw(true))
            .on('pointerout', () => draw(false))
            .on('pointerup', () => this.close());
    }

    private pick(mode: InputMode): void {
        if (this.closing || mode === this.tab) return;
        playSfx(this, 'menu-move', 0.7);
        this.show(mode);
    }

    private handle(action: Action | null): void {
        if (this.closing || !action) return;
        if (action === 'b' || action === 'menu') return this.close();
        const use = useOf(action);
        if (use) this.flash(use);
        // The press that brought a new device in has already changed the tab.
        if (performance.now() - this.switchedAt < 60) return;
        const step = action === 'left' || action === 'pageLeft' ? -1 : action === 'right' || action === 'pageRight' ? 1 : 0;
        if (step) this.pick(TABS[(TABS.indexOf(this.tab) + step + TABS.length) % TABS.length]);
    }

    private close(): void {
        if (this.closing) return;
        this.closing = true;
        playSfx(this, 'menu-back');
        // Next tick: the press that closes this page must not reach the menu underneath.
        this.time.delayedCall(0, () => {
            this.scene.stop();
            this.onClose();
        });
    }

    // ---------------------------------------------------------------- one device

    private show(mode: InputMode): void {
        this.tab = mode;
        for (const [id, { box, label, x }] of this.tabs) {
            const on = id === mode;
            box.clear().fillStyle(on ? 0x4a3420 : 0x1c1426, 1).fillRoundedRect(x, TAB.y - TAB.h / 2, TAB.w, TAB.h, 14);
            box.lineStyle(3, on ? 0xffd35c : 0x6a5c78, 1).strokeRoundedRect(x, TAB.y - TAB.h / 2, TAB.w, TAB.h, 14);
            label.setColor(on ? GOLD : CREAM);
        }
        this.refreshStatus();
        this.page?.destroy();
        this.lit.clear();
        this.page = this.add.container(0, 0);
        this.running = false; // a new page starts unlit
        this.drawDevice(mode, this.page);
    }

    private refreshStatus(): void {
        const using = inputMode() === this.tab;
        const connected = this.tab === 'pad' && padConnected();
        this.status.setText(using ? t('menus.howto.in_use') : connected ? t('menus.howto.connected') : '').setColor(using || connected ? '#9fd88a' : CREAM);
    }

    private drawDevice(mode: InputMode, page: Phaser.GameObjects.Container): void {
        const art = (this.cache.json.get(LAYOUT) as Record<InputMode, Drawing> | undefined)?.[mode];
        const left = ART.x - Math.round(((art?.w ?? 0) * ART.scale) / 2);
        const top = ART.y - Math.round(((art?.h ?? 0) * ART.scale) / 2);
        // Without its picture the page is still a readable list.
        if (art && this.textures.exists(artKey(mode))) {
            this.textures.get(artKey(mode)).setFilter(Phaser.Textures.FilterMode.NEAREST);
            page.add(this.add.image(left, top, artKey(mode)).setOrigin(0).setScale(ART.scale));
        }

        for (const side of ['left', 'right'] as const) {
            const rows = DEVICES[mode].filter((r) => r.side === side && this.bound(mode, r.use));
            rows.forEach((row, i) => {
                const y = row.y ?? (rows.length === 1 ? (ROWS.top + ROWS.bottom) / 2 : ROWS.top + ((ROWS.bottom - ROWS.top) * i) / (rows.length - 1));
                const name = row.points.find((p) => art?.points[p]);
                const point = name ? art?.points[name] : undefined;
                const [ax, ay] = ASIDE[name ?? ''] ?? [0, 0];
                const reach = REACH[`${mode}.${name}`] ?? REACH[name ?? ''] ?? REACH_DEFAULT;
                this.addRow(mode, row, y, point && [left + (point[0] + ax) * ART.scale, top + (point[1] + ay) * ART.scale], reach, page);
            });
        }
        if (has(`menus.howto.hint.${mode}`)) page.add(addLabel(this, GAME_WIDTH / 2, 905, t(`menus.howto.hint.${mode}`), 'small').setOrigin(0.5).setFontSize(32).setColor(CREAM));
    }

    private bound(mode: InputMode, use: Use): boolean {
        if (use === 'move' || use === 'run' || mode === 'touch') return true;
        return Object.values(mode === 'keys' ? KEYS : BUTTONS).includes(ACTION[use]);
    }

    /** A label with its key or button under it, and a line: level to the button's column, then straight to its edge. */
    private addRow(mode: InputMode, row: Row, y: number, to: [number, number] | undefined, reach: number, page: Phaser.GameObjects.Container): void {
        const leftSide = row.side === 'left';
        const x = leftSide ? COLUMN : GAME_WIDTH - COLUMN;
        const origin = leftSide ? 1 : 0;
        const line = this.add.graphics();
        const text = addLabel(this, x, y, t(`menus.howto.use.${row.use}`), 'option').setOrigin(origin, 0.5);
        page.add([line, text]);
        const how = row.use === 'run' ? t(`menus.howto.run.${mode}`) : mode === 'keys' ? keyNames(row.use) : '';
        if (how) page.add(addLabel(this, x, y + 42, how, 'small').setOrigin(origin, 0.5).setFontSize(32).setColor('#b8a9c4'));
        const frame = mode === 'pad' && row.use !== 'run' ? this.padFrame(row.use) : null;
        if (frame) page.add(this.add.image(x, y + 46, GLYPH_ATLAS, frame).setOrigin(origin, 0.5).setScale(3));
        const draw = (on: boolean) => {
            text.setColor(on ? GOLD : CREAM);
            line.clear();
            if (!to) return;
            const from = x + (leftSide ? 22 : -22);
            // A button level with its label gets a plain level line.
            const level = Math.abs(to[1] - y) <= reach;
            const endX = level ? to[0] + (leftSide ? -reach : reach) : to[0];
            const endY = level ? y : to[1] + (y < to[1] ? -reach : reach);
            for (const [width, colour] of [[10, 0x120c18], [4, on ? LIT : LINE]] as const) line.lineStyle(width, colour, 1).beginPath().moveTo(from, y).lineTo(endX, y).lineTo(endX, endY).strokePath();
            line.fillStyle(on ? LIT : LINE, 1).fillCircle(endX, endY, 6);
        };
        draw(false);
        this.lit.set(row.use, draw);
    }

    private padFrame(use: Exclude<Use, 'run'>): string | null {
        const index = Object.keys(BUTTONS).map(Number).find((i) => BUTTONS[i] === ACTION[use]);
        const frame = use === 'move' ? 'pad-dpad' : index === undefined ? undefined : PAD_ICONS[index];
        return frame && this.textures.exists(GLYPH_ATLAS) && this.textures.get(GLYPH_ATLAS).has(frame) ? frame : null;
    }

    /** The label of a button that was just pressed lights up for a moment. */
    private flash(use: Use): void {
        const draw = this.lit.get(use);
        if (!draw) return;
        draw(true);
        this.time.delayedCall(350, () => this.lit.get(use) === draw && draw(false));
    }
}

/** Opens the page over `scene`, which stays as it is underneath; `onClose` runs when the player comes back. */
export function openHowTo(scene: Phaser.Scene, onClose: () => void): void {
    if (!scene.scene.get(KEY)) scene.game.scene.add(KEY, HowTo, false);
    scene.scene.launch(KEY, { onClose });
    scene.scene.bringToTop(KEY);
}
