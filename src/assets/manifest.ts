/**
 * What Preload loads. Mirrors docs/design/asset-list.md (owned by Assets): keys and paths must match it.
 * A file that fails to load gets a placeholder texture of the listed size, so the game always runs.
 */
export interface ImageAsset {
    key: string;
    url: string;
    width: number;
    height: number;
    /** Pixel art: drawn with nearest-neighbour filtering. Painted art (title) stays smooth. */
    pixel: boolean;
}

export const IMAGES: ImageAsset[] = [
    // Title screen background (approved, in-game). The 640×360 `title-bg` exists too but isn't needed: the canvas is full HD.
    { key: 'title-bg-hd', url: 'assets/ui/title-bg-1920.png', width: 1920, height: 1080, pixel: false },
    // Logo with the title baked in. Other languages get `title-logo-hd-<lang>` (e.g. -he) when Assets makes them.
    // Logo v04 is pixel art at 2× (722×140); drawn at scale 1 with nearest filtering.
    { key: 'title-logo-hd', url: 'assets/ui/title-logo-hd.png', width: 722, height: 140, pixel: true },
    // "!" bubble over a trainer who spots you (tail points down-left).
    { key: 'emote-alert', url: 'assets/ui/emote-alert.png', width: 16, height: 16, pixel: true }
];

/** One animation of an overworld character: a single-row strip per direction, `<id>-<anim>-<dir>.png`, 48×48 frames. */
export interface CharacterAnim {
    frames: number;
    /** Milliseconds per frame. */
    ms: number;
    /** false: play once and hold the last frame (sit). */
    loop: boolean;
    /** Directions drawn, when not all four (the party's idle variations have no north). */
    dirs?: readonly ('south' | 'east' | 'north' | 'west')[];
}

/** An idle variation played once now and then while the character stands still (Grace's yawn, Linux's hop). */
export interface Fidget {
    /** One of these, picked at random among those drawn for the current facing. */
    anim: string | string[];
    /** Random pause between fidgets, in ms. */
    every: [number, number];
}

export interface CharacterSheet {
    id: string;
    anims: Record<string, CharacterAnim>;
    fidget?: Fidget;
    /** The pixel row the feet stand on (0-based), when it isn't the usual 41 (the taller Crow King: 46). */
    feetRow?: number;
}

export const CHARACTER_FRAME = 48;
const NO_NORTH = ['south', 'east', 'west'] as const;
export const DIRECTIONS = ['south', 'east', 'north', 'west'] as const;

