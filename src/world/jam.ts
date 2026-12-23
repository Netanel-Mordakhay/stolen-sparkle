import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { inputMode, onInputMode } from '../input/Controls';
import { addButtonGlyph } from '../input/glyphs';
import { isPhone } from '../mobile/device';
import { getSettings } from '../state/settings';
import { addLabel } from '../ui/Label';
import { drawPanel } from '../ui/panel';
import { reducedMotion } from './feel';

/**
 * The playable band jam in Be'er Sheva (docs/notes/plan-gameplay.md §1). Notes come along a lane; one press as each reaches
 * the line. The notes sit on real hits of Assets' three recordings (all 126 bpm, starting on the beat).
 * - It follows the audio clock: if the sound stops (another window, a locked phone), the notes stop with it.
 * - Nobody can lose: a missed note only turns the guitar down until the next hit, and the band has something kind to say.
 * Started by `jam: band` in a script (Dialogue.ts). Texts: locales/<lang>/jam.yaml (Story).
 */
export type JamResult = 'great' | 'ok' | 'rough' | 'skip';
/** The closing line by how it went (Story's keys), and who says it. */
export const JAM_ENDS: Record<JamResult, { who: string; line: string }> = {
    great: { who: 'eli', line: 'end_great' },
    ok: { who: 'yonatan', line: 'end_ok' },
    rough: { who: 'eli', line: 'end_rough' },
    skip: { who: 'eli', line: 'end_skip' }
};
export type JamBeat = 'hit' | 'miss' | 'song';

const BEAT = 60 / 126;
/** Seconds either side of a note that still count. Practice is even kinder. */
const WINDOW = 0.2;
const PRACTICE_WINDOW = 0.28;
/** Where the good notes are in each recording, in beats from its start: never closer than one beat. */
const CLIPS = {
    'riff-1': [0, 1, 3, 4],
    'riff-2': [0, 1.5, 3],
    'drum-fill': [0, 1.5, 2.5]
} as const;
type Clip = keyof typeof CLIPS;
/** [beat, recording, which of its notes (all if left out)]. Four beats to look first, then practice, a count of four, the song. */
const PRACTICE: [number, Clip, number[]?][] = [[6, 'riff-1', [0, 3]]];
const SONG_AT = 18;
const SONG: [number, Clip, number[]?][] = [
    [18, 'riff-1'],
    [26, 'riff-2'],
    [30, 'drum-fill'],
    [34, 'riff-1'],
    [40, 'drum-fill', [0, 1]],
    [42, 'riff-2'],
    [50, 'riff-1'],
    [56, 'drum-fill', [0, 1]],
    [58, 'riff-2']
];
const LAST_BEAT = 64;

const BOX = { x: 150, y: GAME_HEIGHT - 310, w: GAME_WIDTH - 300, h: 270 };
const LANE_Y = BOX.y + 178;
const TARGET_X = BOX.x + 250;
/** Pixels per beat: a note is on screen for about two and a half seconds. */
const SPEED = 250;
const GOLD = 0xf2b53c;
/** Assets' pieces (public/assets/ui/), drawn at this scale. */
export const JAM_ART = { pieces: 'jam-pieces', line: 'jam-line', lane: 'jam-lane' };
const SCALE = 4;

/** Who says which reaction (Story's draft); the others are the narrator's. */
const SAYS: Record<string, string> = { practice_end: 'eli', go: 'yonatan', miss_b: 'eli', miss_c: 'yonatan', streak_c: 'yonatan' };

interface Note {
    beat: number;
    practice: boolean;
    img: Phaser.GameObjects.Image;
    done: boolean;
}

/** Seconds since the start, from the sound itself; from the frames where there is no running sound. */
class Clock {
    private readonly ctx: AudioContext | null;
    private readonly from: number;
    private seen = 0;
    private stuck = 0;
    now = 0;
    /** The sound never came back: the notes go on alone. */
    alone = false;

    constructor(scene: Phaser.Scene) {
        const ctx = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
        this.ctx = ctx?.state === 'running' ? ctx : null;
        this.alone = !this.ctx;
        this.from = this.ctx?.currentTime ?? 0;
    }

