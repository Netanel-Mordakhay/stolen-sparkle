/**
 * The "feel" pass (Netanel 2026-12-18: "make the game we currently have feel full, animated, alive").
 * Every piece has its own switch; `enabled: false` turns the whole pass off (the game as it was before).
 * Choices and reasons: docs/design/feel-pass.md.
 */
export const FEEL = {
    enabled: true,
    /** Map name + Story's tagline on a card when you enter a new area (off: the plain name banner). */
    nameCards: true,
    /** Cinematic captions: 'clean' = cream outlined text over a faint bottom gradient (round 2); 'box' = the old cream box. */
    captions: 'clean' as 'clean' | 'box',
    /** Butterflies, birds that flee, gulls, leaves, glints on water, sand wisps, dust motes: per area. */
    ambient: true,
    /** NPCs look around, turn to you when you come close, and a few take short walks near home. */
    npcLife: true,
    wander: true,
    /** Puffs of dust on paths and sand, grass rustle in tall grass. */
    steps: true,
    /** A small squash on each step and a settle when stopping (hero and cats). */
    squash: true,
    /** The camera looks a little ahead of where you walk. */
    cameraLead: true,
    /** Speech bubbles: NPCs' ambient lines after their main talk, passing remarks. */
    bubbles: true,
    /** A describing line for the things you face and press A on (props.yaml). */
    props: true,
    /** The cats step out from behind people before a talk (round 3). */
    room: true,
    /** The A button over a person or thing he faces (round 3). */
    prompt: true,
    /** The "!" bubble art over trainers (Assets' emote-alert). */
    emotes: true,
    battle: {
        /** Assets' move overlays (public/assets/battle/fx), synced to each one's hit frame. */
        moveFx: true,
        /** Assets' status feedback: buff, debuff, heal, scared, the KO poof. */
        statusFx: true,
        /** The move's effect plays while "X used Y!" is up; the press to go on comes after the hit. */
        fxWithLine: true,
        /** A tiny freeze on impact. */
        hitStop: true,
        /** Damage numbers that pop out of the target. */
        damageNumbers: true,
        /** Foes breathe and bob while waiting; squash when hit. */
        enemyIdle: true,
        /** Story's battle_flavour lines (intro, reactions, cat remarks, wins). */
        flavour: true,
        /** Sparkles and a party hop when you win. */
        victory: true
    }
};

export type FeelKey = Exclude<keyof typeof FEEL, 'enabled' | 'battle' | 'captions'>;

export function feelOn(key: FeelKey): boolean {
    return FEEL.enabled && FEEL[key];
}

export function battleFeelOn(key: keyof typeof FEEL.battle): boolean {
    return FEEL.enabled && FEEL.battle[key];
}

/** Asked once: the list stays live, so a change of the setting is still followed (asking every time was 3% of a phone's frame). */
const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export function reducedMotion(): boolean {
    return REDUCED?.matches ?? false;
}
