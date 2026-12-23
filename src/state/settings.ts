import { STORAGE_PREFIX } from '../config';
import { DEFAULT_LANGUAGE } from '../i18n/i18n';

/** Player settings, stored apart from the save game. */
export type TextSpeed = 'slow' | 'normal' | 'fast';
export const TEXT_SPEEDS: TextSpeed[] = ['slow', 'normal', 'fast'];

export interface Settings {
    music: number; // 0–100
    sfx: number; // 0–100
    textSpeed: TextSpeed;
    language: string;
}

const KEY = `${STORAGE_PREFIX}settings`;
const DEFAULTS: Settings = { music: 80, sfx: 80, textSpeed: 'normal', language: DEFAULT_LANGUAGE };

let settings: Settings = load();

export function getSettings(): Readonly<Settings> {
    return settings;
}

export function updateSettings(change: Partial<Settings>): void {
    settings = { ...settings, ...change };
    try {
        localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
        /* private mode or storage full: settings just don't persist */
    }
}

function load(): Settings {
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
        return { ...DEFAULTS, ...stored };
    } catch {
        return { ...DEFAULTS };
    }
}