    /** How long from now until `at` (for starting a recording exactly then). */
    until(at: number): number {
        return Math.max(0, this.from + at - (this.ctx?.currentTime ?? 0));
    }

    tick(ms: number): void {
        const dt = Math.min(ms, 100) / 1000;
        if (!this.ctx || this.alone) {
            this.now += dt;
            return;
        }
        const heard = this.ctx.currentTime - this.from - Phaser.Math.Clamp(this.ctx.outputLatency || 0, 0, 0.3);
        if (heard === this.seen) {
            // It moves in small steps, so one frame without news is normal. In another window it waits with the sound.
            this.stuck += dt;
            if (this.stuck < 0.06) this.now += dt;
            if (!document.hasFocus() || document.hidden) this.stuck = Math.min(this.stuck, 1);
            if (this.stuck > 1 && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
            if (this.stuck > 3) this.alone = true;
            return;
        }
        this.seen = heard;
        this.stuck = 0;
        // Frames give the smooth movement, the sound pulls it straight.
        this.now += dt;
        const off = heard - this.now;
        this.now = Math.abs(off) > 0.12 ? heard : this.now + off * 0.15;
    }
}

export class Jam {
    private readonly layer: Phaser.GameObjects.Container;
    private readonly lane: Phaser.GameObjects.Graphics;
    private readonly target: Phaser.GameObjects.Image;
    private readonly bars: Phaser.GameObjects.Rectangle[] = [];
    private readonly notes: Note[] = [];
    private readonly sounds: Phaser.Sound.BaseSound[] = [];
    private readonly caption: Phaser.GameObjects.Text;
    private readonly clock: Clock;
    private captionUntil = 0;
    private streak = 0;
    private hits = 0;
    private misses = 0;
    private loud = true;
    private flash = 0;
    private passed = { practiceEnd: false, song: false };
    private over = false;
    private finish!: (r: JamResult) => void;
    readonly result: Promise<JamResult>;

    /** `tell`: what just happened, for the people on the stage. */
    constructor(private readonly scene: Phaser.Scene, private readonly tell: (what: JamBeat, streak: number) => void) {
        this.result = new Promise((resolve) => (this.finish = resolve));
        this.clock = new Clock(scene);
        this.layer = scene.add.container(0, 0);
        this.layer.add(drawPanel(scene.add.graphics(), BOX.x, BOX.y, BOX.w, BOX.h));
        this.lane = scene.add.graphics();
        const lane = scene.add.nineslice(BOX.x + BOX.w / 2, LANE_Y, JAM_ART.lane, undefined, (BOX.w - 60) / SCALE, 32, 8, 8, 8, 8).setScale(SCALE);
        this.layer.add([lane, this.lane, scene.add.image(TARGET_X, LANE_Y, JAM_ART.line).setScale(SCALE)]);
        this.target = scene.add.image(TARGET_X, LANE_Y, JAM_ART.pieces, 'target').setScale(SCALE);
        for (let b = 0; b <= LAST_BEAT; b += 4) this.bars.push(scene.add.rectangle(0, LANE_Y, 4, 84, 0xf6f1e7, 0.22).setData('beat', b + 2));
        this.layer.add(this.bars);
        for (const [list, practice] of [[PRACTICE, true], [SONG, false]] as const)
            for (const [at, clip, only] of list) {
                this.record(clip, at * BEAT);
                CLIPS[clip].forEach((b, i) => {
                    if (!only || only.includes(i)) this.notes.push({ beat: at + b, practice, img: scene.add.image(-200, LANE_Y, JAM_ART.pieces, 'note').setScale(SCALE), done: false });
                });
            }
        this.notes.sort((a, b) => a.beat - b.beat);
        this.layer.add(this.target);
        this.layer.add(this.notes.map((n) => n.img));
        this.caption = addLabel(scene, BOX.x + 60, BOX.y + 64, '', 'body').setOrigin(0, 0.5).setFontSize(40).setAlign('left');
        this.layer.add(this.caption);
        this.skipButton();
        this.howTo();
        onInputMode(scene, this.howTo);
        if (!reducedMotion()) {
            this.layer.setY(BOX.h + 60);
            scene.tweens.add({ targets: this.layer, y: 0, duration: 260, ease: 'Cubic.easeOut' });
        }
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.end('skip'));
    }

