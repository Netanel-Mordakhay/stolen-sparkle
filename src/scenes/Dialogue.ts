import Phaser from 'phaser';
import { pagesOf } from '../ui/pages';
import { playBark, playBlip, playSfx } from '../audio/sfx';
import { playMusic, stopMusic } from '../audio/music';
import { MUSIC, type MusicName } from '../assets/manifest';
import { PORTRAIT_SCALE, PORTRAIT_SOURCE, portraitKey } from '../assets/manifest';
import { SCRIPTS, type Script, type Step } from '../content/content';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, isRtl, t } from '../i18n/i18n';
import { sideDef, sideKey } from '../battle/sideArt';
import { Still } from '../world/stills';
import { Jam, JAM_ENDS } from '../world/jam';
import { isHeld, onInput, type Action } from '../input/Controls';
import { isFxEffect, screenFx } from '../world/fxKit';
import { reducedMotion } from '../world/feel';
import { hasFlag, setFlag } from '../state/gameState';
import { getSettings } from '../state/settings';
import { noteFontFamily } from '../ui/fonts';
import { addLabel, linesThatFit } from '../ui/Label';
import { popUp } from '../ui/gotIt';
import { showMemory } from '../ui/memoryView';
import { CUTIN_REACH, isCutin, playCutin, stopCutin } from '../ui/cutin';
import { drawPanel } from '../ui/panel';
import { TextMenu } from '../ui/TextMenu';

/** Step keys that are commands; any other single key is a speaker id. */
const COMMANDS = ['choice', 'if', 'then', 'else', 'set', 'unset', 'goto', 'battle', 'photo', 'item', 'move', 'face', 'wait', 'shake', 'fade', 'sfx', 'music', 'warp', 'heal', 'card', 'fx', 'cutin', 'jam', 'title'];
const CHARS_PER_SECOND = { slow: 28, normal: 55, fast: 110 };

const BOX = { x: 150, y: GAME_HEIGHT - 300, w: GAME_WIDTH - 300, h: 250 };
/** The box goes up here when Sir Nati stands so low on the screen (the south edge of a map) that it would cover him. */
const TOP_Y = 80;
/** Portrait slot inside the box, on the reading-start side (left, or right in RTL). */
const PORTRAIT = { size: PORTRAIT_SOURCE * PORTRAIT_SCALE, inset: 29 };
const TEXT_PAD = 60;
/** Round 3: letters on a paper card and signs on a wooden board (Assets' 9-slices). false = plain text boxes as before. */
export const CARDS = { paper: true, signs: true };
/** 9-slice frames: the fixed border in source pixels, the drawing scale, the text colour, the room round the text. */
const PAPER = { key: 'ui-paper-card', slice: 14, scale: 3, color: '#4a3428', pad: 64 };
const BOARD = { key: 'ui-signboard', slice: 12, scale: 4, color: '#fff0d2', pad: 78 };
/** Holding B this long (ms) starts the fast-forward; then one press every so often. */
const FAST_AFTER = 350;
const FAST_EVERY = 70;
/** Her portrait in a letter's corner. */
const LETTER_FACE = 'anastasia-worried';
/** A letter signed N is hers: in her own handwriting, with a little heart after the name. */
const SIGNED = /N\W*$/;
/** Hers: signed, or a P.S. that follows a signed one. */
const HER_NOTE = /N\W*$|^P\.\s?S\./;
const NOTE_SIZE = 72;
/** A short note is written larger. */
const SHORT_NOTE = { chars: 44, size: 96 };
const noteSize = (text: string) => (text.length <= SHORT_NOTE.chars ? SHORT_NOTE.size : NOTE_SIZE);
const inHerHand = (label: Phaser.GameObjects.Text) => label.setFontFamily(noteFontFamily()).setFontStyle('600').setFontSize(NOTE_SIZE).setLineSpacing(0).setPadding(0, 0, 14, 0); // its last letter leans out

export interface DialogueData {
    script: string;
    /** Instead of a script: show these already-translated lines (e.g. a prop's look line), spoken by `speaker` (default narrator). */
    lines?: string[];
    /** Start the script at this line (what came before was already read). */
    from?: string;
    speaker?: string;
    /** The scene that started the script; it receives 'script-done' and 'script-battle' events. */
    caller: string;
}

/**
 * Overlay that runs a dialogue script (tech-plan §3): text box with typewriter text, speaker name,
 * choices, flags, and story commands. Text comes from locales: dialogue.<file>.<script>.<line>.
 */
