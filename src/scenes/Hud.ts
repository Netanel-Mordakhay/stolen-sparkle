import Phaser from 'phaser';
import { isPhone } from '../mobile/device';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { feelOn, reducedMotion } from '../world/feel';
import { pressAction, setHeld, setRun, setTouchDirection, type Direction } from '../input/Controls';
import { playingAsHer } from '../world/nastia';
import { walkingFreely } from './Pause';
import { addLabel } from '../ui/Label';

/** On a phone everything is bigger: the whole picture is only about 6 cm tall. */
const PAD = isPhone ? { x: 250, y: GAME_HEIGHT - 250, r: 175 } : { x: 230, y: GAME_HEIGHT - 230, r: 150 };
const BTN_A = isPhone ? { x: GAME_WIDTH - 190, y: GAME_HEIGHT - 280, r: 105 } : { x: GAME_WIDTH - 200, y: GAME_HEIGHT - 260, r: 85 };
const BTN_B = isPhone ? { x: GAME_WIDTH - 420, y: GAME_HEIGHT - 140, r: 82 } : { x: GAME_WIDTH - 390, y: GAME_HEIGHT - 150, r: 65 };
/** A treat for the cats: above B, left of A. */
const BTN_SNACK = isPhone ? { x: GAME_WIDTH - 450, y: GAME_HEIGHT - 360, r: 70 } : { x: GAME_WIDTH - 420, y: GAME_HEIGHT - 340, r: 52 };
const BTN_PAUSE = isPhone ? { y: 84, r: 58 } : { y: 64, r: 40 };
/** The corner minimap (src/hud/minimap.ts): tapping it opens the full map. */
const MAP_TAP = { x: GAME_WIDTH - 36 - 282, y: 36, size: 282 };
const PAD_ALPHA = 0.3;
/** Corners per circle, as a share of a turn: round to the eye, and a third of the work of Phaser's default each frame. */
const ROUND = 0.025;
/** The stick runs from here out (share of its radius) and walks again from here in; the gap stops flicker at the edge. */
const RUN_AT = { start: 0.9, stop: 0.75 };
/** The last area that showed its name card (a card only appears when the area changes, not on every warp back). */
let lastCard = '';

interface Bubble {
    box: Phaser.GameObjects.Container;
    sprite: Phaser.GameObjects.Sprite;
    camera: Phaser.Cameras.Scene2D.Camera;
    /** The screen point just above the head on the tilted view (src/world/life.ts). */
    at?: () => [number, number] | null;
    w: number;
    h: number;
}

/**
 * Screen-space overlay above the world: the touch D-pad and A/B buttons (touch devices only; `?touch` in the
 * URL forces them on for testing) and the map-name banner.
 */
export default class Hud extends Phaser.Scene {
    private padPointer: Phaser.Input.Pointer | null = null;
    private padRing: Phaser.GameObjects.Arc;
    private padArrows: Record<Direction, Phaser.GameObjects.Triangle>;
    private banner: Phaser.GameObjects.Container;
    private bannerText: Phaser.GameObjects.Text;
    private card: Phaser.GameObjects.Container;
    private cardName: Phaser.GameObjects.Text;
    private cardTag: Phaser.GameObjects.Text;
    private cardLine: Phaser.GameObjects.Graphics;
    private bubbles: Bubble[] = [];
    private snackButton: Phaser.GameObjects.Container | null = null;
    private pauseButton: Phaser.GameObjects.Container | null = null;

    constructor() {
        super('Hud');
    }

