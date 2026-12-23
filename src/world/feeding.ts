import Phaser from 'phaser';
import { playBark } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { isRtl, t } from '../i18n/i18n';
import { onInput, onInputMode } from '../input/Controls';
import { addButtonGlyph } from '../input/glyphs';
import { hasFlag, setFlag } from '../state/gameState';
import { playCutin, stopCutin, type CutinId } from '../ui/cutin';
import { addLabel } from '../ui/Label';
import { reducedMotion } from './feel';

/**
 * Feeding the cats on the map (key F, pad Y, the touch fish): one of them, or both, eats in a cut-in with a meow.
 * Just for fun: nothing is used up, healed or saved. He can keep walking meanwhile.
 * FEEDING.enabled = false: the button does nothing and the hint never shows.
 */
export const FEEDING = { enabled: true, cooldownMs: 900, hintMap: 'meadow_road', hintAfterMs: 4500, hintMs: 8000 };

const HINT_FLAG = 'seen_feed_hint';
/** Screen y of the strip's middle: low, or at the top when he stands low on the screen himself. */
const LOW = 845;
const HIGH = 240;
/** Under the low strip there is room for him down to here. */
const LOW_FROM = 630;

const MEALS: { eats: string[]; show: CutinId }[] = [
    { eats: ['linux'], show: 'linux_eat' },
    { eats: ['grace'], show: 'grace_snack' },
    { eats: ['grace', 'linux'], show: 'cats_snack' }
];

export interface FeedHost {
    /** The cats who are with the player now. */
    cats(): string[];
    /** He walks freely: no talk, scene, warp, menu or fight, and no foe coming. */
    free(): boolean;
    /** Where his feet are on screen. */
    feetY(): number;
}

export class Feeding {
    private last: CutinId | null = null;
    private eating = false;
    private readyAt = 0;
    private now = 0;
    private walked = 0;
    /** As of the last frame: the press that closes a menu doesn't also feed. */
    private wasFree = false;
    private hint: Phaser.GameObjects.Container | null = null;

    constructor(private readonly scene: Phaser.Scene, private readonly mapId: string, private readonly host: FeedHost) {
        onInput(scene, (action) => action === 'snack' && this.feed());
        // The full map and the pause menu stop this scene's updates: the panel goes as they open.
        const away = () => this.eating && stopCutin(this.hud, true);
        scene.events.on(Phaser.Scenes.Events.PAUSE, away);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.PAUSE, away));
    }

    private get hud(): Phaser.Scene {
        // Drawn in the Hud scene: over the world's tilt and blur, under the touch buttons.
        return this.scene.scene.get('Hud');
    }

    private feed(): void {
        if (!FEEDING.enabled || this.eating || this.now < this.readyAt || !this.wasFree || !this.host.free() || !this.hud.sys.isActive()) return;
        const cats = this.host.cats();
        const all = MEALS.filter((m) => m.eats.every((c) => cats.includes(c)));
        const fresh = all.filter((m) => m.show !== this.last);
        const meal = Phaser.Utils.Array.GetRandom(fresh.length ? fresh : all) as (typeof MEALS)[number] | undefined;
        if (!meal) return;
        this.last = meal.show;
        this.eating = true;
        this.dropHint();
        const [first, second] = Phaser.Utils.Array.Shuffle([...meal.eats]);
        playBark(this.scene, first);
        if (second) this.scene.time.delayedCall(850, () => this.eating && playBark(this.scene, second));
        void playCutin(this.hud, meal.show, { y: this.host.feetY() < LOW_FROM ? LOW : HIGH, depth: -10 }).then(() => {
            this.eating = false;
            this.readyAt = this.now + FEEDING.cooldownMs;
        });
    }

    update(delta: number): void {
        this.now += delta;
        this.wasFree = this.host.free();
        if (this.eating && !this.wasFree) stopCutin(this.hud);
        if (!this.wasFree || !FEEDING.enabled) return;
        if (this.mapId !== FEEDING.hintMap || hasFlag(HINT_FLAG) || !this.host.cats().length) return;
        this.walked += delta;
        if (this.walked > FEEDING.hintAfterMs && this.hud.sys.isActive() && !this.eating) this.showHint();
    }

    /** Once per game: which button it is. It follows the device in use. */
    private showHint(): void {
        setFlag(HINT_FLAG);
        const s = this.hud;
        const size = 48;
        const [before, after] = t('ui.feed_hint', { button: '|' }).split('|').map((part) => addLabel(s, 0, 0, part.trim(), 'small').setFontSize(30).setColor('#f6f1e7').setOrigin(0, 0.5));
        const glyph = addButtonGlyph(s, 0, 0, 'snack', size);
        // Touch: the same little fish as on its button.
        const fish = s.add.graphics().fillStyle(0xffffff, 0.9).fillEllipse(-4, 0, 34, 20).fillTriangle(10, 0, 22, -11, 22, 11).fillStyle(0x1c2030, 1).fillCircle(-13, -2, 2.5);
        const bg = s.add.graphics();
        const box = s.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 72, [bg, before, glyph, fish, after].filter(Boolean)).setDepth(5).setAlpha(0);
        // The label's text may open with punctuation that belongs to the button (": give …"): no gap before it.
        const tight = /^[^\p{L}\p{N}]/u.test(after?.text ?? '');
        const parts = [
            { w: before.width, put: (x: number) => void before.setX(x) },
            { w: size, put: (x: number) => void (glyph.setX(x + size / 2), fish.setX(x + size / 2)) },
            { w: after?.width ?? 0, put: (x: number) => void after?.setX(x) }
        ];
        const gaps = [before.text ? 14 : 0, tight ? 6 : 14];
        const w = parts.reduce((sum, p) => sum + p.w, 0) + gaps[0] + gaps[1];
        let x = -w / 2;
        const order = isRtl() ? [2, 1, 0] : [0, 1, 2];
        order.forEach((i, n) => {
            parts[i].put(x);
            x += parts[i].w + (isRtl() ? [gaps[1], gaps[0]] : gaps)[n];
        });
        bg.fillStyle(0x0c0e1c, 0.72).fillRoundedRect(-w / 2 - 28, -40, w + 56, 80, 16);
        onInputMode(s, (mode) => fish.active && fish.setVisible(mode === 'touch'));
        s.tweens.add({ targets: box, alpha: 1, duration: 300 });
        if (!reducedMotion()) s.tweens.add({ targets: box, y: { from: box.y + 24, to: box.y }, duration: 300, ease: 'Cubic.easeOut' });
        this.hint = box;
        s.time.delayedCall(FEEDING.hintMs, () => this.hint === box && this.dropHint());
    }

    private dropHint(): void {
        const box = this.hint;
        this.hint = null;
        if (box?.active) box.scene.tweens.add({ targets: box, alpha: 0, duration: 250, onComplete: () => box.destroy() });
    }

    /** The map is going: the panel goes with it (the hint may stay on into the next one). */
    destroy(): void {
        if (this.eating) stopCutin(this.hud, true);
    }
}
