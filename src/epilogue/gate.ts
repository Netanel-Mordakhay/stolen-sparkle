import Phaser from 'phaser';
import { gameState, hasFlag, setFlag } from '../state/gameState';
import { autosave, loadSave } from '../state/save';
import { tryAgain } from '../ui/tryAgain';
import { DEPTH_25D } from '../world/depth25d';

/**
 * The way from the tower to the last scene. The scene itself (Epilogue.ts and its text) is a separate chunk,
 * loaded only here. Overworld calls endingTakesOver() after every script and when a map opens.
 */
export const HOME = { map: 'hadera_hearth', spawn: 'from_route' };
const KEY = 'Epilogue';

type EpilogueModule = typeof import('./Epilogue');
let loading: Promise<EpilogueModule> | null = null;

function load(): Promise<EpilogueModule> {
    loading ??= import('./Epilogue').catch((e) => {
        loading = null; // try again next time
        throw e;
    });
    return loading;
}

/** Fetches it early and quietly (the tower, the last fight), and keeps trying for a while if the connection is poor. */
export function warmUp(tries = 12): void {
    load().catch(() => {
        if (tries > 1) window.setTimeout(() => warmUp(tries - 1), 5000);
    });
}

/** True when the ending takes control: the caller leaves the map locked and does nothing more. */
export function endingTakesOver(scene: Phaser.Scene, mapId: string): boolean {
    if (mapId.startsWith('crow_tower')) warmUp(); // ready before it's needed
    if (!hasFlag('finale_ready') || hasFlag('finale_done')) return false;
    DEPTH_25D.forceTime = 'dusk';
    const cam = scene.cameras.main;
    if (mapId !== HOME.map) {
        // Home at once: he never walks back.
        cam.fadeOut(1800, 0, 0, 0);
        cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => scene.scene.restart({ ...HOME }));
        return true;
    }
    cam.fadeOut(1, 0, 0, 0); // dark until the scene opens it
    void open(scene.game, true);
    return true;
}

async function open(game: Phaser.Game, onMap: boolean): Promise<void> {
    for (let attempt = 0; ; attempt++) {
        try {
            const { default: Epilogue } = await load();
            if (!game.scene.getScene(KEY)) game.scene.add(KEY, Epilogue, false);
            if (game.scene.isActive(KEY)) return;
            game.scene.start(KEY, { onMap });
            game.scene.bringToTop(KEY);
            return;
        } catch {
            if (attempt < 4) {
                await new Promise((r) => setTimeout(r, 600));
                continue;
            }
            await tryAgain(game);
            // Some browsers remember a failed file until the page reloads. Only when the page itself can be reached again.
            if (attempt > 4 && (await reachable())) {
                autosave(); // Continue comes straight back here
                window.location.reload();
                return;
            }
        }
    }
}

async function reachable(): Promise<boolean> {
    try {
        await load();
        return false; // it is here after all
    } catch {
        return fetch(window.location.href, { cache: 'no-store' }).then((r) => r.ok, () => false);
    }
}

// ---------------------------------------------------------------- the way out (docs/notes/day-of-checklist.md)

const CODES = ['KeyJ', 'KeyK', 'KeyL'];
const BUTTONS = [3, 4, 5];
const HOLD_MS = 1500;

export function installWayOut(game: Phaser.Game): void {
    const down = new Set<string>();
    window.addEventListener('keydown', (e) => down.add(e.code));
    window.addEventListener('keyup', (e) => down.delete(e.code));
    window.addEventListener('blur', () => down.clear());
    let since = 0;
    window.setInterval(() => {
        const pads = Array.from(navigator.getGamepads?.() ?? []);
        const on = CODES.every((c) => down.has(c)) || pads.some((p) => p && BUTTONS.every((b) => p.buttons[b]?.pressed));
        if (!on) since = 0;
        else if (!since) since = Date.now();
        else if (since > 0 && Date.now() - since >= HOLD_MS) {
            since = -1; // once per hold
            goHome(game);
        }
    }, 100);
}

export function goHome(game: Phaser.Game): void {
    const busy = (key: string) => game.scene.isActive(key);
    if (busy('Boot') || busy('Preload') || busy(KEY)) return;
    if (busy('Title')) loadSave(); // keep what was found so far
    for (const flag of ['quest_started', 'crow_king_beaten', 'got_shiny_thing', 'finale_ready']) setFlag(flag);
    setFlag('finale_done', false);
    Object.assign(gameState(), { map: HOME.map, x: -1, y: -1 });
    DEPTH_25D.forceTime = 'dusk';
    for (const s of [...game.scene.scenes]) {
        const status = s.sys.settings.status;
        if (s.sys.settings.key !== 'Minimap' && status > Phaser.Scenes.PENDING && status < Phaser.Scenes.SHUTDOWN) game.scene.stop(s.sys.settings.key);
    }
    try {
        game.scene.start('Overworld', { ...HOME });
    } catch {
        // the timer below opens the scene without the map
    }
    // If the map can't come up for any reason, the scene opens on its own backdrop.
    window.setTimeout(() => {
        const map = busy('Overworld') && (game.scene.getScene('Overworld') as Phaser.Scene & { mapId?: string }).mapId === HOME.map;
        if (!busy(KEY)) void open(game, map);
    }, 8000);
}