    create(): void {
        this.addBanner();
        this.snackButton = null;
        this.pauseButton = null;
        const touch = this.sys.game.device.input.touch || new URLSearchParams(location.search).has('touch');
        if (touch) {
            this.addPad();
            this.addButton(BTN_A, 'a');
            this.addButton(BTN_B, 'b');
            this.addPauseButton();
            this.addSnackButton();
            this.addMapTap();
        }
        this.addCard();
        const onMap = (props: unknown) => this.showBanner(props);
        this.game.events.on('map-entered', onMap);
        const onBubble = (b: Pick<Bubble, 'sprite' | 'camera' | 'at'> & { text: string }) => this.showBubble(b.sprite, b.text, b.camera, b.at);
        this.game.events.on('bubble', onBubble);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.game.events.off('map-entered', onMap);
            this.game.events.off('bubble', onBubble);
            setTouchDirection(null);
            setRun('touch', false);
        });
        // A finger lifted while the Hud sleeps (a talk, a fight) is never reported here.
        this.events.on(Phaser.Scenes.Events.SLEEP, () => this.releasePad());
        // Launched in the same frame the first map was announced: read it directly.
        const world = this.scene.get('Overworld') as Phaser.Scene & { map?: Phaser.Tilemaps.Tilemap };
        if (world?.sys.isActive() && world.map) this.showBanner(world.map.properties);
    }

    // ---------------------------------------------------------------- map name banner

    private addBanner(): void {
        const bg = this.add.graphics();
        bg.fillStyle(0x000000, 0.55).fillRoundedRect(0, 0, 520, 90, 14);
        this.bannerText = addLabel(this, 40, 45, '', 'prompt').setOrigin(0, 0.5);
        this.banner = this.add.container(40, 40, [bg, this.bannerText]).setAlpha(0);
    }

    private showBanner(props: unknown): void {
        // Tiled map properties arrive as [{ name, value }] (or a plain object).
        const list = Array.isArray(props) ? (props as { name: string; value: unknown }[]) : Object.entries(props ?? {}).map(([name, value]) => ({ name, value }));
        const name = list.find((p) => p.name === 'name')?.value;
        if (!name) return;
        if (feelOn('nameCards')) return this.showCard(String(name));
        this.bannerText.setText(t(`names.map.${name}`));
        this.tweens.killTweensOf(this.banner);
        this.banner.setAlpha(0).setY(10);
        this.tweens.chain({
            targets: this.banner,
            tweens: [
                { alpha: 1, y: 40, duration: 300, ease: 'Sine.easeOut' },
                { alpha: 0, duration: 400, delay: 1800 }
            ]
        });
    }

    // ---------------------------------------------------------------- area name card

    /** A slim card top-left: a gold rule, the area's name, and Story's tagline in italics-like small text. */
    private addCard(): void {
        this.cardLine = this.add.graphics();
        this.cardName = addLabel(this, 0, 0, '', 'prompt').setOrigin(0, 0.5).setColor('#ffe9b0').setStroke('#141a3a', 6);
        this.cardTag = addLabel(this, 0, 52, '', 'small').setOrigin(0, 0.5).setColor('#f3e6c8').setStroke('#141a3a', 5);
        this.card = this.add.container(70, 80, [this.cardLine, this.cardName, this.cardTag]).setAlpha(0);
    }

    private showCard(id: string): void {
        if (id === lastCard) return;
        lastCard = id;
        const tagKey = `areas.${id}.tagline`;
        this.cardName.setText(t(`names.map.${id}`));
        this.cardTag.setText(has(tagKey) ? t(tagKey) : '');
        const w = Math.max(this.cardName.width, this.cardTag.width) + 60;
        this.cardLine.clear();
        // A soft dark band behind the words, and a gold rule that draws itself under the name.
        this.cardLine.fillStyle(0x0c0e1c, 0.5).fillRect(-30, -40, w + 30, this.cardTag.text ? 120 : 80);
        this.cardLine.fillStyle(0xf2b53c, 1).fillRect(-30, 26, 6, 6);
        const rule = { w: 0 };
        this.tweens.killTweensOf([this.card, rule]);
        const still = reducedMotion();
        // Top-left, unless the hero stands there (a spawn at the top edge): then top-right.
        const x = this.heroInTopLeft(w + 120) ? GAME_WIDTH - w - 70 : 70;
        this.card.setAlpha(0).setX(still ? x : x - 40);
        this.tweens.add({ targets: this.card, alpha: 1, x, duration: 500, delay: 350, ease: 'Cubic.easeOut' });
        this.tweens.add({
            targets: rule,
            w: w - 40,
            duration: 600,
            delay: 550,
            ease: 'Cubic.easeOut',
            onUpdate: () => this.cardLine.fillStyle(0xf2b53c, 1).fillRect(-18, 28, rule.w, 2)
        });
        this.tweens.add({ targets: this.card, alpha: 0, duration: 700, delay: 3600 });
    }

    private heroInTopLeft(width: number): boolean {
        const world = this.scene.get('Overworld') as Phaser.Scene & { player?: { sprite: Phaser.GameObjects.Sprite } };
        const hero = world?.sys.isActive() ? world.player?.sprite : undefined;
        if (!hero) return false;
        const cam = world.cameras.main;
        const v = cam.worldView;
        const sx = (hero.x - v.x) * cam.zoom;
        const sy = (hero.y - v.y) * cam.zoom;
        return sx < width && sy < 360;
    }

    // ---------------------------------------------------------------- speech bubbles

    private showBubble(sprite: Phaser.GameObjects.Sprite, text: string, camera: Phaser.Cameras.Scene2D.Camera, at?: Bubble['at']): void {
        // One bubble per speaker at a time.
        for (const b of this.bubbles.filter((b) => b.sprite === sprite)) this.dropBubble(b, 0);
        const label = addLabel(this, 0, 0, text, 'small').setColor('#2a2230').setOrigin(0.5, 1).setWordWrapWidth(520);
        label.setShadow(0, 0, '#000', 0);
        const w = label.width + 36;
        const h = label.height + 22;
        const g = this.add.graphics();
        g.fillStyle(0x0c0e1c, 0.35).fillRoundedRect(-w / 2 + 4, -h - 14 + 4, w, h, 12);
        g.fillStyle(0xfdf6e6, 1).fillRoundedRect(-w / 2, -h - 14, w, h, 12);
        g.fillTriangle(-10, -15, 10, -15, 0, -2);
        label.setPosition(0, -14 - 11);
        const box = this.add.container(0, 0, [g, label]).setDepth(10);
        const bubble: Bubble = { box, sprite, camera, at, w, h: h + 14 };
        this.bubbles.push(bubble);
        this.placeBubble(bubble);
        box.setScale(0.6).setAlpha(0);
        this.tweens.add({ targets: box, scale: 1, alpha: 1, duration: 180, ease: 'Back.easeOut' });
        this.dropBubble(bubble, 1800 + text.length * 45);
    }

    private dropBubble(b: Bubble, delay: number): void {
        this.tweens.add({
            targets: b.box,
            alpha: 0,
            duration: 250,
            delay,
            onComplete: () => {
                b.box.destroy();
                Phaser.Utils.Array.Remove(this.bubbles, b);
            }
        });
    }

    /** Above the speaker's head and whole on the screen; hidden while the speaker is off it. */
    private placeBubble(b: Bubble): void {
        const v = b.camera.worldView;
        const z = b.camera.zoom;
        const [x, y] = (b.sprite.active && b.at?.()) || [(b.sprite.x - v.x) * z, (b.sprite.y - 40 - v.y) * z];
        const m = 16;
        b.box.setPosition(
            Math.round(Phaser.Math.Clamp(x, b.w / 2 + m, GAME_WIDTH - b.w / 2 - m)),
            Math.round(Phaser.Math.Clamp(y, b.h + m, GAME_HEIGHT - m))
        );
        // The point is above the head, so a speaker at the top edge may have it a little off the screen.
        const seen = x > 0 && x < GAME_WIDTH && y > -60 && y < GAME_HEIGHT;
        b.box.setVisible(b.sprite.active && b.sprite.visible && seen);
    }

    update(): void {
        for (const b of this.bubbles) this.placeBubble(b);
        this.snackButton?.setVisible(walkingFreely(this.game) && !playingAsHer()); // the cats aren't with her
        this.fadePause();
        this.checkPad();
    }

    // ---------------------------------------------------------------- touch pad

    private addPad(): void {
        this.padRing = this.add.circle(PAD.x, PAD.y, PAD.r, 0x000000, PAD_ALPHA).setIterations(ROUND).setStrokeStyle(4, 0xffffff, 0.35);
        this.padRun = false;
        const s = 34;
        const d = PAD.r * 0.62;
        const tri = (x: number, y: number, angle: number) =>
            this.add.triangle(x, y, 0, s, s, s, s / 2, 0, 0xffffff, 0.55).setAngle(angle);
        this.padArrows = {
            up: tri(PAD.x, PAD.y - d, 0),
            down: tri(PAD.x, PAD.y + d, 180),
            left: tri(PAD.x - d, PAD.y, 270),
            right: tri(PAD.x + d, PAD.y, 90)
        };

        this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
            if (!this.padPointer && this.onPad(p)) {
                this.padPointer = p;
                this.steer(p);
            }
        });
        this.input.on(Phaser.Input.Events.POINTER_MOVE, (p: Phaser.Input.Pointer) => p === this.padPointer && this.steer(p));
        const release = (p: Phaser.Input.Pointer) => p === this.padPointer && this.releasePad();
        this.input.on(Phaser.Input.Events.POINTER_UP, release);
        this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, release);
    }

    /** Where a finger may land to steer. On a phone that is the whole lower left corner, the black border included. */
    private onPad(p: Phaser.Input.Pointer): boolean {
        return isPhone ? p.downX < PAD.x * 2 + 60 && p.downY > PAD.y - PAD.r * 1.6 : Math.hypot(p.downX - PAD.x, p.downY - PAD.y) <= PAD.r * 1.3;
    }

    private steer(p: Phaser.Input.Pointer): void {
        const dx = p.x - PAD.x;
        const dy = p.y - PAD.y;
        const out = Math.hypot(dx, dy);
        this.runPad(out > PAD.r * (this.padRun ? RUN_AT.stop : RUN_AT.start));
        const dir: Direction | null = out < 22 ? null : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
        if (dir !== this.padDir) setTouchDirection(dir);
        this.padDir = dir;
        (Object.keys(this.padArrows) as Direction[]).forEach((k) => this.padArrows[k].setFillStyle(0xffffff, k === dir ? 1 : 0.55));
    }
    private padDir: Direction | null = null;

    /** The stick is all the way out, or isn't any more. Its ring lights up while it is. */
    private runPad(on: boolean): void {
        if (on === this.padRun) return;
        this.padRun = on;
        setRun('touch', on);
        const lit = on && !playingAsHer(); // she only walks
        if (this.padRing?.active) this.padRing.setStrokeStyle(lit ? 8 : 4, 0xffffff, lit ? 0.9 : 0.35);
    }
    private padRun = false;

    private releasePad(): void {
        this.padPointer = null;
        this.padDir = null;
        this.runPad(false);
        setTouchDirection(null);
        if (this.padArrows) Object.values(this.padArrows).forEach((a) => a.setFillStyle(0xffffff, 0.55));
    }

    /** Each frame: let go of a finger that is gone, and take up one still resting on the pad after a talk. */
    private checkPad(): void {
        if (!this.padArrows?.up.active) return;
        if (this.padPointer && !this.padPointer.isDown) this.releasePad();
        if (this.padPointer || !isPhone || !walkingFreely(this.game)) return;
        const resting = this.input.manager.pointers.find((p) => p.isDown && p.wasTouch && this.onPad(p));
        if (!resting) return;
        this.padPointer = resting;
        this.steer(resting);
    }

    /** The corner minimap opens the full map; with the map open, a tap anywhere closes it. */
    private addMapTap(): void {
        this.input.on(Phaser.Input.Events.POINTER_UP, (p: Phaser.Input.Pointer) => {
            const map = this.scene.get('Minimap') as (Phaser.Scene & { fullOpen?: boolean }) | null;
            if (map?.fullOpen) return pressAction('b');
            const on = (x: number, y: number) => x > MAP_TAP.x && y < MAP_TAP.y + MAP_TAP.size;
            if (on(p.x, p.y) && on(p.downX, p.downY) && walkingFreely(this.game)) pressAction('map');
        });
    }

    /** Two small bars at the top: the touch pause button. */
    private addPauseButton(): void {
        const x = GAME_WIDTH / 2;
        const { y, r } = BTN_PAUSE;
        const k = r / 40;
        const circle = this.add.circle(0, 0, r, 0x000000, PAD_ALPHA).setIterations(ROUND).setStrokeStyle(3, 0xffffff, 0.35);
        const bars = [-9, 9].map((side) => this.add.rectangle(side * k, 0, 8 * k, 28 * k, 0xffffff, 0.75));
        this.pauseButton = this.add.container(x, y, [circle, ...bars]);
        circle.setInteractive(new Phaser.Geom.Circle(r, r, r * 1.4), Phaser.Geom.Circle.Contains).on('pointerup', () => pressAction('menu'));
    }

    /** Faint while the player stands under it, so they can be seen; it can be tapped all the same. */
    private fadePause(): void {
        const b = this.pauseButton;
        if (!b) return;
        const world = this.scene.get('Overworld') as Phaser.Scene & {
            player?: { sprite: Phaser.GameObjects.Sprite };
            depth25d?: { screenAt(x: number, y: number, lift: number): [number, number] } | null;
        };
        const hero = world?.sys.isActive() ? world.player?.sprite : undefined;
        let under = false;
        if (hero?.active) {
            const { worldView: v, zoom } = world.cameras.main;
            const at = (lift: number) => world.depth25d?.screenAt(hero.x, hero.y, lift) ?? [(hero.x - v.x) * zoom, (hero.y - lift - v.y) * zoom];
            const [x, feet] = at(0);
            const [, head] = at(46);
            under = Math.abs(x - b.x) < BTN_PAUSE.r + 40 && head < b.y + BTN_PAUSE.r && feet > b.y - BTN_PAUSE.r;
        }
        b.setAlpha(Phaser.Math.Linear(b.alpha, under ? 0.4 : 1, 0.15));
    }

    /** The snack button: a small fish. Only there while the player walks freely (update). */
    private addSnackButton(): void {
        const { x, y, r } = BTN_SNACK;
        const circle = this.add.circle(0, 0, r, 0x000000, PAD_ALPHA).setIterations(ROUND).setStrokeStyle(3, 0xffffff, 0.35);
        const fish = this.add.graphics().fillStyle(0xffffff, 0.8).fillEllipse(-5, 0, 42, 24).fillTriangle(12, 0, 27, -13, 27, 13).fillStyle(0x1c2030, 1).fillCircle(-16, -3, 3);
        fish.setScale(r / 52);
        this.snackButton = this.add.container(x, y, [circle, fish]).setVisible(false);
        circle.setInteractive(new Phaser.Geom.Circle(r, r, r * 1.15), Phaser.Geom.Circle.Contains);
        circle.on('pointerdown', () => {
            circle.setFillStyle(0xffffff, 0.3);
            pressAction('snack');
        });
        const up = () => circle.setFillStyle(0x000000, PAD_ALPHA);
        circle.on('pointerup', up).on('pointerout', up);
        this.events.on(Phaser.Scenes.Events.SLEEP, up);
    }

    private addButton(b: { x: number; y: number; r: number }, action: 'a' | 'b'): void {
        const circle = this.add.circle(b.x, b.y, b.r, 0x000000, PAD_ALPHA).setIterations(ROUND).setStrokeStyle(4, 0xffffff, 0.35);
        addLabel(this, b.x, b.y, t(`ui.button_${action}`), 'prompt').setOrigin(0.5).setAlpha(0.8);
        circle.setInteractive(new Phaser.Geom.Circle(b.r, b.r, b.r * 1.15), Phaser.Geom.Circle.Contains);
        circle.on('pointerdown', () => {
            circle.setFillStyle(0xffffff, 0.3);
            pressAction(action);
            setHeld(action, true, 'touch');
        });
        const up = () => {
            circle.setFillStyle(0x000000, PAD_ALPHA);
            setHeld(action, false, 'touch');
        };
        this.events.on(Phaser.Scenes.Events.SLEEP, up);
        circle.on('pointerup', up);
        circle.on('pointerout', up);
    }
}
