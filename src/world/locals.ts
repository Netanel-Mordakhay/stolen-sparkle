import Phaser from 'phaser';
import type { Facing } from '../placeholder/placeholderArt';
import type { Actor } from './Actor';
import { reducedMotion } from './feel';
import { clipAnim, hasClip } from './lifeArt';

/**
 * Extra people around the world (docs/notes/plan-lively.md; positions explained in docs/design/lively-spots.md).
 * They're solid and you can talk to them (npcs.yaml), but they are kept apart from the map's own NPCs: no "?" on the
 * minimap, so friends stay easy to find, no passing remarks, and no part in story scenes. They aren't in worldMaps.ts,
 * because a new object there would move the decor. Their art (characters/folk.json) loads only with the map they stand
 * on; whoever's art is missing simply isn't there. Not in Anastasia's chapter.
 */
export const LOCALS_ON = true;
export const FOLK_JSON = { key: 'folk', url: 'assets/characters/folk.json' };

export interface LocalSpot {
    /** NPC id in npcs.yaml. */
    id: string;
    x: number;
    y: number;
    facing: Facing;
    /** Name in folk.json ('gull': the ambient life's gull). Missing: this one is in `sharedWith`'s picture. */
    art?: string;
    sharedWith?: string;
    /** Clip names; `sides`: '-east' or '-west' is added for the way they look. */
    idle?: string;
    walk?: string;
    sides?: boolean;
    /** Played once now and then. */
    now?: string[];
    /** Played once when Sir Nati comes near. */
    near?: string;
    /** Walks back and forth between these tiles; waits when Sir Nati comes up, then makes way. */
    stroll?: [number, number][];
    /** Only there while all these flags are set (comma list). */
    if?: string;
    /** Sits on something this many px high (the cat on the wall); `front`: px it is in front of that thing. */
    lift?: number;
    front?: number;
    /** How many tiles it fills, from x to the right; the picture stands in their middle. */
    tiles?: number;
}

export const LOCALS: Record<string, LocalSpot[]> = {
    hadera_hearth: [
        { id: 'laundry_neighbour', x: 2, y: 11, facing: 'east', art: 'neighbour', idle: 'hang-east' },
        { id: 'street_cat', x: 10, y: 7, facing: 'south', art: 'street_cat', idle: 'idle-south', now: ['yawn-south', 'sit-south'], lift: 14, front: 14 }
    ],
    meadow_road: [{ id: 'pizza_courier', x: 12, y: 7, facing: 'east', art: 'courier', idle: 'idle', walk: 'walk', sides: true, stroll: [[17, 7], [12, 7]] }],
    gatt_gate: [
        { id: 'backgammon_a', x: 12, y: 14, facing: 'south', art: 'backgammon', idle: 'idle', now: ['throw', 'protest'], tiles: 3 },
        { id: 'backgammon_b', x: 14, y: 14, facing: 'south', sharedWith: 'backgammon_a' }
    ],
    harbor_road: [
        { id: 'matkot_a', x: 30, y: 4, facing: 'east', art: 'matkot_a', idle: 'idle-east' },
        { id: 'gull', x: 32, y: 5, facing: 'south', art: 'gull' },
        { id: 'matkot_b', x: 34, y: 4, facing: 'west', art: 'matkot_b', idle: 'idle-west' }
    ],
    dusty_dunes: [{ id: 'camel', x: 24, y: 12, facing: 'west', art: 'camel', idle: 'chew', near: 'look', tiles: 2 }],
    pizza_oasis: [
        { id: 'pizza_courier_oasis', x: 7, y: 8, facing: 'south', art: 'courier', idle: 'idle-south', now: ['lost-south'] },
        { id: 'sleeping_student', x: 21, y: 9, facing: 'south', art: 'student', idle: 'sleep' },
        { id: 'trolley_grandma', x: 8, y: 6, facing: 'east', art: 'trolley_grandma', idle: 'idle', walk: 'walk', sides: true, stroll: [[20, 6], [5, 6]] }
    ],
    tower_trail: [
        { id: 'lost_tourist', x: 6, y: 5, facing: 'south', art: 'tourist', idle: 'idle-south', now: ['lost-south'] },
        // Her third note says "Tell the camel to move": it turns up out of sight of where the note is read.
        { id: 'camel_trail', x: 22, y: 8, facing: 'west', art: 'camel', idle: 'chew', near: 'look', tiles: 2, if: 'e2_camel,seen_tower_trail_note_trail' }
    ]
};

interface FolkClip {
    file: string;
    frame_w: number;
    frame_h: number;
    frames: number;
    fps: number;
    loop: boolean;
    origin_px: [number, number];
    hitFrame?: number;
}

const keyOf = (art: string, clip: string) => `folk-${art}-${clip}`;
const clipOf = (scene: Phaser.Scene, art: string, clip: string): FolkClip | undefined => scene.cache.json.get(FOLK_JSON.key)?.[art]?.[clip];
const clipsFor = (s: LocalSpot): string[] => {
    const both = (c?: string) => (!c ? [] : s.sides ? [`${c}-east`, `${c}-west`] : [c]);
    return [...both(s.idle), ...both(s.walk), ...(s.now ?? []), ...(s.near ? [s.near] : []), ...(s.art === 'matkot_a' ? ['hit-east'] : s.art === 'matkot_b' ? ['hit-west'] : [])];
};
const BALL = { art: 'matkot_ball', clip: 'still' };

