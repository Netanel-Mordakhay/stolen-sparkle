import Phaser from 'phaser';
import { applyMusicVolume, stopMusic } from '../audio/music';
import { playSfx } from '../audio/sfx';
import { TITLE_MENU_ART } from '../assets/manifest';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { clearTaps, inputBus, onInput, onInputMode, type Action } from '../input/Controls';
import { foundCount } from '../state/album';
import { autosave } from '../state/save';
import { getSettings, TEXT_SPEEDS, updateSettings } from '../state/settings';
import { addButtonGlyph } from '../input/glyphs';
import { openAlbum } from './Album';
import { openHowTo } from './HowTo';
import { addLabel } from '../ui/Label';
import { drawPanel } from '../ui/panel';
import { TextMenu, type MenuItem } from '../ui/TextMenu';
import { reducedMotion } from '../world/feel';
import { playingAsHer } from '../world/nastia';

/**
 * The pause menu over the map: volumes, text speed, the memory album, back to the title.
 * Opens with Esc or P, a pad's Start, or the touch button (Hud), only while the player walks freely.
 */
const KEY = 'Pause';
const PANEL = { w: 860, h: 940 };
/** Scenes that may run while the player walks freely; anything else is in charge of the screen. */
const WALKING = ['Overworld', 'Hud', 'Minimap'];

export class Pause extends Phaser.Scene {
    private menu: TextMenu;
    /** "Back to title" was pressed once: the next press does it. */
    private sure = false;
    private closing = false;
    /** The How to Play page or the album is open on top. */
    private helping = false;

    constructor() {
        super(KEY);
    }

    create(): void {
        this.sure = false;
        this.closing = false;
        this.helping = false;
        this.scene.pause('Overworld');
        this.scene.sleep('Hud');
        this.scene.bringToTop();
        playSfx(this, 'menu-confirm');

        const cx = GAME_WIDTH / 2;
        const top = (GAME_HEIGHT - PANEL.h) / 2;
        this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05060e, 0.62).setOrigin(0);
        drawPanel(this.add.graphics(), cx - PANEL.w / 2, top, PANEL.w, PANEL.h, 0.94);
        addLabel(this, cx, top + 68, t('menus.pause.heading'), 'heading').setOrigin(0.5).setColor('#ffd35c');

        // Her chapter says whose it is. (The cats are away with Sir Nati, so no snack either.)
        const her = playingAsHer();
        if (her) addLabel(this, cx, top + 124, t('names.anastasia'), 'small').setOrigin(0.5).setFontSize(32).setColor('#f3e6c8');

