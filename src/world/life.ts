import Phaser from 'phaser';
import { playStep, type Surface } from '../audio/sfx';
import { has, t } from '../i18n/i18n';
import { PH_TILES, TILE, type Facing } from '../placeholder/placeholderArt';
import { facingBetween, type Actor } from './Actor';
import { feelOn, reducedMotion } from './feel';
import { addClip, clipAnim, hasClip, showEmote, type Emote } from './lifeArt';

/**
 * World life (feel pass, docs/design/feel-pass.md): what makes a map feel inhabited between story beats.
 * - ambient: per-area creatures, loops and particles: Assets' clips (src/world/lifeArt.ts), else tiny code-drawn sprites
 * - NPCs: look around, turn to you as you pass, a few take short walks near home
 * - steps: dust on paths and sand, a rustle in tall grass, a small squash per step, the camera looking ahead
 * - bubbles: passing remarks and NPCs' ambient lines (drawn by the Hud, in screen space)
 * Each part has its switch in FEEL (src/world/feel.ts).
 */

type Area = 'meadow' | 'town' | 'harbour' | 'dunes' | 'tower';
const MAP_AREA: Record<string, Area> = {
    hadera_hearth: 'meadow',
    meadow_road: 'meadow',
    gatt_gate: 'town',
    harbor_road: 'harbour',
    port_ashdod_tavern: 'harbour',
    dusty_dunes: 'dunes',
    pizza_oasis: 'dunes',
    tower_trail: 'dunes',
    crow_tower_1: 'tower',
    crow_tower_2: 'tower',
    crow_tower_3: 'tower'
};
/** ambient.passing.<key>: the tower floors share one set. */
const PASSING_KEY: Record<string, string> = { crow_tower_1: 'crow_tower', crow_tower_2: 'crow_tower', crow_tower_3: 'crow_tower' };

/** Over characters, under the 'above' layer (100000) and the cloud shadows. */
const SKY_DEPTH = 99000;
const LEAD = { x: 22, y: 14 };

export interface LifeNpc {
    actor: Actor;
    id: string;
    /** Undefeated trainers keep facing their line of sight. */
    watching: () => boolean;
    /** Guards and other NPCs that stand somewhere on purpose don't walk. */
    stays: boolean;
    /** There is a talk bubble over them (talkSigns.ts). */
    signed?: boolean;
}

export interface LifeHooks {
    player: Actor;
    npcs: () => LifeNpc[];
    /** Can an NPC step here (not solid, no object, no one standing there)? */
    free: (x: number, y: number) => boolean;
    locked: () => boolean;
    groundAt: (x: number, y: number) => number;
    /** The map's size in tiles. */
    mapSize: () => [number, number];
    /** Grace and Linux, following. */
    party: () => Actor[];
}

/** Ground birds: Assets' clips (sit, fly away), or the code-drawn sheet. */
interface BirdKind {
    sit: string;
    fly: string;
    drawn: string;
    ground: number[];
}
const BIRD_KINDS: Record<'songbird' | 'townbird' | 'gull' | 'crow', BirdKind> = {
    songbird: { sit: 'crt-songbird-peck', fly: 'crt-songbird-flyaway', drawn: 'life-bird', ground: [PH_TILES.grass, PH_TILES.path] },
    townbird: { sit: 'crt-songbird-peck', fly: 'crt-songbird-flyaway', drawn: 'life-pigeon', ground: [PH_TILES.stone, PH_TILES.path, PH_TILES.grass] },
    gull: { sit: 'crt-gull-stand', fly: 'crt-gull-fly', drawn: 'life-pigeon', ground: [PH_TILES.boardwalk, PH_TILES.sand, PH_TILES.stone] },
    crow: { sit: 'crt-crow-perch', fly: 'crt-crow-takeoff', drawn: 'life-crow', ground: [PH_TILES.sand, PH_TILES.wadi] }
};

/** How a small ground creature behaves: short dashes, side to side, stays put, or runs off when you come close. */
type Habit = 'dash' | 'shuffle' | 'idle' | 'shy';
interface Critter {
    sprite: Phaser.GameObjects.Sprite;
    name: string;
    habit: Habit;
    ground: number[];
    busy: boolean;
}

/** Idle NPCs now and then show one of these. */
const IDLE_EMOTES: Emote[] = ['note', 'ellipsis', 'question', 'note'];

// ---------------------------------------------------------------- tiny pixel sprites

type Palette = Record<string, string>;

