import Phaser from 'phaser';
import { CINEMATICS, type CinematicDef } from '../assets/manifest';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { onInput } from '../input/Controls';
import { getSettings } from '../state/settings';
import { addLabel } from '../ui/Label';
import { FEEL } from '../world/feel';

/** One caption from the cue file: text from locales (cinematics.<key>), shown from start to end seconds. */
interface Cue {
    key: string;
    start: number;
    end: number;
    position?: 'top' | 'bottom';
}

export interface CinematicData {
    id: keyof typeof CINEMATICS;
    /** Scene to start afterwards, with its data. */
    next: { scene: string; data?: object };
}

const SKIP_AFTER_MS = 1000;

/**
 * Plays a cinematic full screen, then starts the next scene.
 * - Streams the video here (not in Preload); if it can't load or play, goes straight on.
 * - Any key or tap skips, once it has run for a second; a hint shows then.
 * - Its sound follows the Music volume.
 * - Captions come from an optional cue file (Cinematics) with text in locales (Story).
 */
export default class Cinematic extends Phaser.Scene {
    private next!: CinematicData['next'];
    private video?: Phaser.GameObjects.Video;
    private leaving = false;
    private canSkip = false;
    private cues: Cue[] = [];
    private caption?: Phaser.GameObjects.Text;
    private captionBox?: Phaser.GameObjects.Rectangle;
    private captionShade?: Phaser.GameObjects.Image;
    private captionShown = false;

    constructor() {
        super('Cinematic');
    }

    create(data: CinematicData): void {
        this.next = data.next;
        this.leaving = false;
        this.canSkip = false;
        this.cues = [];
        // The scene object is reused: last time's text and video are gone with it.
        this.video = undefined;
        this.caption = undefined;
        this.captionBox = undefined;
        this.captionShade = undefined;
        this.captionShown = false;
        const def: CinematicDef | undefined = CINEMATICS[data.id];
        if (!def) return this.finish(0);

        this.cameras.main.setBackgroundColor('#000000');
        const video = this.add.video(GAME_WIDTH / 2, GAME_HEIGHT / 2);
        this.video = video;
        video.once(Phaser.GameObjects.Events.VIDEO_CREATED, (_v: Phaser.GameObjects.Video, w: number, h: number) => {
            video.setScale(Math.min(GAME_WIDTH / w, GAME_HEIGHT / h)); // fit, letterboxed if needed
        });
        video.once(Phaser.GameObjects.Events.VIDEO_COMPLETE, () => this.finish(700));
        const giveUp = () => this.finish(0);
        video.once(Phaser.GameObjects.Events.VIDEO_ERROR, giveUp);
        video.once(Phaser.GameObjects.Events.VIDEO_UNSUPPORTED, giveUp);
        video.once(Phaser.GameObjects.Events.VIDEO_LOCKED, giveUp); // the browser refused to play it
        video.loadURL(def.url, false);
        video.setVolume(getSettings().music / 100);
        video.play(false);

        this.loadCues(def.cues);
        this.cameras.main.fadeIn(500, 0, 0, 0);

        const hint = addLabel(this, GAME_WIDTH - 48, GAME_HEIGHT - 40, t('ui.skip'), 'small').setOrigin(1, 1).setAlpha(0);
        this.time.delayedCall(SKIP_AFTER_MS, () => {
            this.canSkip = true;
            this.tweens.add({ targets: hint, alpha: 0.6, duration: 400 });
        });
        onInput(this, () => this.skip());
        this.input.on(Phaser.Input.Events.POINTER_UP, () => this.skip());
    }

    update(): void {
        if (!this.video || this.cues.length === 0) return;
        const now = this.video.getCurrentTime();
        const cue = this.cues.find((c) => now >= c.start && now < c.end);
        const text = cue && has(`cinematics.${cue.key}`) ? t(`cinematics.${cue.key}`) : '';
        if (FEEL.enabled && FEEL.captions === 'clean') return this.cleanCaption(text, cue);
        if (!this.caption) {
            this.captionBox = this.add.rectangle(GAME_WIDTH / 2, 0, 10, 10, 0xfff4d6, 0.94).setStrokeStyle(4, 0x1a1020);
            this.caption = addLabel(this, GAME_WIDTH / 2, 0, '', 'body').setOrigin(0.5).setColor('#1a1020').setWordWrapWidth(GAME_WIDTH * 0.6);
        }
        this.caption.setText(text);
        const visible = text !== '';
        this.caption.setVisible(visible);
        this.captionBox!.setVisible(visible);
        if (visible) {
            const y = cue!.position === 'top' ? 110 : GAME_HEIGHT - 120;
            this.caption.setY(y);
            this.captionBox!.setPosition(GAME_WIDTH / 2, y).setSize(this.caption.width + 64, this.caption.height + 36);
            this.captionBox!.setOrigin(0.5);
        }
    }

    /**
     * Round 2 captions: no box. Cream pixel-font text, larger, centred at the bottom, with a 2 px dark outline and a
     * soft shadow; a very faint dark gradient rises from the bottom edge only while a caption shows.
     */
    private cleanCaption(text: string, cue: Cue | undefined): void {
        if (!this.caption) {
            if (!this.textures.exists('caption-shade')) {
                const tex = this.textures.createCanvas('caption-shade', 4, 256)!;
                const ctx = tex.getContext();
                const g = ctx.createLinearGradient(0, 0, 0, 256);
                g.addColorStop(0, 'rgba(8,4,12,0)');
                g.addColorStop(1, 'rgba(8,4,12,0.55)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, 4, 256);
                tex.refresh();
            }
            this.captionShade = this.add.image(0, GAME_HEIGHT, 'caption-shade').setOrigin(0, 1).setDisplaySize(GAME_WIDTH, 300).setAlpha(0);
            this.caption = addLabel(this, GAME_WIDTH / 2, 0, '', 'body')
                .setOrigin(0.5, 1)
                .setFontSize(48)
                .setColor('#fff1d0')
                .setStroke('#1a1020', 4) // 2 px each side of the glyph edge
                .setShadow(0, 4, 'rgba(0,0,0,0.6)', 10, true, true)
                .setAlign('center')
                .setWordWrapWidth(GAME_WIDTH * 0.7);
        }
        const visible = text !== '';
        if (visible) {
            this.caption.setText(text);
            this.caption.setPosition(GAME_WIDTH / 2, cue!.position === 'top' ? 80 + this.caption.height : GAME_HEIGHT - 70);
        }
        if (visible !== this.captionShown) {
            this.captionShown = visible;
            this.tweens.killTweensOf([this.caption, this.captionShade!]);
            this.tweens.add({ targets: [this.caption, this.captionShade!], alpha: visible ? 1 : 0, duration: visible ? 260 : 360 });
        }
    }

    /** The cue file is optional: a missing or broken one just means no captions. */
    private async loadCues(url?: string): Promise<void> {
        if (!url) return;
        try {
            const res = await fetch(url);
            if (!res.ok) return;
            const cues = (await res.json()) as Cue[];
            if (Array.isArray(cues)) this.cues = cues.filter((c) => c && typeof c.key === 'string');
        } catch {
            /* no captions */
        }
    }

    private skip(): void {
        if (this.canSkip) this.finish(500);
    }

    private finish(fadeMs: number): void {
        if (this.leaving) return;
        this.leaving = true;
        const go = () => {
            this.video?.stop();
            this.scene.start(this.next.scene, this.next.data);
        };
        if (fadeMs <= 0) return go();
        this.cameras.main.fadeOut(fadeMs, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, go);
    }
}
