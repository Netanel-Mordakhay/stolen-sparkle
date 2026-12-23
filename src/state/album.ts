import { STORAGE_PREFIX } from '../config';

/**
 * The memories found so far, stored apart from the save: a New Game doesn't empty the album.
 * gameState.ts reports every flag here (setFlag, and a loaded save's flags).
 */
export const ALBUM = ['how_we_met', 'first_date', 'our_first_apartment', 'caldo', 'first_show', 'moving_in', 'show_night'];

const KEY = `${STORAGE_PREFIX}album`;

interface AlbumFile {
    found: string[];
    /** The credits were seen once: the title screen offers the album. */
    credits: boolean;
}

let album: AlbumFile = load();

export const isFound = (id: string): boolean => album.found.includes(id);
export const foundCount = (): { found: number; total: number } => ({ found: ALBUM.filter(isFound).length, total: ALBUM.length });
export const creditsSeen = (): boolean => album.credits;

export function noteFlag(flag: string): void {
    const id = flag.startsWith('photo_') ? flag.slice('photo_'.length) : '';
    if (ALBUM.includes(id) && !isFound(id)) album.found.push(id);
    else if (flag === 'finale_done' && !album.credits) album.credits = true;
    else return;
    try {
        localStorage.setItem(KEY, JSON.stringify(album));
    } catch {
        // private mode or full storage: the album lasts until the page closes
    }
}

function load(): AlbumFile {
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AlbumFile>;
        return { found: Array.isArray(stored.found) ? stored.found.filter((id) => ALBUM.includes(id)) : [], credits: stored.credits === true };
    } catch {
        return { found: [], credits: false };
    }
}
