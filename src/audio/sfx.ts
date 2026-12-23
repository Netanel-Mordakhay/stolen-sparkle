import Phaser from 'phaser';
import { getSettings } from '../state/settings';

/**
 * Sound effects (Assets): public/assets/audio/sfx/<name>.ogg + .mp3, already levelled, loaded in Preload as sfx-<name>.
 * Content scripts play them with `sfx: <name>`. A missing one is silent.
 */
export const SFX_NAMES = [
    'menu-move', 'menu-confirm', 'menu-back', 'text-blip',
    'bump', 'door', 'battle-start',
    'hit', 'hit-super', 'hit-weak', 'faint', 'victory',
    'crash', 'reveal', 'heal',
    // Round 3 (Assets' audio-03).
    'alert', 'paper-open', 'paper-close', 'pigeon-wings', 'pigeon-coo', 'door-open', 'door-close', 'cheer', 'riff-1', 'riff-2', 'drum-fill',
    'amb-wind', 'amb-sea', 'amb-mall',
    ...['grass', 'sand', 'stone', 'wood'].flatMap((g) => [1, 2, 3].map((n) => `step-${g}-${n}`))
] as const;
export type SfxName = (typeof SFX_NAMES)[number];

export function sfxUrls(name: string): string[] {
    return [`assets/audio/sfx/${name}.ogg`, `assets/audio/sfx/${name}.mp3`];
}

/** Plays a sound effect at the SFX volume (times `volume`); silent if it isn't loaded or the volume is 0. */
export function playSfx(scene: Phaser.Scene, name: SfxName | string, volume = 1): void {
    const key = `sfx-${name}`;
    const level = (getSettings().sfx / 100) * volume;
    if (level <= 0 || !scene.cache.audio.exists(key)) return;
    scene.sound.play(key, { volume: level });
}

/**
 * Round 2 item 3: barks (Assets: public/assets/audio/barks/<speaker>-bark-<n>.ogg/.mp3, ElevenLabs voices and the cats).
 * One random bark when a speaker's text box opens (not on every line of the same speaker), at a slightly random pitch.
 * Text blips get a small pitch wobble too. VOICE.barks = false: silent text boxes with the old flat blip.
 */
export const VOICE = { barks: true, blipWobble: true };

/** How many barks each speaker has (speaker = npc id; Sir Nati is `nati`). */
export const BARKS: Record<string, number> = {
    nati: 4, grace: 3, linux: 4, crow_king: 3, gull: 3,
    natasha: 2, albert: 2, anatoli_bro: 2, lena: 2, anatoli: 2, genia: 2, katia: 2, omer: 2, roei: 2, yonatan: 2, eli: 2,
    grandma: 2, baker: 2, bug_kid: 2, fisher: 2, boomer: 2, hiker: 2, elder: 2, gate_guard: 2, red_dot: 2
};
/** Speakers that share another speaker's barks. */
const BARK_ALIAS: Record<string, string> = { gull_scout: 'gull', tower_gull_a: 'gull', tower_gull_b: 'gull', seagull_thief: 'gull' };

export const barkKey = (speaker: string, n: number) => `bark-${speaker}-${n}`;

export function loadBarks(scene: Phaser.Scene): void {
    if (!VOICE.barks) return;
    for (const [id, count] of Object.entries(BARKS))
        for (let n = 1; n <= count; n++) scene.load.audio(barkKey(id, n), [`assets/audio/barks/${id}-bark-${n}.ogg`, `assets/audio/barks/${id}-bark-${n}.mp3`]);
}

let lastBark: Phaser.Sound.BaseSound | null = null;

/** A random bark for this speaker at the SFX volume; nothing for the narrator or a speaker without barks. */
export function playBark(scene: Phaser.Scene, speaker: string): void {
    if (!VOICE.barks) return;
    const id = BARK_ALIAS[speaker] ?? speaker;
    const count = BARKS[id];
    const level = getSettings().sfx / 100;
    if (!count || level <= 0) return;
    const key = barkKey(id, Phaser.Math.Between(1, count));
    if (!scene.cache.audio.exists(key)) return;
    lastBark?.stop();
    lastBark = scene.sound.add(key, { volume: level * 0.9, detune: Phaser.Math.Between(-60, 60) });
    lastBark.once('complete', (s: Phaser.Sound.BaseSound) => s.destroy());
    lastBark.play();
}

/** The typing blip, a little higher or lower each time. */
export function playBlip(scene: Phaser.Scene, volume = 0.6): void {
    const level = (getSettings().sfx / 100) * volume;
    if (level <= 0 || !scene.cache.audio.exists('sfx-text-blip')) return;
    scene.sound.play('sfx-text-blip', { volume: level, detune: VOICE.blipWobble ? Phaser.Math.Between(-180, 180) : 0 });
}

// ---------------------------------------------------------------- round 3: footsteps and ambience

export const WORLD_SOUND = { footsteps: true, ambience: true };

export type Surface = 'grass' | 'sand' | 'stone' | 'wood';
let lastTake = 0;

/** One footstep: a random take (never the same twice running), its pitch a little off. */
export function playStep(scene: Phaser.Scene, surface: Surface, volume = 0.45): void {
    if (!WORLD_SOUND.footsteps) return;
    const level = (getSettings().sfx / 100) * volume;
    lastTake = (lastTake + Phaser.Math.Between(0, 1)) % 3 + 1;
    const key = `sfx-step-${surface}-${lastTake}`;
    if (level <= 0 || !scene.cache.audio.exists(key)) return;
    scene.sound.play(key, { volume: level, detune: Phaser.Math.Between(-80, 80) });
}

/** The quiet loop under each area. */
const AMBIENCE: Record<string, string> = {
    harbor_road: 'amb-sea',
    port_ashdod_tavern: 'amb-sea',
    dusty_dunes: 'amb-wind',
    tower_trail: 'amb-wind',
    pizza_oasis: 'amb-mall'
};
interface Bed {
    name: string;
    sound: Phaser.Sound.BaseSound & { volume: number };
    level: number;
    want: number;
}
const beds: Bed[] = [];
let bedGame: Phaser.Game | null = null;

/** Fades to a map's ambience (null = none) over about a second. It lives on the game, so it carries across a warp. */
export function setAmbience(scene: Phaser.Scene, mapId: string | null): void {
    const name = WORLD_SOUND.ambience && mapId ? AMBIENCE[mapId] : undefined;
    if (bedGame !== scene.game) {
        bedGame = scene.game;
        scene.game.events.on(Phaser.Core.Events.STEP, (_t: number, delta: number) => {
            for (const b of [...beds]) {
                b.level = Phaser.Math.Clamp(b.level + (b.want > b.level ? 1 : -1) * (delta / 1000), 0, 1);
                b.sound.volume = b.level * (getSettings().sfx / 100);
                if (b.level > 0 || b.want > 0) continue;
                b.sound.destroy();
                beds.splice(beds.indexOf(b), 1);
            }
        });
    }
    for (const b of beds) b.want = b.name === name ? 1 : 0;
    if (!name || beds.some((b) => b.name === name) || !scene.cache.audio.exists(`sfx-${name}`)) return;
    const sound = scene.game.sound.add(`sfx-${name}`, { loop: true, volume: 0 }) as Bed['sound'];
    sound.play();
    beds.push({ name, sound, level: 0, want: 1 });
}