/** A spritesheet drawn from rows of characters (one char = one pixel; '.' = clear). */
function pixelSheet(scene: Phaser.Scene, key: string, frames: string[][], palette: Palette): void {
    if (scene.textures.exists(key)) return;
    const h = frames[0].length;
    const w = frames[0][0].length;
    const tex = scene.textures.createCanvas(key, w * frames.length, h)!;
    const ctx = tex.getContext();
    frames.forEach((rows, f) =>
        rows.forEach((row, y) =>
            [...row].forEach((c, x) => {
                if (!palette[c]) return;
                ctx.fillStyle = palette[c];
                ctx.fillRect(f * w + x, y, 1, 1);
            })
        )
    );
    tex.refresh();
    frames.forEach((_, f) => tex.add(f, 0, f * w, 0, w, h));
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

function makeTextures(scene: Phaser.Scene): void {
    const anim = (key: string, frames: number[], rate: number, repeat = -1) => {
        if (!scene.anims.exists(key)) scene.anims.create({ key, frames: frames.map((f) => ({ key: key.split(':')[0], frame: f })), frameRate: rate, repeat });
    };
    // Butterfly: wings open / closed (white, tinted per butterfly).
    pixelSheet(scene, 'life-butterfly', [
        ['ww.ww', 'wwbww', '.wbw.', '..b..'],
        ['.....', '.wbw.', '.wbw.', '..b..']
    ], { w: '#ffffff', b: '#3b2a20' });
    anim('life-butterfly:flap', [0, 1], 9);
    // Small bird: stand, peck, wings up, wings down.
    const bird = (body: string, dark: string) => ({ b: body, d: dark, o: '#e0a040', l: '#5a4030' });
    const birdFrames = [
        ['......', '..bb..', '.bbbbo', 'bdbbb.', '..l.l.'],
        ['......', '......', '..bbb.', 'bdbbbb', '..l.lo'],
        ['d....d', '.b..b.', '..bbbo', '...b..', '......'],
        ['......', '..bbbo', '.b..b.', 'd....d', '......']
    ];
    pixelSheet(scene, 'life-bird', birdFrames, bird('#8a6a4a', '#5a4030'));
    pixelSheet(scene, 'life-pigeon', birdFrames, bird('#9aa0aa', '#6a707a'));
    pixelSheet(scene, 'life-crow', birdFrames, bird('#2a2630', '#14121a'));
    for (const k of ['life-bird', 'life-pigeon', 'life-crow']) {
        anim(`${k}:peck`, [0, 0, 0, 1, 0, 1, 0, 0, 0, 0], 6);
        anim(`${k}:fly`, [2, 3], 12);
    }
    // Gull gliding: a wide white V with dark tips.
    pixelSheet(scene, 'life-gull', [
        ['d.......d', '.ww...ww.', '...www...', '....o....'],
        ['.........', '.ww...ww.', 'd..www..d', '....o....']
    ], { w: '#f4f4f0', d: '#40444c', o: '#e0a040' });
    anim('life-gull:glide', [0, 0, 0, 1, 1, 0], 5);
    // Particles.
    pixelSheet(scene, 'life-px', [['ww', 'ww']], { w: '#ffffff' });
    pixelSheet(scene, 'life-leaf', [['.gg', 'gg.'], ['gg.', '.gg']], { g: '#ffffff' });
    pixelSheet(scene, 'life-glint', [['.w.', 'www', '.w.']], { w: '#ffffff' });
    pixelSheet(scene, 'life-blade', [['g', 'g', 'g']], { g: '#ffffff' });
    pixelSheet(scene, 'life-feather', [['..d', '.dd', 'dd.', 'd..']], { d: '#22202a' });
}

// ---------------------------------------------------------------- the life of a map

interface Flier {
    sprite: Phaser.GameObjects.Sprite;
    vx: number;
    vy: number;
    phase: number;
    baseY: number;
}

interface Bird {
    sprite: Phaser.GameObjects.Sprite;
    kind: BirdKind;
    art: boolean;
    fleeing: boolean;
}

/** What a step on this tile sounds like. */
function surfaceOf(g: number): Surface {
    if (([PH_TILES.path, PH_TILES.sand, PH_TILES.wadi] as number[]).includes(g)) return 'sand';
    if (([PH_TILES.boardwalk, PH_TILES.floor, PH_TILES.door] as number[]).includes(g)) return 'wood';
    if (([PH_TILES.stone, PH_TILES.stairs, PH_TILES.carpet] as number[]).includes(g)) return 'stone';
    return 'grass';
}

export class WorldLife {
    private readonly area: Area | undefined;
    private readonly still = reducedMotion();
    private readonly fliers: Flier[] = [];
    private readonly birds: Bird[] = [];
    private readonly timers: Phaser.Time.TimerEvent[] = [];
    private readonly critters: Critter[] = [];
    /** Butterfly clusters, crow flocks and other placed loops, destroyed with the map. */
    private readonly extras: Phaser.GameObjects.GameObject[] = [];
    private readonly flocks: Phaser.GameObjects.Sprite[] = [];
    private readonly emoting = new Set<string>();
    private steps = 0;
    private readonly npcNext = new Map<string, number>();
    private readonly homes = new Map<string, [number, number]>();
    private lead = { x: 0, y: 0 };
    private leadTarget = { x: 0, y: 0 };
    private lastRemark = '';
    private time = 0;

    constructor(private readonly scene: Phaser.Scene, private readonly mapId: string, private readonly hooks: LifeHooks) {
        this.area = MAP_AREA[mapId];
        makeTextures(scene);
        for (const n of hooks.npcs()) this.homes.set(n.id, [n.actor.tx, n.actor.ty]);
        // A moment later, once the camera has found the player (things spawn around the view).
        if (feelOn('ambient') && !this.still) this.later(150, () => this.startAmbient());
        if (feelOn('bubbles')) this.later(Phaser.Math.Between(9000, 14000), () => this.passingRemark());
        if (feelOn('npcLife') && !this.still) this.every([14000, 26000], () => this.catPlay());
    }

    destroy(): void {
        for (const tm of this.timers) tm.remove();
        for (const f of this.fliers) f.sprite.destroy();
        for (const b of this.birds) b.sprite.destroy();
        for (const c of this.critters) c.sprite.destroy();
        for (const o of this.extras) o.destroy();
    }

    private later(ms: number, fn: () => void): void {
        this.timers.push(this.scene.time.delayedCall(ms, fn));
    }

    private view(): Phaser.Geom.Rectangle {
        return this.scene.cameras.main.worldView;
    }

    // ---------------------------------------------------------------- ambient

    private startAmbient(): void {
        const a = this.area;
        if (a === 'meadow') {
            if (!this.butterflyClusters(4)) for (let i = 0; i < 4; i++) this.addButterfly();
            this.spawnBirds(BIRD_KINDS.songbird, 3);
            this.every([2600, 5200], () => this.leaf());
            this.every([700, 1400], () => this.mote(0xfff2b0, 0.55));
        } else if (a === 'town') {
            if (!this.butterflyClusters(2)) for (let i = 0; i < 2; i++) this.addButterfly();
            this.spawnBirds(BIRD_KINDS.townbird, 4);
            this.every([3200, 6000], () => this.leaf());
        } else if (a === 'harbour') {
            this.every([5000, 9000], () => this.gull());
            this.gull();
            this.spawnBirds(BIRD_KINDS.gull, 3);
            this.addCritters('crt-crab-scuttle', 2, [PH_TILES.sand], 'shuffle');
            if (hasClip(this.scene, 'crt-fish-jump')) this.every([3500, 7500], () => this.fishJump());
            this.every([500, 1000], () => this.mote(0xdff4ff, 0.5, true));
        } else if (a === 'dunes') {
            this.spawnBirds(BIRD_KINDS.crow, 2);
            this.addCritters('crt-lizard-scurry', 2, [PH_TILES.sand], 'dash');
            this.addCritters('crt-scarab-scuttle', 2, [PH_TILES.sand, PH_TILES.wadi], 'dash');
            this.addCritters('crt-snake-idle', 1, [PH_TILES.sand], 'idle', PH_TILES.rock);
            this.addCritters('crt-fennec-idle', 1, [PH_TILES.sand], 'shy');
            if (hasClip(this.scene, 'crt-hawk-shadow')) this.every([9000, 16000], () => this.hawkShadow());
            if (this.mapId === 'tower_trail') this.crowFlocks(2);
            this.every([180, 420], () => this.sandWisp());
            this.every([900, 1600], () => this.heatShimmer());
        } else if (a === 'tower') {
            this.every([500, 900], () => this.mote(0xffe2b0, 0.45));
            this.every([6000, 11000], () => this.feather());
        }
        // Water anywhere glints in the light.
        this.every([250, 520], () => this.glint());
    }

    private every(range: [number, number], fn: () => void): void {
        const tick = () => {
            fn();
            this.later(Phaser.Math.Between(...range), tick);
        };
        this.later(Phaser.Math.Between(...range), tick);
    }

    private randomInView(margin = 0): [number, number] {
        const v = this.view();
        return [Phaser.Math.Between(v.x - margin, v.right + margin), Phaser.Math.Between(v.y - margin, v.bottom + margin)];
    }

    private addButterfly(): void {
        const [x, y] = this.randomInView();
        const sprite = this.scene.add.sprite(x, y, 'life-butterfly').setDepth(SKY_DEPTH - 1);
        sprite.setTint(Phaser.Utils.Array.GetRandom([0xffe066, 0xffffff, 0xffb0d8, 0xa8d8ff]));
        sprite.play({ key: 'life-butterfly:flap', startFrame: Phaser.Math.Between(0, 1) });
        this.fliers.push({ sprite, vx: Phaser.Math.FloatBetween(-14, 14) || 8, vy: Phaser.Math.FloatBetween(-6, 6), phase: Math.random() * 6, baseY: y });
    }

    /** Birds sit on suitable ground near the player, peck, and fly off when you get close. */
    private spawnBirds(kind: BirdKind, count: number): void {
        for (let i = 0; i < count; i++) this.placeBird(kind, 400 + i * 300);
    }

    private placeBird(kind: BirdKind, delay: number): void {
        const ground = kind.ground;
        this.later(delay, () => {
            const p = this.hooks.player;
            for (let tries = 0; tries < 30; tries++) {
                const [x, y] = this.randomInView(-24);
                const tx = Math.floor(x / TILE);
                const ty = Math.floor(y / TILE);
                if (!ground.includes(this.hooks.groundAt(tx, ty)) || !this.hooks.free(tx, ty)) continue;
                if (Math.abs(tx - p.tx) + Math.abs(ty - p.ty) < 5) continue;
                const art = hasClip(this.scene, kind.sit) && hasClip(this.scene, kind.fly);
                const sprite = art ? addClip(this.scene, kind.sit, x, y, { loop: true, randomStart: true }) : this.scene.add.sprite(x, y, kind.drawn);
                sprite.setDepth(y).setFlipX(Math.random() < 0.5);
                if (!art) sprite.play({ key: `${kind.drawn}:peck`, startFrame: Phaser.Math.Between(0, 8) });
                const bird: Bird = { sprite, kind, art, fleeing: false };
                this.birds.push(bird);
                // Now and then hop a little.
                this.every([1800, 4200], () => {
                    if (bird.fleeing || !sprite.active) return;
                    const dx = Phaser.Math.Between(-6, 6);
                    sprite.setFlipX(dx < 0);
                    this.scene.tweens.add({ targets: sprite, x: sprite.x + dx, y: sprite.y - 3, duration: 110, yoyo: true, onComplete: () => sprite.active && (sprite.y += 3) });
                });
                return;
            }
        });
    }

    private flee(bird: Bird): void {
        bird.fleeing = true;
        const s = bird.sprite;
        const away = s.x >= this.hooks.player.sprite.x ? 1 : -1;
        s.setFlipX(away < 0).setDepth(SKY_DEPTH).play(bird.art ? clipAnim(this.scene, bird.kind.fly, true) : `${bird.kind.drawn}:fly`);
        this.scene.tweens.add({
            targets: s,
            x: s.x + away * 260,
            y: s.y - 220,
            duration: 1600,
            ease: 'Quad.easeIn',
            onComplete: () => {
                s.destroy();
                Phaser.Utils.Array.Remove(this.birds, bird);
                // A while later another one lands somewhere else.
                this.placeBird(bird.kind, Phaser.Math.Between(8000, 15000));
            }
        });
    }

    private gull(): void {
        const v = this.view();
        const dir = Math.random() < 0.5 ? 1 : -1;
        const y = Phaser.Math.Between(v.y + 20, v.y + v.height * 0.6);
        const x = dir > 0 ? v.x - 20 : v.right + 20;
        let s: Phaser.GameObjects.Sprite;
        if (hasClip(this.scene, 'crt-gull-fly')) s = addClip(this.scene, 'crt-gull-fly', x, y, { loop: true, randomStart: true });
        else s = this.scene.add.sprite(x, y, 'life-gull').play({ key: 'life-gull:glide', startFrame: Phaser.Math.Between(0, 5) });
        s.setDepth(SKY_DEPTH).setFlipX(dir < 0);
        this.fliers.push({ sprite: s, vx: dir * Phaser.Math.FloatBetween(26, 40), vy: 0, phase: Math.random() * 6, baseY: y });
    }

    private leaf(): void {
        const v = this.view();
        const s = this.scene.add.sprite(Phaser.Math.Between(v.x - 40, v.right - 80), v.y - 6, 'life-leaf', Phaser.Math.Between(0, 1));
        s.setTint(Phaser.Utils.Array.GetRandom([0x6aa84f, 0x8bc34a, 0xd4b24c])).setDepth(SKY_DEPTH);
        this.scene.tweens.add({ targets: s, x: s.x + Phaser.Math.Between(80, 160), y: v.bottom + 10, angle: Phaser.Math.Between(-200, 200), duration: Phaser.Math.Between(6000, 9000), onComplete: () => s.destroy() });
        this.scene.tweens.add({ targets: s, scaleX: -1, duration: 500, yoyo: true, repeat: -1 });
    }

    /** A soft mote of pollen (or spray, or dust in a sunbeam) drifting and fading. */
    private mote(color: number, alpha: number, low = false): void {
        const [x, y] = this.randomInView();
        const s = this.scene.add.image(x, low ? Math.max(y, this.view().centerY) : y, 'life-px').setTint(color).setAlpha(0).setDepth(SKY_DEPTH).setScale(0.5);
        this.scene.tweens.add({ targets: s, alpha, duration: 900, yoyo: true, hold: 1400 });
        this.scene.tweens.add({ targets: s, x: x + Phaser.Math.Between(-20, 20), y: s.y - Phaser.Math.Between(10, 26), duration: 3300, onComplete: () => s.destroy() });
    }

    private glint(): void {
        for (let tries = 0; tries < 6; tries++) {
            const [x, y] = this.randomInView();
            if (this.hooks.groundAt(Math.floor(x / TILE), Math.floor(y / TILE)) !== PH_TILES.water) continue;
            if (hasClip(this.scene, 'fx-sparkle')) {
                addClip(this.scene, 'fx-sparkle', x, y, { loop: false, destroyOnEnd: true }).setDepth(2).setAlpha(0.9);
                return;
            }
            const s = this.scene.add.image(Math.round(x), Math.round(y), 'life-glint').setAlpha(0).setDepth(2).setScale(0.6);
            this.scene.tweens.add({ targets: s, alpha: 0.85, scale: 1, duration: 220, yoyo: true, hold: 120, onComplete: () => s.destroy() });
            return;
        }
    }

    /** A thin streak of blown sand. */
    private sandWisp(): void {
        const v = this.view();
        const y = Phaser.Math.Between(v.y, v.bottom);
        const s = this.scene.add.image(v.x - 10, y, 'life-px').setTint(0xf3dca0).setAlpha(0.45).setScale(Phaser.Math.Between(3, 7), 0.5).setDepth(SKY_DEPTH);
        this.scene.tweens.add({ targets: s, x: v.right + 30, y: y - Phaser.Math.Between(4, 18), alpha: 0, duration: Phaser.Math.Between(900, 1500), onComplete: () => s.destroy() });
    }

    /** Heat haze: a faint wavering column rising off the sand. */
    private heatShimmer(): void {
        const [x, y] = this.randomInView();
        const s = this.scene.add.image(x, y, 'life-px').setTint(0xffffff).setAlpha(0).setScale(0.5, 8).setDepth(SKY_DEPTH);
        this.scene.tweens.add({ targets: s, alpha: 0.12, duration: 600, yoyo: true, hold: 300 });
        this.scene.tweens.add({ targets: s, y: y - 30, x: x + 4, duration: 1500, ease: 'Sine.easeInOut', onComplete: () => s.destroy() });
    }

    private feather(): void {
        const v = this.view();
        const s = this.scene.add.image(Phaser.Math.Between(v.x + 40, v.right - 40), v.y - 6, 'life-feather').setDepth(SKY_DEPTH);
        this.scene.tweens.add({ targets: s, y: v.bottom + 10, duration: 9000, onComplete: () => s.destroy() });
        this.scene.tweens.add({ targets: s, x: s.x + 24, angle: 30, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }

    // ---------------------------------------------------------------- Assets' creatures and loops

    /** Every tile of these ground types on the map. */
    private tilesOf(ground: number[]): [number, number][] {
        const [w, h] = this.hooks.mapSize();
        const out: [number, number][] = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ground.includes(this.hooks.groundAt(x, y))) out.push([x, y]);
        return out;
    }

    /** Up to n free tiles of a ground type, spread apart and away from the player. */
    private spots(ground: number[], n: number, spread = 5, nextTo?: number): [number, number][] {
        const p = this.hooks.player;
        const pool = Phaser.Utils.Array.Shuffle(this.tilesOf(ground)).filter(([x, y]) => {
            if (!this.hooks.free(x, y) || Math.abs(x - p.tx) + Math.abs(y - p.ty) < 4) return false;
            return nextTo === undefined || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.hooks.groundAt(x + dx, y + dy) === nextTo);
        });
        const out: [number, number][] = [];
        for (const t of pool) {
            if (out.length >= n) break;
            if (out.every(([x, y]) => Math.abs(x - t[0]) + Math.abs(y - t[1]) >= spread)) out.push(t);
        }
        return out;
    }

    /** Assets' butterfly loop over flowers (or grass). False when the clip isn't there. */
    private butterflyClusters(n: number): boolean {
        if (!hasClip(this.scene, 'amb-butterflies')) return false;
        const flowers = this.spots([PH_TILES.flowers], n, 6);
        const all = flowers.length >= n ? flowers : flowers.concat(this.spots([PH_TILES.grass], n - flowers.length, 6));
        for (const [x, y] of all) this.extras.push(addClip(this.scene, 'amb-butterflies', x * TILE + TILE / 2, y * TILE + TILE / 2, { loop: true, randomStart: true }).setDepth(SKY_DEPTH - 1));
        return true;
    }

    private addCritters(name: string, n: number, ground: number[], habit: Habit, nextTo?: number): void {
        if (!hasClip(this.scene, name)) return;
        for (const [x, y] of this.spots(ground, n, 6, nextTo)) this.addCritter(name, x, y, ground, habit);
    }

    private addCritter(name: string, tx: number, ty: number, ground: number[], habit: Habit): void {
        const x = tx * TILE + TILE / 2 + Phaser.Math.Between(-6, 6);
        const y = ty * TILE + TILE - 6;
        const sprite = addClip(this.scene, name, x, y, { loop: true, randomStart: true }).setDepth(y).setFlipX(Math.random() < 0.5);
        const c: Critter = { sprite, name, habit, ground, busy: false };
        this.critters.push(c);
        if (habit === 'dash') {
            sprite.anims.pause();
            this.every([1400, 4200], () => this.dash(c));
        } else if (habit === 'shuffle') {
            this.scene.tweens.add({ targets: sprite, x: sprite.x + Phaser.Math.Between(6, 10) * (Math.random() < 0.5 ? 1 : -1), duration: 900, yoyo: true, hold: 500, repeatDelay: 700, repeat: -1, ease: 'Sine.easeInOut' });
        }
    }

    /** A quick scurry to a nearby spot of the same ground, then still again. `from` runs away from the player. */
    private dash(c: Critter, from?: Phaser.Math.Vector2): void {
        const s = c.sprite;
        if (c.busy || !s.active) return;
        for (let tries = 0; tries < 8; tries++) {
            const angle = from ? Math.atan2(s.y - from.y, s.x - from.x) + Phaser.Math.FloatBetween(-0.6, 0.6) : Math.random() * Math.PI * 2;
            const len = from ? Phaser.Math.Between(40, 64) : Phaser.Math.Between(10, 28);
            const nx = s.x + Math.cos(angle) * len;
            const ny = s.y + Math.sin(angle) * len;
            const tx = Math.floor(nx / TILE);
            const ty = Math.floor(ny / TILE);
            if (!c.ground.includes(this.hooks.groundAt(tx, ty)) || !this.hooks.free(tx, ty)) continue;
            c.busy = true;
            s.setFlipX(nx < s.x).anims.resume();
            this.scene.tweens.add({
                targets: s, x: Math.round(nx), y: Math.round(ny), duration: Math.max(240, len * 9), ease: 'Quad.easeOut',
                onUpdate: () => s.setDepth(s.y),
                onComplete: () => {
                    c.busy = false;
                    if (s.active) s.anims.pause();
                }
            });
            return;
        }
    }

    /** A fish leaps out of the water near the player, with a splash going in and coming out. */
    private fishJump(): void {
        for (let tries = 0; tries < 10; tries++) {
            const [x, y] = this.randomInView(-40);
            const tx = Math.floor(x / TILE);
            const ty = Math.floor(y / TILE);
            const water = (dx: number, dy: number) => this.hooks.groundAt(tx + dx, ty + dy) === PH_TILES.water;
            if (!water(0, 0) || !water(1, 0) || !water(0, -1)) continue;
            const dir = Math.random() < 0.5 ? 1 : -1;
            const splash = (sx: number) => hasClip(this.scene, 'fx-splash') && addClip(this.scene, 'fx-splash', sx, y, { loop: false, destroyOnEnd: true }).setDepth(y);
            splash(x);
            const fish = addClip(this.scene, 'crt-fish-jump', x, y, { loop: false, destroyOnEnd: true }).setDepth(y + 1).setFlipX(dir < 0);
            this.scene.tweens.add({ targets: fish, x: x + dir * 16, duration: 740 });
            this.later(700, () => splash(x + dir * 16));
            return;
        }
    }

    /** A hawk passing overhead: only its shadow, sliding across the sand. */
    private hawkShadow(): void {
        const v = this.view();
        const dir = Math.random() < 0.5 ? 1 : -1;
        const y = Phaser.Math.Between(v.y + 30, v.bottom - 30);
        const s = addClip(this.scene, 'crt-hawk-shadow', dir > 0 ? v.x - 40 : v.right + 40, y, { loop: true }).setDepth(3).setScale(2).setFlipX(dir < 0);
        this.fliers.push({ sprite: s, vx: dir * Phaser.Math.FloatBetween(55, 75), vy: 0, phase: Math.random() * 6, baseY: y });
    }

    /** Crows sitting on the trail to the tower; they all take off when you come close. */
    private crowFlocks(n: number): void {
        if (!hasClip(this.scene, 'amb-crows-takeoff')) return;
        for (const [x, y] of this.spots([PH_TILES.sand], n, 8)) {
            const s = addClip(this.scene, 'amb-crows-takeoff', x * TILE + TILE / 2, y * TILE + TILE - 4, { loop: false });
            s.anims.pause();
            s.setDepth(s.y);
            this.flocks.push(s);
            this.extras.push(s);
        }
    }

    private updateCreatures(): void {
        const p = this.hooks.player.sprite;
        // Small animals never cover a person: on the same spot they're drawn behind.
        const people = [this.hooks.player, ...this.hooks.party(), ...this.hooks.npcs().map((n) => n.actor)].map((a) => a.sprite);
        for (const s of [...this.critters.map((c) => c.sprite), ...this.birds.filter((b) => !b.fleeing).map((b) => b.sprite)]) {
            if (!s.active) continue;
            const behind = people.filter((q) => q.visible && Math.abs(q.x - s.x) < 26 && q.y <= s.y && s.y - q.y < 30);
            s.setDepth(Math.min(s.y, ...behind.map((q) => q.y - 1)));
        }
        const near = (s: Phaser.GameObjects.Sprite, tiles: number) => Phaser.Math.Distance.Between(s.x, s.y, p.x, p.y) < TILE * tiles;
        for (const c of [...this.critters]) {
            if (!c.sprite.active || c.busy || !near(c.sprite, 2.2)) continue;
            if (c.habit === 'dash') this.dash(c, new Phaser.Math.Vector2(p.x, p.y));
            else if (c.habit === 'shy') {
                // Off it goes, and another turns up somewhere else later.
                c.busy = true;
                const s = c.sprite;
                const away = s.x >= p.x ? 1 : -1;
                s.setFlipX(away < 0);
                this.scene.tweens.add({ targets: s, x: s.x + away * 90, alpha: 0, duration: 650, ease: 'Quad.easeIn', onComplete: () => s.destroy() });
                Phaser.Utils.Array.Remove(this.critters, c);
                this.later(Phaser.Math.Between(9000, 16000), () => this.addCritters(c.name, 1, c.ground, 'shy'));
            }
        }
        for (const f of [...this.flocks]) {
            if (!near(f, 3.2)) continue;
            Phaser.Utils.Array.Remove(this.flocks, f);
            f.setDepth(SKY_DEPTH).anims.resume();
            f.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => f.setVisible(false));
        }
    }

    // ---------------------------------------------------------------- the cats

    private zoomTween: Phaser.Tweens.Tween | null = null;

    /** Netanel's real cats, now and then: Grace bonks Linux (he flinches), Linux meows, Linux gets the zoomies. */
    private catPlay(): void {
        if (this.hooks.locked() || this.hooks.player.moving) return;
        const grace = this.hooks.party().find((a) => a.id === 'grace');
        const linux = this.hooks.party().find((a) => a.id === 'linux');
        if (!grace || !linux || grace.moving || linux.moving || grace.busy || linux.busy || !linux.sprite.visible) return;
        const r = Math.random();
        if (r < 0.45 && Math.abs(grace.tx - linux.tx) + Math.abs(grace.ty - linux.ty) === 1) this.bonk(grace, linux);
        else if (r < 0.75) {
            linux.playOnce('meow');
            // The ♪ comes with the meow (playOnce marks him busy right away when it plays).
            if (linux.busy) showEmote(this.scene, linux.sprite.x, linux.sprite.y, 'note', 700);
        } else this.zoomies(linux);
    }

    private bonk(grace: Actor, linux: Actor): void {
        const toLinux = facingBetween(grace.tx, grace.ty, linux.tx, linux.ty);
        if (toLinux === 'north') return;
        grace.face(toLinux);
        grace.playOnce('bonk');
        // The bonk lands about halfway through; Linux turns to her and flinches.
        this.later(420, () => {
            const toGrace = facingBetween(linux.tx, linux.ty, grace.tx, grace.ty);
            if (toGrace !== 'north') linux.face(toGrace);
            linux.playOnce('flinch');
        });
    }

    /** A dash two tiles out along a free row and straight back to his spot. */
    private zoomies(linux: Actor): void {
        const dirs = (['east', 'west'] as const).filter((d) => {
            const dx = d === 'east' ? 1 : -1;
            return this.hooks.free(linux.tx + dx, linux.ty) && this.hooks.free(linux.tx + dx * 2, linux.ty);
        });
        if (!dirs.length) return;
        const dir = Phaser.Utils.Array.GetRandom(dirs);
        linux.face(dir);
        const s = linux.sprite;
        const home = s.x;
        linux.playOnce('zoom', 3).then(() => s.setFlipX(false));
        this.zoomTween = this.scene.tweens.add({
            targets: s,
            x: home + (dir === 'east' ? 1 : -1) * TILE * 2,
            duration: 520,
            ease: 'Sine.easeInOut',
            yoyo: true,
            hold: 120,
            onYoyo: () => s.setFlipX(true), // runs back the other way
            onComplete: () => {
                s.setFlipX(false);
                this.zoomTween = null;
            }
        });
    }

    // ---------------------------------------------------------------- per frame

    update(delta: number, facing: Facing, moving: boolean): void {
        this.time += delta;
        const dt = delta / 1000;
        const v = this.view();
        for (const f of this.fliers) {
            const s = f.sprite;
            if (s.texture.key === 'life-butterfly') {
                // Wander, with a wobbling flight; drift back into view if it leaves.
                if (Math.random() < 0.01) f.vx = Phaser.Math.FloatBetween(-16, 16);
                if (Math.random() < 0.01) f.vy = Phaser.Math.FloatBetween(-8, 8);
                if (s.x < v.x - 30) f.vx = Math.abs(f.vx) + 4;
                if (s.x > v.right + 30) f.vx = -Math.abs(f.vx) - 4;
                if (f.baseY < v.y) f.vy = Math.abs(f.vy) + 2;
                if (f.baseY > v.bottom) f.vy = -Math.abs(f.vy) - 2;
                f.baseY += f.vy * dt;
                s.x += f.vx * dt;
                s.y = Math.round(f.baseY + Math.sin(this.time / 260 + f.phase) * 5);
                s.setFlipX(f.vx < 0);
            } else {
                // Gull: glide across, a gentle bob, then gone.
                s.x += f.vx * dt;
                s.y = Math.round(f.baseY + Math.sin(this.time / 700 + f.phase) * 4);
                if (s.x < v.x - 60 || s.x > v.right + 60) {
                    s.destroy();
                    Phaser.Utils.Array.Remove(this.fliers, f);
                }
            }
        }
        const p = this.hooks.player.sprite;
        for (const b of [...this.birds]) {
            if (!b.fleeing && Phaser.Math.Distance.Between(b.sprite.x, b.sprite.y, p.x, p.y) < TILE * 2.6) this.flee(b);
        }
        this.updateCreatures();
        this.updateNpcs();
        this.updateLead(delta, facing, moving);
    }

    private updateLead(delta: number, facing: Facing, moving: boolean): void {
        if (!feelOn('cameraLead') || this.still) return;
        if (moving) {
            this.leadTarget = { x: facing === 'east' ? LEAD.x : facing === 'west' ? -LEAD.x : 0, y: facing === 'south' ? LEAD.y : facing === 'north' ? -LEAD.y : 0 };
        }
        const k = 1 - Math.pow(0.04, delta / 1000); // eases in over about a second
        this.lead.x += (this.leadTarget.x - this.lead.x) * k;
        this.lead.y += (this.leadTarget.y - this.lead.y) * k;
        // Follow offset is subtracted from the target: a negative offset looks ahead.
        this.scene.cameras.main.setFollowOffset(-Math.round(this.lead.x), -Math.round(this.lead.y));
    }

    // ---------------------------------------------------------------- NPCs

    private updateNpcs(): void {
        if (!feelOn('npcLife') || this.hooks.locked()) return;
        const now = this.scene.time.now;
        const p = this.hooks.player;
        for (const n of this.hooks.npcs()) {
            const a = n.actor;
            if (!a.sprite.visible || a.moving || n.watching()) continue;
            const next = this.npcNext.get(n.id) ?? now + Phaser.Math.Between(800, 4000);
            this.npcNext.set(n.id, next);
            const d = Math.abs(a.tx - p.tx) + Math.abs(a.ty - p.ty);
            // Someone walking right past gets looked at (quickly, without waiting for the next tick).
            if (d <= 2) {
                const want = facingBetween(a.tx, a.ty, p.tx, p.ty);
                if (a.facing !== want && now >= (this.npcNext.get(`${n.id}:turn`) ?? 0)) {
                    a.face(want);
                    this.npcNext.set(`${n.id}:turn`, now + 350);
                }
                continue;
            }
            if (now < next) continue;
            this.npcNext.set(n.id, now + Phaser.Math.Between(2500, 6500));
            if (feelOn('wander') && !n.stays && Math.random() < 0.35 && this.wander(n)) continue;
            if (feelOn('emotes') && !n.signed && d <= 9 && !this.emoting.has(n.id) && Math.random() < 0.08) {
                const shown = showEmote(this.scene, a.sprite.x, a.sprite.y, Phaser.Utils.Array.GetRandom(IDLE_EMOTES), 1100);
                if (shown) {
                    this.emoting.add(n.id);
                    shown.then(() => this.emoting.delete(n.id));
                    continue;
                }
            }
            if (Math.random() < 0.6) a.face(Phaser.Utils.Array.GetRandom(['north', 'south', 'east', 'west'] as Facing[]));
        }
    }

    /** One step, staying within a tile of home. */
    private wander(n: LifeNpc): boolean {
        const home = this.homes.get(n.id);
        if (!home) return false;
        const a = n.actor;
        const p = this.hooks.player;
        const options = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
            .map(([dx, dy]) => [a.tx + dx, a.ty + dy] as [number, number])
            .filter(([x, y]) => Math.abs(x - home[0]) + Math.abs(y - home[1]) <= 1)
            .filter(([x, y]) => this.hooks.free(x, y) && Math.abs(x - p.tx) + Math.abs(y - p.ty) > 1);
        if (!options.length) return false;
        const [x, y] = Phaser.Utils.Array.GetRandom(options);
        a.stepTo(x, y, 360).then(() => a.idle());
        return true;
    }

    // ---------------------------------------------------------------- steps

    /** The player (or a follower) set off toward a tile. */
    private feet = 0;

    onStep(actor: Actor, tx: number, ty: number, lead: boolean): void {
        // Zoomies end the moment the party walks on (the step's own tween takes over).
        if (actor.id === 'linux' && this.zoomTween) {
            this.zoomTween.stop();
            this.zoomTween = null;
            actor.sprite.setFlipX(false);
        }
        if (feelOn('squash') && !this.still) {
            const s = actor.sprite;
            this.scene.tweens.add({ targets: s, scaleX: 1.06, scaleY: 0.94, duration: s.anims.timeScale > 1 ? 45 : 70, yoyo: true, ease: 'Quad.easeOut' });
        }
        const g = this.hooks.groundAt(tx, ty);
        if (lead && this.feet++ % 2 === 0) playStep(this.scene, surfaceOf(g));
        if (!feelOn('steps') || this.still) return;
        const x = tx * TILE + TILE / 2;
        const y = ty * TILE + TILE - 5;
        if (([PH_TILES.path, PH_TILES.sand, PH_TILES.wadi] as number[]).includes(g)) {
            if (!hasClip(this.scene, 'fx-dust')) this.dust(x, y, g === PH_TILES.path ? 0xc8a878 : 0xf0dca8, lead ? 3 : 1);
            else if (lead && this.steps++ % 2 === 0) addClip(this.scene, 'fx-dust', x + Phaser.Math.Between(-4, 4), y + 3, { loop: false, destroyOnEnd: true }).setDepth(y - 1);
        }
        else if (g === PH_TILES.tallGrass) this.rustle(x, y);
    }

    private dust(x: number, y: number, color: number, n: number): void {
        for (let i = 0; i < n; i++) {
            const s = this.scene.add.image(x + Phaser.Math.Between(-6, 6), y, 'life-px').setTint(color).setAlpha(0.7).setDepth(y - 1);
            this.scene.tweens.add({ targets: s, x: s.x + Phaser.Math.Between(-6, 6), y: y - Phaser.Math.Between(3, 7), alpha: 0, scale: 1.6, duration: 380, ease: 'Quad.easeOut', onComplete: () => s.destroy() });
        }
    }

    private rustle(x: number, y: number): void {
        for (let i = 0; i < 3; i++) {
            const s = this.scene.add.image(x + Phaser.Math.Between(-8, 8), y - 4, 'life-blade').setTint(0x5fa84a).setDepth(y + 1);
            this.scene.tweens.add({ targets: s, y: s.y - Phaser.Math.Between(4, 9), angle: Phaser.Math.Between(-60, 60), alpha: 0, duration: 420, onComplete: () => s.destroy() });
        }
    }

    // ---------------------------------------------------------------- remarks

    /** Now and then someone nearby says something small (ambient.passing.<map>). */
    private passingRemark(): void {
        this.later(Phaser.Math.Between(22000, 40000), () => this.passingRemark());
        if (this.hooks.locked()) return;
        const key = PASSING_KEY[this.mapId] ?? this.mapId;
        const lines = ['a', 'b', 'c'].map((k) => `ambient.passing.${key}.${k}`).filter((k) => has(k) && k !== this.lastRemark);
        if (!lines.length) return;
        const p = this.hooks.player;
        const near = this.hooks
            .npcs()
            .filter((n) => n.actor.sprite.visible && !n.watching())
            .map((n) => ({ n, d: Math.abs(n.actor.tx - p.tx) + Math.abs(n.actor.ty - p.ty) }))
            .filter((x) => x.d <= 6)
            .sort((a, b) => a.d - b.d)[0];
        if (!near) return;
        this.lastRemark = Phaser.Utils.Array.GetRandom(lines);
        showBubble(this.scene, near.n.actor.sprite, t(this.lastRemark));
    }
}

