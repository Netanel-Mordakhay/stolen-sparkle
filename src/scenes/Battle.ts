import Phaser from 'phaser';
import { BATTLES, FIGHTERS, MONSTERS, MOVES, PARTY, SCRIPTS, typeMultiplier, type BattleDef, type CreatureDef, type MoveDef } from '../content/content';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { battleFeelOn, reducedMotion } from '../world/feel';
import { onInput, type Action } from '../input/Controls';
import { battleSpriteKey } from '../placeholder/placeholderArt';
import { gameState, setFlag } from '../state/gameState';
import { getSettings } from '../state/settings';
import { GridMenu } from '../ui/GridMenu';
import { wipe } from '../ui/wipe';
import { addLabel, linesThatFit } from '../ui/Label';
import { pagesOf } from '../ui/pages';
import { drawPanel } from '../ui/panel';
import { battleAreaFor, ParallaxStage } from '../battle/parallax';
import { STATUS_FX_JSON, statusFxKey, type StatusFxDef, type StatusFxName, BATTLE_FX_JSON, battleFxKey, ENEMY_ANIMS_JSON, enemyAnimKey, MUSIC, type BattleFxDef, type EnemyAnimDef, type EnemyAnimName } from '../assets/manifest';
import { currentTrackKey, playJingle, playMusic, stopMusic } from '../audio/music';
import { playSfx } from '../audio/sfx';

/** One fighter or monster in battle. */
export interface Combatant {
    id: string;
    name: string;
    def: CreatureDef;
    hp: number;
    maxHp: number;
    /** Attack multiplier from buffs/debuffs, 0.5–2. */
    attackMod: number;
    scared: boolean;
}

type Choice = { kind: 'move'; move: string } | { kind: 'swap'; to: Combatant };

export interface BattleData {
    battle: string;
    /** Called after the battle has faded out (the player always wins in the end). */
    done: () => void;
    /** Party battle: who gets a free first round (touching a foe from behind, or being spotted first). */
    strike?: 'party' | 'foes';
}

export const SPRITE_SCALE = 3;
export const TEXT_BOX = { x: 40, y: GAME_HEIGHT - 260, w: GAME_WIDTH - 80, h: 220 };
const ENEMY_AT = { x: 1400, y: 480 };
const ALLY_AT = { x: 520, y: 815 };
const CHARS_PER_SECOND = { slow: 40, normal: 80, fast: 160 };

/** Round 2: rotate Assets' three battle tracks and give the Crow King his own (false = the one battle theme). */
export const BATTLE_MUSIC_ROTATION = true;

const STEP_COMMANDS = ['choice', 'if', 'then', 'else', 'set', 'unset', 'goto', 'battle', 'photo', 'item', 'move', 'face', 'wait', 'shake', 'fade', 'sfx', 'music', 'warp', 'heal', 'card', 'fx'];

/**
 * One-on-one turn-based battle (tech-plan §3): Fight (4 moves), Swap, Bag, Run; speed decides order;
 * simple ×2 / ×½ types; fainting means choosing who's next; losing everyone revives the party (no game over).
 */
export default class Battle extends Phaser.Scene {
    protected battleId: string;
    protected done: () => void;
    protected party: Combatant[] = [];
    protected enemies: Combatant[] = [];
    protected ally: Combatant;
    protected enemy: Combatant;

    protected allySprite: Phaser.GameObjects.Image;
    protected enemySprite: Phaser.GameObjects.Sprite;
    protected allyPanel: SidePanel;
    protected enemyPanel: SidePanel;
    /** Where each side stands (feet). Styles move these. */
    protected enemyAt = { ...ENEMY_AT };
    protected allyAt = { ...ALLY_AT };
    /** The map's track, to come back to afterwards. */
    protected mapTrack: string | null = null;
    /** The layered 2.5D backdrop, when the look is on (src/battle/parallax.ts). */
    protected stage: ParallaxStage | null = null;
    protected message: Phaser.GameObjects.Text;
    protected nextMarker: Phaser.GameObjects.Triangle;
    protected typing: Phaser.Time.TimerEvent | null = null;
    protected fullText = '';
    protected advance: (() => void) | null = null;
    protected menu: GridMenu | null = null;
    protected menuExtras: Phaser.GameObjects.GameObject[] = [];
    /** This fight, until its scene shuts down. */
    private live: object | null = null;

    constructor(key = 'Battle') {
        super(key);
    }

