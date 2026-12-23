import Phaser from 'phaser';

/**
 * Round 2 battle art from Assets: side views of the party (64 px, facing east) and the foes (96 px, facing west),
 * plus the turn-bar heads. Listed by battle/party-side.json and battle/enemy-side.json; anything missing just
 * falls back to the older sprites.
 */
export interface SideAnimDef {
    file: string;
    frame_w: number;
    frame_h: number;
    frames: number;
    fps: number;
    loop: boolean;
    hitFrame?: number;
    feet_row?: number;
}
export type SideAnim = 'idle' | 'attack' | 'hurt' | 'victory' | 'guard' | 'snack';

export const PARTY_SIDE_JSON = { key: 'party-side', url: 'assets/battle/party-side.json' };
export const ENEMY_SIDE_JSON = { key: 'enemy-side', url: 'assets/battle/enemy-side.json' };
export const TURN_HEADS = { key: 'turn-heads', url: 'assets/battle/turn-heads.png', json: 'turn-heads-map', jsonUrl: 'assets/battle/turn-heads.json', frame: 26 };

export const sideKey = (id: string, anim: SideAnim) => `side-${id}-${anim}`;

type SideFile = Record<string, Partial<Record<SideAnim, SideAnimDef>> & { still?: string }>;

/** Called from Preload. */
export function loadSideArt(scene: Phaser.Scene): void {
    for (const j of [PARTY_SIDE_JSON, ENEMY_SIDE_JSON]) {
        scene.load.once(`filecomplete-json-${j.key}`, (_k: string, _t: string, data: SideFile) => {
            for (const [id, anims] of Object.entries(data ?? {})) {
                if (id.startsWith('_') || !anims || typeof anims !== 'object') continue;
                for (const [anim, def] of Object.entries(anims)) {
                    const d = def as SideAnimDef;
                    if (!d?.file || !d.frame_w) continue;
                    scene.load.spritesheet(sideKey(id, anim as SideAnim), `assets/battle/${d.file}`, { frameWidth: d.frame_w, frameHeight: d.frame_h });
                }
            }
        });
        scene.load.json(j.key, j.url);
    }
    scene.load.spritesheet(TURN_HEADS.key, TURN_HEADS.url, { frameWidth: TURN_HEADS.frame, frameHeight: TURN_HEADS.frame });
    scene.load.json(TURN_HEADS.json, TURN_HEADS.jsonUrl);
}

/** Called from Preload.create: pixel art stays crisp. */
export function finishSideArt(scene: Phaser.Scene): void {
    for (const key of scene.textures.getTextureKeys()) if (key.startsWith('side-') || key === TURN_HEADS.key) scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/** The definition of one side animation, or null when Assets has none (or it failed to load). */
export function sideDef(scene: Phaser.Scene, id: string, anim: SideAnim): SideAnimDef | null {
    for (const j of [PARTY_SIDE_JSON, ENEMY_SIDE_JSON]) {
        const d = (scene.cache.json.get(j.key) as SideFile | undefined)?.[id]?.[anim];
        if (d?.frames && scene.textures.exists(sideKey(id, anim))) return d;
    }
    return null;
}

/** Makes (once) and returns the animation key, or null. */
export function sideAnimKey(scene: Phaser.Scene, id: string, anim: SideAnim): string | null {
    const d = sideDef(scene, id, anim);
    if (!d) return null;
    const key = sideKey(id, anim);
    if (!scene.anims.exists(key)) scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(key, { start: 0, end: d.frames - 1 }), frameRate: d.fps, repeat: d.loop ? -1 : 0 });
    return key;
}

/** The turn-bar head frame for someone, or null. */
export function turnHead(scene: Phaser.Scene, id: string): number | null {
    if (!scene.textures.exists(TURN_HEADS.key)) return null;
    const map = (scene.cache.json.get(TURN_HEADS.json) as { frames?: Record<string, number> } | undefined)?.frames;
    const f = map?.[id];
    return typeof f === 'number' ? f : null;
}
