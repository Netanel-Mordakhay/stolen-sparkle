import Phaser from 'phaser';
import { isRtl } from '../i18n/i18n';
import { crispFontSize, uiFontFamily } from './fonts';

/**
 * All text in the game is created here, so font, size and right-to-left support live in one place.
 * Pass text from t(), never a literal.
 */
export type LabelStyle = 'logo' | 'menu' | 'option' | 'heading' | 'prompt' | 'body' | 'small' | 'dialogue' | 'speaker';

type Style = Phaser.Types.GameObjects.Text.TextStyle;

const SOFT_SHADOW = { offsetX: 0, offsetY: 2, color: 'rgba(0,0,0,0.65)', blur: 10, fill: true, stroke: false };
const LIGHT = '#f6f1e7';

// fontStyle carries the CSS weight: 300 = light, 600 = semibold.
const STYLES: Record<LabelStyle, Style> = {
    logo: { fontSize: '92px', fontStyle: '600', color: '#fff8ec', align: 'right', shadow: { ...SOFT_SHADOW, blur: 16, offsetY: 4 } },
    menu: { fontSize: '44px', fontStyle: '300', color: LIGHT, shadow: SOFT_SHADOW },
    option: { fontSize: '38px', fontStyle: '300', color: LIGHT, shadow: SOFT_SHADOW },
    heading: { fontSize: '30px', fontStyle: '400', color: '#d8cdb8', shadow: SOFT_SHADOW },
    prompt: { fontSize: '40px', fontStyle: '300', color: LIGHT, shadow: SOFT_SHADOW },
    body: { fontSize: '38px', fontStyle: '300', color: LIGHT, align: 'center', shadow: SOFT_SHADOW },
    small: { fontSize: '24px', fontStyle: '300', color: '#d8d2c6', lineSpacing: 6, shadow: SOFT_SHADOW },
    dialogue: { fontSize: '40px', fontStyle: '400', color: LIGHT, lineSpacing: 12 },
    speaker: { fontSize: '36px', fontStyle: '600', color: '#ffd98a' }
};

/**
 * How many wrapped lines of this label fit in `height` pixels from its top, measured with its real font (one line's
 * height, then each further line's step), so a text box can page instead of letting text draw outside it.
 */
export function linesThatFit(label: Phaser.GameObjects.Text, height: number): number {
    const keep = label.text;
    label.setText('Mg'); // i18n-ignore: a measuring sample, never shown
    const one = label.height;
    label.setText('Mg\nMg'); // i18n-ignore: a measuring sample, never shown
    const step = label.height - one;
    label.setText(keep);
    return Math.max(1, 1 + Math.floor((height - one) / Math.max(1, step)));
}

export function addLabel(scene: Phaser.Scene, x: number, y: number, text: string, style: LabelStyle = 'body'): Phaser.GameObjects.Text {
    const base = STYLES[style];
    const label = scene.add.text(x, y, text, {
        ...base,
        fontSize: `${crispFontSize(parseInt(String(base.fontSize), 10))}px`,
        fontFamily: uiFontFamily(),
        rtl: isRtl()
    });
    // Later size changes snap too, so the pixel font stays on its grid.
    const setFontSize = label.setFontSize.bind(label);
    label.setFontSize = (size: number | string) => setFontSize(crispFontSize(typeof size === 'number' ? size : parseInt(size, 10)));
    return label;
}
