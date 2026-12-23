import Phaser from 'phaser';
import { ahead, facingBetween, type Actor } from './Actor';
import { hasFlag } from '../state/gameState';
import type { Facing } from '../placeholder/placeholderArt';
import { reducedMotion } from './feel';
import { sideAnimKey, sideKey, type SideAnim } from '../battle/sideArt';
import { playSfx } from '../audio/sfx';
import { battleSpriteKey } from '../placeholder/placeholderArt';
import { showEmote } from './lifeArt';
import { mapObjectKey } from './mapArt';

/**
 * Round 2, item 7: encounters that don't feel like the handheld classics (Netanel: a + b + d + e).
 * - Wild foes are visible on the map and wander near home. Walk into one to fight it; from behind you get the
 *   first strike. If it notices you it gives chase for a moment, and if it bumps into your back it strikes first.
 *   They're slower than you, so most can be avoided.
 * - The cats warn you: Grace's "!" and Linux flinches when a foe comes near.
 * - Trainers are challengers: a short comic setup instead of the walk-up (Overworld.spotted).
 * - Round 3, sentries (`sentry`: tiles of sight): a story foe stands in its place, "!", walks up to you, says its line,
 *   then the fight (Overworld.challenge). `still`: it stays where it is (the phone); `window`: it isn't drawn, the "!" sits
 *   over its window (the Water Lady). Walking up takes 3 s at most, so a blocked way never stops the game.
 * Map objects: {"type": "foe", "x", "y", "name", "props": {"monster", "battle", "roam"}}; beaten = flag beat_<battle>.
 */
export const ENCOUNTERS = {
    /** Visible wild foes (off = the old step-on battle triggers stay). */
    wildFoes: true,
    /** Grace's "!" and Linux flinching when a foe is close. */
    catsWarn: true,
    /** Trainers: Story's setup_<npc> script instead of "!" and the walk-up. */
    challengers: true,
    /** Hitting from behind / being bumped decides who moves first. */
    firstStrike: true
};

const TILE = 32;
const NOTICE = 3; // tiles: a foe facing you this close gives chase
const WARN = 4; // tiles: the cats notice
const CHASE_MS = 3200;
const STEP_WANDER = 420;
const STEP_CHASE = 300; // the player steps in 200 ms: you can always outrun them
/** The longest a sentry may take to walk up. */
export const WALK_UP_MS = 3000;
const SCALE = 0.42; // 96 px battle frames → about 40 px on the map

export interface MapFoeObject {
    x: number;
    y: number;
    name?: string;
    props: Record<string, string | number | boolean>;
}

export interface FoeHost {
    player: Actor;
    followers: Actor[];
    /** Can a foe stand here (walkable, nobody there)? */
    free(x: number, y: number): boolean;
    /** The map is busy (talk, battle, warp): foes hold still. */
    busy(): boolean;
    /** Contact: start the fight. strike = who moves first. */
    engage(foe: WildFoe, strike: 'party' | 'foes' | undefined): void;
}

export interface WildFoe {
    name: string;
    monster: string;
    battle: string;
    /** Optional Story script that runs the fight (it holds `- battle:`) instead of the plain setup + battle. */
    script?: string;
    /** Sight in tiles of a sentry (0 = a wandering wild foe). */
    sentry: number;
    still: boolean;
    window: boolean;
    home: { x: number; y: number };
    roam: number;
    tx: number;
    ty: number;
    facing: Facing;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Ellipse;
    moving: boolean;
    nextAt: number;
    chaseUntil: number;
    warned: boolean;
}

