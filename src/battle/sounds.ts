import Phaser from 'phaser';
import { getSettings } from '../state/settings';

/**
 * The fights' own sounds (Netanel's note 10): public/assets/audio/sfx/battle/<name>-<n>.mp3 + .ogg, n from 1.
 * COUNT is the contract with Assets: each name and how many takes it has. A fight loads only what it can need.
 * on = false: nothing is loaded, and the fights have their old sounds.
 */
export const FIGHT_SOUND = { on: true };

/** Every fight. */
const ALWAYS: Record<string, number> = {
    // Whose turn it is: very quiet, as it plays every few seconds.
    'turn-party': 2, 'turn-foe': 2,
    // A plain attack: setting off, then landing.
    'nati-swing': 3, 'nati-hit': 3, 'grace-swing': 3, 'grace-hit': 3, 'linux-swing': 3, 'linux-hit': 3,
    // The party's skills, as they start.
    heroic_lunge: 1, canteen_splash: 2, dramatic_speech: 1, precise_swipe: 2, fluff_up: 2, judging_stare: 1, pounce: 2, water_bowl_tip: 2, loud_meow: 2,
    // Any other hit landing, per type.
    'hit-sharp': 3, 'hit-fluffy': 3, 'hit-splashy': 3, 'hit-silly': 3,
    guard: 2, 'guard-hit': 2, snack: 2, miss: 3, 'stat-up': 1, 'stat-down': 1, scared: 1, 'party-down': 1
};

/** Foe moves, as they start. */
const MOVES_OWN: Record<string, number> = {
    bowl_slosh: 2, bowl_flood: 1, bowl_splash_back: 2,
    wheelie: 2, bass_drop: 1, three_on_one: 1,
    icy_gust: 2, soak: 2, splash: 2, bucket_drop: 2,
    wail: 1, phone_buzz: 2,
    reply_all: 2, overtime: 1,
    pop_quiz: 2, dust_cloud: 1, grumble: 1,
    flutter_slap: 2, spoon_storm: 1, button_barrage: 1,
    skitter: 1, zoomies: 2, lamp_stare: 1
};

/** Only in one foe's fight: its own version of a shared move (<foe>.<move>), and giving up (<foe>.down). */
const FOE_OWN: Record<string, number> = {
    'freezing_sea_wind.wail': 1,
    'exam_week.dust_cloud': 1,
    'crow_king.precise_swipe': 2, 'crow_king.dramatic_speech': 1,
    'crow_king.crown-off': 1, 'crow_king.crown-bounce': 2, 'crow_king.crown-roll': 1, 'crow_king.crown-back': 1,
    'crow_king.rage': 1, 'crow_king.slam': 3, 'crow_king.finish': 1, 'crow_king.down': 1,
    'water_bowl.down': 1, 'volt_boys.down': 1, 'freezing_sea_wind.down': 1, 'exam_week.down': 1,
    'night_siren.down': 1, 'water_lady.down': 1, 'manager_gastro.down': 1, 'red_dot.down': 1
};

const takes = (name: string) => ALWAYS[name] ?? MOVES_OWN[name] ?? FOE_OWN[name] ?? 0;
/** foe.move reads well here; the files use a dash. */
const keyOf = (name: string, n: number) => `fight-${name.replace('.', '-')}-${n}`;

/** Called from the fight's preload with its foes and every move they can make. */
export function loadFightSounds(scene: Phaser.Scene, foes: string[], moves: string[]): void {
    if (!FIGHT_SOUND.on) return;
    const names = [...Object.keys(ALWAYS), ...moves.filter((m) => MOVES_OWN[m] && !foes.every((f) => FOE_OWN[`${f}.${m}`])), ...Object.keys(FOE_OWN).filter((n) => foes.includes(n.split('.')[0]))];
    for (const name of new Set(names))
        for (let n = 1; n <= takes(name); n++) {
            const key = keyOf(name, n);
            const file = `assets/audio/sfx/battle/${name.replace('.', '-')}-${n}`;
            if (!scene.cache.audio.exists(key)) scene.load.audio(key, [`${file}.mp3`, `${file}.ogg`]) /* the mp3 is mono: half the memory */;
        }
}

const lastTake = new Map<string, number>();

/** Plays one take of the first of these that is loaded, never the same take twice in a row. False: none is, so the caller plays the old sound. */
export function fightSound(scene: Phaser.Scene, names: string | string[], volume = 1): boolean {
    for (const name of [names].flat()) {
        const there = Array.from({ length: takes(name) }, (_, i) => i + 1).filter((n) => scene.cache.audio.exists(keyOf(name, n)));
        if (!there.length) continue;
        const fresh = there.length > 1 ? there.filter((n) => n !== lastTake.get(name)) : there;
        const n = Phaser.Utils.Array.GetRandom(fresh);
        lastTake.set(name, n);
        const level = (getSettings().sfx / 100) * volume;
        if (level > 0) scene.sound.play(keyOf(name, n), { volume: level, detune: Phaser.Math.Between(-50, 50) });
        return true;
    }
    return false;
}