    /** Every recording is put on the sound card's own clock at the start, so a slow frame can't make it late. */
    private record(clip: Clip, at: number): void {
        const key = `sfx-${clip}`;
        if (this.clock.alone || !this.scene.cache.audio.exists(key)) return;
        const s = this.scene.sound.add(key, { volume: this.level() });
        s.play({ delay: this.clock.until(at), volume: this.level() });
        this.sounds.push(s);
    }

    private level(): number {
        return (getSettings().sfx / 100) * 0.9 * (this.loud ? 1 : 0.45);
    }

    private setLoud(on: boolean): void {
        if (on === this.loud) return;
        this.loud = on;
        for (const s of this.sounds) (s as Phaser.Sound.WebAudioSound).volume = this.level();
    }

    /** One of Assets' little animations where a note was. */
    private burstAt(x: number, name: 'hit' | 'miss', count: number, fps: number): void {
        const img = this.scene.add.image(x, LANE_Y, JAM_ART.pieces, `${name}-0`).setScale(SCALE);
        this.layer.add(img);
        for (let i = 1; i <= count; i++) this.scene.time.delayedCall((i * 1000) / fps, () => img.active && (i < count ? img.setFrame(`${name}-${i}`) : img.destroy()));
    }

    private readonly howTo = (): void => {
        if (this.over || this.passed.practiceEnd || !this.caption?.active) return;
        const mode = inputMode();
        const how = t(`jam.howto_${mode}`);
        // The how-to on a line of its own, if it fits there.
        this.write(`${t('jam.practice')}\n${how}`);
        if (this.lines() > 2) this.write(`${t('jam.practice')}  ${how}`);
        this.captionUntil = Infinity;
    };

    private write(text: string): void {
        // Up to two lines, always at full size: it has to read on a phone.
        this.caption.setWordWrapWidth(BOX.w - 350).setText(text).setAlpha(1);
    }

    private lines(): number {
        return this.caption.getWrappedText(this.caption.text).length;
    }

    /** A short reaction over the lane; never in the middle of another one. */
    private say(key: string, seconds: number, force = false): void {
        if (!force && this.clock.now < this.captionUntil) return;
        const who = SAYS[key];
        this.write(`${who ? `${t(`names.${who}`)}: ` : ''}${t(`jam.${key}`)}`);
        this.captionUntil = this.clock.now + seconds;
    }

    private skipButton(): void {
        const s = this.scene;
        const label = addLabel(s, 0, 0, t('jam.skip_button'), 'small').setOrigin(1, 0.5);
        // On a phone the right thumb rests in the lower corner, so there it goes to the top.
        const x = isPhone ? GAME_WIDTH - 70 : BOX.x + BOX.w - 40;
        const y = isPhone ? 84 : BOX.y + 62;
        label.setPosition(x, y);
        const glyph = addButtonGlyph(s, x - label.width - 50, y, 'b', 40);
        const w = label.width + 150;
        // Big enough for a thumb.
        // 'exact': a near miss is a beat, not a press on this (src/mobile/touch.ts).
        const zone = s.add.zone(x + 40 - w / 2, y, w, 110).setInteractive({ useHandCursor: true }).setData('exact', true);
        zone.on(Phaser.Input.Events.POINTER_DOWN, (_p: unknown, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
            e.stopPropagation();
            this.skip();
        });
        this.layer.add([label, glyph, zone]);
    }

    /** Back: straight on to the story. Not in the first moment, where the press may still be meant for the talk before. */
    skip(): void {
        if (this.clock.now > 0.7) this.end('skip');
    }

