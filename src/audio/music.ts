import Phaser from 'phaser';
import { getSettings } from '../state/settings';
import { isPhone } from '../mobile/device';

/**
 * One music track at a time, kept on the game (not a scene), so it can fade across scene changes.
 * - Waits for the browser to allow sound (the first tap or key), then fades in.
 * - Loops seamlessly (Web Audio loop; deliver OGG for gapless loops, MP3 has encoder gaps).
 * - Follows the Music volume in Options; call applyMusicVolume() after changing it.
 * A track whose file hasn't been delivered is simply silent.
 * - On phones a track that has faded out leaves the memory (a decoded one takes tens of MB); see freeUnused().
 */

interface Playing {
    key: string;
    sound: Phaser.Sound.BaseSound & { volume: number };
    /** 0–1, the fade level; the real volume is fade × the Music setting. */
    level: number;
    target: number;
    /** Level change per ms (positive or negative). */
    rate: number;
    stopAtZero: boolean;
}

let game: Phaser.Game | null = null;
let current: Playing | null = null;
const fadingOut: Playing[] = [];

function musicVolume(): number {
    return getSettings().music / 100;
}

function apply(p: Playing): void {
    p.sound.volume = p.level * musicVolume();
}

/** Advances fades once per game step (independent of scenes and their tweens). */
function step(_time: number, delta: number): void {
    for (const p of [current, ...fadingOut]) {
        if (!p || p.rate === 0) continue;
        p.level = p.rate > 0 ? Math.min(p.target, p.level + p.rate * delta) : Math.max(p.target, p.level + p.rate * delta);
        if (p.level === p.target) p.rate = 0;
        apply(p);
        if (p.stopAtZero && p.level === 0) {
            p.sound.stop();
            p.sound.destroy();
            fadingOut.splice(fadingOut.indexOf(p), 1);
            freeUnused();
        }
    }
}

/** The last track that wasn't a battle's: what a fight goes back to. */
let home: string | null = null;
/** Short pieces (the victory jingle) stay, so they never come late. */
const jingles = new Set<string>();

/** Phones: drops every loaded track that isn't playing, fading, asked for, or waiting for the end of a fight. */
function freeUnused(): void {
    if (!isPhone || !game) return;
    const audio = game.cache.audio;
    for (const key of [...loading.keys()]) {
        if (!audio.exists(key) || key === current?.key || key === wanted || key === home || jingles.has(key) || fadingOut.some((p) => p.key === key)) continue;
        audio.remove(key);
        loading.delete(key);
    }
}

function attach(g: Phaser.Game): void {
    if (game === g) return;
    game = g;
    g.events.on(Phaser.Core.Events.STEP, step);
}

export interface Track {
    key: string;
    /** OGG first, MP3 as the fallback. */
    urls: string[];
}

/** The first file this browser can play, if it's really there (a dev server answers a missing file with the page). */
async function findFile(urls: string[]): Promise<string | null> {
    const probe = document.createElement('audio');
    for (const url of urls) {
        const type = url.endsWith('.ogg') ? 'audio/ogg' : url.endsWith('.mp3') ? 'audio/mpeg' : '';
        if (type && !probe.canPlayType(type)) continue;
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok && (res.headers.get('content-type') ?? '').startsWith('audio')) return url;
        } catch {
            /* offline or blocked: try the next one */
        }
        return null; // the playable format is missing: don't try the other
    }
    return null;
}

/** Loads a track the first time it's wanted; resolves false if it hasn't been delivered. */
const loading = new Map<string, Promise<boolean>>();
/** Where a track's file was, so one that was freed comes back without looking again. */
const foundAt = new Map<string, string>();
function ensureLoaded(scene: Phaser.Scene, track: Track): Promise<boolean> {
    if (scene.cache.audio.exists(track.key)) return Promise.resolve(true);
    let p = loading.get(track.key);
    if (!p) {
        p = Promise.resolve(foundAt.get(track.key) ?? findFile(track.urls)).then(
            (url) =>
                new Promise<boolean>((resolve) => {
                    if (!url) return resolve(false);
                    foundAt.set(track.key, url);
                    const loader = new Phaser.Loader.LoaderPlugin(scene); // its own loader: the scene's may be done
                    loader.audio(track.key, url);
                    loader.once(Phaser.Loader.Events.COMPLETE, () => {
                        const ok = scene.cache.audio.exists(track.key);
                        if (!ok) loading.delete(track.key); // the connection dropped: try again next time
                        resolve(ok);
                        loader.destroy();
                    });
                    loader.start();
                })
        );
        loading.set(track.key, p);
    }
    return p;
}

/** Starts (or keeps) a looping track with a soft fade-in; another playing track fades out. Missing tracks are silent. */
export function playMusic(scene: Phaser.Scene, track: Track, fadeMs = 2000): void {
    attach(scene.game);
    if (current?.key === track.key) return;
    stopMusic(fadeMs);
    wanted = track.key;
    if (!track.key.startsWith('music-battle')) home = track.key;
    ensureLoaded(scene, track).then((ok) => {
        // Still wanted (not left the title meanwhile), and the scene is still running.
        if (ok && wanted === track.key && scene.sys.isActive()) startTrack(scene, track.key, fadeMs);
        else freeUnused();
    });
}

/** The track last asked for; cleared by stopMusic, so a late load doesn't start a track that was left. */
let wanted: string | null = null;

function startTrack(scene: Phaser.Scene, key: string, fadeMs: number): void {
    if (current?.key === key) return;

    const start = () => {
        if (current?.key === key || wanted !== key) return;
        const sound = scene.game.sound.add(key, { loop: true, volume: 0 }) as Playing['sound'];
        current = { key, sound, level: 0, target: 1, rate: 1 / Math.max(fadeMs, 1), stopAtZero: false };
        sound.play();
    };
    // Browsers only allow sound after the first tap or key; Phaser unlocks it then.
    if (scene.game.sound.locked) scene.game.sound.once(Phaser.Sound.Events.UNLOCKED, start);
    else start();
}

/** Fades the current track out and stops it. */
export function stopMusic(fadeMs = 1000): void {
    wanted = null;
    if (!current) return;
    const p = current;
    current = null;
    p.target = 0;
    p.rate = -1 / Math.max(fadeMs, 1);
    p.stopAtZero = true;
    fadingOut.push(p);
}

/** The track playing (or about to), to come back to after a battle. */
export function currentTrackKey(): string | null {
    return wanted ?? current?.key ?? null;
}

/** Plays a short piece once (the victory jingle) at the Music volume, over whatever is playing. */
export function playJingle(scene: Phaser.Scene, track: Track, ms = JINGLE.ms): void {
    attach(scene.game);
    jingles.add(track.key);
    ensureLoaded(scene, track).then((ok) => {
        if (!ok || musicVolume() <= 0) return;
        const sound = scene.game.sound.add(track.key, { volume: musicVolume() }) as Playing['sound'];
        const p: Playing = { key: track.key, sound, level: 1, target: 1, rate: 0, stopAtZero: true };
        fadingOut.push(p);
        sound.play();
        // Only its opening: the whole piece is nearly 12 s.
        setTimeout(() => {
            p.target = 0;
            p.rate = -1 / JINGLE.fade;
        }, ms);
    });
}

const JINGLE = { ms: 3100, fade: 800 };

/** After the Music volume changes in Options. */
export function applyMusicVolume(): void {
    for (const p of [current, ...fadingOut]) if (p) apply(p);
}
