import { STORAGE_PREFIX } from '../config';
import { gameState, replaceGameState, type GameState } from './gameState';

/** One autosave slot. The game writes it at checkpoints: entering a map and after every script (talks, battles). */
const KEY = `${STORAGE_PREFIX}save`;
/** Raise it when maps or flags move, so an old save can't load into a changed world (2: round 3's map moves). */
const VERSION = 2;

interface SaveFile {
    v: number;
    state: GameState;
}

export function hasSave(): boolean {
    return readSave() !== null;
}

export function autosave(): void {
    try {
        keepOldSave();
        const file: SaveFile = { v: VERSION, state: gameState() };
        localStorage.setItem(KEY, JSON.stringify(file));
    } catch {
        // Private mode or full storage: play on without saving.
    }
}

/** Load the save into the game state. Returns false if there is none (or it can't be read). */
export function loadSave(): boolean {
    const state = readSave();
    if (!state) return false;
    replaceGameState(state);
    return true;
}

export function clearSave(): void {
    try {
        keepOldSave();
        localStorage.removeItem(KEY);
    } catch {
        // nothing to clear
    }
}

/** There is a save, but this version can't open it. */
export function hasOldSave(): boolean {
    try {
        return localStorage.getItem(KEY) !== null && readSave() === null;
    } catch {
        return false;
    }
}

/** A save this version can't open is moved aside before anything writes over it, never thrown away. */
function keepOldSave(): void {
    if (hasOldSave()) localStorage.setItem(`${KEY}-old`, localStorage.getItem(KEY)!);
}

function readSave(): GameState | null {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return null;
        const file = JSON.parse(raw) as SaveFile;
        if (file?.v !== VERSION || typeof file.state?.map !== 'string') return null;
        return file.state;
    } catch {
        return null;
    }
}