    /** The one button. */
    press(): void {
        if (this.over) return;
        this.flash = 1;
        const now = this.clock.now;
        let best: Note | null = null;
        for (const n of this.notes) {
            if (n.done) continue;
            const off = Math.abs(n.beat * BEAT - now);
            if (off > (n.practice ? PRACTICE_WINDOW : WINDOW)) continue;
            if (!best || off < Math.abs(best.beat * BEAT - now)) best = n;
        }
        // A press with no note near costs nothing.
        if (!best) return;
        best.done = true;
        this.setLoud(true);
        best.img.setVisible(false);
        this.burstAt(TARGET_X, 'hit', 4, 14);
        if (best.practice) return this.tell('hit', 0);
        this.hits++;
        this.streak++;
        this.tell('hit', this.streak);
        const praise = ({ 4: 'streak_a', 9: 'streak_b', 15: 'streak_c' } as Record<number, string>)[this.streak];
        if (praise) this.say(praise, 3.2, true);
    }

    private miss(n: Note): void {
        n.done = true;
        n.img.setVisible(false);
        this.burstAt(n.img.x, 'miss', 3, 8);
        if (n.practice) return;
        this.misses++;
        this.streak = 0;
        this.setLoud(false);
        this.tell('miss', 0);
        const kind = ({ 1: 'miss_a', 5: 'miss_b', 10: 'miss_c' } as Record<number, string>)[this.misses];
        if (kind) this.say(kind, 3.2);
    }

    private update(_time: number, delta: number): void {
        if (this.over) return;
        this.clock.tick(delta);
        if (this.clock.alone && this.sounds.length) this.silence();
        const now = this.clock.now;
        const beat = now / BEAT;
        for (const n of this.notes) {
            if (n.done) continue;
            n.img.x = TARGET_X + (n.beat - beat) * SPEED;
            // They come out of the right edge of the panel and fade away just after the target.
            n.img.setVisible(n.img.x < BOX.x + BOX.w - 40).setAlpha(Phaser.Math.Clamp((BOX.x + BOX.w - 40 - n.img.x) / 120, 0, 1));
            if (now > n.beat * BEAT + (n.practice ? PRACTICE_WINDOW : WINDOW)) this.miss(n);
        }
        for (const b of this.bars) {
            b.x = TARGET_X + ((b.getData('beat') as number) - beat) * SPEED;
            b.setVisible(b.x > BOX.x + 30 && b.x < BOX.x + BOX.w - 40);
        }
        this.drawLane(beat, delta);
        if (!this.passed.practiceEnd && beat > 12) {
            this.passed.practiceEnd = true;
            this.say('practice_end', BEAT * 2, true);
        }
        if (!this.passed.song && beat > SONG_AT - 4) {
            this.passed.song = true;
            this.say('go', BEAT * 4, true);
            this.tell('song', 0);
        }
        if (now > this.captionUntil && this.caption.alpha > 0) this.caption.setAlpha(Math.max(0, this.caption.alpha - delta / 200));
        if (beat > LAST_BEAT) {
            const share = this.hits / Math.max(1, this.hits + this.misses);
            this.end(share >= 0.8 ? 'great' : share >= 0.4 ? 'ok' : 'rough');
        }
    }

    /** The target beats with the music, so it can be played without hearing it; the lane warms up with the streak. */
    private drawLane(beat: number, delta: number): void {
        this.flash = Math.max(0, this.flash - delta / 160);
        const warm = Math.min(1, this.streak / 12);
        this.lane.clear();
        if (warm) this.lane.fillStyle(GOLD, 0.22 * warm).fillRect(BOX.x + 50, LANE_Y - 48, BOX.w - 100, 96);
        const pulse = Math.exp(-(beat - Math.floor(beat)) * 5);
        this.target.setFrame(this.flash > 0.2 ? 'target-lit' : 'target').setScale(SCALE * (reducedMotion() ? 1 : 1 + pulse * 0.08));
    }

    private silence(): void {
        for (const s of this.sounds.splice(0)) s.destroy();
    }

    private end(result: JamResult): void {
        if (this.over) return;
        this.over = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.update, this);
        this.silence();
        this.finish(result);
        if (!this.layer.active) return;
        this.scene.tweens.add({ targets: this.layer, y: reducedMotion() ? 0 : BOX.h + 60, alpha: reducedMotion() ? 0 : 1, duration: 240, ease: 'Cubic.easeIn', onComplete: () => this.layer.destroy() });
    }
}
