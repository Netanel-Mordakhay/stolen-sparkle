import Phaser from 'phaser';

/**
 * Safari (Mac, and every browser on an iPhone) says it plays OGG but can't decode ours, so the whole game was silent.
 * It is told the truth here, and the MP3 of each sound is loaded instead. Other browsers are left alone.
 */
const isSafari = /Apple/.test(navigator.vendor);

/** Call before the game is made. */
export function preferMp3(): void {
    if (!isSafari) return;
    const media = HTMLMediaElement.prototype;
    const canPlayType = media.canPlayType;
    media.canPlayType = function (type) {
        return /ogg/.test(type) ? '' : canPlayType.call(this, type);
    };
}

/** Phaser asked the browser before preferMp3 could run. */
export function fixAudioSupport(game: Phaser.Game): void {
    if (isSafari) game.device.audio.ogg = game.device.audio.opus = false;
}

/**
 * Safari never gives back the memory of a sound that was played, unless its player is emptied after the stop (and its
 * 'ended' callback taken off). Every track and fight added 30 to 80 MB: 943 MB by the end of the game on an iPhone.
 */
export function freeStoppedSounds(): void {
    if (!isSafari) return;
    const proto = Phaser.Sound.WebAudioSound.prototype as unknown as Record<string, unknown>;
    for (const [method, field] of [['stopAndRemoveBufferSource', 'source'], ['stopAndRemoveLoopBufferSource', 'loopSource']]) {
        const stop = proto[method] as () => void;
        proto[method] = function (this: Record<string, AudioBufferSourceNode | null>) {
            const player = this[field];
            if (player) player.onended = null;
            stop.call(this);
            if (player) player.buffer = null;
        };
    }
}
