import Phaser from 'phaser';
import { battleAreaFor, ParallaxStage } from '../battle/parallax';
import { gameState } from '../state/gameState';
import { TagPanel } from '../battle/TagPanel';
import type { MoveDef } from '../content/content';
import Battle, { SPRITE_SCALE, type Combatant } from './Battle';

/**
 * Battle style C, "Diorama" (docs/design/battle-drafts.md): the arena is a little tabletop model in layers.
 * The camera glides in on whoever acts, whips to the target as the hit lands, then pulls back to the wide shot;
 * the far layers stay soft (depth of field) and the name tags stand in the scene. Same rules and menus.
 * Without WebGL or the backdrop art it falls back to the classic look.
 */
export default class BattleDiorama extends Battle {
    constructor() {
        super('BattleDiorama');
    }

    protected buildStage(): void {
        if (!ParallaxStage.possible(this)) return super.buildStage();
        this.stage = new ParallaxStage(this, { enemy: this.enemyAt, ally: this.allyAt }, battleAreaFor(gameState().map));
        this.enemySprite = this.add.sprite(this.enemyAt.x, this.enemyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setVisible(false);
        this.allySprite = this.add.image(this.allyAt.x, this.allyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setVisible(false);
        this.stage.addActors([this.enemySprite, this.allySprite]);
        // Name tags stand in the scene, above each platform (they move with the camera).
        const enemyTag = new TagPanel(this).at(this.enemyAt.x, this.enemyAt.y - 360);
        const allyTag = new TagPanel(this).at(this.allyAt.x + 330, this.allyAt.y - 300);
        this.stage.addToGround([enemyTag.container, allyTag.container]);
        this.enemyPanel = enemyTag;
        this.allyPanel = allyTag;
        this.buildTextBox();
    }

    private spriteOf(c: Combatant): Phaser.GameObjects.Image {
        return c === this.ally ? this.allySprite : this.enemySprite;
    }

    private centre(s: Phaser.GameObjects.Image): { x: number; y: number } {
        return { x: s.x, y: s.y - s.displayHeight * 0.45 };
    }

    protected async attackAnim(user: Combatant, target: Combatant, move: MoveDef): Promise<void> {
        if (!this.stage) return super.attackAnim(user, target, move);
        const ally = user === this.ally;
        await this.stage.focus(this.centre(this.spriteOf(user)), 1.3, 380);
        await this.lunge(this.spriteOf(user), ally ? 1 : -1);
        if (move.power > 0) await this.stage.focus(this.centre(this.spriteOf(target)), 1.45, 220);
        else await this.stage.focus({ x: 0, y: 0 }, 1, 450);
    }

    protected async hitAnim(target: Combatant, mult: number): Promise<void> {
        const s = this.spriteOf(target);
        s.setTintFill(0xffffff);
        // A little dust where the hit lands.
        const dust = this.add.particles(0, 0, '__WHITE', { x: s.x, y: s.y - 10, speed: { min: 60, max: 180 }, angle: { min: 200, max: 340 }, scale: { start: 6, end: 0 }, lifespan: 380, quantity: mult > 1 ? 18 : 10, tint: 0xd8c39a, emitting: false });
        this.stage?.addToGround([dust]);
        dust.explode();
        await this.tween({ targets: s, x: s.x + 12, duration: 50, yoyo: true, repeat: 3 });
        s.clearTint();
        this.time.delayedCall(600, () => dust.destroy());
        await this.stage?.focus({ x: 0, y: 0 }, 1, 450);
    }
}