        const s = () => getSettings();
        const row = (label: string, value: string) => t('menus.options.row', { label: t(`menus.options.${label}`), value });
        const percent = (n: number) => t('menus.options.percent', { n });
        const items: MenuItem[] = [
            { id: 'resume', label: () => t('menus.pause.resume') },
            { id: 'music', label: () => row('music', percent(s().music)) },
            { id: 'sfx', label: () => row('sfx', percent(s().sfx)) },
            { id: 'text_speed', label: () => row('text_speed', t(`menus.options.speeds.${s().textSpeed}`)) },
            { id: 'memories', label: () => t('menus.pause.memories', foundCount()) },
            { id: 'howto', label: () => t('menus.pause.how_to') },
            { id: 'title', label: () => t(this.sure ? 'menus.pause.title_sure' : 'menus.pause.title') }
        ];
        this.menu = new TextMenu(this, cx, top + 200, items, {
            spacing: 92,
            style: 'option',
            markerSize: 20,
            align: 'center',
            look: { color: '#f3e6c8', selectedColor: '#ffd35c', disabledColor: '#8a7f6c', stroke: '#141a3a', strokeThickness: 6, glow: '#f2b53c', cursor: { key: TITLE_MENU_ART.cursor.key, frames: 4, scale: 3 }, still: reducedMotion() }
        });
        this.menu.on('confirm', (id: string) => this.pick(id));
        this.menu.on('adjust', (id: string, step: number) => this.change(id, step));
        this.menu.on('back', () => this.close());
        if (!her) this.addSnackHint(cx, top + PANEL.h - 106);
        addLabel(this, cx, top + PANEL.h - 50, t('menus.pause.saved'), 'small').setOrigin(0.5).setAlpha(0.75);
        onInput(this, (action) => this.handle(action));
    }

    /** Which button gives the cats a snack on the map (on touch, that button is on the screen already). */
    private addSnackHint(x: number, y: number): void {
        const label = addLabel(this, 0, 0, t('menus.pause.snack'), 'small').setOrigin(0, 0.5);
        const gap = 14;
        const size = 38;
        const left = -(size + gap + label.width) / 2;
        const hint = this.add.container(x, y, [addButtonGlyph(this, left + size / 2, 0, 'snack', size), label.setX(left + size + gap)]);
        onInputMode(this, (mode) => hint.setVisible(mode !== 'touch'));
    }

    private handle(action: Action | null): void {
        if (this.closing || this.helping || !action) return;
        if (action === 'menu') return this.close();
        if (this.sure && action !== 'a') {
            this.sure = false;
            this.menu.refresh();
        }
        this.menu.handle(action);
    }

    private pick(id: string): void {
        if (this.closing) return;
        if (id === 'resume') return this.close();
        if (id === 'memories') {
            this.helping = true;
            return openAlbum(this, () => (this.helping = false));
        }
        if (id === 'howto') {
            this.helping = true;
            return openHowTo(this, () => (this.helping = false));
        }
        if (id !== 'title') return this.change(id, 1);
        if (!this.sure) {
            this.sure = true;
            return this.menu.refresh();
        }
        this.closing = true;
        autosave();
        stopMusic(500);
        this.cameras.main.fadeOut(450, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            for (const key of ['Hud', 'Overworld']) this.scene.stop(key);
            this.scene.start('Title', { skipPress: true });
        });
    }

    private change(id: string, step: number): void {
        const s = getSettings();
        if (id === 'music' || id === 'sfx') {
            const next = s[id] + step * 10;
            updateSettings({ [id]: next > 100 ? 0 : next < 0 ? 100 : next });
            if (id === 'music') applyMusicVolume();
        } else if (id === 'text_speed') {
            updateSettings({ textSpeed: TEXT_SPEEDS[(TEXT_SPEEDS.indexOf(s.textSpeed) + step + TEXT_SPEEDS.length) % TEXT_SPEEDS.length] });
        } else return;
        this.menu.refresh();
    }

    private close(): void {
        if (this.closing) return;
        this.closing = true;
        playSfx(this, 'menu-back');
        clearTaps();
        this.scene.wake('Hud');
        this.scene.resume('Overworld');
        this.scene.stop();
    }
}

/** The player walks freely on a map: no talk, fight, menu or fade is in charge. */
export function walkingFreely(game: Phaser.Game): boolean {
    const ow = game.scene.getScene('Overworld') as (Phaser.Scene & { locked?: boolean }) | null;
    return !!ow?.sys.isActive() && !ow.locked && game.scene.getScenes(true).every((s) => WALKING.includes(s.sys.settings.key));
}

/** Listens for the pause button everywhere; opens only while the player walks freely. */
export function installPause(game: Phaser.Game): void {
    game.scene.add(KEY, Pause, false);
    // As of the last frame, so the press that closes a map, a menu or a talk doesn't also pause.
    let free = false;
    game.events.on(Phaser.Core.Events.POST_STEP, () => {
        free = walkingFreely(game);
    });
    const open = () => {
        if (!free) return;
        free = false;
        game.scene.start(KEY);
        game.scene.bringToTop(KEY);
    };
    inputBus.on('action', (action: Action | null) => action === 'menu' && open());
    window.addEventListener('keydown', (e) => e.code === 'Escape' && !e.repeat && open());
}