/** Frame counts and timings from the asset list (Assets' notes per character). */
export const CHARACTERS: CharacterSheet[] = [
    {
        id: 'nati',
        anims: {
            idle: { frames: 4, ms: 130, loop: true },
            walk: { frames: 6, ms: 110, loop: true },
            scratch: { frames: 9, ms: 111, loop: false, dirs: NO_NORTH },
            shrug: { frames: 9, ms: 111, loop: false, dirs: NO_NORTH }
        },
        // A long wait: a puzzled head scratch or a shrug.
        fidget: { anim: ['scratch', 'shrug'], every: [14000, 24000] }
    },
    { id: 'anastasia', anims: { idle: { frames: 4, ms: 130, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    {
        id: 'grace',
        anims: {
            idle: { frames: 8, ms: 180, loop: true },
            walk: { frames: 6, ms: 130, loop: true },
            sit: { frames: 8, ms: 130, loop: false },
            yawn: { frames: 11, ms: 130, loop: false },
            // Party idle variations (Assets, from Netanel's notes on the real cats).
            stretch: { frames: 11, ms: 100, loop: false, dirs: NO_NORTH },
            bonk: { frames: 9, ms: 83, loop: false, dirs: NO_NORTH },
            pounce: { frames: 11, ms: 83, loop: false, dirs: NO_NORTH }
        },
        fidget: { anim: ['yawn', 'stretch', 'yawn', 'pounce'], every: [6000, 10000] }
    },
    {
        id: 'linux',
        anims: {
            idle: { frames: 8, ms: 90, loop: true },
            walk: { frames: 6, ms: 90, loop: true },
            sit: { frames: 8, ms: 130, loop: false },
            hop: { frames: 8, ms: 80, loop: false },
            eat: { frames: 9, ms: 100, loop: false, dirs: NO_NORTH },
            zoom: { frames: 9, ms: 62, loop: true, dirs: NO_NORTH },
            meow: { frames: 9, ms: 100, loop: false, dirs: NO_NORTH },
            flinch: { frames: 9, ms: 83, loop: false, dirs: NO_NORTH }
        },
        fidget: { anim: ['hop', 'eat', 'hop'], every: [3000, 6000] }
    },
    // NPCs (Assets, 2026-12-18). npcs.yaml picks them with `sprite: <id>`.
    { id: 'baker', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'grandma', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'bug_kid', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'boomer', anims: { idle: { frames: 4, ms: 110, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'crow_king', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } }, feetRow: 46 },
    // The family: idle only (Netanel's choice); if one moves in a scene it slides while idling.
    { id: 'natasha', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'albert', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'anatoli_bro', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'lena', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    // Story's townsfolk and route NPCs (Assets, 2026-12-18): walkers, then friends and family (idle only).
    { id: 'fisher', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'fish_seller', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'gate_guard', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'gull_scout', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'hiker', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'elder', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'tower_gull', anims: { idle: { frames: 4, ms: 160, loop: true }, walk: { frames: 6, ms: 110, loop: true } } },
    { id: 'anatoli', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'genia', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'roei', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'yonatan', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'eli', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'katia', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'omer', anims: { idle: { frames: 4, ms: 160, loop: true } } },
    { id: 'volt_boys', anims: { idle: { frames: 4, ms: 160, loop: true } } }
];

/** The old stand-in sprite names in npcs.yaml, drawn with real NPC art until each NPC gets its own (Assets' mapping). */
const SPRITE_STAND_INS: Record<string, string> = { villager_a: 'baker', villager_b: 'grandma', trainer: 'bug_kid' };

/** The character art to draw for a sprite id from npcs.yaml. */
export function resolveSprite(id: string): string {
    if (characterSheet(id)) return id;
    // A sprite name nobody has drawn yet: a villager stand-in, never the missing-texture square.
    return SPRITE_STAND_INS[id] ?? 'baker';
}

export function characterSheet(id: string): CharacterSheet | undefined {
    return CHARACTERS.find((c) => c.id === id);
}

/** Living title background (Assets): full motion at half speed, seamless 14 s loop, no audio. WebM first, MP4 fallback; title-bg-hd is its poster and fallback. */
export const TITLE_VIDEO_URLS = ['assets/ui/title-bg-live.webm', 'assets/ui/title-bg-live.mp4'];
/** Off (Netanel, 2026-12-18: video "too low quality, and not smooth"; chose "Animate in code" instead). True brings the video back. */
export const TITLE_VIDEO_ENABLED = false;

/** Registry key under which Preload lists the asset keys that failed to load (now placeholders). */
export const MISSING_ASSETS = 'missing-assets';

/**
 * The UI font (Pixelated Elegance, CC0, approved 2026-12-18). Pixel font on an 8-px grid: text sizes snap to multiples of 8.
 * Set to null to go back to the system font (and free sizes).
 */
/** Battle move overlays from Assets: fx.json (frame size, fps, anchor, hitFrame per move) + one strip per move. */
/** Enemy battle animations from Assets (idle loops; attack and hurt play once). Same canvas and origin as the stills. */
export const ENEMY_ANIMS_JSON = { key: 'enemy-anims', url: 'assets/battle/enemy-anims.json' };
export type EnemyAnimName = 'idle' | 'attack' | 'hurt' | 'taunt';
export const enemyAnimKey = (id: string, anim: EnemyAnimName) => `${id}-battle-${anim}`;
export type EnemyAnimDef = { file: string; frame_w: number; frame_h: number; frames: number; fps: number; loop: boolean; hitFrame?: number };

export const BATTLE_FX_JSON = { key: 'battle-fx', url: 'assets/battle/fx/fx.json' };
export const battleFxKey = (move: string) => `bfx-${move}`;
/** Assets' status feedback over a fighter (battle/fx/status.json): up, down, heal, scared, faint. */
export const STATUS_FX_JSON = { key: 'battle-status', url: 'assets/battle/fx/status.json' };
export type StatusFxName = 'up' | 'down' | 'heal' | 'scared' | 'faint';
export const statusFxKey = (name: StatusFxName) => `bstatus-${name}`;
export type StatusFxDef = { file: string; frame: [number, number]; frames: number; fps: number; loop: boolean; origin: [number, number] };
export type BattleFxDef = {
    file: string;
    frame_w: number;
    frame_h: number;
    frames: number;
    fps: number;
    anchor_px: [number, number];
    on: 'target' | 'user';
    layer: 'front' | 'behind';
    hitFrame: number;
};

export const UI_FONT_URL: string | null = 'assets/fonts/ui-font.ttf';
/** Anastasia's handwriting, for her notes only (smooth, weights 400 to 700, no Hebrew letters). */
export const NOTE_FONT_URL = 'assets/fonts/note-font.ttf';

/**
 * Dialogue portraits (Assets): public/assets/portraits/<speaker>.png, plus default.png for every other speaker.
 * The narrator never has one. Source art is PORTRAIT_SOURCE px square pixel art, drawn at PORTRAIT_SCALE× (nearest).
 * A file that isn't delivered yet falls back to default.png, then to a drawn placeholder.
 */
export const PORTRAIT_IDS = ['nati', 'crow_king', 'grace', 'linux', 'natasha', 'albert', 'anatoli_bro', 'lena', 'anatoli', 'genia', 'katia', 'omer', 'roei', 'yonatan', 'eli', 'anastasia', 'fish_seller', 'fisher', 'camel', 'pizza_courier', 'laundry_neighbour', 'backgammon_a', 'backgammon_b', 'trolley_grandma', 'lost_tourist', 'sleeping_student', 'matkot_a', 'matkot_b', 'gull', 'anastasia-worried', 'anastasia-happy', 'nati-worried', 'nati-happy'];
/** Round 3 UI pieces (Assets): the letter, its heart, the signboard. */
export const CARD_ART = ['ui-paper-card', 'ui-note-heart', 'ui-signboard'];
export const PORTRAIT_SOURCE = 96;
export const PORTRAIT_SCALE = 2;
export const portraitKey = (id: string): string => `portrait-${id}`;

/**
 * Code-animated title background (Netanel, 2026-12-18: "Animate in code"). Assets cuts the still into these.
 * Each part is optional: without the base and the leaves the title shows the plain still (as with reduced motion).
 */
/** Title menu pieces (Assets, 2026-12-18): a 4-frame 12×12 sparkle cursor and a 160×9 gold divider; drawn at 3×. */
export const TITLE_MENU_ART = {
    cursor: { key: 'ui-menu-cursor', url: 'assets/ui/ui-menu-cursor.png', frame: 12 },
    divider: { key: 'ui-divider-gold', url: 'assets/ui/ui-divider-gold.png' }
};

export const TITLE_LIVE = {
    /** The still with its painted leaves removed (code adds moving ones). */
    base: { key: 'title-base-hd', url: 'assets/ui/title-base-1920.png' },
    /** 8 frames of 32×32: 0–3 green leaf, 4–7 pink petal; each tumbles flat, turning, edge-on, turned back. */
    leaves: { key: 'title-leaves', url: 'assets/ui/title-leaves.png', frame: 32 }
};

/**
 * Music (Assets): public/assets/audio/music/<name>.ogg, plus .mp3 for browsers without OGG. OGG loops without a gap.
 * A missing file is silent.
 */
const track = (name: string) => ({ key: `music-${name}`, urls: [`assets/audio/music/${name}.ogg`, `assets/audio/music/${name}.mp3`] });
export const MUSIC = {
    title: track('title'),
    town: track('town'),
    harbour: track('harbour'),
    route: track('route'),
    battle: track('battle'),
    /** Round 2 (Assets): the battle rotation and the Crow King's own track. */
    battle1: track('battle-1'),
    battle2: track('battle-2'),
    battle3: track('battle-3'),
    battleBoss: track('battle-boss'),
    /** Plays once after a won battle. */
    victory: track('victory')
};
export type MusicName = keyof typeof MUSIC;

/** Which track plays on each map (a map not listed keeps whatever is playing). */
export const MAP_MUSIC: Record<string, MusicName> = {
    hadera_hearth: 'town',
    meadow_road: 'route',
    gatt_gate: 'town',
    harbor_road: 'harbour',
    port_ashdod_tavern: 'harbour',
    dusty_dunes: 'route',
    pizza_oasis: 'town',
    tower_trail: 'route',
    crow_tower_1: 'route',
    crow_tower_2: 'route',
    crow_tower_3: 'route'
};

/**
 * Cinematics (Cinematics session): public/assets/cinematics/. H.264 MP4, played by the Cinematic scene.
 * `cues` (optional): [{ key, start, end, position }] captions, text in locales cinematics.<key>.
 * Set OPENING_CINEMATIC_ENABLED false to go straight from New Game into the game, as before.
 */
export interface CinematicDef {
    url: string;
    cues?: string;
}
export const OPENING_CINEMATIC_ENABLED = true;
export const CINEMATICS: Record<string, CinematicDef> = {
    // v01 animatic (2026-12-18, silent, placeholder captions burned in); swap the file when the final cut lands.
    opening: { url: 'assets/cinematics/opening.mp4', cues: 'assets/cinematics/opening-cues.json' }
};

/** Battle art delivered by Assets (public/assets/battle/<id>-battle-<back|front>.png, 96×96, drawn at 3×, nearest). */
export const BATTLE_SPRITES = {
    back: ['nati', 'grace', 'linux'],
    front: ['puddle_beetle', 'grumpy_moth', 'crow_king']
};