    create(data: BattleData): void {
        this.battleId = data.battle;
        this.done = data.done;
        this.menu = null;
        this.advance = null;
        this.stage = null;
        const live = (this.live = {});
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.live = null;
            this.showMap(true);
        });
        this.buildStage();

        onInput(this, (action) => this.handle(action));
        // A tap moves the text on. With a menu open its rows take the taps, and a tap beside it goes back (touch has no B here).
        this.input.on(Phaser.Input.Events.POINTER_UP, (_p: Phaser.Input.Pointer, over: unknown[]) => this.tapped(over.length > 0));

        playSfx(this, 'battle-start');
        this.mapTrack = currentTrackKey();
        playMusic(this, this.battleMusic(), 500);
        // The map stays in view until the wipe covers it.
        this.cameras.main.setVisible(false);
        wipe(this.game, () => {
            this.cameras.main.setVisible(true);
            this.showMap(false);
            // A fight stopped from outside leaves its last steps hanging: they must not touch what comes after it.
            this.run()
                .catch((e) => this.live === live && this.rescue(e))
                .then(() => this.live === live && this.finish());
        });
    }

    /** The map behind the fight is covered, so it isn't drawn (it costs as much as the fight itself). */
    private showMap(on: boolean): void {
        if (this.scene.get('Overworld')) this.scene.setVisible(on, 'Overworld');
    }

    // ---------------------------------------------------------------- presentation hooks (battle styles override these)

    /** Backdrop, text box, HP panels and the two sprites. */
    protected buildStage(): void {
        this.drawBackground();
        this.buildTextBox();
        this.enemyPanel = new HpPanel(this, 120, 90, false);
        this.allyPanel = new HpPanel(this, GAME_WIDTH - 820, 560, true);
        this.enemySprite = this.add.sprite(this.enemyAt.x, this.enemyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setVisible(false);
        this.allySprite = this.add.image(this.allyAt.x, this.allyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setVisible(false);
        this.stage?.addActors([this.enemySprite, this.allySprite]);
    }

    /** The attacker's move toward its target. */
    protected async attackAnim(user: Combatant, _target: Combatant, _move: MoveDef): Promise<void> {
        const ally = user === this.ally;
        this.stage?.push(ally ? 1 : -1);
        await this.lunge(ally ? this.allySprite : this.enemySprite, ally ? 1 : -1);
    }

    /** The target taking a hit (mult: type multiplier). */
    protected async hitAnim(target: Combatant, _mult: number): Promise<void> {
        await this.hit(target === this.ally ? this.allySprite : this.enemySprite);
    }

    protected async enemyEnterAnim(): Promise<void> {
        this.enemySprite.setPosition(GAME_WIDTH + 200, this.enemyAt.y);
        await this.tween({ targets: this.enemySprite, x: this.enemyAt.x, duration: 450, ease: 'Cubic.easeOut' });
    }

    protected async allyEnterAnim(): Promise<void> {
        this.allySprite.setPosition(-200, this.allyAt.y);
        await this.tween({ targets: this.allySprite, x: this.allyAt.x, duration: 400, ease: 'Cubic.easeOut' });
    }

    protected async allyExitAnim(): Promise<void> {
        await this.tween({ targets: this.allySprite, x: -200, duration: 300, ease: 'Cubic.easeIn' });
    }

    protected async faintAnim(ally: boolean): Promise<void> {
        const sprite = ally ? this.allySprite : this.enemySprite;
        const at = ally ? this.allyAt : this.enemyAt;
        await this.tween({ targets: sprite, y: at.y + 60, alpha: 0, duration: 400 });
    }

    // ---------------------------------------------------------------- battle flow

    protected async run(): Promise<void> {
        const def = BATTLES[this.battleId] ?? { enemies: [] };
        this.party = PARTY.filter((id) => FIGHTERS[id]).map((id) => this.combatant(id, FIGHTERS[id], t(`names.${id}`)));
        this.enemies = def.enemies.filter((id) => MONSTERS[id]).map((id) => this.combatant(id, MONSTERS[id], t(`monsters.${id}.name`)));
        if (!this.party.length || !this.enemies.length) return;
        this.catRemarked = false;
        const trainer = def.trainer ? t(`names.${def.trainer}`) : '';

        if (trainer) await this.say(t('battle.trainer_wants', { trainer }));
        await this.sendEnemy(this.enemies[0], trainer);
        await this.sendAlly(this.party[0]);
        await this.scriptedLines(def, this.enemy.id);

        for (;;) {
            await this.catRemark();
            const choice = await this.chooseAction();
            const enemyMove = this.enemy.def.moves[Phaser.Math.Between(0, this.enemy.def.moves.length - 1)];

            if (choice.kind === 'swap') {
                await this.swapTo(choice.to);
                await this.act(this.enemy, this.ally, enemyMove);
            } else {
                const allyFirst = this.ally.def.stats.speed >= this.enemy.def.stats.speed;
                const order: [Combatant, Combatant, string][] = allyFirst
                    ? [[this.ally, this.enemy, choice.move], [this.enemy, this.ally, enemyMove]]
                    : [[this.enemy, this.ally, enemyMove], [this.ally, this.enemy, choice.move]];
                for (const [user, target, move] of order) {
                    if (user.hp <= 0 || target.hp <= 0) break;
                    await this.act(user, target, move);
                }
            }

            if (this.enemy.hp <= 0) {
                await this.faintEnemy();
                const next = this.enemies.find((e) => e.hp > 0);
                if (!next) break;
                await this.sendEnemy(next, trainer);
                await this.scriptedLines(def, next.id);
            }
            if (this.ally.hp <= 0) await this.faintAlly();
        }

        setFlag(`beat_${this.battleId}`);
        stopMusic(300);
        playJingle(this, MUSIC.victory);
        await this.victoryFlourish();
        await this.say(t('battle.won'));
        const closing = this.pickLine(['a', 'b', 'c'].map((k) => `battle_flavour.victory.${k}`));
        if (battleFeelOn('flavour') && closing) await this.say(closing);
    }

    // ---------------------------------------------------------------- feel (FEEL.battle, src/world/feel.ts)

    /** Breathing while waiting: a slow squash-and-stretch from the feet (sprites stand on their bottom edge). */
    protected breathe(sprite: Phaser.GameObjects.Image, amount: number): void {
        if (!battleFeelOn('enemyIdle') || reducedMotion() || !sprite?.active) return;
        this.stopBreathing(sprite);
        const base = { x: sprite.scaleX, y: sprite.scaleY };
        sprite.setData('baseScale', base);
        const tw = this.tweens.add({
            targets: sprite,
            scaleY: base.y * (1 + amount),
            scaleX: base.x * (1 - amount * 0.4),
            duration: Phaser.Math.Between(820, 1000),
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut'
        });
        sprite.setData('breath', tw);
    }

    protected stopBreathing(sprite: Phaser.GameObjects.Image): void {
        const tw = sprite?.getData('breath') as Phaser.Tweens.Tween | undefined;
        if (!tw) return;
        tw.remove();
        sprite.setData('breath', undefined);
        const base = sprite.getData('baseScale') as { x: number; y: number } | undefined;
        if (base) sprite.setScale(base.x, base.y);
    }

    /** The moment a hit lands: a short freeze (hit-stop), a shake, a squash, and the damage number popping out. */
    protected async impact(target: Combatant, damage: number, mult: number): Promise<void> {
        const sprite = target === this.ally ? this.allySprite : this.enemySprite;
        const still = reducedMotion();
        if (battleFeelOn('damageNumbers')) this.popNumber(sprite, damage, mult);
        if (!still) this.cameras.main.shake(mult > 1 ? 220 : 140, mult > 1 ? 0.007 : 0.0035);
        const flinched = target === this.enemy && target.hp > 0 && !!this.enemyAnim('hurt');
        if (battleFeelOn('enemyIdle') && !still && !flinched && sprite?.active) {
            const breathing = !!sprite.getData('breath');
            this.stopBreathing(sprite);
            const base = { x: sprite.scaleX, y: sprite.scaleY };
            this.tweens.add({
                targets: sprite,
                scaleX: base.x * 1.14,
                scaleY: base.y * 0.86,
                duration: 70,
                yoyo: true,
                ease: 'Quad.easeOut',
                onComplete: () => {
                    sprite.setScale(base.x, base.y);
                    if (breathing && target.hp > 0) this.breathe(sprite, sprite === this.enemySprite ? 0.035 : 0.018);
                }
            });
        }
        if (battleFeelOn('hitStop') && !still) {
            // Everything holds its breath for a few frames (move overlays too); a strong hit holds longer.
            this.tweens.pauseAll();
            for (const fx of this.liveFx) fx.anims.pause();
            await new Promise((r) => setTimeout(r, mult > 1 ? 120 : 70));
            if (!this.sys.isActive()) return;
            this.tweens.resumeAll();
            for (const fx of this.liveFx) if (fx.active) fx.anims.resume();
        }
    }

    /**
     * Plays one of Assets' enemy animations (enemy-anims.json) on the foe. idle loops; attack and hurt play once
     * and go back to idle. Returns null when this foe has no such sheet (the code breathing/squash stand in), else
     * a promise that resolves on the animation's hitFrame (attack, hurt) or right away (idle).
     */
    protected enemyAnim(anim: EnemyAnimName): Promise<void> | null {
        if (!battleFeelOn('enemyIdle') || !this.enemy) return null;
        const id = this.enemy.id;
        const def = (this.cache.json.get(ENEMY_ANIMS_JSON.key) as Record<string, Record<string, EnemyAnimDef>> | undefined)?.[id]?.[anim];
        const key = enemyAnimKey(id, anim);
        const sprite = this.enemySprite;
        if (!def?.frames || !this.textures.exists(key) || !sprite?.active) return null;
        if (!this.anims.exists(key)) {
            this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: def.loop ? -1 : 0 });
        }
        if (reducedMotion() && anim !== 'idle') return Promise.resolve();
        this.stopBreathing(sprite);
        sprite.off(Phaser.Animations.Events.ANIMATION_UPDATE);
        sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
        sprite.play(key);
        if (anim === 'idle') return Promise.resolve();
        sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
            if (sprite.active && this.enemy?.hp > 0) this.enemyAnim('idle');
        });
        const hitAt = def.hitFrame ?? 0;
        return new Promise((resolve) => {
            let done = false;
            const go = () => {
                if (done) return;
                done = true;
                resolve();
            };
            if (hitAt <= 0) return go();
            sprite.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_a: unknown, frame: Phaser.Animations.AnimationFrame) => {
                if (frame.index - 1 >= hitAt) go();
            });
            sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, go);
            this.time.delayedCall((def.frames / def.fps) * 1000 + 400, go); // safety net
        });
    }

    protected readonly liveFx = new Set<Phaser.GameObjects.Sprite>();

    /**
     * Assets' overlay for a move, placed on the target (or the user) at the fighter's scale and drawn in the
     * fighter's own layer, in front of it or behind it. Drawn for the party attacking left-to-right, so it is
     * mirrored when a foe uses it. Resolves on the effect's hit frame; the effect then finishes by itself.
     */
    protected moveFx(moveId: string, user: Combatant, target: Combatant): Promise<void> {
        if (!battleFeelOn('moveFx')) return Promise.resolve();
        const def = (this.cache.json.get(BATTLE_FX_JSON.key) as Record<string, BattleFxDef> | undefined)?.[moveId];
        const key = battleFxKey(moveId);
        if (!def?.frames || !this.textures.exists(key)) return Promise.resolve();
        const who = def.on === 'user' ? user : target;
        const sprite = who === this.ally ? this.allySprite : this.enemySprite;
        if (!sprite?.active || !sprite.visible) return Promise.resolve();
        if (!this.anims.exists(key)) {
            this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: 0 });
        }

        const base = (sprite.getData('baseScale') as { y: number } | undefined)?.y ?? sprite.scaleY;
        const scale = Phaser.Math.Clamp(Math.abs(base), 2, 6);
        const mirrored = user !== this.ally;
        const [ax, ay] = def.anchor_px;
        const fx = this.add
            .sprite(sprite.x, sprite.y - sprite.displayHeight / 2, key, 0)
            .setScale(scale)
            .setFlipX(mirrored)
            .setOrigin(mirrored ? 1 - ax / def.frame_w : ax / def.frame_w, ay / def.frame_h);
        const parent = sprite.parentContainer;
        if (parent) {
            const at = parent.getIndex(sprite);
            parent.addAt(fx, def.layer === 'behind' ? at : at + 1);
        } else fx.setDepth(sprite.depth + (def.layer === 'behind' ? -0.5 : 0.5));
        this.liveFx.add(fx);

        return new Promise((resolve) => {
            let landed = false;
            const land = () => {
                if (landed) return;
                landed = true;
                resolve();
            };
            const end = () => {
                this.liveFx.delete(fx);
                fx.destroy();
                land();
            };
            fx.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_a: unknown, frame: Phaser.Animations.AnimationFrame) => {
                if (frame.index - 1 >= def.hitFrame) land();
            });
            fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, end);
            fx.play(key);
            if (def.hitFrame <= 0) land();
            // Safety net if the animation never completes (scene stopped, missing frames).
            this.time.delayedCall((def.frames / def.fps) * 1000 + 600, () => fx.active && end());
        });
    }

    /**
     * Assets' status feedback over a fighter, standing on its feet: looping ones play twice and fade, the KO poof once.
     * Fire and forget: it plays while the battle line types out.
     */
    protected statusFx(who: Combatant, name: StatusFxName): void {
        if (!battleFeelOn('statusFx') || reducedMotion()) return;
        const def = (this.cache.json.get(STATUS_FX_JSON.key) as Record<string, StatusFxDef> | undefined)?.[name];
        const key = statusFxKey(name);
        if (!def || !this.textures.exists(key)) return;
        const sprite = who === this.ally ? this.allySprite : this.enemySprite;
        if (!sprite?.active) return;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: def.loop ? 1 : 0 });
        // Sized to the fighter: the effect's frame a little taller than the sprite.
        const fx = this.add
            .sprite(sprite.x, sprite.y, key, 0)
            .setScale(Math.max(2, (sprite.displayHeight * 1.2) / def.frame[1]))
            .setOrigin(def.origin[0] / def.frame[0], def.origin[1] / def.frame[1]);
        const parent = sprite.parentContainer;
        if (parent) parent.addAt(fx, parent.getIndex(sprite) + 1);
        else fx.setDepth(sprite.depth + 0.6);
        this.liveFx.add(fx);
        const end = () => {
            this.liveFx.delete(fx);
            fx.destroy();
        };
        fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
            if (!def.loop) return end();
            this.tweens.add({ targets: fx, alpha: 0, duration: 220, onComplete: end });
        });
        fx.play(key);
        this.time.delayedCall(((def.frames * (def.loop ? 2 : 1)) / def.fps) * 1000 + 900, () => fx.active && end());
    }

    /** "-9" pops out above the target: bigger and gold when it's super effective, small and grey when it's weak. */
    protected popNumber(sprite: Phaser.GameObjects.Image, damage: number, mult: number): void {
        if (!sprite?.active) return;
        const b = sprite.getBounds();
        const x = b.centerX + Phaser.Math.Between(-30, 30);
        const y = b.top + Math.min(60, b.height * 0.25);
        const color = mult > 1 ? '#ffd35c' : mult < 1 ? '#c8c2b8' : '#ffffff';
        const label = addLabel(this, x, y, t('battle.damage_number', { damage }), 'logo')
            .setFontSize(mult > 1 ? 88 : mult < 1 ? 48 : 64)
            .setColor(color)
            .setStroke('#1a1220', 10)
            .setOrigin(0.5)
            .setDepth(5000)
            .setScale(0.3);
        const still = reducedMotion();
        this.tweens.add({ targets: label, scale: 1, duration: 160, ease: 'Back.easeOut' });
        this.tweens.add({
            targets: label,
            y: y - (still ? 0 : 70),
            alpha: 0,
            delay: 520,
            duration: 520,
            ease: 'Quad.easeIn',
            onComplete: () => label.destroy()
        });
    }

    /** Story's battle_flavour: the monster's intro, then (sometimes) one of the party reacting. */
    protected async flavourOnEntry(monster: string): Promise<void> {
        if (!battleFeelOn('flavour')) return;
        const intro = `battle_flavour.intro.${monster}`;
        if (has(intro)) await this.say(t(intro));
        if (Math.random() < 0.6) {
            const react = this.pickLine(['grace', 'linux', 'nati'].map((who) => `battle_flavour.react.${monster}.${who}`));
            if (react) await this.say(react);
        }
    }

    /** Now and then, between turns, a cat has something to add (at most once a battle). */
    private catRemarked = false; // reset in run(): scene instances are reused
    protected async catRemark(): Promise<void> {
        if (!battleFeelOn('flavour') || this.catRemarked || Math.random() > 0.12) return;
        const cats = this.party.filter((p) => p.hp > 0 && (p.id === 'grace' || p.id === 'linux'));
        if (!cats.length) return;
        const cat = Phaser.Utils.Array.GetRandom(cats);
        const line = this.pickLine(['a', 'b', 'c'].map((k) => `battle_flavour.cat_idle.${cat.id}.${k}`));
        if (!line) return;
        this.catRemarked = true;
        await this.say(line);
    }

    /**
     * Round 2: the Crow King's fight has its own track; other fights take the next track of the rotation
     * (battle-1, -2, -3), so back-to-back fights don't repeat. Music streams in when first played (src/audio/music.ts).
     */
    protected battleMusic(): (typeof MUSIC)[keyof typeof MUSIC] {
        const enemies = BATTLES[this.battleId]?.enemies ?? [];
        if (!BATTLE_MUSIC_ROTATION) return MUSIC.battle;
        if (enemies.includes('crow_king')) return MUSIC.battleBoss;
        const rotation = [MUSIC.battle1, MUSIC.battle2, MUSIC.battle3];
        Battle.rotation = (Battle.rotation + 1) % rotation.length;
        return rotation[Battle.rotation];
    }

    private static rotation = -1;

    /** What each set of lines still has to say, and what it said last. Kept from fight to fight. */
    private static said = new Map<string, { left: string[]; last: string }>();

    /** One of these lines at random: all of them once before any comes back, and never the same one twice in a row. */
    protected pickLine(keys: string[], vars?: Record<string, string | number>): string | null {
        const there = keys.filter((k) => has(k));
        if (!there.length) return null;
        const id = there.join();
        const said = Battle.said.get(id) ?? { left: [], last: '' };
        if (!said.left.length) said.left = [...there];
        const fresh = said.left.filter((k) => k !== said.last);
        const key = Phaser.Utils.Array.GetRandom(fresh.length ? fresh : said.left);
        Battle.said.set(id, { left: said.left.filter((k) => k !== key), last: key });
        return t(key, vars);
    }

    /** A burst of gold sparkles from the winner and a happy hop. */
    protected async victoryFlourish(): Promise<void> {
        if (!battleFeelOn('victory')) return;
        const s = this.allySprite;
        if (!s?.active || !s.visible) return;
        this.stopBreathing(s);
        const b = s.getBounds();
        if (!reducedMotion()) {
            const tex = '__WHITE';
            const burst = this.add.particles(b.centerX, b.centerY, tex, {
                speed: { min: 260, max: 620 },
                angle: { min: 200, max: 340 },
                gravityY: 900,
                lifespan: { min: 700, max: 1200 },
                scale: { start: 6, end: 2 },
                tint: [0xffd35c, 0xfff2b0, 0xffffff, 0xf2b53c],
                rotate: { min: 0, max: 360 },
                emitting: false
            });
            burst.setDepth(4000);
            burst.explode(42);
            this.time.delayedCall(1400, () => burst.destroy());
            const y = s.y;
            await this.tween({ targets: s, y: y - 50, duration: 180, yoyo: true, repeat: 1, ease: 'Quad.easeOut' });
            s.y = y;
        }
    }

    protected combatant(id: string, def: CreatureDef, name: string): Combatant {
        return { id, name, def, hp: def.stats.hp, maxHp: def.stats.hp, attackMod: 1, scared: false };
    }

    /** One creature uses one move on another. */
    protected async act(user: Combatant, target: Combatant, moveId: string): Promise<void> {
        if (user.scared) {
            user.scared = false;
            await this.say(t('battle.scared', { name: user.name }));
            return;
        }
        const move: MoveDef = MOVES[moveId] ?? { type: 'silly', power: 0 };
        const moveName = t(`moves.${moveId}.name`);
        // The move plays while its line is up (no press first); the press comes after the hit instead.
        const usedLine = t('battle.used', { user: user.name, move: moveName });
        await this.say(usedLine, !battleFeelOn('fxWithLine'));

        if (Math.random() * 100 >= (move.accuracy ?? 100)) {
            await this.say(t('battle.missed'));
            return;
        }

        if (user === this.enemy) await this.enemyAnim('attack');
        await this.attackAnim(user, target, move);
        await this.moveFx(moveId, user, target); // resolves on the effect's hit frame; the rest plays on

        if (move.power > 0) {
            const mult = typeMultiplier(move.type, target.def.type);
            const raw = (move.power * user.def.stats.attack * user.attackMod) / target.def.stats.defense;
            const damage = Math.max(1, Math.round(raw * mult * Phaser.Math.FloatBetween(0.85, 1)));
            target.hp = Math.max(0, target.hp - damage);
            playSfx(this, mult > 1 ? 'hit-super' : mult < 1 ? 'hit-weak' : 'hit');
            await this.impact(target, damage, mult);
            await this.hitAnim(target, mult);
            await this.panelFor(target).setHp(target.hp, target.maxHp);
            if (mult > 1) await this.say(t('battle.super_effective'));
            if (mult < 1) await this.say(t('battle.not_very_effective'));
        }

        switch (move.effect) {
            case 'heal': {
                const before = user.hp;
                user.hp = Math.min(user.maxHp, user.hp + Math.round(user.maxHp * 0.4));
                if (user.hp > before) this.statusFx(user, 'heal');
                await this.panelFor(user).setHp(user.hp, user.maxHp);
                await this.say(t(user.hp > before ? 'battle.healed' : 'battle.nothing_happened', { name: user.name }));
                break;
            }
            case 'buff':
                user.attackMod = Math.min(2, user.attackMod * 1.5);
                this.statusFx(user, 'up');
                await this.say(t('battle.buffed', { name: user.name }));
                break;
            case 'debuff':
                target.attackMod = Math.max(0.5, target.attackMod / 1.5);
                this.statusFx(target, 'down');
                await this.say(t('battle.debuffed', { name: target.name }));
                break;
            case 'scare':
                if (target.hp > 0 && Math.random() < 0.6) {
                    target.scared = true;
                    this.statusFx(target, 'scared');
                    await this.say(t('battle.scare_worked', { name: target.name }));
                } else await this.say(t('battle.scare_failed', { name: target.name }));
                break;
        }
        // Nothing else was said: let the player read the line, now that the hit has landed.
        if (battleFeelOn('fxWithLine') && this.fullText === usedLine) await this.confirmLine();
    }

    /** Shows the "next" marker under the current line and resolves on A. */
    protected confirmLine(): Promise<void> {
        this.nextMarker.setVisible(true);
        return new Promise((resolve) => (this.advance = resolve));
    }

    /** Story's in-battle lines for a monster coming out (battles.yaml `scripted`). Speech steps only; other steps are skipped. */
    protected async scriptedLines(def: BattleDef, monster: string): Promise<void> {
        for (const line of this.scriptedText(def, monster)) await this.say(line);
    }

    protected scriptedText(def: BattleDef, monster: string): string[] {
        const script = SCRIPTS[def.scripted?.[monster] ?? ''];
        const out: string[] = [];
        if (!script) return out;
        for (const step of script.steps) {
            const speaker = Object.keys(step).find((k) => this.isSpeaker(k));
            const line = speaker && (step as Record<string, unknown>)[speaker];
            if (!speaker || typeof line !== 'string') continue;
            const text = t(`dialogue.${script.file}.${script.id}.${line.replace(/^\[[^\]]*\]\s*/, '')}`); // drop a [mood] tag
            out.push(speaker === 'narrator' ? text : t('battle.speech', { name: t(`names.${speaker}`), text }));
        }
        return out;
    }

    /** Somebody with a name, not a command (the same list as COMMANDS in Dialogue.ts). */
    protected isSpeaker(key: string): boolean {
        return has(`names.${key}`) && !STEP_COMMANDS.includes(key);
    }

    protected async sendEnemy(enemy: Combatant, trainer: string): Promise<void> {
        this.enemy = enemy;
        this.enemySprite.anims?.stop();
        this.enemySprite.setTexture(battleSpriteKey(this, enemy.id, 'front')).setVisible(true).setAlpha(1);
        this.enemyPanel.show(enemy.name, enemy.def.type, enemy.hp, enemy.maxHp);
        await this.enemyEnterAnim();
        if (!this.enemyAnim('idle')) this.breathe(this.enemySprite, 0.035);
        await this.say(trainer ? t('battle.sends_out', { trainer, monster: enemy.name }) : t('battle.wild_appears', { monster: enemy.name }));
        await this.flavourOnEntry(enemy.id);
    }

    protected async sendAlly(ally: Combatant): Promise<void> {
        this.ally = ally;
        this.allySprite.setTexture(battleSpriteKey(this, ally.id, 'back')).setVisible(true).setAlpha(1);
        this.allyPanel.show(ally.name, ally.def.type, ally.hp, ally.maxHp);
        await this.allyEnterAnim();
        this.breathe(this.allySprite, 0.018);
        await this.say(t('battle.go', { fighter: ally.name }));
    }

    protected async swapTo(next: Combatant): Promise<void> {
        await this.say(t('battle.come_back', { name: this.ally.name }));
        this.stopBreathing(this.allySprite);
        await this.allyExitAnim();
        this.ally.attackMod = 1;
        this.ally.scared = false;
        await this.sendAlly(next);
    }

    protected async faintEnemy(): Promise<void> {
        playSfx(this, 'faint');
        this.stopBreathing(this.enemySprite);
        this.enemySprite.anims?.stop();
        this.statusFx(this.enemy, 'faint');
        await this.faintAnim(false);
        this.enemyPanel.hide();
        await this.say(t('battle.enemy_fainted', { name: this.enemy.name }));
        const win = `battle_flavour.win.${this.enemy.id}`;
        if (battleFeelOn('flavour') && has(win)) await this.say(t(win));
    }

    protected async faintAlly(): Promise<void> {
        playSfx(this, 'faint');
        this.stopBreathing(this.allySprite);
        this.statusFx(this.ally, 'faint');
        await this.faintAnim(true);
        this.allyPanel.hide();
        await this.say(t('battle.fainted', { name: this.ally.name }));
        const standing = this.party.filter((p) => p.hp > 0);
        if (standing.length) {
            await this.say(t('battle.choose_next'), false);
            const next = await this.choosePartyMember(false);
            await this.sendAlly(next!);
            return;
        }
        // No game over: the party gets back up and the battle goes on.
        await this.say(t('battle.all_down'));
        await this.say(t('battle.revive'));
        for (const p of this.party) {
            p.hp = p.maxHp;
            p.attackMod = 1;
            p.scared = false;
        }
        await this.sendAlly(this.party.find((p) => p.id === 'linux') ?? this.party[0]);
    }

    /** Something broke inside the fight: it counts as won and the story goes on, so nobody is ever stuck in here. */
    protected rescue(e: unknown): void {
        console.warn('battle ended early', e); // not in the build
        setFlag(`beat_${this.battleId}`);
    }

    protected finish(): void {
        // Back to the map's track (it fades in under the fade-out).
        const back = Object.values(MUSIC).find((m) => m.key === this.mapTrack);
        if (back) playMusic(this, back, 1500);
        else stopMusic(400);
        const { live } = this;
        wipe(this.game, () => {
            if (this.live !== live) return; // already stopped from outside
            const done = this.done;
            this.scene.stop();
            done();
        });
    }

    // ---------------------------------------------------------------- menus

    protected chooseAction(): Promise<Choice> {
        return new Promise((resolve) => {
            const top = () => {
                this.showPrompt(t('battle.what_will', { fighter: this.ally.name }));
                this.openMenu(
                    [
                        { id: 'fight', label: t('battle.menu.fight') },
                        { id: 'swap', label: t('battle.menu.swap') },
                        { id: 'bag', label: t('battle.menu.bag') },
                        { id: 'run', label: t('battle.menu.run') }
                    ],
                    { x: TEXT_BOX.x + TEXT_BOX.w - 700, y: TEXT_BOX.y + 70, cellWidth: 330 },
                    async (id) => {
                        this.closeMenu();
                        if (id === 'fight') return moves();
                        if (id === 'swap') {
                            const to = await this.choosePartyMember(true);
                            return to ? resolve({ kind: 'swap', to }) : top();
                        }
                        await this.say(t(id === 'bag' ? 'battle.bag_empty' : 'battle.run_joke'));
                        top();
                    }
                );
            };
            const moves = () => {
                const ids = this.ally.def.moves.slice(0, 4);
                const info = addLabel(this, TEXT_BOX.x + TEXT_BOX.w - 520, TEXT_BOX.y + 50, '', 'option').setWordWrapWidth(460);
                const describe = (id: string) =>
                    info.setText(t('battle.move_info', { type: t(`battle.types.${MOVES[id]?.type ?? 'silly'}`), desc: t(`moves.${id}.desc`) })).setFontSize(32);
                this.showPrompt('');
                this.openMenu(
                    ids.map((id) => ({ id, label: t(`moves.${id}.name`) })),
                    { x: TEXT_BOX.x + 40, y: TEXT_BOX.y + 70, cellWidth: 560 },
                    (id) => {
                        this.closeMenu();
                        resolve({ kind: 'move', move: id });
                    },
                    () => {
                        this.closeMenu();
                        top();
                    },
                    describe,
                    [info]
                );
                describe(ids[0]);
            };
            top();
        });
    }

    /** Pick a party member to send in. `cancellable`: from the Swap command (B goes back). */
    protected choosePartyMember(cancellable: boolean): Promise<Combatant | null> {
        return new Promise((resolve) => {
            const items = this.party.map((p) => ({
                id: p.id,
                label: t('battle.party_row', { name: p.name, hp: p.hp, max: p.maxHp }),
                enabled: p.hp > 0 && p !== this.ally
            }));
            if (cancellable) items.push({ id: 'back', label: t('battle.menu.back'), enabled: true });
            const panelW = 760;
            const panelH = items.length * 76 + 50;
            const px = GAME_WIDTH - panelW - 60;
            const py = TEXT_BOX.y - panelH - 20;
            const panel = drawPanel(this.add.graphics(), px, py, panelW, panelH, 1);
            this.openMenu(
                items,
                { x: px + 40, y: py + 25 + 38, cellWidth: panelW - 80, columns: 1, cellHeight: 76 },
                (id) => {
                    this.closeMenu();
                    resolve(id === 'back' ? null : this.party.find((p) => p.id === id)!);
                },
                cancellable
                    ? () => {
                          this.closeMenu();
                          resolve(null);
                      }
                    : undefined,
                undefined,
                [panel]
            );
        });
    }

    /** A tap or click anywhere, after whatever it hit has had it (`onSomething`). */
    protected tapped(onSomething: boolean): void {
        if (!this.menu) this.handle('a');
        else if (!onSomething && this.menu.listenerCount('back')) this.handle('b');
    }

    protected openMenu(
        items: { id: string; label: string; enabled?: boolean }[],
        at: { x: number; y: number; cellWidth: number; columns?: number; cellHeight?: number },
        onConfirm: (id: string) => void,
        onBack?: () => void,
        onSelect?: (id: string) => void,
        extras: Phaser.GameObjects.GameObject[] = []
    ): void {
        this.menu = new GridMenu(this, at.x, at.y, items, { columns: at.columns ?? 2, cellWidth: at.cellWidth, cellHeight: at.cellHeight ?? 80, style: 'option' });
        this.menuExtras = extras;
        extras.forEach((e) => this.children.bringToTop(e));
        this.children.bringToTop(this.menu.container);
        this.menu.on('confirm', onConfirm);
        if (onBack) this.menu.on('back', onBack);
        if (onSelect) this.menu.on('select', onSelect);
    }

    protected closeMenu(): void {
        this.menu?.destroy();
        this.menu = null;
        this.menuExtras.forEach((e) => e.destroy());
        this.menuExtras = [];
    }

    // ---------------------------------------------------------------- text box

    protected buildTextBox(): void {
        drawPanel(this.add.graphics(), TEXT_BOX.x, TEXT_BOX.y, TEXT_BOX.w, TEXT_BOX.h, 0.92);
        this.message = addLabel(this, TEXT_BOX.x + 60, TEXT_BOX.y + 46, '', 'dialogue').setWordWrapWidth(TEXT_BOX.w - 160);
        const mx = TEXT_BOX.x + TEXT_BOX.w - 70;
        const my = TEXT_BOX.y + TEXT_BOX.h - 46;
        this.nextMarker = this.add.triangle(mx, my, 0, 0, 24, 0, 12, 16, 0xf6f1e7).setVisible(false);
        this.tweens.add({ targets: this.nextMarker, y: my + 8, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }

    /** The bottom edge text must stay above (the message box's inner bottom). */
    protected messageBottom(): number {
        return TEXT_BOX.y + TEXT_BOX.h - 20;
    }

    /** How many wrapped lines fit in the message box. */
    protected messageMaxLines(): number {
        return linesThatFit(this.message, this.messageBottom() - this.message.y);
    }

    /**
     * A message too long for the box is split into pages (src/ui/pages.ts: at a sentence end where it can), each waiting for A, so text never
     * draws outside its box (Netanel's bug B1).
     */
    protected async sayPaged(text: string, wait: boolean): Promise<void> {
        const pages = pagesOf(this.message, text, this.messageMaxLines());
        for (let i = 0; i < pages.length; i++) {
            this.fitMessageBox(this.message.getWrappedText(pages[i]).length);
            await this.sayOne(pages[i], i === pages.length - 1 ? wait : true);
        }
    }

    /** A box that grows with its text resizes here before a page is typed (the classic box is fixed). */
    protected fitMessageBox(_lines: number): void {}

    /** Shows a message with the typewriter effect. `wait`: wait for A before resolving. */
    protected say(text: string, wait = true): Promise<void> {
        return this.sayPaged(text, wait);
    }

    private sayOne(text: string, wait = true): Promise<void> {
        this.nextMarker.setVisible(false);
        this.fullText = text;
        this.message.setText('');
        let shown = 0;
        const rate = CHARS_PER_SECOND[getSettings().textSpeed];
        return new Promise((resolve) => {
            let finished = false;
            const typed = () => {
                if (finished) return;
                finished = true;
                if (!wait) return resolve();
                this.nextMarker.setVisible(true);
                this.advance = resolve;
            };
            // Phaser's clock can fire a looping timer once more after remove() when it catches up on a slow
            // frame; without this check that late tick would cancel the NEXT line's typing and hang the battle.
            const timer: Phaser.Time.TimerEvent = this.time.addEvent({
                delay: 1000 / rate,
                loop: true,
                callback: () => {
                    if (this.typing !== timer) return;
                    shown++;
                    this.message.setText(text.slice(0, shown));
                    if (shown >= text.length) {
                        this.stopTyping();
                        typed();
                    }
                }
            });
            this.typing = timer;
            this.onSkipTyping = typed;
        });
    }

    protected onSkipTyping: (() => void) | null = null;

    protected stopTyping(): void {
        this.typing?.remove();
        this.typing = null;
        this.message.setText(this.fullText);
    }

    protected showPrompt(text: string): void {
        this.stopTyping();
        this.nextMarker.setVisible(false);
        this.message.setText(text);
    }

    protected handle(action: Action | null): void {
        if (this.menu) return this.menu.handle(action);
        if (action !== 'a' && action !== 'b') return;
        if (this.typing) {
            this.stopTyping();
            const typed = this.onSkipTyping;
            this.onSkipTyping = null;
            typed?.();
            return;
        }
        const next = this.advance;
        this.advance = null;
        if (next) {
            this.nextMarker.setVisible(false);
            next();
        }
    }

    // ---------------------------------------------------------------- effects

    protected drawBackground(): void {
        // 2.5D look on: the painted route backdrop in parallax layers (src/battle/parallax.ts).
        if (ParallaxStage.wanted(this)) {
            this.stage = new ParallaxStage(this, { enemy: this.enemyAt, ally: this.allyAt }, battleAreaFor(gameState().map));
            return;
        }
        const g = this.add.graphics();
        g.fillGradientStyle(0x8fd0ff, 0x8fd0ff, 0xdff3ff, 0xdff3ff, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT * 0.55);
        g.fillGradientStyle(0x86c96a, 0x86c96a, 0x5aa843, 0x5aa843, 1).fillRect(0, GAME_HEIGHT * 0.55, GAME_WIDTH, GAME_HEIGHT * 0.45);
        g.fillStyle(0x4e9e3a).fillEllipse(this.enemyAt.x, this.enemyAt.y - 10, 520, 90);
        g.fillStyle(0x4e9e3a).fillEllipse(this.allyAt.x, this.allyAt.y - 10, 600, 110);
    }

    protected lunge(sprite: Phaser.GameObjects.Image, dir: 1 | -1): Promise<void> {
        return this.tween({ targets: sprite, x: sprite.x + 40 * dir, duration: 110, yoyo: true });
    }

    protected async hit(sprite: Phaser.GameObjects.Image): Promise<void> {
        await this.tween({ targets: sprite, alpha: 0.2, duration: 70, yoyo: true, repeat: 2 });
        sprite.setAlpha(1);
    }

    protected panelFor(c: Combatant): SidePanel {
        return c === this.ally ? this.allyPanel : this.enemyPanel;
    }

    protected tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
        return new Promise((resolve) => this.tweens.add({ ...config, onComplete: () => resolve() }));
    }
}

