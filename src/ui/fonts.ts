import { NOTE_FONT_URL, UI_FONT_URL } from '../assets/manifest';

/** Placeholder font stack until the real UI font arrives. */
const FALLBACK = '"Avenir Next", "Helvetica Neue", "Segoe UI", Roboto, sans-serif';

let family = FALLBACK;
let pixelFont = false;

export function uiFontFamily(): string {
    return family;
}

/** A size that keeps the pixel font crisp (a multiple of its 8-px grid); unchanged with the system font. */
export function crispFontSize(px: number): number {
    return pixelFont ? Math.max(16, Math.round(px / 8) * 8) : px;
}

let handwriting = false;

/** Her handwriting; letters it doesn't have (Hebrew), and everything until it has loaded, come in the UI font. */
export function noteFontFamily(): string {
    return handwriting ? `note-font, ${family}` : family;
}

async function loadNoteFont(): Promise<void> {
    try {
        const face = new FontFace('note-font', `url(${NOTE_FONT_URL})`, { weight: '400 700' });
        await face.load();
        document.fonts.add(face);
        handwriting = true;
    } catch {
        /* her notes come in the UI font */
    }
}

/** Loads the UI font (if delivered) before any text is drawn. Never throws. Her handwriting follows; nobody waits for it. */
export async function loadUiFont(): Promise<void> {
    void loadNoteFont();
    if (!UI_FONT_URL) return;
    try {
        const face = new FontFace('ui-font', `url(${UI_FONT_URL})`);
        await face.load();
        document.fonts.add(face);
        family = `ui-font, ${FALLBACK}`;
        pixelFont = true;
    } catch {
        family = FALLBACK;
    }
}