export class WildFoes {
    readonly list: WildFoe[] = [];
    private now = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        objects: MapFoeObject[],
        private readonly host: FoeHost
    ) {
        if (!ENCOUNTERS.wildFoes) return;
        for (const o of objects) {
            const battle = String(o.props.battle ?? '');
            const monster = String(o.props.monster ?? '');
            if (!battle || !monster || hasFlag(`beat_${battle}`)) continue;
            this.list.push(this.make(o, monster, battle));
        }
    }

    private make(o: MapFoeObject, monster: string, battle: string): WildFoe {
        const s = this.scene;
        const idle = sideAnimKey(s, monster, 'idle');
        const dot = monster === 'red_dot';
        const key = dot ? dotTexture(s) : idle ? sideKey(monster, 'idle') : battleSpriteKey(s, monster, 'front');
        const sprite = s.add.sprite(0, 0, key, dot ? undefined : 0).setOrigin(0.5, 1).setScale(dot ? 1.3 : SCALE);
        if (dot) sprite.setData('ownLight', true); // the night doesn't dim a laser
        // The dot is drawn plainly: added light turned it pink on the night ground.
        if (!dot && idle) sprite.play({ key: idle, startFrame: (o.x * 3 + o.y) % 4 });
        else if (!dot && !reducedMotion()) s.tweens.add({ targets: sprite, scaleY: SCALE * 0.94, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        const shadow = s.add.ellipse(0, 0, 26, 8, 0x10081a, 0.3);
        const foe: WildFoe = {
            name: o.name ?? `${monster}_${o.x}_${o.y}`,
            monster,
            battle,
            script: o.props.script ? String(o.props.script) : undefined,
            sentry: Number(o.props.sentry ?? 0),
            still: !!o.props.still || !!o.props.window,
            window: !!o.props.window,
            home: { x: o.x, y: o.y },
            roam: Number(o.props.roam ?? 3),
            tx: o.x,
            ty: o.y,
            facing: 'west',
            sprite,
            shadow,
            moving: false,
            nextAt: 600 + ((o.x * 97 + o.y * 31) % 900),
            chaseUntil: 0,
            warned: false
        };
        if (foe.window) {
            // Assets drew her on an empty canvas the size of her building, so she sits in its window.
            const lady = mapObjectKey('apartments-lady');
            this.windowX = (Number(o.props.houseX ?? o.x) + 0.5) * TILE;
            if (s.textures.exists(lady)) sprite.stop().setTexture(lady).setOrigin(0.5, 157 / 170).setScale(1);
            else sprite.setAlpha(0);
        }
        if (foe.window || dot) shadow.setVisible(false);
        this.place(foe);
        return foe;
    }

    private windowX = 0;

    private place(f: WildFoe): void {
        const x = f.window ? this.windowX : f.tx * TILE + TILE / 2;
        const y = (f.ty + 1) * TILE - (f.window ? 1 : 3);
        f.sprite.setPosition(x, y).setDepth(y);
        f.shadow.setPosition(x, y - 2).setDepth(y - 1);
    }

    private face(f: WildFoe, facing: Facing): void {
        f.facing = facing;
        // The side views look west; east flips them (north and south keep the last side).
        if (facing === 'east') f.sprite.setFlipX(true);
        if (facing === 'west') f.sprite.setFlipX(false);
    }

    /** The foe on a tile, if any. */
    at(x: number, y: number): WildFoe | undefined {
        return this.list.find((f) => f.tx === x && f.ty === y);
    }

    /** The player walks into a foe: from behind (same way it faces) is a first strike. */
    strikeFromPlayer(f: WildFoe, playerFacing: Facing): 'party' | undefined {
        return ENCOUNTERS.firstStrike && playerFacing === f.facing ? 'party' : undefined;
    }

    /** Gone for good: it fades out (the map goes on at once). */
    leave(f: WildFoe): void {
        this.list.splice(this.list.indexOf(f), 1);
        f.shadow.destroy();
        this.scene.tweens.add({ targets: f.sprite, alpha: 0, duration: 350, onComplete: () => f.sprite.destroy() });
    }

    remove(f: WildFoe): void {
        f.sprite.destroy();
        f.shadow.destroy();
        const i = this.list.indexOf(f);
        if (i >= 0) this.list.splice(i, 1);
    }

    destroy(): void {
        for (const f of [...this.list]) this.remove(f);
    }

    update(delta: number): void {
        this.now += delta;
        if (!this.list.length || this.host.busy()) return;
        const p = this.host.player;
        for (const f of this.list) {
            const dist = Math.abs(f.tx - p.tx) + Math.abs(f.ty - p.ty);
            if (f.sentry) {
                if (!f.window) this.warnCats(f, dist);
                if (monsterFidgets(f) && !f.moving && this.now >= f.nextAt) this.skitter(f);
                if (f.monster === PHONE && this.now >= f.nextAt) this.buzz(f);
                continue;
            }
            this.warnCats(f, dist);
            if (f.moving || this.now < f.nextAt) continue;
            // It notices you when it's looking your way (or you're right next to it).
            const toward = facingBetween(f.tx, f.ty, p.tx, p.ty);
            if (this.now > f.chaseUntil && dist <= NOTICE && (toward === f.facing || dist <= 1)) {
                f.chaseUntil = this.now + CHASE_MS;
                this.face(f, toward);
                if (!reducedMotion()) {
                    void showEmote(this.scene, f.sprite.x, f.sprite.y - 6, 'alert', 360);
                    this.scene.tweens.add({ targets: f.sprite, y: f.sprite.y - 8, duration: 110, yoyo: true });
                }
                f.nextAt = this.now + 520;
                continue;
            }
            if (this.now < f.chaseUntil) this.chaseStep(f);
            else this.wanderStep(f);
        }
    }

    /** Some foe is after the player right now. */
    chasing(): boolean {
        return this.list.some((f) => this.now < f.chaseUntil);
    }

    /** The sentry that sees the player now (checked after every step). */
    watching(): WildFoe | undefined {
        const p = this.host.player;
        return this.list.find((f) => f.sentry && Math.abs(f.tx - p.tx) + Math.abs(f.ty - p.ty) <= f.sentry);
    }

    /** "!" over a sentry with its own sound, and it turns to the player. */
    async notice(f: WildFoe): Promise<void> {
        const p = this.host.player;
        this.face(f, facingBetween(f.tx, f.ty, p.tx, p.ty));
        playSfx(this.scene, 'alert', 0.9);
        if (!reducedMotion() && !f.window) this.scene.tweens.add({ targets: f.sprite, y: f.sprite.y - 8, duration: 110, yoyo: true });
        await showEmote(this.scene, f.sprite.x, f.sprite.y - (f.window ? 46 : f.monster === 'red_dot' ? -20 : 4), 'alert', 480, f.sprite.y);
    }

    /** It walks the shortest way to a tile next to the player. Ends after 3 s wherever it is. */
    async walkUp(f: WildFoe): Promise<void> {
        if (f.still) return;
        const p = this.host.player;
        const way = findWay([f.tx, f.ty], [p.tx, p.ty], (x, y) => this.host.free(x, y) && !this.list.some((o) => o !== f && o.tx === x && o.ty === y));
        if (!way) return;
        const walk = sideAnimKey(this.scene, f.monster, 'walk' as SideAnim);
        const idle = sideAnimKey(this.scene, f.monster, 'idle');
        if (walk) f.sprite.play(walk);
        let late = false;
        const steps = async () => {
            for (const [x, y] of way) {
                if (late || !f.sprite.active) return;
                await new Promise<void>((done) => this.step(f, x, y, 230, 0, done));
            }
        };
        await Promise.race([steps(), new Promise<void>((r) => void this.scene.time.delayedCall(WALK_UP_MS, r))]);
        late = true;
        if (f.sprite.active) {
            if (walk && idle) f.sprite.play(idle);
            this.face(f, facingBetween(f.tx, f.ty, p.tx, p.ty));
        }
    }

    /** The phone rings: it shivers where it lies. */
    private buzz(f: WildFoe): void {
        f.nextAt = this.now + 1500;
        if (!reducedMotion()) this.scene.tweens.add({ targets: f.sprite, angle: { from: -5, to: 5 }, duration: 45, yoyo: true, repeat: 6, onComplete: () => f.sprite.setAngle(0) });
    }

    /** The dot can't keep still. */
    private skitter(f: WildFoe): void {
        f.nextAt = this.now + Phaser.Math.Between(250, 900);
        if (reducedMotion()) return;
        const x = f.home.x * TILE + TILE / 2 + Phaser.Math.Between(-14, 14);
        const y = (f.home.y + 1) * TILE - 3 - Phaser.Math.Between(0, 16);
        this.scene.tweens.add({ targets: f.sprite, x, y, duration: 120, onUpdate: () => f.sprite.setDepth(f.sprite.y) });
    }

    private warnCats(f: WildFoe, dist: number): void {
        if (!ENCOUNTERS.catsWarn) return;
        if (dist >= WARN + 3) f.warned = false;
        if (f.warned || dist > WARN) return;
        f.warned = true;
        const [grace, linux] = [this.host.followers.find((a) => a.id === 'grace'), this.host.followers.find((a) => a.id === 'linux')];
        if (grace && !reducedMotion()) {
            void showEmote(this.scene, grace.sprite.x, grace.sprite.y, 'alert', 500);
            this.scene.tweens.add({ targets: grace.sprite, y: grace.sprite.y - 6, duration: 90, yoyo: true });
        }
        // Linux hides: a flinch and a quick duck behind Sir Nati.
        if (linux) {
            void linux.playOnce('flinch');
            if (!reducedMotion()) this.scene.tweens.add({ targets: linux.sprite, scaleY: linux.sprite.scaleY * 0.85, duration: 140, yoyo: true, hold: 500 });
        }
    }

    private chaseStep(f: WildFoe): void {
        const p = this.host.player;
        const dx = p.tx - f.tx;
        const dy = p.ty - f.ty;
        const tries: Facing[] = Math.abs(dx) >= Math.abs(dy) ? [dx > 0 ? 'east' : 'west', dy > 0 ? 'south' : 'north'] : [dy > 0 ? 'south' : 'north', dx > 0 ? 'east' : 'west'];
        for (const dir of tries) {
            const [nx, ny] = ahead(f.tx, f.ty, dir);
            if (nx === p.tx && ny === p.ty) {
                // It bumps into you: from behind, it gets the first move.
                this.face(f, dir);
                const strike = ENCOUNTERS.firstStrike && p.facing === dir ? 'foes' : undefined;
                this.host.engage(f, strike);
                return;
            }
            if (this.canStand(f, nx, ny, true)) return this.step(f, nx, ny, STEP_CHASE, 0);
        }
        f.nextAt = this.now + 300;
    }

    private wanderStep(f: WildFoe): void {
        const rnd = Math.random();
        if (rnd < 0.3) {
            // Look around.
            this.face(f, Phaser.Utils.Array.GetRandom<Facing>(['east', 'west', 'north', 'south']));
            f.nextAt = this.now + Phaser.Math.Between(700, 1500);
            return;
        }
        const dirs = Phaser.Utils.Array.Shuffle<Facing>(['east', 'west', 'north', 'south']);
        for (const dir of dirs) {
            const [nx, ny] = ahead(f.tx, f.ty, dir);
            if (this.canStand(f, nx, ny, false)) return this.step(f, nx, ny, STEP_WANDER, Phaser.Math.Between(600, 1500));
        }
        f.nextAt = this.now + 800;
    }

    private canStand(f: WildFoe, x: number, y: number, chasing: boolean): boolean {
        const p = this.host.player;
        if (x === p.tx && y === p.ty) return false;
        if (this.list.some((o) => o !== f && o.tx === x && o.ty === y)) return false;
        // Wandering keeps near home; a chase may stray a little further.
        if (Math.abs(x - f.home.x) + Math.abs(y - f.home.y) > f.roam + (chasing ? 2 : 0)) return false;
        return this.host.free(x, y);
    }

    private step(f: WildFoe, x: number, y: number, ms: number, rest: number, done?: () => void): void {
        this.face(f, facingBetween(f.tx, f.ty, x, y));
        f.tx = x;
        f.ty = y;
        f.moving = true;
        const tx = x * TILE + TILE / 2;
        const ty = (y + 1) * TILE - 3;
        if (f.monster === PHONE && !reducedMotion()) {
            // It hops over, buzzing.
            this.scene.tweens.add({ targets: f.sprite, originY: 1.35, duration: ms / 2, yoyo: true, ease: 'Quad.easeOut' });
            this.scene.tweens.add({ targets: f.sprite, angle: { from: -8, to: 8 }, duration: ms / 4, yoyo: true, onComplete: () => f.sprite.setAngle(0) });
        }
        this.scene.tweens.add({
            targets: f.sprite,
            x: tx,
            y: ty,
            duration: ms,
            onUpdate: () => {
                f.sprite.setDepth(f.sprite.y);
                f.shadow.setPosition(f.sprite.x, f.sprite.y - 2).setDepth(f.sprite.y - 1);
            },
            onComplete: () => {
                f.moving = false;
                f.nextAt = this.now + rest;
                done?.();
            }
        });
    }
}

const PHONE = 'night_siren';
const monsterFidgets = (f: WildFoe) => f.monster === 'red_dot';

/**
 * The shortest way over free tiles from `from` to a tile beside `to` (the steps, without `from`); [] = already there.
 * It ends left or right of `to` if that's hardly longer, so nobody talks from behind someone's back.
 * null = no way. Trainers, sentries and Anastasia use it, so nobody walks through a wall.
 */
export function findWay(from: [number, number], to: [number, number], free: (x: number, y: number) => boolean): [number, number][] | null {
    const id = (x: number, y: number) => `${x},${y}`;
    const came = new Map<string, [number, number] | null>([[id(...from), null]]);
    const queue: [number, number][] = [from];
    let best: { way: [number, number][]; cost: number } | null = null;
    while (queue.length && came.size < 2000) {
        const [x, y] = queue.shift()!;
        if (best && Math.abs(x - from[0]) + Math.abs(y - from[1]) > best.cost) break;
        if (Math.abs(x - to[0]) + Math.abs(y - to[1]) === 1) {
            const way: [number, number][] = [];
            for (let at: [number, number] | null = [x, y]; at && came.get(id(...at)) !== null; at = came.get(id(...at)) ?? null) way.unshift(at);
            const cost = way.length + (x === to[0] ? 2.5 : 0);
            if (!best || cost < best.cost) best = { way, cost };
            if (y === to[1]) break;
        }
        for (const dir of ['east', 'west', 'south', 'north'] as Facing[]) {
            const n = ahead(x, y, dir);
            if (came.has(id(...n)) || (n[0] === to[0] && n[1] === to[1]) || !free(...n)) continue;
            came.set(id(...n), [x, y]);
            queue.push(n);
        }
    }
    return best?.way ?? null;
}

/** The laser's dot: a hot red spot with a soft glow. */
function dotTexture(s: Phaser.Scene): string {
    const key = 'map-red-dot';
    if (s.textures.exists(key)) return key;
    const c = s.textures.createCanvas(key, 24, 24)!;
    const g = c.context.createRadialGradient(12, 12, 1, 12, 12, 12);
    g.addColorStop(0, '#ff3a2a');
    g.addColorStop(0.26, '#ff0a0a');
    g.addColorStop(0.34, 'rgba(255,0,0,0.5)');
    g.addColorStop(1, 'rgba(255,0,0,0)');
    c.context.fillStyle = g;
    c.context.fillRect(0, 0, 24, 24);
    c.refresh();
    return key;
}
