import Phaser from 'phaser';
import { BATTLE_BG } from '../battle/parallax';
import { MOVES, type MoveDef } from '../content/content';
import { GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { addLabel } from '../ui/Label';
import Battle, { type Combatant, type SidePanel } from './Battle';

/**
 * Battle style B, "Storybook" (docs/design/battle-drafts.md): the battle is a comic page.
 * Two ink-bordered panels (our fighter from behind on the left, the foe on the right), caption boxes with
 * hearts for HP, every move played as an illustrated card, and a sound word on each hit. Same rules and menus.
 */

const INK = 0x1a1020;
const PAPER = 0xf3e6c8;
/** Panel outlines (a slanted gutter between them). */
const HERO_PANEL = [40, 40, 930, 40, 830, 790, 40, 790];
const FOE_PANEL = [970, 40, 1880, 40, 1880, 790, 870, 790];
const TYPE_COLOR: Record<string, number> = { sharp: 0xd6453d, fluffy: 0xe9a3c9, splashy: 0x3f8fd6, silly: 0xf2c94c };

/** HP as ten hearts in a yellow caption box. */
class CaptionPanel implements SidePanel {
    private readonly container: Phaser.GameObjects.Container;
    private readonly name: Phaser.GameObjects.Text;
    private readonly hearts: Phaser.GameObjects.Graphics;
    private shown = 0;

    constructor(private readonly scene: Phaser.Scene, x: number, y: number) {
        const box = scene.add.rectangle(0, 0, 420, 110, 0xffe680).setOrigin(0).setStrokeStyle(6, INK);
        this.name = addLabel(scene, 20, 14, '', 'speaker').setColor('#1a1020').setFontSize(34);
        this.hearts = scene.add.graphics();
        this.container = scene.add.container(x, y, [box, this.name, this.hearts]).setVisible(false).setDepth(20);
    }

    show(name: string, _type: string, hp: number, max: number): void {
        this.name.setText(name);
        this.draw(hp, max);
        this.container.setVisible(true);
    }

    hide(): void {
        this.container.setVisible(false);
    }

    setHp(hp: number, max: number): Promise<void> {
        const from = { v: this.shown };
        return new Promise((resolve) => this.scene.tweens.add({ targets: from, v: hp, duration: 450, onUpdate: () => this.draw(from.v, max), onComplete: () => resolve() }));
    }

    /** Ten pixel hearts, filled in halves. */
    private draw(hp: number, max: number): void {
        this.shown = hp;
        const halves = Math.ceil(Phaser.Math.Clamp(hp / max, 0, 1) * 20);
        const g = this.hearts.clear();
        for (let i = 0; i < 10; i++) {
            const x = 22 + i * 38;
            const y = 66;
            const heart = (color: number, w: number) => {
                g.fillStyle(color);
                g.fillRect(x, y + 6, Math.min(w, 30), 12).fillRect(x + 6, y + 18, Math.min(Math.max(w - 6, 0), 18), 6);
                g.fillRect(x + 12, y + 24, Math.min(Math.max(w - 12, 0), 6), 6);
                g.fillRect(x, y, Math.min(w, 12), 6).fillRect(x + 18, y, Math.min(Math.max(w - 18, 0), 12), 6);
            };
            heart(0x7a5a5a, 30);
            const fill = Math.min(2, Math.max(0, halves - i * 2));
            if (fill > 0) heart(0xe0453a, fill === 2 ? 30 : 15);
        }
    }
}

export default class BattleBook extends Battle {
    private heroPanel!: Phaser.GameObjects.Container;
    private foePanel!: Phaser.GameObjects.Container;

    constructor() {
        super('BattleBook');
    }

    protected buildStage(): void {
        this.allyAt = { x: 440, y: 760 };
        this.enemyAt = { x: 1420, y: 640 };
        // The page: paper with a faint halftone.
        const page = this.add.graphics();
        page.fillStyle(PAPER).fillRect(0, 0, GAME_WIDTH, 1080);
        page.fillStyle(0xd9c7a0, 0.5);
        for (let y = 0; y < 1080; y += 18) for (let x = (y / 18) % 2 ? 9 : 0; x < GAME_WIDTH; x += 18) page.fillCircle(x, y, 2);

        this.heroPanel = this.makePanel(HERO_PANEL, 'ground', 0xffd9a8);
        this.foePanel = this.makePanel(FOE_PANEL, 'sky', 0xffffff);
        this.allySprite = this.add.image(this.allyAt.x, this.allyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(5).setVisible(false);
        this.enemySprite = this.add.sprite(this.enemyAt.x, this.enemyAt.y, '__DEFAULT').setOrigin(0.5, 1).setScale(4).setVisible(false);
        this.heroPanel.add(this.allySprite);
        this.foePanel.add(this.enemySprite);
        this.drawInk(HERO_PANEL);
        this.drawInk(FOE_PANEL);

        this.buildTextBox();
        this.allyPanel = new CaptionPanel(this, 60, 60);
        this.enemyPanel = new CaptionPanel(this, 1440, 60);
    }

    /** A panel: the route art inside an ink outline, with speed lines; its contents are clipped to the shape. */
    private makePanel(points: number[], band: 'ground' | 'sky', tint: number): Phaser.GameObjects.Container {
        const c = this.add.container(0, 0);
        const xs = points.filter((_, i) => i % 2 === 0);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        if (this.textures.exists(BATTLE_BG.key)) {
            const img = this.add.image(cx, band === 'sky' ? 280 : 560, BATTLE_BG.key).setScale(3.4).setTint(tint);
            c.add(img);
        } else c.add(this.add.rectangle(cx, 415, 1000, 760, band === 'sky' ? 0x9fd6ff : 0x86c96a));
        // Speed lines from the panel's centre (comic action).
        const lines = this.add.graphics();
        lines.lineStyle(4, 0xffffff, 0.35);
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) lines.lineBetween(cx + Math.cos(a) * 260, 415 + Math.sin(a) * 260, cx + Math.cos(a) * 900, 415 + Math.sin(a) * 900);
        c.add(lines);
        const shape = this.make.graphics({}, false).fillStyle(0xffffff).fillPoints(this.points(points), true);
        c.setMask(shape.createGeometryMask());
        return c;
    }

    private points(p: number[]): Phaser.Math.Vector2[] {
        const out: Phaser.Math.Vector2[] = [];
        for (let i = 0; i < p.length; i += 2) out.push(new Phaser.Math.Vector2(p[i], p[i + 1]));
        return out;
    }

    private drawInk(points: number[]): void {
        this.add.graphics().lineStyle(10, INK).strokePoints(this.points(points), true, true).setDepth(10);
    }

    // ---------------------------------------------------------------- animations

    protected async enemyEnterAnim(): Promise<void> {
        this.enemySprite.setPosition(this.enemyAt.x, this.enemyAt.y).setScale(0);
        await this.tween({ targets: this.enemySprite, scale: 4, duration: 380, ease: 'Back.easeOut' });
    }

    protected async allyEnterAnim(): Promise<void> {
        this.allySprite.setPosition(this.allyAt.x, this.allyAt.y).setScale(0);
        await this.tween({ targets: this.allySprite, scale: 5, duration: 380, ease: 'Back.easeOut' });
    }

    protected async allyExitAnim(): Promise<void> {
        await this.tween({ targets: this.allySprite, scale: 0, duration: 260, ease: 'Back.easeIn' });
    }

    /** The move is played as a card: it flips up over the attacker's panel, then flies at the target. */
    protected async attackAnim(user: Combatant, _target: Combatant, move: MoveDef): Promise<void> {
        const fromAlly = user === this.ally;
        const moveId = Object.keys(MOVES).find((id) => MOVES[id] === move) ?? '';
        const card = this.makeCard(moveId, move).setPosition(fromAlly ? 480 : 1380, 430).setScale(0, 1).setDepth(30);
        await this.tween({ targets: card, scaleX: 1, duration: 200, ease: 'Sine.easeOut' });
        await this.wait(380);
        await this.tween({ targets: card, x: fromAlly ? 1380 : 480, y: 380, angle: fromAlly ? 12 : -12, scale: 0.5, alpha: 0, duration: 300, ease: 'Quad.easeIn' });
        card.destroy();
    }

    private makeCard(moveId: string, move: MoveDef): Phaser.GameObjects.Container {
        const color = TYPE_COLOR[move.type] ?? 0xf2c94c;
        const body = this.add.rectangle(0, 0, 340, 460, 0xfff8ea).setStrokeStyle(8, INK);
        const header = this.add.rectangle(0, -170, 324, 104, color);
        const glyph = this.typeGlyph(move.type, 0, 10);
        const name = addLabel(this, 0, -170, moveId ? t(`moves.${moveId}.name`) : '', 'speaker').setOrigin(0.5).setColor('#1a1020').setFontSize(34).setWordWrapWidth(300);
        const type = addLabel(this, 0, 140, t(`battle.types.${move.type}`), 'small').setOrigin(0.5).setColor('#1a1020');
        const pips = this.add.graphics();
        const n = Math.min(5, Math.ceil(move.power / 20));
        for (let i = 0; i < 5; i++) pips.fillStyle(i < n ? INK : 0xd8c9a8).fillRect(-110 + i * 48, 180, 30, 18);
        return this.add.container(0, 0, [body, header, glyph, name, type, pips]);
    }

    /** A simple drawn emblem per type (no font glyphs needed). */
    private typeGlyph(type: string, x: number, y: number): Phaser.GameObjects.Graphics {
        const g = this.add.graphics({ x, y });
        const c = TYPE_COLOR[type] ?? 0xf2c94c;
        g.fillStyle(c).lineStyle(8, INK);
        if (type === 'sharp') g.fillTriangle(-70, 60, 0, -80, 70, 60).strokeTriangle(-70, 60, 0, -80, 70, 60);
        else if (type === 'fluffy') for (const [dx, dy] of [[-40, 10], [40, 10], [0, -30], [0, 30]]) g.fillCircle(dx, dy, 44).strokeCircle(dx, dy, 44);
        else if (type === 'splashy') g.fillCircle(0, 20, 60).strokeCircle(0, 20, 60).fillTriangle(-44, -14, 0, -90, 44, -14);
        else {
            g.fillPoints(this.starPoints(5, 40, 90), true);
            g.strokePoints(this.starPoints(5, 40, 90), true, true);
        }
        return g;
    }

    private starPoints(n: number, inner: number, outer: number): Phaser.Math.Vector2[] {
        const pts: Phaser.Math.Vector2[] = [];
        for (let i = 0; i < n * 2; i++) {
            const r = i % 2 ? inner : outer;
            const a = (Math.PI * i) / n - Math.PI / 2;
            pts.push(new Phaser.Math.Vector2(Math.cos(a) * r, Math.sin(a) * r));
        }
        return pts;
    }

    /** A sound word in a jagged burst over the target, and the panel shakes. */
    protected async hitAnim(target: Combatant, mult: number): Promise<void> {
        const onAlly = target === this.ally;
        const panel = onAlly ? this.heroPanel : this.foePanel;
        const x = onAlly ? 480 : 1400;
        const big = mult > 1 ? 1.35 : mult < 1 ? 0.8 : 1;
        const lastType = this.lastMoveType ?? 'silly';
        const burst = this.add.graphics({ x, y: 360 }).setDepth(40);
        burst.fillStyle(0xfff15a).lineStyle(8, INK);
        const pts = this.starPoints(12, 120 * big, 200 * big);
        burst.fillPoints(pts, true).strokePoints(pts, true, true);
        const word = addLabel(this, x, 360, t(`battle.sound_words.${lastType}`), 'logo').setOrigin(0.5).setColor('#d6453d').setStroke('#1a1020', 10).setFontSize(Math.round(84 * big)).setDepth(41).setAngle(-8);
        burst.setScale(0.3);
        word.setScale(0.3);
        this.tweens.add({ targets: [burst, word], scale: 1, duration: 160, ease: 'Back.easeOut' });
        const px = panel.x;
        await this.tween({ targets: panel, x: px + 16, duration: 45, yoyo: true, repeat: 3 });
        panel.setX(px);
        await this.wait(380);
        await this.tween({ targets: [burst, word], alpha: 0, duration: 200 });
        burst.destroy();
        word.destroy();
    }

    private lastMoveType: string | null = null;

    protected async act(user: Combatant, target: Combatant, moveId: string): Promise<void> {
        this.lastMoveType = MOVES[moveId]?.type ?? 'silly';
        await super.act(user, target, moveId);
    }

    protected async faintAnim(ally: boolean): Promise<void> {
        const s = ally ? this.allySprite : this.enemySprite;
        s.setTint(0x777777);
        const x = ally ? 480 : 1400;
        const stamp = addLabel(this, x, 420, t('battle.ko_stamp'), 'logo').setOrigin(0.5).setColor('#d6453d').setStroke('#1a1020', 10).setFontSize(120).setAngle(-14).setDepth(42).setScale(2).setAlpha(0);
        await this.tween({ targets: stamp, scale: 1, alpha: 1, duration: 220, ease: 'Quad.easeIn' });
        await this.wait(500);
        await this.tween({ targets: [s, stamp], alpha: 0, duration: 300 });
        stamp.destroy();
        s.clearTint();
    }

    private wait(ms: number): Promise<void> {
        return new Promise((r) => this.time.delayedCall(ms, r));
    }
}
