import { STORAGE_PREFIX } from '../config';

/**
 * Battle presentation drafts (docs/design/battle-drafts.md). The rules are the same in every style;
 * only how the battle looks changes.
 *   classic: the current layout (default)
 *   a: Stage Play: a side-view theatre, the whole party on stage
 *   b: Storybook: comic panels, moves as illustrated cards, sound words
 *   c: Diorama: a 2.5D tabletop arena, the camera moves between attacker and target
 *   party: round 2 (default): the whole party fights together in a side view; Attack / Skills / Snack / Guard,
 *          weak spots, a turn-order bar (src/scenes/BattleParty.ts). Its rules differ from the others.
 * Pick one with `?battle=a` (remembered on this device; `?battle=classic` goes back), or change DEFAULT_BATTLE_STYLE.
 */
export type BattleStyle = 'classic' | 'a' | 'b' | 'c' | 'party';
export const DEFAULT_BATTLE_STYLE: BattleStyle = 'party';

// Round 2 renamed the key, so a style remembered from the drafts doesn't hide the new default.
const KEY = `${STORAGE_PREFIX}battleStyle.r2`;
const SCENES: Record<BattleStyle, string> = { classic: 'Battle', a: 'BattleTheatre', b: 'BattleBook', c: 'BattleDiorama', party: 'BattleParty' };

function isStyle(v: unknown): v is BattleStyle {
    return typeof v === 'string' && v in SCENES;
}

export function battleStyle(): BattleStyle {
    const fromUrl = new URLSearchParams(location.search).get('battle');
    try {
        if (isStyle(fromUrl)) localStorage.setItem(KEY, fromUrl);
        const stored = localStorage.getItem(KEY);
        if (isStyle(stored)) return stored;
    } catch {
        if (isStyle(fromUrl)) return fromUrl;
    }
    return DEFAULT_BATTLE_STYLE;
}

/** The scene that plays a battle in the chosen style. */
export function battleSceneKey(): string {
    return SCENES[battleStyle()];
}