/** A speech bubble over a sprite, drawn by the Hud (screen space, so the text is crisp). */
export function showBubble(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, text: string): void {
    if (!feelOn('bubbles')) return;
    // `at`: where the head really is on the tilted view (the sprite's own position is the flat map's).
    const tilted = scene as Phaser.Scene & { depth25d?: { screenAt(x: number, y: number, lift: number): [number, number] } | null };
    const at = () => tilted.depth25d?.screenAt(sprite.x, sprite.y, 46) ?? null;
    scene.game.events.emit('bubble', { sprite, text, camera: scene.cameras.main, at });
}

/** NPCs' ambient lines rotate after their main script: a, b, c, then the main one again. */
const ambientTurn = new Map<string, number>();
export function nextAmbientLine(npcId: string): string | null {
    const keys = ['a', 'b', 'c'].map((k) => `ambient.${npcId}.${k}`).filter((k) => has(k));
    if (!keys.length) return null;
    const turn = ambientTurn.get(npcId) ?? 0;
    ambientTurn.set(npcId, (turn + 1) % (keys.length + 1));
    return turn < keys.length ? t(keys[turn]) : null;
}

/** props.<id>.look for the thing on a tile (the map's own version first: hearth_, gate_ …). */
const MAP_PREFIX: Record<string, string> = {
    hadera_hearth: 'hearth',
    meadow_road: 'meadow',
    gatt_gate: 'gate',
    harbor_road: 'harbor',
    port_ashdod_tavern: 'tavern',
    dusty_dunes: 'dunes',
    pizza_oasis: 'oasis',
    tower_trail: 'trail',
    crow_tower_1: 'tower',
    crow_tower_2: 'tower',
    crow_tower_3: 'tower'
};
const TILE_PROPS: Partial<Record<number, string[]>> = {
    [PH_TILES.tree]: ['tree'],
    [PH_TILES.palm]: ['tree'],
    [PH_TILES.fruitTree]: ['fruit_tree', 'tree'],
    [PH_TILES.bench]: ['bench'],
    [PH_TILES.crate]: ['crate'],
    [PH_TILES.rock]: ['rock'],
    [PH_TILES.table]: ['table'],
    [PH_TILES.counter]: ['menu', 'oven'],
    [PH_TILES.lantern]: ['lantern', 'lamp'],
    [PH_TILES.fountain]: ['fountain_coin'],
    [PH_TILES.laundry]: ['laundry'],
    [PH_TILES.catTree]: ['cat_tree'],
    [PH_TILES.stairs]: ['stairs'],
    [PH_TILES.brokenWindow]: ['window'],
    [PH_TILES.sign]: ['signboard']
};
/** props.<key>.look, for decor that names its own line. */
export function lookLine(key: string): string | null {
    return key && has(`props.${key}.look`) ? t(`props.${key}.look`) : null;
}

export function propLine(mapId: string, tile: number): string | null {
    const prefix = MAP_PREFIX[mapId];
    for (const id of TILE_PROPS[tile] ?? []) {
        for (const key of [prefix && `props.${prefix}_${id}.look`, `props.${id}.look`]) if (key && has(key)) return t(key);
    }
    return null;
}
