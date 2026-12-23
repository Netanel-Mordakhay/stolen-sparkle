import { STORAGE_PREFIX } from '../config';

/**
 * Switches and player preferences for the controller and the minimap (round 2, items 8 and 9).
 * Kept apart from state/settings.ts so the two Code sessions never edit the same file.
 */

/** Master switch: false = the game ignores gamepads completely (keyboard and touch as before). */
export const INPUT_PAD_ENABLED = true;
/** Master switch: false = no minimap and no full-screen map. */
export const MINIMAP_ENABLED = true;
/** 'painted' = Netanel's reference look (pixel terrain, red frame, ! and ? markers); 'flat' = the first version. */
export const MINIMAP_STYLE: 'painted' | 'flat' = 'painted';

export interface InputPrefs {
    /** Show the corner minimap (the full map with X / M works either way). */
    minimap: boolean;
    /** Light rumble on battle hits, when the pad supports it. */
    rumble: boolean;
}

const KEY = `${STORAGE_PREFIX}input`;
const DEFAULTS: InputPrefs = { minimap: true, rumble: true };

let prefs: InputPrefs = load();

export function inputPrefs(): Readonly<InputPrefs> {
    return prefs;
}

export function setInputPref<K extends keyof InputPrefs>(key: K, value: InputPrefs[K]): void {
    prefs = { ...prefs, [key]: value };
    try {
        localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
        /* private mode: just don't persist */
    }
}

function load(): InputPrefs {
    try {
        return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<InputPrefs>) };
    } catch {
        return { ...DEFAULTS };
    }
}
