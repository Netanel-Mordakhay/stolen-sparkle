import type { Facing } from '../placeholder/placeholderArt';
import { noteFlag } from './album';

/** Everything that changes during play. Saved as one JSON object (see save.ts). */
export interface GameState {
    map: string;
    x: number;
    y: number;
    facing: Facing;
    flags: string[];
}

export const START = { map: 'hadera_hearth', spawn: 'start' };

let state: GameState = fresh();

function fresh(): GameState {
    return { map: START.map, x: -1, y: -1, facing: 'south', flags: [] };
}

export function gameState(): GameState {
    return state;
}

export function resetGameState(): void {
    state = fresh();
}

export function replaceGameState(next: GameState): void {
    state = { ...fresh(), ...next, flags: [...(next.flags ?? [])] };
    state.flags.forEach(noteFlag);
}

export function hasFlag(flag: string): boolean {
    return flag.startsWith('!') ? !state.flags.includes(flag.slice(1)) : state.flags.includes(flag);
}

export function setFlag(flag: string, on = true): void {
    const has = state.flags.includes(flag);
    if (on) noteFlag(flag);
    if (on && !has) state.flags.push(flag);
    if (!on && has) state.flags = state.flags.filter((f) => f !== flag);
}
