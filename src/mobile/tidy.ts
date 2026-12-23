import Phaser from 'phaser';
import { isApple, isPhone } from './device';

/**
 * iPhone: the game leaves 13 to 19 MB of small leftovers a second, and Safari lets 100 MB and more pile up before it
 * cleans. When that pile met the last scene's music and paintings, memory went to 690 MB. Safari can't be asked to clean,
 * but big empty buffers count towards its next clean-up, and cost no real memory while nothing is written into them. So a
 * few are asked for whenever the screen goes dark, and after a fight: 0.1 to 0.7 s, a few thousandths of a second each.
 *
 * The size matters: smaller pieces (4 to 16 MB) do take real memory until the clean-up.
 */
const PIECE = 32 * 1024 * 1024;
const EVERY_MS = 100;
const MOST = 12;

// Newer than the project's language setting; tidyInTheDark checks that it exists.
declare const WeakRef: (new <T extends object>(target: T) => { deref(): T | undefined }) | undefined;

/** Let go of at the start of a sweep; once it is gone, the clean-up has happened. */
let marker: object | null = {};
let busy = false;

function sweep(): void {
    if (busy || !marker || !WeakRef) return;
    busy = true;
    const gone = new WeakRef(marker);
    marker = null;
    let left = MOST;
    const step = () => {
        if (left-- > 0 && gone.deref()) {
            try {
                // The size is read so that the build can't drop the line as unused.
                if (new ArrayBuffer(PIECE).byteLength) {
                    window.setTimeout(step, EVERY_MS);
                    return;
                }
            } catch {
                /* no room for it: leave it to Safari */
            }
        }
        marker = {};
        busy = false;
    };
    window.setTimeout(step); // gone can't be cleaned in the turn that made it
}

/** Call before the game is made. */
export function tidyInTheDark(): void {
    if (!isPhone || !isApple || typeof WeakRef !== 'function') return;
    const camera = Phaser.Cameras.Scene2D.Camera.prototype;
    const fadeOut = camera.fadeOut;
    camera.fadeOut = function (...args) {
        sweep();
        return fadeOut.apply(this, args);
    };
    const systems = Phaser.Scenes.Systems.prototype;
    const shutdown = systems.shutdown;
    systems.shutdown = function (...args: Parameters<typeof shutdown>) {
        if (/^Battle/.test(this.settings.key)) sweep();
        return shutdown.apply(this, args);
    };
}
