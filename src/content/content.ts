/**
 * Game data from content/*.yaml (language-neutral). Text lives in content/locales/, see i18n.ts.
 * Bundled at build time; dialogue scripts are merged from all files in content/dialogue/.
 */
import battlesData from '../../content/battles.yaml';
import fightersData from '../../content/fighters.yaml';
import monstersData from '../../content/monsters.yaml';
import movesData from '../../content/moves.yaml';
import npcsData from '../../content/npcs.yaml';
import partyData from '../../content/party.yaml';
import typesData from '../../content/types.yaml';

export interface TalkRule {
    if?: string;
    say: string;
}
export interface NpcDef {
    sprite: string;
    talk?: TalkRule[];
}

export const NPCS = (npcsData ?? {}) as Record<string, NpcDef>;

/** Memory pictures (content/photos.yaml): the texture key, and the file under public/assets/photos/ (swap the file to swap the picture). */
export interface PhotoDef {
    image?: string;
    file?: string;
}
export interface CreditSection {
    heading: string;
    lines: string[];
}
const creditFiles = import.meta.glob('../../content/credits.yaml', { eager: true }) as Record<string, { default?: { sections?: CreditSection[] } }>;
/** Options → Credits (content/credits.yaml). */
export const CREDITS: CreditSection[] = Object.values(creditFiles)[0]?.default?.sections ?? [];

const photoFiles = import.meta.glob('../../content/photos.yaml', { eager: true }) as Record<string, { default?: Record<string, PhotoDef> }>;
export const PHOTOS: Record<string, PhotoDef> = Object.values(photoFiles)[0]?.default ?? {};

/** A dialogue script: list of steps (see tech-plan §3). `file` is the dialogue file it came from (for text keys). */
export type Step = Record<string, unknown>;
export interface Script {
    id: string;
    file: string;
    steps: Step[];
}

const dialogueFiles = import.meta.glob('/content/dialogue/*.yaml', { eager: true }) as Record<string, { default: unknown }>;

export const SCRIPTS: Record<string, Script> = {};
for (const [path, module] of Object.entries(dialogueFiles)) {
    const file = path.split('/').pop()!.replace('.yaml', '');
    for (const [id, steps] of Object.entries((module.default ?? {}) as Record<string, Step[]>)) {
        SCRIPTS[id] = { id, file, steps: steps ?? [] };
    }
}

// ---------------------------------------------------------------- battle data


export interface Stats {
    hp: number;
    attack: number;
    defense: number;
    speed: number;
}
export interface CreatureDef {
    type: string;
    stats: Stats;
    moves: string[];
    /** Round 2 (the Red Dot): only Sir Nati's hits land; the cats get distracted. */
    elusive?: boolean;
    /** Party battle: this many of Sir Nati's hits end it, whatever the numbers say. */
    hits?: number;
}
export type MoveEffect = 'scare' | 'heal' | 'buff' | 'debuff';
export interface MoveDef {
    type: string;
    power: number;
    accuracy?: number;
    effect?: MoveEffect;
}
export interface BattleDef {
    trainer?: string;
    enemies: string[];
    /** Lines said in battle when a monster first comes out: monster id → dialogue script id (speech lines only). */
    scripted?: Record<string, string>;
    /** Party battle: the foes' HP multiplier for this fight (else party.yaml foe_hp). */
    foe_hp?: number;
}
export interface TypeDef {
    strong?: string[];
    weak?: string[];
}

export const TYPES = (typesData ?? {}) as Record<string, TypeDef>;
export const FIGHTERS = (fightersData ?? {}) as Record<string, CreatureDef>;
export const MONSTERS = (monstersData ?? {}) as Record<string, CreatureDef>;
export const MOVES = (movesData ?? {}) as Record<string, MoveDef>;
export const BATTLES = (battlesData ?? {}) as Record<string, BattleDef>;
/** Party battle numbers (content/party.yaml, round 2 battle style). */
export interface PartyBattleDef {
    attack: Record<string, { type: string; power: number; fx?: string }>;
    skills: Record<string, string[]>;
    snack: { heal: number; bag: number };
    guard: number;
    weak: number;
    resist: number;
    big_power: number;
    foe_hp: { solo: number; group: number };
    weak_spots?: Record<string, string[]>;
}
export const PARTY_BATTLE = partyData as PartyBattleDef;

/** The types that hit a foe hard: content/party.yaml weak_spots, else every type strong against its own. */
export function weakSpots(monster: string, type: string): string[] {
    const listed = PARTY_BATTLE.weak_spots?.[monster];
    if (listed?.length) return listed;
    return Object.keys(TYPES).filter((t) => TYPES[t]?.strong?.includes(type));
}

/** Party order. */
export const PARTY = ['nati', 'grace', 'linux'];

export function typeMultiplier(moveType: string, targetType: string): number {
    const def = TYPES[moveType];
    if (def?.strong?.includes(targetType)) return 2;
    if (def?.weak?.includes(targetType)) return 0.5;
    return 1;
}