export default class Dialogue extends Phaser.Scene {
    private caller: string;
    /** Who spoke last in this box (a bark plays only when the speaker changes). */
    private lastSpeaker = '';
    private box: Phaser.GameObjects.Container;
    private nameplate: Phaser.GameObjects.Container;
    private nameText: Phaser.GameObjects.Text;
    private plate: Phaser.GameObjects.Graphics;
    private body: Phaser.GameObjects.Text;
    private nextMarker: Phaser.GameObjects.Triangle;
    private portrait: Phaser.GameObjects.Image;
    private portraitFrame: Phaser.GameObjects.Graphics;
    private typing: Phaser.Time.TimerEvent | null = null;
    private fullText = '';
    /** The `[mood]` of the line being said ('' = the everyday face). */
    private mood = '';
    /** A spoken line is up (what holding B may run through). */
    private speaking = false;
    private heldB = 0;
    private fastIn = 0;
    private portraitY = 0;
    /** Resolves when the player advances (A or tap). */
    private advance: (() => void) | null = null;
    private choice: TextMenu | null = null;
    private choicePanel: Phaser.GameObjects.Graphics | null = null;
    /** The open paper card (`card: <line>`), under the lines that follow until `card: close`. */
    private card: Phaser.GameObjects.Container | null = null;
    /** `warp:` ran: the map is about to change, so the script ends without handing the map back. */
    private leaving: { map: string; spawn: string } | null = null;
    /** A painted still under the text (src/world/stills.ts). */
    private still: Still;

    /** Resolves when the last cut-in (`cutin: <id>`) is off the screen. */
    private cutinGone: Promise<void> = Promise.resolve();

    constructor() {
        super('Dialogue');
    }

    create(data: DialogueData): void {
        this.caller = data.caller;
        this.lastSpeaker = '';
        this.card = null;
        this.leaving = null;
        this.still = new Still(this);
        this.advance = null;
        this.choice = null;
        this.typing = null;
        this.speaking = false;
        this.heldB = 0;
        this.covered = null;
        this.cutinGone = Promise.resolve();
        this.jam = null;
        this.buildBox();
        this.portraitY = this.portrait.y;
        this.box.setVisible(false);
        // The text box covers the touch buttons; a tap anywhere advances instead.
        if (this.scene.isActive('Hud')) {
            // An area card still on screen is put away for good: asleep with the Hud, it would come back after the talk.
            const hud = this.scene.get('Hud') as Phaser.Scene & { card?: Phaser.GameObjects.Container };
            if (hud.card) {
                hud.tweens.killTweensOf(hud.card);
                hud.card.setAlpha(0);
            }
            this.scene.sleep('Hud');
        }
        onInput(this, (action) => this.handle(action));
        this.input.on(Phaser.Input.Events.POINTER_UP, () => !this.choice && !this.jam && this.handle('a'));
        // In the jam a finger counts the moment it lands.
        this.input.on(Phaser.Input.Events.POINTER_DOWN, () => this.jam?.press());
        const done = data.lines ? this.sayLines(data.speaker ?? 'narrator', data.lines) : this.run(data.script, data.from);
        done.then(() => (stopCutin(this), Promise.all([this.closeCard(), this.still.close(), this.cutinGone]))).then(() => this.finish());
    }

    // ---------------------------------------------------------------- script runner

    private async sayLines(speaker: string, lines: string[]): Promise<void> {
        for (const line of lines) await this.say(speaker, line);
    }

    private async run(id: string, from?: string): Promise<void> {
        let script: Script | undefined = SCRIPTS[id];
        if (!script) {
            if (import.meta.env.DEV) console.warn(`[dialogue] unknown script: ${id}`);
            return;
        }
        this.game.scene.getScene(this.caller ?? '')?.events.emit('script-enter', id);
        let i = from ? Math.max(0, script.steps.findIndex((s) => Object.values(s).includes(from))) : 0;
        while (script && i < script.steps.length) {
            const step = script.steps[i++];
            const jump = await this.runStep(script, step);
            if (jump === null) return; // script ended
            if (jump) {
                script = SCRIPTS[jump];
                i = 0;
                // The map may change its look for a scene (the Night Siren memory plays at night).
                this.game.scene.getScene(this.caller ?? '')?.events.emit('script-enter', jump);
                if (!script && import.meta.env.DEV) console.warn(`[dialogue] unknown script: ${jump}`);
            }
        }
    }

