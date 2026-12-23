/** Keeps the screen from sleeping while the game is open (the last scene waits without any input). Needs https or localhost. */
let on = false;

async function request(): Promise<void> {
    try {
        if (document.visibilityState === 'visible') await (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<unknown> } }).wakeLock?.request('screen');
    } catch {
        /* refused (battery saver): the checklist covers the system setting */
    }
}

export function keepAwake(): void {
    if (!on) {
        on = true;
        // The browser drops the lock whenever the page is hidden.
        document.addEventListener('visibilitychange', () => void request());
    }
    void request();
}
