import Phaser from 'phaser';
import { BATTLE_BG } from '../battle/parallax';
import { TagPanel } from '../battle/TagPanel';
import { PARTY, type MoveDef } from '../content/content';
import { GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { placeholderCharacterKey } from '../placeholder/placeholderArt';
import Battle, { SPRITE_SCALE, type Combatant } from './Battle';

/**
 * Battle style A, "Stage Play" (docs/design/battle-drafts.md): the fight is a little theatre show seen from the side.
 * The whole party stands on stage facing right; the one fighting steps into the spotlight. The foe is lowered
 * in from the rigging. Attacks are dashes across the boards. Same rules and menus as the classic battle.
 */

const FLOOR_Y = 600; // where the boards begin
const FEET_Y = 760; // where everyone stands
const LINE_X = [150, 300, 450]; // the party's places, back row
const SPOT_X = 700; // the fighter's mark
const FOE_X = 1430;
const CAST_SCALE = 5; // overworld sprites (48 px) on stage

export default class BattleTheatre extends Battle {
    private cast = new Map<string, Phaser.GameObjects.Sprite>();
    private spots: { ally: Phaser.GameObjects.Ellipse; enemy: Phaser.GameObjects.Ellipse } | null = null;

    constructor() {
        super('BattleTheatre');
    }

    protected buildStage(): void {
        this.enemyAt = { x: FOE_X, y: FEET_Y };
        this.allyAt = { x: SPOT_X, y: FEET_Y };
        this.drawTheatre();

        // Spotlights on the boards (drawn under the actors).
        this.spots = {
            ally: this.add.ellipse(SPOT_X, FEET_Y - 4, 300, 70, 0xfff2b0, 0.28).setVisible(false),
            enemy: this.add.ellipse(FOE_X, FEET_Y - 4, 340, 76, 0xfff2b0, 0.28).setVisible(false)
        };

        this.cast.clear();
        PARTY.forEach((id, i) => {
            const s = this.add.sprite(LINE_X[i] ?? 150, FEET_Y, this.textureFor(id)).setOrigin(0.5, 42 / 48).setScale(CAST_SCALE * 0.85).setAlpha(0.75);
            this.play(s, id, 'idle');
            this.cast.set(id, s);
        });
        this.enemySprite = this.add.sprite(FOE_X, FEET_Y, '__DEFAULT').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setVisible(false);
        this.allySprite = this.cast.get(PARTY[0])!;

        this.buildTextBox();
        this.enemyPanel = new TagPanel(this).at(FOE_X, 300);
        this.allyPanel = new TagPanel(this).at(SPOT_X, 380);
    }

    // ---------------------------------------------------------------- the theatre

    private drawTheatre(): void {
        const g = this.add.graphics();
        // Dark house behind everything.
        g.fillStyle(0x1a0f14).fillRect(0, 0, GAME_WIDTH, 1080);
        // The painted backdrop: the route scene, framed like a stage flat.
        if (this.textures.exists(BATTLE_BG.key)) {
            // Sky and hills only (the platforms belong to the other styles), then a painted meadow strip.
            const tex = this.textures.get(BATTLE_BG.key);
            if (!tex.has('flat')) tex.add('flat', 0, 0, 0, BATTLE_BG.w, 160);
            this.add.image(GAME_WIDTH / 2, 90, BATTLE_BG.key, 'flat').setOrigin(0.5, 0).setDisplaySize(1560, 390).setTint(0xffe6c8);
            g.fillStyle(0x6fae4f).fillRect(180, 480, 1560, 120);
            for (let x = 180; x < 1740; x += 24) g.fillStyle(0x5a9a40).fillRect(x, 480 + ((x * 7) % 18), 12, 6);
        } else {
            g.fillGradientStyle(0x8fd0ff, 0x8fd0ff, 0xdff3ff, 0xdff3ff, 1).fillRect(180, 90, 1560, 540);
        }
        const fg = this.add.graphics();
        // Boards, in 6-px steps so it reads as pixel art.
        fg.fillStyle(0x7a4a2a).fillRect(0, FLOOR_Y, GAME_WIDTH, 1080 - FLOOR_Y);
        for (let y = FLOOR_Y; y < 1080; y += 42) fg.fillStyle(0x5e3820).fillRect(0, y, GAME_WIDTH, 6);
        for (let row = 0; row * 42 + FLOOR_Y < 1080; row++)
            for (let x = (row % 2) * 150; x < GAME_WIDTH; x += 300) fg.fillStyle(0x5e3820).fillRect(x, FLOOR_Y + row * 42, 6, 42);
        fg.fillStyle(0x3a2214).fillRect(0, FLOOR_Y, GAME_WIDTH, 12); // the stage edge
        // Curtains: deep red with folds, a scalloped valance and gold trim.
        const curtain = (x: number, w: number) => {
            fg.fillStyle(0x8e1b2a).fillRect(x, 0, w, 800);
            for (let i = 0; i < w; i += 36) fg.fillStyle(0x6a1220).fillRect(x + i, 0, 12, 800);
            fg.fillStyle(0xd9a441).fillRect(x + (x === 0 ? w - 12 : 0), 0, 12, 800);
        };
        curtain(0, 180);
        curtain(GAME_WIDTH - 180, 180);
        fg.fillStyle(0x8e1b2a).fillRect(0, 0, GAME_WIDTH, 84);
        for (let x = 0; x < GAME_WIDTH; x += 120) fg.fillStyle(0x8e1b2a).fillCircle(x + 60, 84, 60);
        fg.fillStyle(0xd9a441).fillRect(0, 78, GAME_WIDTH, 8);
        // Footlights along the front.
        for (let x = 240; x < GAME_WIDTH - 200; x += 160) {
            fg.fillStyle(0xffe9a8, 0.14).fillCircle(x, 798, 30);
            fg.fillStyle(0xffe9a8, 0.9).fillRect(x - 15, 792, 30, 12);
        }
    }

    // ---------------------------------------------------------------- cast

    private textureFor(id: string): string {
        return this.textures.exists(`${id}-idle-east`) ? `${id}-idle-east` : placeholderCharacterKey(id, 'east');
    }

    private play(s: Phaser.GameObjects.Sprite, id: string, kind: 'idle' | 'walk'): void {
        const key = `${id}-${kind}-east`;
        if (this.anims.exists(key)) s.play(key, true);
        else if (this.anims.exists(`${id}-idle-east`)) s.play(`${id}-idle-east`, true);
    }

    private walkTo(s: Phaser.GameObjects.Sprite, id: string, x: number, ms: number): Promise<void> {
        s.setFlipX(x < s.x);
        this.play(s, id, 'walk');
        return this.tween({ targets: s, x, duration: ms, ease: 'Sine.easeInOut' }).then(() => {
            s.setFlipX(false);
            this.play(s, id, 'idle');
        });
    }

    protected async sendAlly(ally: Combatant): Promise<void> {
        this.ally = ally;
        const s = this.cast.get(ally.id)!;
        this.allySprite = s;
        // A revived party stands back up.
        for (const p of this.party) if (p.hp > 0) this.cast.get(p.id)?.setAngle(0).setAlpha(p === ally ? 1 : 0.75);
        this.allyPanel.show(ally.name, ally.def.type, ally.hp, ally.maxHp);
        await this.allyEnterAnim();
        await this.say(t('battle.go', { fighter: ally.name }));
    }

    protected async allyEnterAnim(): Promise<void> {
        const s = this.allySprite as Phaser.GameObjects.Sprite;
        s.setAlpha(1).setScale(CAST_SCALE).setDepth(1);
        await this.walkTo(s, this.ally.id, SPOT_X, 420);
        this.spots!.ally.setVisible(true);
    }

    protected async allyExitAnim(): Promise<void> {
        const s = this.allySprite as Phaser.GameObjects.Sprite;
        const home = LINE_X[PARTY.indexOf(this.ally.id)] ?? 150;
        this.spots!.ally.setVisible(false);
        await this.walkTo(s, this.ally.id, home, 380);
        s.setScale(CAST_SCALE * 0.85).setAlpha(0.75).setDepth(0);
    }

    /** The foe is lowered in from the rigging, on a rope. */
    protected async enemyEnterAnim(): Promise<void> {
        const rope = this.add.rectangle(FOE_X, 0, 4, 10, 0xd9c79a).setOrigin(0.5, 0);
        this.enemySprite.setPosition(FOE_X, -40);
        await this.tween({
            targets: this.enemySprite,
            y: FEET_Y,
            duration: 700,
            ease: 'Bounce.easeOut',
            onUpdate: () => (rope.height = Math.max(0, this.enemySprite.y - this.enemySprite.displayHeight))
        });
        rope.destroy();
        this.spots!.enemy.setVisible(true);
    }

    protected async attackAnim(user: Combatant, _target: Combatant, _move: MoveDef): Promise<void> {
        if (user === this.ally) {
            const s = this.allySprite as Phaser.GameObjects.Sprite;
            await this.walkTo(s, user.id, FOE_X - 300, 260);
            await this.tween({ targets: s, x: FOE_X - 240, duration: 90, yoyo: true });
            await this.walkTo(s, user.id, SPOT_X, 300);
        } else {
            const e = this.enemySprite;
            await this.tween({ targets: e, x: SPOT_X + 260, duration: 300, ease: 'Quad.easeIn' });
            await this.tween({ targets: e, x: FOE_X, duration: 360, ease: 'Quad.easeOut' });
        }
    }

    protected async hitAnim(target: Combatant, mult: number): Promise<void> {
        const s = target === this.ally ? this.allySprite : this.enemySprite;
        const x = s.x;
        this.burst(x, s.y - s.displayHeight * 0.6, mult > 1 ? 1.4 : 1);
        s.setTintFill(0xffffff);
        await this.tween({ targets: s, x: x + 14, duration: 50, yoyo: true, repeat: 3 });
        s.clearTint().setX(x);
    }

    /** A pixel star where the hit lands. */
    private burst(x: number, y: number, size: number): void {
        const star = this.add.star(x, y, 8, 24 * size, 64 * size, 0xfff1a0).setStrokeStyle(6, 0x2a1a12).setDepth(5);
        this.tweens.add({ targets: star, scale: 1.4, alpha: 0, angle: 30, duration: 420, onComplete: () => star.destroy() });
    }

    /** A fainted fighter lies down on the boards (and gets back up when the party revives). */
    protected async faintAnim(ally: boolean): Promise<void> {
        if (ally) {
            this.spots!.ally.setVisible(false);
            const s = this.allySprite as Phaser.GameObjects.Sprite;
            await this.tween({ targets: s, angle: -90, alpha: 0.6, duration: 380, ease: 'Quad.easeIn' });
            const home = LINE_X[PARTY.indexOf(this.ally.id)] ?? 150;
            await this.tween({ targets: s, x: home, scale: CAST_SCALE * 0.85, duration: 300 });
            s.setDepth(0);
        } else {
            this.spots!.enemy.setVisible(false);
            // Pulled back up into the rigging.
            await this.tween({ targets: this.enemySprite, y: -40, duration: 500, ease: 'Back.easeIn' });
        }
    }
}
