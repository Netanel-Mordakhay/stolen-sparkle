import Phaser from 'phaser';
import { has, t } from '../i18n/i18n';
import { addLabel } from '../ui/Label';
import { inputBus, onInputMode, type InputMode } from './Controls';

/**
 * Button prompts that follow the device in use: a round pad button (Xbox colours, the standard layout) while a
 * pad is used, a keycap on keyboard, and nothing extra on touch (the on-screen buttons already say A / B).
 * Uses Assets' `pad-icons` atlas (1× pixel art, drawn at a whole-number scale, nearest) once it's loaded
 * (loadGlyphAtlas, called by the Minimap scene); until then, or for a glyph it has no frame for, a code-drawn
 * stand-in with labels from ui.yaml (ui.button_* for the pad, ui.key_* for the keyboard).
 */
export type Glyph = 'a' | 'b' | 'map' | 'menu' | 'snack';

const PAD_COLOURS: Record<Glyph, number> = { a: 0x5fae3c, b: 0xd2453b, map: 0x3b7bd2, menu: 0x3a3f4a, snack: 0xd8a52c };
const PAD_KEYS: Record<Glyph, string> = { a: 'ui.button_a', b: 'ui.button_b', map: 'ui.button_x', menu: 'ui.button_start', snack: 'ui.button_y' };
const KEYBOARD_KEYS: Record<Glyph, string> = { a: 'ui.key_a', b: 'ui.key_b', map: 'ui.key_map', menu: 'ui.key_menu', snack: 'ui.key_snack' };

const label = (key: string): string => (has(key) ? t(key) : '');

export const GLYPH_ATLAS = 'pad-icons';
const PAD_FRAMES: Record<Glyph, string> = { a: 'pad-a', b: 'pad-b', map: 'pad-x', menu: 'pad-start', snack: 'pad-y' };
const KEY_FRAMES: Partial<Record<Glyph, string>> = { a: 'key-enter', b: 'key-esc', map: 'key-m' };

/** Queues Assets' button-icon atlas on a scene's loader (once per game) and makes it pixel-crisp when it lands. */
export function loadGlyphAtlas(scene: Phaser.Scene): void {
    if (scene.textures.exists(GLYPH_ATLAS)) return;
    scene.load.atlas(GLYPH_ATLAS, 'assets/hud/pad-icons.png', 'assets/hud/pad-icons.json');
    scene.load.once(`filecomplete-atlasjson-${GLYPH_ATLAS}`, () => scene.textures.get(GLYPH_ATLAS).setFilter(Phaser.Textures.FilterMode.NEAREST));
}

/** The atlas frame for a glyph in this input mode, if the atlas is loaded and has one. */
function atlasFrame(scene: Phaser.Scene, glyph: Glyph, mode: InputMode): string | null {
    if (!scene.textures.exists(GLYPH_ATLAS)) return null;
    const frame = mode === 'pad' ? PAD_FRAMES[glyph] : KEY_FRAMES[glyph];
    return frame && scene.textures.get(GLYPH_ATLAS).has(frame) ? frame : null;
}

/** A prompt glyph at (x, y), redrawn whenever the player switches device. size = its height in canvas pixels. */
export function addButtonGlyph(scene: Phaser.Scene, x: number, y: number, glyph: Glyph, size = 44): Phaser.GameObjects.Container {
    const g = scene.add.graphics();
    const text = addLabel(scene, 0, 0, '', 'small').setOrigin(0.5).setFontSize(Math.round(size * 0.55));
    text.setShadow(0, 0, '#000', 0);
    const icon = scene.add.image(0, 0, '__WHITE').setVisible(false);
    const box = scene.add.container(x, y, [g, text, icon]);
    const draw = (mode: InputMode) => {
        g.clear();
        box.setVisible(mode !== 'touch');
        const r = size / 2;
        const frame = mode === 'touch' ? null : atlasFrame(scene, glyph, mode);
        icon.setVisible(!!frame);
        text.setVisible(!frame);
        if (frame) {
            icon.setTexture(GLYPH_ATLAS, frame);
            // A whole-number scale keeps the pixel art crisp: about `size` tall (13 px art → ×3 at the default 44).
            icon.setScale(Math.max(1, Math.round(size / icon.frame.height)));
            return;
        }
        if (mode === 'pad') {
            const wide = glyph === 'menu';
            g.fillStyle(0x000000, 0.35).fillCircle(0, 3, r);
            if (wide) g.fillStyle(PAD_COLOURS[glyph], 1).fillRoundedRect(-r * 1.3, -r * 0.7, r * 2.6, r * 1.4, r * 0.7);
            else g.fillStyle(PAD_COLOURS[glyph], 1).fillCircle(0, 0, r);
            g.lineStyle(2, 0xffffff, 0.5).strokeCircle(0, 0, wide ? 0 : r - 1);
            text.setText(label(PAD_KEYS[glyph])).setColor('#ffffff');
        } else {
            text.setText(label(KEYBOARD_KEYS[glyph]) || label(PAD_KEYS[glyph])).setColor('#2a2230');
            const w = Math.max(size, text.width + size * 0.5);
            g.fillStyle(0x0c0e1c, 0.5).fillRoundedRect(-w / 2, -r + 4, w, size, 8);
            g.fillStyle(0xf6f1e7, 1).fillRoundedRect(-w / 2, -r, w, size, 8);
        }
    };
    onInputMode(scene, draw);
    box.once(Phaser.GameObjects.Events.DESTROY, () => inputBus.off('mode', draw));
    return box;
}