/** In the scene's preload: the sheets this map needs and doesn't have yet. */
export function loadLocals(scene: Phaser.Scene, mapId: string): void {
    if (!LOCALS_ON) return;
    const want = (LOCALS[mapId] ?? []).flatMap((s) => (s.art ? clipsFor(s).map((c) => [s.art!, c]) : []));
    if (want.some(([a]) => a === 'matkot_a')) want.push([BALL.art, BALL.clip]);
    for (const [art, clip] of want) {
        const def = clipOf(scene, art, clip);
        const key = keyOf(art, clip);
        if (def && !scene.textures.exists(key)) scene.load.spritesheet(key, `assets/characters/${def.file}`, { frameWidth: def.frame_w, frameHeight: def.frame_h });
    }
}

/** The animation of a clip, made on first use; null when its sheet didn't load. */
function anim(scene: Phaser.Scene, art: string, clip: string): string | null {
    const def = clipOf(scene, art, clip);
    const key = keyOf(art, clip);
    if (!def || !scene.textures.exists(key)) return null;
    if (!scene.anims.exists(key)) scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: def.loop ? -1 : 0 });
    return key;
}

/** Gives a local their drawing. False: the art isn't there, so they stay away. */
export function dressLocal(scene: Phaser.Scene, spot: LocalSpot, actor: Actor): boolean {
    if (spot.art === 'gull') {
        if (!hasClip(scene, 'crt-gull-stand')) return false;
        const key = clipAnim(scene, 'crt-gull-stand', true);
        actor.useOwn(() => key, [0.5, 1]);
        return true;
    }
    const side = (f: Facing) => (spot.sides ? (f === 'west' ? '-west' : '-east') : '');
    const first = spot.art && spot.idle ? clipOf(scene, spot.art, spot.idle + side(spot.facing)) : undefined;
    if (!first || !clipsFor(spot).every((c) => anim(scene, spot.art!, c))) return false;
    let last: Facing = spot.facing;
    actor.useOwn(
        (walking, facing) => {
            if (facing === 'east' || facing === 'west') last = facing; // up or down a tile: they keep looking the way they walked
            return keyOf(spot.art!, (walking && spot.walk ? spot.walk : spot.idle!) + side(last));
        },
        [first.origin_px[0] / first.frame_w, (first.origin_px[1] + 1) / first.frame_h]
    );
    return true;
}

/** Their small habits: a yawn, a lost look at the map, the camel's stare, the matkot ball. */
export class LocalHabits {
    private readonly next = new Map<string, number>();
    private readonly seen = new Set<string>();
    private ball: Phaser.GameObjects.Image | null = null;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly people: { spot: LocalSpot; actor: Actor }[],
        private readonly player: Actor
    ) {
        if (reducedMotion()) return;
        const [a, b] = ['matkot_a', 'matkot_b'].map((id) => people.find((p) => p.spot.id === id)?.actor);
        if (a && b && scene.textures.exists(keyOf(BALL.art, BALL.clip))) {
            this.ball = scene.add.image(0, 0, keyOf(BALL.art, BALL.clip)).setVisible(false);
            scene.time.delayedCall(400, () => this.hit(a, 'matkot_a', 'hit-east', b, 'matkot_b', 'hit-west')); // not before the scene runs
        }
    }

    /** One player swings; as the paddle meets the ball it flies over, and the other swings in time for it. */
    private hit(from: Actor, art: string, clip: string, to: Actor, art2: string, clip2: string): void {
        const def = clipOf(this.scene, art, clip);
        if (!def || !this.scene.sys.isActive()) return;
        const swing = ((def.hitFrame ?? 5) / def.fps) * 1000;
        from.playOwn(keyOf(art, clip));
        this.scene.time.delayedCall(swing, () => {
            const FLY = 620;
            const dir = Math.sign(to.sprite.x - from.sprite.x);
            const [x0, x1] = [from.sprite.x + dir * 13, to.sprite.x - dir * 13];
            const ground = from.sprite.y;
            this.ball!.setVisible(true).setDepth(ground).setData('groundY', ground);
            this.scene.tweens.addCounter({
                from: 0,
                to: 1,
                duration: FLY,
                onUpdate: (tw) => {
                    const k = tw.getValue();
                    this.ball?.setPosition(x0 + (x1 - x0) * k, ground - 20 - Math.sin(k * Math.PI) * 16);
                }
            });
            this.scene.time.delayedCall(Math.max(0, FLY - swing), () => this.hit(to, art2, clip2, from, art, clip));
        });
    }

    update(): void {
        if (reducedMotion()) return;
        const now = this.scene.time.now;
        for (const { spot, actor } of this.people) {
            if (!spot.art || !actor.sprite.visible) continue;
            const d = Math.abs(actor.tx - this.player.tx) + Math.abs(actor.ty - this.player.ty);
            if (spot.near) {
                if (d > 6) this.seen.delete(spot.id);
                else if (d <= 4 && !this.seen.has(spot.id)) {
                    this.seen.add(spot.id);
                    actor.playOwn(keyOf(spot.art, spot.near));
                }
            }
            if (!spot.now) continue;
            const at = this.next.get(spot.id) ?? now + Phaser.Math.Between(1500, 4000);
            this.next.set(spot.id, at);
            if (now < at) continue;
            this.next.set(spot.id, now + Phaser.Math.Between(5000, 10000));
            actor.playOwn(keyOf(spot.art, Phaser.Utils.Array.GetRandom(spot.now)));
        }
    }
}