    /** Runs one step. Returns a script id to jump to, null to end, or undefined to continue. */
    private async runStep(script: Script, step: Step): Promise<string | null | undefined> {
        if ('if' in step) {
            const pass = hasFlag(String(step.if));
            const target = pass ? step.then : step.else;
            return target ? String(target) : undefined;
        }
        if ('set' in step) return void setFlag(String(step.set), true);
        if ('unset' in step) return void setFlag(String(step.unset), false);
        if ('goto' in step) return String(step.goto);
        if ('wait' in step) return void (await this.wait(Number(step.wait) || 500));
        if ('choice' in step) return this.ask(script, step.choice as { say: string; then?: string; if?: string }[]);
        if ('battle' in step) return void (await this.battle(String(step.battle)));
        if ('shake' in step) return void (await this.shake(String(step.shake)));
        if ('sfx' in step) return void this.playSfx(String(step.sfx));
        if ('music' in step) {
            const name = String(step.music);
            if (name === 'stop') stopMusic(1200);
            else if (name in MUSIC) playMusic(this, MUSIC[name as MusicName], 1200);
            return;
        }
        if ('photo' in step) return void (await this.showPhoto(String(step.photo)));
        if ('heal' in step) return void (await this.heal());
        if ('card' in step) return void (await (step.card === 'close' ? this.closeCard() : this.openCard(t(`dialogue.${script.file}.${script.id}.${String(step.card)}`))));
        if ('fx' in step) return this.fx(String(step.fx));
        if ('jam' in step) return void (await this.playJam());
        if ('title' in step) return void (await this.showTitle(script, String(step.title)));
        if ('cutin' in step) return this.cutin(String(step.cutin));
        if ('fade' in step) return void (await this.fade(String(step.fade)));
        if ('item' in step) return void (await this.gotItem(String(step.item)));
        if ('move' in step || 'face' in step) return void (await this.stage(step));
        if ('warp' in step) {
            const to = step.warp as { map: string; spawn: string };
            this.leaving = { map: String(to.map), spawn: String(to.spawn) };
            return null;
        }

        const speaker = Object.keys(step).find((k) => !COMMANDS.includes(k));
        if (speaker) {
            const raw = String(step[speaker] ?? '');
            const line = raw.replace(/^\[[^\]]*\]\s*/, '');
            this.mood = /^\[([^\]]*)\]/.exec(raw)?.[1] ?? '';
            // The map can stage something on a line (the messenger pigeon lands on `pigeon`).
            // `ask.wait`: the party walks somewhere first, box away. Never longer than 8 s, so nothing can stop the story.
            const ask: { wait?: Promise<void> } = {};
            this.game.scene.getScene(this.caller ?? '')?.events.emit('script-line', script.id, line, ask);
            if (ask.wait) {
                this.hideBox();
                await Promise.race([ask.wait, this.wait(8000)]);
            }
            if (await this.picture(script.id, line)) return undefined;
            const text = t(`dialogue.${script.file}.${script.id}.${line}`);
            // Every sign is `- narrator: sign`: a wooden board instead of the text box.
            if (CARDS.signs && speaker === 'narrator' && line === 'sign' && this.textures.exists(BOARD.key)) await this.showSign(text);
            else await this.say(speaker, text);
            return undefined;
        }
        if (import.meta.env.DEV) console.warn('[dialogue] step not supported yet:', step);
        return undefined;
    }

    /**
     * The painting or clip that belongs to this line, if there is one: a clip plays first (A goes on at once), and the words
     * come over its last picture. True: the picture says what the line says, so the line is skipped.
     */
    private async picture(script: string, line: string): Promise<boolean> {
        const playing = this.still.onLine(script, line);
        if (playing) {
            this.hideBox();
            await Promise.race([playing, this.pressed()]);
            this.advance = null;
            this.still.stopClip();
        }
        return this.still.says(script, line);
    }

    /** `title: <line>`: big words over a dark screen (or over the painting that starts here). It goes on by itself. */
    private async showTitle(script: Script, line: string): Promise<void> {
        this.hideBox();
        const playing = this.still.onLine(script.id, line);
        const dark = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x07060d, this.still.showing ? 0.35 : 1).setOrigin(0).setDepth(-4);
        const words = addLabel(this, GAME_WIDTH / 2, this.still.showing ? GAME_HEIGHT - 150 : GAME_HEIGHT / 2, t(`dialogue.${script.file}.${script.id}.${line}`), 'logo').setOrigin(0.5).setAlign('center').setFontSize(80).setAlpha(0);
        this.tweens.add({ targets: words, alpha: 1, duration: reducedMotion() ? 1 : 450 });
        const on = this.pressed();
        await Promise.race([on, this.wait(2300)]);
        this.tweens.add({ targets: [words, dark], alpha: 0, duration: 400, onComplete: () => (words.destroy(), dark.destroy()) });
        if (playing) await Promise.race([playing, this.pressed()]);
        else await this.wait(300);
        this.advance = null;
        this.still.stopClip();
    }

    // ---------------------------------------------------------------- speech

    /**
     * A line too long for the box is split into pages (src/ui/pages.ts: at sentence ends, no scraps), each waiting for A,
     * so text never draws outside the box (Netanel's bug B1).
     */
    private async say(speaker: string, text: string): Promise<void> {
        this.layoutText(speaker !== 'narrator');
        for (const page of pagesOf(this.body, text, this.maxLines())) await this.sayPage(speaker, page);
        // The line it belongs to is read: its cut-in goes with it (until then it stays, moving gently).
        stopCutin(this);
    }

    /** How many wrapped lines fit between the text's top and the box's bottom padding. */
    private maxLines(): number {
        return linesThatFit(this.body, BOX.h - 30 - this.body.y);
    }

    private hideBox(): void {
        this.box.setVisible(false);
    }

    /** The box slides up when it appears; a new speaker's portrait gives a small bounce. */
    private showBox(newSpeaker: boolean): void {
        const was = this.box.visible;
        const at = this.boxY();
        if (was && !this.tweens.isTweening(this.box)) this.box.setY(at);
        this.box.setVisible(true);
        if (reducedMotion()) return;
        if (!was) {
            this.tweens.killTweensOf(this.box);
            this.box.setY(at + (at === TOP_Y ? -60 : 60)).setAlpha(0);
            this.tweens.add({ targets: this.box, y: at, alpha: 1, duration: 170, ease: 'Cubic.easeOut' });
        } else if (newSpeaker && this.portrait.visible) {
            const y = this.portraitY;
            this.tweens.killTweensOf(this.portrait);
            this.portrait.setY(y);
            this.tweens.add({ targets: this.portrait, y: y - 8, duration: 80, yoyo: true, ease: 'Quad.easeOut' });
        }
    }

    /** Decided once per talk; a letter or a painted still always has the text under it. */
    private boxY(): number {
        if (this.covered === null) {
            const ask = { covered: false };
            this.game.scene.getScene(this.caller ?? '')?.events.emit('script-place', BOX.y, ask);
            this.covered = ask.covered;
        }
        return this.covered && !this.card && !this.still.showing ? TOP_Y : BOX.y;
    }
    private covered: boolean | null = null;

    /** Hold B: text runs through until B is let go. Cards, signs, photos and choices still wait for a press. */
    update(_time: number, delta: number): void {
        this.heldB = isHeld('b') ? this.heldB + delta : 0;
        if (this.heldB < FAST_AFTER || !this.speaking || this.choice) return;
        this.fastIn -= delta;
        if (this.fastIn > 0) return;
        this.fastIn = FAST_EVERY;
        this.handle('b');
    }

    private sayPage(speaker: string, text: string): Promise<void> {
        // Family and friends: who they are, too ("Dad, Albert").
        const plate = `names.plate.${speaker}`;
        const name = speaker === 'narrator' ? '' : t(has(plate) ? plate : `names.${speaker}`);
        this.nameText.setText(name);
        this.nameplate.setVisible(name !== '');
        // The plate grows with a long name ("Gastro's Clothing Manager").
        const plateW = Math.max(380, this.nameText.width + 60);
        drawPanel(this.plate.clear(), isRtl() ? BOX.w - plateW : 0, 0, plateW, 70, 0.95);
        this.showPortrait(speaker);
        this.showBox(speaker !== this.lastSpeaker);
        this.nextMarker.setVisible(false);
        this.fullText = text;
        this.body.setText('');
        // A bark when a new speaker's box opens.
        const barked = speaker !== 'narrator' && speaker !== this.lastSpeaker;
        if (barked) playBark(this, speaker);
        this.lastSpeaker = speaker;

        let shown = 0;
        const rate = CHARS_PER_SECOND[getSettings().textSpeed];
        // The identity check drops a late tick that Phaser's clock can fire after remove() on a slow frame.
        const timer: Phaser.Time.TimerEvent = this.time.addEvent({
            delay: 1000 / rate,
            loop: true,
            callback: () => {
                if (this.typing !== timer || !this.body.active) return;
                shown++;
                this.body.setText(text.slice(0, shown));
                // Quieter blips under a bark, so the voice reads.
                if (shown % 3 === 1 && text[shown - 1] !== ' ') playBlip(this, barked && shown < 24 ? 0.25 : 0.6);
                if (shown >= text.length) this.stopTyping();
            }
        });
        this.typing = timer;
        this.speaking = true;
        return new Promise((resolve) => {
            this.advance = () => {
                this.speaking = false;
                resolve();
            };
        });
    }

    private stopTyping(): void {
        this.typing?.remove();
        this.typing = null;
        this.body.setText(this.fullText);
        this.nextMarker.setVisible(true);
    }

    // ---------------------------------------------------------------- choices

    private ask(script: Script, options: { say: string; then?: string; if?: string }[]): Promise<string | undefined> {
        const visible = (options ?? []).filter((o) => !o.if || hasFlag(o.if));
        const items = visible.map((o, i) => ({ id: String(i), label: () => t(`dialogue.${script.file}.${script.id}.${o.say}`) }));
        const spacing = 70;
        const height = items.length * spacing + 50;
        // As wide as its longest answer needs.
        const widest = items.reduce((most, item) => {
            const probe = addLabel(this, 0, 0, item.label(), 'option');
            const w = probe.width;
            probe.destroy();
            return Math.max(most, w);
        }, 0);
        const width = Phaser.Math.Clamp(widest + 150, 640, BOX.w);
        const x = BOX.x + BOX.w - width;
        const y = this.boxY() === TOP_Y ? TOP_Y + BOX.h + 20 : BOX.y - height - 20;
        this.nextMarker.setVisible(false);
        this.choicePanel = drawPanel(this.add.graphics(), x, y, width, height);
        this.choice = new TextMenu(this, x + 80, y + 25 + spacing / 2, items, { spacing, style: 'option', markerSize: 20, align: 'left' });
        return new Promise((resolve) => {
            this.choice!.on('confirm', (id: string) => {
                this.choice!.container.destroy();
                this.choice!.removeAllListeners();
                this.choicePanel!.destroy();
                this.choice = null;
                this.choicePanel = null;
                resolve(visible[Number(id)].then);
            });
        });
    }

    // ---------------------------------------------------------------- cards (round 3)

    /** A 9-slice sheet sized to its text, centred on (0, 0). Returns it with the text's own box. */
    private sheet(look: typeof PAPER, text: string, wrap: number, lead = 0): { box: Phaser.GameObjects.Container; label: Phaser.GameObjects.Text; w: number; h: number } {
        const label = addLabel(this, 0, 0, text, 'dialogue').setOrigin(0.5).setColor(look.color).setAlign(lead ? 'left' : 'center').setWordWrapWidth(wrap);
        const hers = look === PAPER && HER_NOTE.test(text);
        if (hers) {
            inHerHand(label).setFontSize(noteSize(text));
            const rows = () => label.getWrappedText(text).length;
            // A little smaller if that puts a short note on one line.
            const big = noteSize(text);
            if (big > NOTE_SIZE && rows() === 2) {
                for (let size = big - 4; size >= 80 && rows() > 1; size -= 4) label.setFontSize(size);
                if (rows() > 1) label.setFontSize(big);
            }
        }
        // Never taller than the screen above the text box: shrink the words rather than lose some.
        for (let size = hers ? noteSize(text) : 40; label.height > BOX.y - 260 && size > 24; ) label.setFontSize((size -= 8));
        // Even lines: as narrow as it goes without another one, so no word is left alone.
        if (hers && label.getWrappedText(text).length > 1) {
            const lines = label.getWrappedText(text).length;
            for (let width = wrap - 20; width > 300; width -= 20) {
                if (label.setWordWrapWidth(width).getWrappedText(text).length <= lines) continue;
                label.setWordWrapWidth(width + 20);
                break;
            }
        }
        const heart = hers && SIGNED.test(text) ? 44 : 0;
        const w = Math.max(340, label.width + look.pad * 2 + lead + heart);
        const h = Math.max(150, label.height + look.pad * 2, lead ? lead + 90 : 0);
        label.setX((lead - heart) / 2);
        const shadow = this.add.rectangle(10, 14, w - 16, h - 12, 0x000000, 0.3);
        const s = look.slice;
        const paper = this.add.nineslice(0, 0, look.key, undefined, w / look.scale, h / look.scale, s, s, s, s).setScale(look.scale);
        return { box: this.add.container(GAME_WIDTH / 2, 0, [shadow, paper, label]), label, w, h };
    }

    /**
     * `card: <line>`: a letter unfolds in the middle of the screen and waits for A to be read. It then stays open under
     * the next lines until `card: close` (or the end of the script).
     */
    private async openCard(text: string): Promise<void> {
        await this.closeCard();
        if (!CARDS.paper || !this.textures.exists(PAPER.key)) return this.say('narrator', text);
        this.hideBox();
        const face = portraitKey(LETTER_FACE);
        const withFace = text.length > 24 && this.textures.exists(face);
        const lead = withFace ? 200 : 0;
        let made = this.sheet(PAPER, text, HER_NOTE.test(text) ? 1060 : withFace ? 760 : 860, lead);
        const at = this.clearOfParty(made.w, made.h);
        if (at.narrow) {
            made.box.destroy();
            made = this.sheet(PAPER, text, at.narrow - PAPER.pad * 2 - lead, lead);
            at.y = Math.max(made.h / 2 + 40, (BOX.y - 70) / 2);
        }
        const { box, label, w } = made;
        box.setX(at.x);
        this.card = box;
        if (withFace) {
            const x = -w / 2 + PAPER.pad + 78;
            box.add(this.add.rectangle(x, 0, 168, 168, 0xfffaf0).setStrokeStyle(3, 0xc9b08a).setAngle(-3));
            box.add(this.add.image(x, 0, face).setDisplaySize(152, 152).setAngle(-3));
        }
        // A little heart after her name.
        if (SIGNED.test(text) && this.textures.exists('ui-note-heart')) {
            const lines = label.getWrappedText(text);
            const probe = inHerHand(addLabel(this, 0, 0, lines[lines.length - 1].trim(), 'dialogue')).setFontSize(parseInt(String(label.style.fontSize), 10));
            const start = withFace ? label.x - label.width / 2 : label.x - probe.width / 2;
            box.add(this.add.image(start + probe.width + 30, label.y + label.height / 2 - probe.height / 2, 'ui-note-heart').setScale(3));
            probe.destroy();
        }
        box.setY(at.y).setDepth(-1);
        playSfx(this, 'paper-open');
        if (reducedMotion()) box.setAlpha(0);
        else box.setScale(0.9, 0.06);
        this.tweens.add({ targets: box, scaleX: 1, scaleY: 1, alpha: 1, duration: 320, ease: 'Back.easeOut' });
        await this.pressed();
    }

    /** The middle of the screen, above or below the party, or (narrower) beside them: the first place where it covers none of them. */
    private clearOfParty(w: number, h: number): { x: number; y: number; narrow?: number } {
        const [x, y] = [GAME_WIDTH / 2, Math.max(h / 2 + 40, (BOX.y - 70) / 2)];
        const ask: { box?: [number, number, number, number] } = {};
        this.game.scene.getScene(this.caller ?? '')?.events.emit('script-party', ask);
        if (!ask.box || this.still.showing) return { x, y };
        const [l, t, r, b] = ask.box;
        const meets = (cy: number) => x + w / 2 > l && x - w / 2 < r && cy + h / 2 > t && cy - h / 2 < b;
        const tries = [y, t - h / 2 - 24, b + h / 2 + 24].filter((cy) => cy - h / 2 >= 24 && cy + h / 2 <= BOX.y - 76);
        const clear = tries.find((cy) => !meets(cy));
        if (clear !== undefined) return { x, y: clear };
        const right = GAME_WIDTH - r > l;
        const room = Phaser.Math.Clamp((right ? GAME_WIDTH - r : l) - 80, 560, 900);
        return { x: right ? GAME_WIDTH - 40 - room / 2 : 40 + room / 2, y, narrow: room };
    }

    private async closeCard(): Promise<void> {
        const card = this.card;
        this.card = null;
        if (!card) return;
        playSfx(this, 'paper-close');
        this.tweens.add({ targets: card, scaleY: reducedMotion() ? 1 : 0.06, alpha: 0, duration: 180, ease: 'Quad.easeIn', onComplete: () => card.destroy() });
        await this.wait(190);
    }

    /** A sign: a wooden board drops in, reads, and goes on A. */
    private async showSign(text: string): Promise<void> {
        this.hideBox();
        stopCutin(this);
        const { box } = this.sheet(BOARD, text, 900);
        const y = GAME_HEIGHT / 2 - 60;
        box.setY(reducedMotion() ? y : y - 60).setAlpha(0);
        playSfx(this, 'bump', 0.5);
        this.tweens.add({ targets: box, y, alpha: 1, duration: 260, ease: 'Back.easeOut' });
        await this.pressed();
        this.tweens.add({ targets: box, alpha: 0, duration: 140, onComplete: () => box.destroy() });
    }

    /** `item: <id>`: what you got, with its name and description, until A. Sets the flag has_<id>. */
    private async gotItem(id: string): Promise<void> {
        setFlag(`has_${id}`);
        const name = `items.${id}.name`;
        if (!has(name)) return;
        this.hideBox();
        const desc = `items.${id}.desc`;
        const title = addLabel(this, 0, 0, t(name), 'prompt').setOrigin(0.5).setColor('#ffe9b0');
        const body = addLabel(this, 0, 0, has(desc) ? t(desc) : '', 'body').setOrigin(0.5).setWordWrapWidth(860);
        const w = Math.max(title.width, body.width) + 140;
        const h = title.height + body.height + 130;
        title.setY(-h / 2 + 50 + title.height / 2);
        body.setY(h / 2 - 50 - body.height / 2);
        const box = this.add.container(GAME_WIDTH / 2, this.still.showing ? GAME_HEIGHT - h / 2 - 40 : GAME_HEIGHT / 2 - 60, [drawPanel(this.add.graphics(), -w / 2, -h / 2, w, h, 0.92), title, body]);
        popUp(this, box, { w, h });
        void screenFx(this, 'glow');
        await this.pressed();
        this.tweens.add({ targets: box, alpha: 0, duration: 160, onComplete: () => box.destroy() });
    }

    /** Resolves on the next A. */
    private pressed(): Promise<void> {
        return new Promise((resolve) => (this.advance = resolve));
    }

    // ---------------------------------------------------------------- staging on the map (round 3)

    /** `fx: <who> <effect>`: starts a reaction and goes straight on, so it plays under the next line. */
    private fx(value: string): undefined {
        const [who, effect] = value.trim().split(/\s+/);
        if (!isFxEffect(effect)) {
            if (import.meta.env.DEV) console.warn(`[dialogue] unknown effect: ${value}`);
        } else if (who === 'screen') {
            // Music comes from whoever plays it, if the map knows who that is.
            const music = { played: false };
            if (effect === 'notes') this.scene.get(this.caller)?.events.emit('script-music', music);
            if (!music.played) void screenFx(this, effect);
        }
        else this.scene.get(this.caller)?.events.emit('script-fx', who, effect);
        return undefined;
    }

    /** `cutin: <id>`: a comic panel acts out the next line, over the map and clear of the text box. Nobody waits for it. */
    private cutin(id: string): undefined {
        if (!isCutin(id)) {
            if (import.meta.env.DEV) console.warn(`[dialogue] unknown cut-in: ${id}`);
            return undefined;
        }
        // The name plate stands 50 px over the box. Under a box at the top: room for what jumps out of the strip.
        const y = this.boxY() === TOP_Y ? TOP_Y + BOX.h + CUTIN_REACH + 175 : BOX.y - 50 - CUTIN_REACH - 60;
        this.cutinGone = playCutin(this, id, { y, depth: -4, hold: true });
        return undefined;
    }

    private jam: Jam | null = null;

    /**
     * `jam: band`: the playable band jam (src/world/jam.ts). Afterwards one of the flags jam_great, jam_ok, jam_rough, jam_skip
     * is set, so the script can pick its closing line.
     */
    private async playJam(): Promise<void> {
        await this.say('eli', t('jam.eli_before'));
        this.hideBox();
        const stage = this.scene.get(this.caller)?.events;
        const ask: { wait?: Promise<void> } = {};
        stage?.emit('script-jam', 'start', 0, ask);
        if (ask.wait) await Promise.race([ask.wait, this.wait(6000)]);
        this.jam = new Jam(this, (what, streak) => stage?.emit('script-jam', what, streak));
        const result = await this.jam.result;
        this.jam = null;
        for (const r of ['great', 'ok', 'rough', 'skip']) setFlag(`jam_${r}`, r === result);
        await this.wait(260);
        const end = JAM_ENDS[result];
        await this.say(end.who, t(`jam.${end.line}`));
    }

    /** `move` and `face` are played by the map. Never waits more than 6 s, so a blocked way can't stop the story. */
    private stage(step: Step): Promise<void> {
        const caller = this.scene.get(this.caller);
        if (!caller || caller.events.listenerCount('script-stage') === 0) return Promise.resolve();
        this.hideBox();
        return Promise.race([new Promise<void>((resolve) => caller.events.emit('script-stage', step, resolve)), this.wait(6000)]);
    }

    /** `fade: out | in`: the map to black and back (the text box stays readable over it). */
    private fade(how: string): Promise<void> {
        const cam = this.scene.get(this.caller).cameras.main;
        if (how === 'out') cam.fadeOut(500, 0, 0, 0);
        else cam.fadeIn(500, 0, 0, 0);
        return this.wait(520);
    }

    // ---------------------------------------------------------------- commands

    private wait(ms: number): Promise<void> {
        return new Promise((resolve) => this.time.delayedCall(ms, resolve));
    }

    /** `shake: small | big` (or milliseconds): shakes the map's camera and waits for it to settle. */
    private shake(how: string): Promise<void> {
        const ms = how === 'big' ? 600 : how === 'small' || !Number(how) ? 300 : Number(how);
        const intensity = how === 'big' ? 0.02 : 0.008;
        this.scene.get(this.caller).cameras.main.shake(ms, intensity);
        return this.wait(ms);
    }

    /**
     * `heal: party`. Fighters start every battle at full HP (HP isn't kept between battles), so this is the
     * moment's feel only: a soft flash and the heal sound. If HP ever carries over, restore it here.
     */
    private heal(): Promise<void> {
        this.scene.get(this.caller).cameras.main.flash(500, 255, 250, 225);
        this.playSfx('heal');
        return this.wait(500);
    }

    /** `photo: <id>`: shows the memory photo with its caption until A, then marks it found (flag photo_<id>). */
    private async showPhoto(id: string): Promise<void> {
        this.hideBox();
        const layer = showMemory(this, id);
        playSfx(this, 'reveal', 0.5);
        // A press meant for the line before doesn't also put the picture away.
        await this.wait(600);
        return new Promise((resolve) => {
            this.advance = () => {
                setFlag(`photo_${id}`, true);
                this.tweens.add({ targets: layer, alpha: 0, duration: 250, onComplete: () => layer.destroy() });
                resolve();
            };
        });
    }

    /** `sfx: <name>` plays `sfx-<name>` once it's delivered; until then it's silent (the script still runs). */
    private playSfx(name: string): void {
        playSfx(this, name);
    }

    /** Hands the battle to the caller scene and waits until it's over (milestone M3). */
    private battle(id: string): Promise<void> {
        this.hideBox();
        stopCutin(this, true);
        return new Promise((resolve) => {
            const caller = this.scene.get(this.caller);
            if (!caller || caller.events.listenerCount('script-battle') === 0) return resolve();
            this.scene.sleep();
            caller.events.emit('script-battle', id, () => {
                this.scene.wake();
                resolve();
            });
        });
    }

    // ---------------------------------------------------------------- input / ui

    private handle(action: Action | null): void {
        if (this.jam) return action === 'b' ? this.jam.skip() : this.jam.press();
        if (this.choice) {
            if (action && action !== 'b') this.choice.handle(action);
            return;
        }
        if (action !== 'a' && action !== 'b') return;
        if (this.typing) return this.stopTyping();
        const next = this.advance;
        this.advance = null;
        next?.();
    }

    private finish(): void {
        const caller = this.scene.get(this.caller);
        if (this.scene.isSleeping('Hud')) this.scene.wake('Hud');
        this.scene.stop();
        if (this.leaving) caller?.events.emit('script-warp', this.leaving.map, this.leaving.spawn);
        else caller?.events.emit('script-done');
    }

    /**
     * Mirrored for right-to-left languages: portrait, name plate and text start on the right, the "next" arrow sits left.
     * `start(x, w)` turns a left-to-right x (of something w wide) into its place on the reading-start side.
     */
    private buildBox(): void {
        const rtl = isRtl();
        const start = (x: number, w = 0) => (rtl ? BOX.w - x - w : x);
        const panel = drawPanel(this.add.graphics(), 0, 0, BOX.w, BOX.h);

        this.portraitFrame = this.add.graphics();
        this.portraitFrame.fillStyle(0x000000, 0.28).fillRect(start(PORTRAIT.inset, PORTRAIT.size), PORTRAIT.inset, PORTRAIT.size, PORTRAIT.size);
        this.portraitFrame.lineStyle(2, 0xf6f1e7, 0.35).strokeRect(start(PORTRAIT.inset, PORTRAIT.size), PORTRAIT.inset, PORTRAIT.size, PORTRAIT.size);
        const centre = start(PORTRAIT.inset + PORTRAIT.size / 2);
        this.portrait = this.add.image(centre, PORTRAIT.inset + PORTRAIT.size / 2, '__DEFAULT').setVisible(false);

        this.body = addLabel(this, start(TEXT_PAD), 46, '', 'dialogue').setOrigin(rtl ? 1 : 0, 0);
        this.nextMarker = this.add.triangle(start(TEXT_PAD), BOX.h - 40, 0, 0, 24, 0, 12, 16, 0xf6f1e7).setVisible(false);
        this.tweens.add({ targets: this.nextMarker, y: BOX.h - 32, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.box = this.add
            .container(BOX.x, BOX.y, [panel, this.portraitFrame, this.portrait, this.body, this.nextMarker])
            .setVisible(false);
        this.nextMarker.setX(rtl ? TEXT_PAD : BOX.w - TEXT_PAD);

        this.plate = this.add.graphics();
        this.nameText = addLabel(this, start(30), 35, '', 'speaker').setOrigin(rtl ? 1 : 0, 0.5);
        this.nameplate = this.add.container(0, -50, [this.plate, this.nameText]);
        this.box.add(this.nameplate);
        this.layoutText(false);
    }

    /** Text starts after the portrait when there is one, and wraps before the "next" arrow. */
    private layoutText(withPortrait: boolean): void {
        const rtl = isRtl();
        const lead = withPortrait ? PORTRAIT.inset + PORTRAIT.size + 36 : TEXT_PAD;
        this.body.setX(rtl ? BOX.w - lead : lead).setWordWrapWidth(BOX.w - lead - 80);
    }

    /** The speaker's portrait, else their head from the game's art. Neither (or the narrator): no frame, and the text uses the full width. */
    private showPortrait(speaker: string): void {
        // `[worried] line` picks that face if Assets drew it.
        const key = speaker === 'narrator' ? undefined : [portraitKey(`${speaker}-${this.mood}`), portraitKey(speaker), foeFace(this, speaker)].find((k) => this.textures.exists(k));
        this.portrait.setVisible(!!key);
        this.portraitFrame.setVisible(!!key);
        this.layoutText(!!key);
        if (key) this.portrait.setTexture(key).setScale(PORTRAIT.size / Math.max(this.portrait.width, this.portrait.height));
    }
}

/** Someone without a painted portrait shows their head: a foe's from the battle art, anyone else's from their map sprite. */
function foeFace(s: Phaser.Scene, id: string): string {
    const key = `face-${id}`;
    const walker = `${id}-idle-south`;
    const def = sideDef(s, id, 'idle') ?? (s.textures.exists(walker) ? { frame_w: 48, frame_h: 48 } : undefined);
    if (s.textures.exists(key) || !def) return key;
    const art = sideDef(s, id, 'idle') ? sideKey(id, 'idle') : walker;
    const [w, h, size] = [def.frame_w, def.frame_h, art === walker ? 26 : 48];
    const c = s.textures.createCanvas(key, size, size)!;
    const probe = document.createElement('canvas');
    [probe.width, probe.height] = [w, h];
    const g = probe.getContext('2d')!;
    g.drawImage(s.textures.get(art).getSourceImage() as HTMLImageElement, 0, 0, w, h, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const solid = (x: number, y: number) => px[(y * w + x) * 4 + 3] > 128;
    let top = 0;
    while (top < h - 1 && !Array.from({ length: w }, (_, x) => x).some((x) => solid(x, top))) top++;
    const xs: number[] = [];
    for (let y = top; y < Math.min(h, top + 26); y++) for (let x = 0; x < w; x++) if (solid(x, y)) xs.push(x);
    const mid = xs.sort((a, b) => a - b)[xs.length >> 1] ?? w / 2;
    c.context.fillStyle = '#3c4a6b';
    c.context.fillRect(0, 0, size, size);
    c.context.drawImage(probe, size / 2 - mid, size / 12 - top);
    c.refresh();
    c.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}
