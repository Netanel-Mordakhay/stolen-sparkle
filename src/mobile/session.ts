import type Phaser from 'phaser';
import { isApple } from './device';

/** What a phone takes away and has to be asked for again: sound, the awake screen, fullscreen and the sideways lock. */

/** After a call, a lock or another app the sound is suspended or (iPhone) interrupted. Asked on return and at every tap. */
function wakeSound(game: Phaser.Game): void {
    const context = (game.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
    if (context && context.state !== 'running' && context.state !== 'closed') void context.resume().catch(() => undefined);
}

type Lock = { released: boolean };
let lock: Lock | null = null;
let asking = false;
async function stayAwake(): Promise<void> {
    const api = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<Lock> } }).wakeLock;
    if (!api || asking || document.hidden || (lock && !lock.released)) return;
    asking = true;
    try {
        lock = await api.request('screen');
    } catch {
        /* refused (battery saver): asked again at the next tap */
    }
    asking = false;
}

/**
 * Android: fullscreen and locked sideways, so she can still leave it: asked once, and again after another app was open
 * (Android drops both then). iPhones have neither.
 */
let asked = false;
async function fillScreen(): Promise<void> {
    if (asked || isApple || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    asked = true;
    try {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
        asked = false; // refused this time: the next tap asks again
        return;
    }
    const way = screen.orientation as unknown as { type: string; lock?(o: string): Promise<void>; unlock?(): void };
    // Android tablets never answer and never turn; they shrink the page instead. Then let go, and the game turns itself.
    window.setTimeout(() => way.type.startsWith('portrait') && way.unlock?.(), 1500);
    try {
        await way.lock?.('landscape');
    } catch {
        /* the game turns itself instead (sideways.ts) */
    }
}

export function keepSession(game: Phaser.Game): void {
    // iPhone: play through the silent switch, like a video does.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    // Browsers grant these when a finger lifts, not when it lands.
    window.addEventListener(
        'touchend',
        () => {
            wakeSound(game);
            void stayAwake();
            void fillScreen();
        },
        true
    );
    const back = () => {
        if (document.hidden) {
            asked = false;
            return;
        }
        wakeSound(game);
        void stayAwake();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
}

const THREE_MS = 3000;
const CORNERS_MS = 5000;
/** Fingers that belong to the gesture land together and stay where they are. */
const TOGETHER_MS = 700;
const DRIFT = 45;
/** A corner, as a share of the screen's long and short side: about a thumb's width. */
const CORNER = { long: 0.12, short: 0.22 };

/**
 * The way out by touch (docs/notes/day-of-checklist.md): three fingers anywhere, put down together and held still for
 * 3 seconds. Some Androids use three fingers for screenshots, so one finger right in each top corner works too, held
 * for 5 seconds. Nothing else may touch the screen: a finger that lands late, moves or lifts, or one too many, spoils
 * it until every finger is up. So a two-handed grip with the thumbs playing can't do it.
 */
export function installHold(jump: () => void): void {
    const down = new Map<number, { x: number; y: number; at: number }>();
    let timer = 0;
    let spoiled = false;
    const spoil = () => {
        spoiled = true;
        window.clearTimeout(timer);
    };
    const inCorners = () => {
        // Corners of the game as she sees it: when it is turned, its top edge is the phone's right edge.
        const turned = document.documentElement.classList.contains('turned');
        const [w, h] = turned ? [innerHeight, innerWidth] : [innerWidth, innerHeight];
        const at = [...down.values()].map((p) => (turned ? { x: p.y, y: innerWidth - p.x } : p));
        const top = at.every((p) => p.y < h * CORNER.short);
        return top && at.some((p) => p.x < w * CORNER.long) && at.some((p) => p.x > w * (1 - CORNER.long));
    };
    const land = (e: TouchEvent) => {
        window.clearTimeout(timer);
        // The first finger on an empty screen starts afresh.
        if (e.touches.length === e.changedTouches.length) {
            down.clear();
            spoiled = false;
        }
        const now = performance.now();
        for (const t of Array.from(e.changedTouches)) down.set(t.identifier, { x: t.clientX, y: t.clientY, at: now });
        if (now - Math.min(...[...down.values()].map((p) => p.at)) > TOGETHER_MS || down.size > 3) spoil();
        if (spoiled) return;
        if (down.size === 3) timer = window.setTimeout(jump, THREE_MS);
        else if (down.size === 2 && inCorners()) timer = window.setTimeout(jump, CORNERS_MS);
    };
    const move = (e: TouchEvent) => {
        for (const t of Array.from(e.changedTouches)) {
            const p = down.get(t.identifier);
            if (p && Math.hypot(t.clientX - p.x, t.clientY - p.y) > DRIFT) spoil();
        }
    };
    window.addEventListener('touchstart', land, true);
    window.addEventListener('touchmove', move, true);
    window.addEventListener('touchend', spoil, true);
    window.addEventListener('touchcancel', spoil, true);
}