/** Name, type and HP bar for one side. */
/** What a side's HP display must do; styles may draw their own. */
export interface SidePanel {
    show(name: string, type: string, hp: number, max: number): void;
    hide(): void;
    setHp(hp: number, max: number): Promise<void>;
}

export class HpPanel implements SidePanel {
    private readonly container: Phaser.GameObjects.Container;
    private readonly name: Phaser.GameObjects.Text;
    private readonly type: Phaser.GameObjects.Text;
    private readonly numbers: Phaser.GameObjects.Text;
    private readonly bar: Phaser.GameObjects.Rectangle;
    private static readonly BAR_W = 520;

    constructor(private readonly scene: Phaser.Scene, x: number, y: number, showNumbers: boolean) {
        const h = showNumbers ? 190 : 150;
        const panel = drawPanel(scene.add.graphics(), 0, 0, 700, h);
        this.name = addLabel(scene, 40, 42, '', 'speaker').setOrigin(0, 0.5);
        this.type = addLabel(scene, 660, 42, '', 'small').setOrigin(1, 0.5);
        const label = addLabel(scene, 40, 100, t('battle.hp'), 'small').setOrigin(0, 0.5);
        const back = scene.add.rectangle(110, 100, HpPanel.BAR_W, 22, 0x2a2230).setOrigin(0, 0.5).setStrokeStyle(2, 0xf6f1e7, 0.5);
        this.bar = scene.add.rectangle(110, 100, HpPanel.BAR_W, 22, 0x6fd16a).setOrigin(0, 0.5);
        this.numbers = addLabel(scene, 630, 150, '', 'option').setOrigin(1, 0.5).setVisible(showNumbers);
        this.container = scene.add.container(x, y, [panel, this.name, this.type, label, back, this.bar, this.numbers]).setVisible(false);
    }

    show(name: string, type: string, hp: number, max: number): void {
        this.name.setText(name);
        this.type.setText(t(`battle.types.${type}`));
        this.setBar(hp, max);
        this.container.setVisible(true);
    }

    hide(): void {
        this.container.setVisible(false);
    }

    setHp(hp: number, max: number): Promise<void> {
        const from = { v: Number(this.numbers.getData('hp') ?? hp) };
        return new Promise((resolve) =>
            this.scene.tweens.add({
                targets: from,
                v: hp,
                duration: 450,
                onUpdate: () => this.setBar(from.v, max),
                onComplete: () => {
                    this.setBar(hp, max);
                    resolve();
                }
            })
        );
    }

    private setBar(hp: number, max: number): void {
        const ratio = Phaser.Math.Clamp(hp / max, 0, 1);
        this.bar.width = HpPanel.BAR_W * ratio;
        this.bar.fillColor = ratio > 0.5 ? 0x6fd16a : ratio > 0.2 ? 0xf2c94c : 0xeb5757;
        this.numbers.setText(t('battle.hp_numbers', { hp: Math.round(hp), max }));
        this.numbers.setData('hp', hp);
    }
}
