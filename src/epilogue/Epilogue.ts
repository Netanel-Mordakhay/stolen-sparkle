import Phaser from 'phaser';
import bloom from './fx-bloom-08.png';
import faces from './still-garden-light.jpg';
import flow from '../../content/epilogue/epilogue.yaml';
import { MUSIC, PORTRAIT_SCALE, PORTRAIT_SOURCE, portraitKey, type MusicName } from '../assets/manifest';
import { playMusic, stopMusic, type Track } from '../audio/music';
import { playBlip, playSfx } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { CREDITS, PHOTOS, type Step } from '../content/content';
import { addText, currentLanguage, DEFAULT_LANGUAGE, has, isRtl, t } from '../i18n/i18n';
import { isHeld, onInput, type Action } from '../input/Controls';
import { hasFlag, setFlag } from '../state/gameState';
import { autosave } from '../state/save';
import { keepAwake } from '../state/wakeLock';
import { getSettings } from '../state/settings';
import { addLabel, linesThatFit } from '../ui/Label';
import { pagesOf } from '../ui/pages';
import { drawPanel } from '../ui/panel';
import { TextMenu } from '../ui/TextMenu';
import { Actor, facingBetween, OPPOSITE } from '../world/Actor';
import { DEPTH_25D } from '../world/depth25d';
import { reducedMotion } from '../world/feel';
import { showEmote } from '../world/lifeArt';

const texts = import.meta.glob('/content/locales/*/epilogue.yaml', { eager: true }) as Record<string, { default: unknown }>;
const SCRIPTS = flow as Record<string, Step[]>;

const COMMANDS = ['choice', 'if', 'then', 'else', 'set', 'unset', 'goto', 'photo', 'item', 'move', 'face', 'wait', 'shake', 'fade', 'sfx', 'music', 'warp', 'heal', 'card', 'fx', 'battle'];
const CHARS_PER_SECOND = { slow: 24, normal: 40, fast: 80 };
/** Over the painted cottage the box goes to the top: the cats sit on the doorstep. */
const BOX_TOP = 40;
const BOX = { x: 150, y: GAME_HEIGHT - 300, w: GAME_WIDTH - 300, h: 250 };
const PORTRAIT = { size: PORTRAIT_SOURCE * PORTRAIT_SCALE, inset: 29 };
const TEXT_PAD = 60;

/** On the home map: his way up the garden path, and hers from the door to him. */
const HIS_PATH: [number, number][] = [[12, 15], [12, 14], [12, 13], [11, 13], [11, 12], [11, 11], [11, 10], [10, 10]];
/** Where the cats sit down behind him, side by side. */
const CATS_AT: [number, number][] = [[11, 10], [12, 10]];
/** The camera: the map's own zoom, then how close it comes to the two of them. */
const CLOSE = { zoom: 4.4, ms: 7000 };
/** Painted stills (Cinematics, docs/cinematics/painted-stills.md): the slow zoom's target and how far. The second is bundled here, never in public/. */
const STILLS = {
    home: { key: 'still-home-evening', url: 'assets/cinematics/still-home-evening.jpg', x: 1028, y: 640, zoom: 1.06 },
    garden: { key: 'fx-garden', url: faces, x: 940, y: 480, zoom: 1.05 }
};
/** Whose face changes on which line (portrait-<who>-<mood>). */
const MOOD: Record<string, string> = { arrive: 'worried', ask: 'worried', answer: 'worried', gasp: 'happy', speech_2: 'happy', said_yes: 'happy' };
/**
 * The last picture (Cinematics) and its music (Assets). The picture is bundled and packed like the others here, never in
 * public/; until it's there, or if it won't open, the garden still stands in. Without the music the title's plays.
 */
const LATE = {
    key: 'fx-garden-late',
    url: (Object.values(import.meta.glob('./still-garden-late.jpg', { eager: true, import: 'default' })) as string[])[0],
    /** The slow zoom: the spot it closes in on (on screen), how far, how long. */
    x: 975,
    y: 320,
    zoom: 1.05,
    ms: 45000,
    fadeMs: 1800
};
const SONG: Track = { key: 'music-town-2', urls: ['assets/audio/music/town-2.ogg', 'assets/audio/music/town-2.mp3'] };
/** The memories in the order they happened; "us now" comes last of all, after the makers, and the roll stops on it. */
const MEMORIES = ['how_we_met', 'first_date', 'our_first_apartment', 'caldo', 'first_show', 'moving_in', 'show_night'];
const LAST_PICTURE = 'us_now';
/** The opened cloth's middle: high enough to leave the two of them in view beneath it. */
const REVEAL_Y = 280;
const HER_DOOR: [number, number] = [7, 7];
const HER_PATH: [number, number][] = [[7, 8], [7, 9], [7, 10], [8, 10], [9, 10]];

/** The cloth falling open: Assets' strip of square frames, bundled here (never in public/); a drawn stand-in if it fails to load. */
const ART = { key: 'fx-bloom', url: bloom };
/** How long A must be held on the last picture, and how long it ignores everything first. */
const LAST = { quietMs: 3000, holdMs: 1200 };

const CREAM = '#fff1d0';
const NAVY = '#141a3a';

interface World extends Phaser.Scene {
    player: Actor;
    followers: Actor[];
    npcs: { actor: Actor; away?: boolean }[];
    /** The background people (src/world/locals.ts): the map shows them again every frame unless they're away. */
    locals: { actor: Actor; away?: boolean }[];
    locked: boolean;
    mapId: string;
    addWalker(actor: Actor): void;
}

/**
 * The last scene. It plays content/epilogue/epilogue.yaml over the home map at dusk, then the credits, then the title.
 * Nothing in it can fail or time out: a step that throws is skipped, and it has its own backdrop if the map is missing.
 */
export default class Epilogue extends Phaser.Scene {
    private world: World | null = null;
    private her: Actor | null = null;
    private herArrival: Promise<void> = Promise.resolve();
    private herSide = false;
    private box: Phaser.GameObjects.Container;
    private body: Phaser.GameObjects.Text;
    private nameplate: Phaser.GameObjects.Container;
    private nameText: Phaser.GameObjects.Text;
    private portrait: Phaser.GameObjects.Image;
    private portraitFrame: Phaser.GameObjects.Graphics;
    private nextMarker: Phaser.GameObjects.Triangle;
    private dim: Phaser.GameObjects.Rectangle;
    private reveal: Phaser.GameObjects.Container | null = null;
    private lanterns: Phaser.GameObjects.Container | null = null;
    private still: Phaser.GameObjects.Container | null = null;
    private stillIs: keyof typeof STILLS | null = null;
    private asking: Phaser.GameObjects.Container | null = null;
    private choice: TextMenu | null = null;
    private typing: { finish: () => void } | null = null;
    private advance: (() => void) | null = null;
    private quietUntil = 0;
    private late: Phaser.GameObjects.Container | null = null;
    private song: Promise<boolean> = Promise.resolve(false);

    constructor() {
        super('Epilogue');
    }

    preload(): void {
        for (const s of Object.values(STILLS)) if (!this.textures.exists(s.key)) this.load.image(s.key, s.url);
        if (!this.textures.exists(ART.key)) this.load.image(ART.key, ART.url);
        if (LATE.url && !this.textures.exists(LATE.key)) this.load.image(LATE.key, LATE.url);
        if (!this.cache.audio.exists('sfx-cheer')) this.load.audio('sfx-cheer', ['assets/audio/sfx/cheer.ogg', 'assets/audio/sfx/cheer.mp3']);
    }

    create(data: { onMap?: boolean }): void {
        this.her = null;
        this.herSide = false;
        this.herArrival = Promise.resolve();
        this.stillIs = null;
        this.late = null;
        this.song = this.fetchSong();
        this.still = this.reveal = this.lanterns = this.asking = this.choice = this.typing = this.advance = null;
        this.quietUntil = 0;
        const text = (lang: string) => texts[`/content/locales/${lang}/epilogue.yaml`]?.default;
        addText('epilogue', text(DEFAULT_LANGUAGE), text(currentLanguage()));
        keepAwake();

        const ow = this.scene.get('Overworld') as World | null;
        this.world = data?.onMap && ow?.sys.isActive() && ow.player ? ow : null;
        if (this.world) this.world.locked = true;
        if (this.scene.isActive('Hud')) this.scene.sleep('Hud');
        if (!this.world) this.buildBackdrop();
        this.addDusk();
        this.dim = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 1).setOrigin(0).setDepth(20).setAlpha(0);
        this.buildBox();

        onInput(this, (action) => this.handle(action));
        this.input.on(Phaser.Input.Events.POINTER_UP, () => !this.choice && this.handle('a'));
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => (DEPTH_25D.forceTime = null));
        void this.play();
    }

    private async play(): Promise<void> {
        await this.attempt(() => this.setScene());
        await this.run('finale');
        await this.attempt(() => this.lastPicture());
        await this.attempt(() => this.holdOn()); // even if the picture failed, it waits for them
        await this.credits();
        this.leave();
    }

    private async attempt(what: () => unknown): Promise<void> {
        try {
            await what();
        } catch (e) {
            if (import.meta.env.DEV) console.error('[epilogue]', e);
        }
    }

    // ---------------------------------------------------------------- the script

    private async run(first: string): Promise<void> {
        let id: string | undefined = first;
        while (id) {
            const steps: Step[] = SCRIPTS[id] ?? [];
            let next: string | undefined;
            for (let i = 0; i < steps.length && !next; i++) {
                await this.attempt(async () => (next = (await this.step(id!, steps[i], steps[i + 1])) || undefined));
            }
            id = next;
        }
    }

    /** Runs one step; returns a script to go to, if any. */
    private async step(id: string, step: Step, following: Step | undefined): Promise<string | void> {
        if ('if' in step) return String((hasFlag(String(step.if)) ? step.then : step.else) ?? '');
        if ('goto' in step) return String(step.goto);
        if ('set' in step) return void (step.set !== 'finale_done' && setFlag(String(step.set))); // done only once the credits start
        if ('unset' in step) return setFlag(String(step.unset), false);
        if ('wait' in step) return this.wait(Number(step.wait) || 500);
        if ('sfx' in step) return step.sfx === 'reveal' ? undefined : playSfx(this, String(step.sfx)); // openIt plays that one, in time with the picture
        if ('music' in step) {
            const name = String(step.music);
            return name === 'stop' ? stopMusic(1200) : name in MUSIC ? playMusic(this, MUSIC[name as MusicName], 2500) : undefined;
        }
        if ('shake' in step) return void this.world?.cameras.main.shake(step.shake === 'big' ? 600 : 300, step.shake === 'big' ? 0.012 : 0.005);
        if ('fx' in step) return this.fx(String(step.fx));
        if ('choice' in step) return this.ask(id, step.choice as { say: string; then?: string }[]);
        const speaker = Object.keys(step).find((k) => !COMMANDS.includes(k));
        if (!speaker) return;
        const line = String(step[speaker] ?? '').replace(/^\[[^\]]*\]\s*/, '');
        const text = this.text(id, line);
        if (!text) return; // never an empty box
        if (speaker === 'anastasia') await this.sheComes();
        if (line === 'ask') this.comeCloser();
        if (line === 'opens') return this.openIt(text);
        if (line === 'gasp') this.faces();
        if (line === 'cheer') this.cheer();
        if (following && 'choice' in following) return this.question(text);
        if (this.reveal && speaker === 'nati') this.closeIt();
        await this.say(speaker, text, MOOD[line]);
        if (line === 'home') await this.arrive();
    }

    /** A line's text: under its own script, or with the main script's lines (Story keeps them together). */
    private text(id: string, line: string): string {
        const key = [`epilogue.${id}.${line}`, `epilogue.finale.${line}`].find(has);
        return key ? t(key) : '';
    }

    private fx(what: string): void {
        const [who, effect] = what.trim().split(/\s+/);
        const actor = who === 'nati' ? this.world?.player : who === 'anastasia' ? this.her : this.world?.followers.find((f) => f.id === who);
        if (!actor || !this.world) return;
        const s = actor.sprite;
        if (effect === 'hop') this.world.tweens.add({ targets: s, y: s.y - 8, duration: 130, yoyo: true, ease: 'Quad.easeOut' });
        else if (effect === 'shake') this.world.tweens.add({ targets: s, x: s.x + 2, duration: 50, yoyo: true, repeat: 4 });
        else if (effect === 'heart') this.heart(s.x, s.y);
        else if (effect === 'sweat' || effect === 'anger' || effect === 'alert' || effect === 'question') void showEmote(this.world, s.x, s.y, effect, 1100);
        else if (effect === 'notes') void showEmote(this.world, s.x, s.y, 'note', 1100);
    }

    /** The emote sheet's heart, seen here for the first time in the game (the world never shows one). */
    private heart(x: number, y: number): void {
        const w = this.world;
        if (!w || !w.textures.exists('emotes')) return;
        const key = 'emote:heart';
        if (!w.anims.exists(key)) w.anims.create({ key, frames: w.anims.generateFrameNumbers('emotes', { start: 12, end: 14 }), frameRate: 6 });
        const e = w.add.sprite(Math.round(x + 8), Math.round(y - 40), 'emotes', 12).setOrigin(0.5, 1).setDepth(200000).play(key);
        w.tweens.add({ targets: e, y: e.y - 6, alpha: 0, delay: 1700, duration: 500, onComplete: () => e.destroy() });
    }

    // ---------------------------------------------------------------- staging

    /** Evening: the painted cottage if it's there, else straight onto the map. */
    private async setScene(): Promise<void> {
        // Just the two of them and their cats: nobody else, not even the neighbour or the street cat.
        for (const n of [...(this.world?.npcs ?? []), ...(this.world?.locals ?? [])]) {
            n.away = true;
            n.actor.sprite.setVisible(false);
        }
        const painted = this.showStill('home', 1);
        this.world?.cameras.main.fadeIn(painted ? 1 : 1800, 0, 0, 0);
        await this.fadeFromBlack(painted ? 1800 : 1200);
        if (painted) await this.wait(2600); // the cats are on the doorstep, before the text covers them
    }

    /** He walks up the garden path, home at last, with the cats behind him. */
    private async arrive(): Promise<void> {
        this.box.setVisible(false);
        this.hideStill(1400);
        const w = this.world;
        if (!w) return this.wait(1400);
        await this.wait(900);
        const all = [w.player, ...w.followers];
        for (const [x, y] of HIS_PATH) {
            const trail = all.map((a) => [a.tx, a.ty] as const);
            await Promise.race([
                Promise.all(all.map((a, i) => {
                    const [tx, ty] = i === 0 ? [x, y] : trail[i - 1];
                    return a.tx === tx && a.ty === ty ? undefined : a.stepTo(tx, ty, 340);
                })),
                this.wait(700)
            ]);
        }
        // The last one goes round, so the cats end up side by side.
        const last = w.followers[1];
        if (last) for (const [x, y] of [[12, last.ty], CATS_AT[1]] as [number, number][]) if (last.tx !== x || last.ty !== y) await Promise.race([last.stepTo(x, y, 300), this.wait(600)]);
        w.followers.forEach((f) => f.face('west'));
        all.forEach((a) => a.idle());
        w.player.face('west');
        await this.wait(500);
    }

    /** The first time she speaks: out of the door and down to him. */
    private sheComes(): Promise<void> {
        if (this.herSide) return this.herArrival;
        this.herSide = true;
        const w = this.world;
        if (!w) return this.herArrival;
        this.herArrival = (async () => {
            const her = new Actor(w, 'anastasia', ...HER_DOOR, 'south');
            this.her = her;
            w.addWalker(her); // her shadow, lamp light and a sharp spot, like everyone else's
            her.sprite.setAlpha(0);
            w.tweens.add({ targets: her.sprite, alpha: 1, duration: 350 });
            playSfx(this, 'door', 0.7);
            for (const [x, y] of HER_PATH) await Promise.race([her.stepTo(x, y, 260), this.wait(600)]);
            her.face(facingBetween(her.tx, her.ty, w.player.tx, w.player.ty));
            her.idle();
            w.player.face(OPPOSITE[her.facing]);
        })().catch(() => undefined);
        return this.herArrival;
    }

    /** The cloth falls away: the world dims, light opens in the middle, and the ??? becomes what it is. */
    private async openIt(text: string): Promise<void> {
        this.box.setVisible(false);
        stopMusic(1800);
        this.tweens.add({ targets: this.dim, alpha: 0.6, duration: 1200 });
        const c = this.add.container(GAME_WIDTH / 2, REVEAL_Y).setDepth(30);
        this.reveal = c;
        const glow = this.add.image(0, 0, this.glowTexture()).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc86a).setScale(0.2).setAlpha(0);
        // Still wrapped up, with its name underneath.
        const art = this.revealArt().setAlpha(0);
        const strip = art instanceof Phaser.GameObjects.Sprite ? art : null;
        const name = addLabel(this, 0, strip ? 250 : 0, t('items.shiny_thing.name'), 'prompt').setOrigin(0.5).setColor('#ffe9b0').setStroke(NAVY, 8).setAlpha(0);
        c.add([glow, name]);
        if (strip) c.addAt(strip, 1);
        if (strip) this.tweens.add({ targets: strip, alpha: 1, duration: 900 });
        this.tweens.add({ targets: glow, alpha: 0.5, scale: 1.4, duration: 1400, ease: 'Sine.easeOut' });
        this.tweens.add({ targets: name, alpha: 1, duration: 700 });
        await this.wait(1900);
        this.tweens.add({ targets: name, alpha: 0, duration: 600 });
        if (strip) {
            strip.play(ART.key);
            await this.wait(600); // the flash
        } else {
            const full = art.scale;
            art.setScale(full * 0.5);
            this.tweens.add({ targets: art, alpha: 1, scale: full, duration: 900, ease: 'Back.easeOut' });
        }
        this.tweens.add({ targets: glow, alpha: 0.95, scale: 2.5, duration: 900, ease: 'Cubic.easeOut' });
        if (!reducedMotion()) {
            this.tweens.add({ targets: glow, alpha: 0.7, duration: 1600, yoyo: true, repeat: -1, delay: 1000, ease: 'Sine.easeInOut' });
            c.add(
                this.add.particles(0, 0, this.glowTexture(), {
                    speed: { min: 20, max: 90 },
                    lifespan: 2600,
                    scale: { start: 0.09, end: 0 },
                    alpha: { start: 0.9, end: 0 },
                    tint: [0xffe2a0, 0xfff4d6],
                    blendMode: Phaser.BlendModes.ADD,
                    frequency: 110
                })
            );
        }
        c.add(art); // over the sparks
        playSfx(this, 'reveal');
        await this.wait(900);
        this.time.delayedCall(1200, () => this.lightLanterns());
        await this.say('narrator', text);
    }

    private closeIt(): void {
        const c = this.reveal;
        this.reveal = null;
        if (!c) return;
        this.tweens.add({ targets: this.dim, alpha: 0.12, duration: 1400 });
        playMusic(this, MUSIC.title, 5000);
        this.tweens.add({ targets: c, alpha: 0, duration: 900, onComplete: () => c.destroy() });
    }

    /** The camera eases in on the two of them. */
    private comeCloser(): void {
        const cam = this.world?.cameras.main;
        if (cam && !reducedMotion()) this.world!.tweens.add({ targets: cam, zoom: CLOSE.zoom, duration: CLOSE.ms, ease: 'Sine.easeInOut' });
    }

    /** Their faces in the light (a painted still); without it the opened thing simply stays on screen. */
    private faces(): void {
        if (!this.showStill('garden', 900)) return;
        this.closeIt();
    }

    /** A painted still under the text box, easing in slowly, with a soft light of its own. False when it's missing. */
    private showStill(which: keyof typeof STILLS, fadeMs: number): boolean {
        const s = STILLS[which];
        if (!this.textures.exists(s.key)) return false;
        const img = this.add.image(0, 0, s.key).setOrigin(0);
        const glow = (x: number, y: number, size: number, alpha: number, ms: number) => {
            const g = this.add.image(x, y, this.glowTexture()).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffa040).setScale(size).setAlpha(alpha);
            if (!reducedMotion()) this.tweens.add({ targets: g, alpha: alpha * 0.6, duration: ms, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
            return g;
        };
        const lights =
            which === 'home'
                ? [[673, 668], [1341, 668], [1012, 399], [875, 636], [1149, 636], [1028, 640]].map(([x, y], i) => glow(x, y, 1, 0.3, 700 + i * 130))
                : [glow(940, 1120, 5.5, 0.4, 1500)];
        const c = this.add.container(0, 0, [img, ...lights]).setDepth(25).setAlpha(0);
        if (which === 'garden' && !reducedMotion()) {
            c.add(
                this.add.particles(0, 0, this.glowTexture(), {
                    x: { min: 800, max: 1080 },
                    y: 1080,
                    speedY: { min: -150, max: -60 },
                    speedX: { min: -20, max: 20 },
                    lifespan: 5000,
                    scale: { start: 0.08, end: 0 },
                    tint: [0xffd35c, 0xfff4d6],
                    blendMode: Phaser.BlendModes.ADD,
                    frequency: 260
                })
            );
        }
        this.tweens.add({ targets: c, alpha: 1, duration: fadeMs });
        if (!reducedMotion()) this.tweens.add({ targets: c, scale: s.zoom, x: -s.x * (s.zoom - 1), y: -s.y * (s.zoom - 1), duration: 8000, ease: 'Sine.easeInOut' });
        this.still = c;
        this.stillIs = which;
        return true;
    }

    private hideStill(ms: number): void {
        const c = this.still;
        this.still = null;
        this.stillIs = null;
        if (c) this.tweens.add({ targets: c, alpha: 0, duration: ms, onComplete: () => c.destroy() });
    }

    private revealArt(): Phaser.GameObjects.Image | Phaser.GameObjects.Container {
        if (this.textures.exists(ART.key)) {
            const tex = this.textures.get(ART.key);
            tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
            const src = tex.getSourceImage();
            const size = src.height;
            const frames = Math.floor(src.width / size);
            if (frames > 1) {
                if (!tex.has('f0')) for (let i = 0; i < frames; i++) tex.add(`f${i}`, 0, i * size, 0, size, size);
                const key = ART.key;
                if (!this.anims.exists(key)) this.anims.create({ key, frames: Array.from({ length: frames }, (_, i) => ({ key: ART.key, frame: `f${i}` })), frameRate: 10 });
                return this.add.sprite(0, 0, ART.key, 'f0').setScale(Math.max(1, Math.round(440 / size)));
            }
            return this.add.image(0, 0, ART.key).setScale(Math.max(1, Math.round(440 / size)));
        }
        // Stand-in: a warm band of gold with a bright spark on top.
        const g = this.add.graphics();
        g.lineStyle(30, 0xa8701c).strokeEllipse(0, 50, 210, 230);
        g.lineStyle(16, 0xffd35c).strokeEllipse(0, 47, 210, 230);
        g.fillStyle(0x9fd8f0).fillPoints([{ x: 0, y: -18 }, { x: -52, y: -82 }, { x: -28, y: -116 }, { x: 28, y: -116 }, { x: 52, y: -82 }], true);
        g.fillStyle(0xe8fbff).fillPoints([{ x: 0, y: -18 }, { x: -20, y: -82 }, { x: 20, y: -82 }], true);
        return this.add.container(0, 0, [g]);
    }

    /** A string of lanterns across the top, lighting one after another. */
    private lightLanterns(): void {
        const layer = (this.lanterns = this.add.container(0, 0)).setDepth(21); // over the dimming: they light up around the open cloth
        const wire = this.add.graphics();
        layer.add(wire);
        const spans = 3;
        const w = GAME_WIDTH / spans;
        const sag = (u: number) => 26 + Math.sin(u * Math.PI) * 84;
        wire.lineStyle(3, 0x2a1c20, 0.9);
        for (let s = 0; s < spans; s++) {
            for (let k = 0; k < 24; k++) wire.lineBetween((s + k / 24) * w, sag(k / 24), (s + (k + 1) / 24) * w, sag((k + 1) / 24));
            for (let k = 0; k < 6; k++) {
                const u = (k + 0.5) / 6;
                const x = (s + u) * w;
                const y = sag(u) + 20;
                const body = this.add.rectangle(x, y, 18, 24, 0x5a4038).setStrokeStyle(3, 0x2a1c20);
                const glow = this.add.image(x, y, this.glowTexture()).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffb050).setScale(0.45).setAlpha(0);
                layer.add([glow, body]);
                this.time.delayedCall(300 + (s * 6 + k) * 110, () => {
                    body.setFillStyle(0xffe0a0);
                    this.tweens.add({ targets: glow, alpha: 0.85, duration: 500 });
                    if (!reducedMotion()) this.tweens.add({ targets: glow, alpha: 0.6, delay: 500, duration: 900 + k * 70, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
                });
            }
        }
    }

    /** Behind the wall: a muffled cheer, and little lights going up. */
    private cheer(): void {
        if (this.cache.audio.exists('sfx-cheer')) this.sound.play('sfx-cheer', { volume: (getSettings().sfx / 100) * 0.35 });
        this.fx('anastasia heart');
        this.fx('nati heart');
        if (reducedMotion()) return;
        const p = this.add.particles(0, 0, this.glowTexture(), {
            x: { min: 0, max: GAME_WIDTH },
            y: GAME_HEIGHT * 0.35,
            speedY: { min: -260, max: -90 },
            speedX: { min: -60, max: 60 },
            gravityY: 60,
            lifespan: 3200,
            scale: { start: 0.16, end: 0 },
            tint: [0xffd35c, 0xff9ab0, 0xfff4d6, 0x9fd8f0],
            blendMode: Phaser.BlendModes.ADD,
            frequency: 40
        });
        p.setDepth(7);
        this.time.delayedCall(3500, () => p.stop());
    }

    // ---------------------------------------------------------------- the question, the last picture

    /** Big, above the two of them; the answers go below. It goes on to the answers by itself. */
    private async question(text: string): Promise<void> {
        this.box.setVisible(false);
        this.closeIt();
        this.hideStill(1200);
        this.tweens.add({ targets: this.dim, alpha: 0.3, duration: 900 });
        await this.wait(1300);
        const label = addLabel(this, GAME_WIDTH / 2, 290, text, 'logo').setOrigin(0.5).setColor(CREAM).setStroke(NAVY, 10).setAlign('center').setWordWrapWidth(GAME_WIDTH * 0.8);
        this.asking = this.add.container(0, 0, [label]).setDepth(30).setAlpha(0);
        this.tweens.add({ targets: this.asking, alpha: 1, duration: 1500 });
        await this.wait(2200);
    }

    private ask(id: string, options: { say: string; then?: string }[]): Promise<string> {
        this.box.setVisible(false);
        const items = options.map((o, i) => ({ id: String(i), label: () => this.text(id, o.say) }));
        this.quietUntil = this.time.now + 500; // a press meant for the text before must not answer
        const menu = new TextMenu(this, GAME_WIDTH / 2, 830, items, {
            spacing: 110,
            style: 'logo',
            markerSize: 26,
            align: 'center',
            look: { color: '#f3e6c8', selectedColor: '#ffd35c', disabledColor: '#8a7f6c', stroke: NAVY, strokeThickness: 8, glow: '#f2b53c', cursor: { key: 'ui-menu-cursor', frames: 4, scale: 4 }, still: reducedMotion() }
        });
        menu.container.setDepth(31).setAlpha(0);
        this.tweens.add({ targets: menu.container, alpha: 1, duration: 600 });
        this.choice = menu;
        return new Promise((resolve) => {
            menu.on('confirm', (i: string) => {
                if (this.choice !== menu) return;
                this.choice = null;
                const then = options[Number(i)]?.then ?? '';
                const all = [menu.container, this.asking].filter((o) => !!o);
                this.asking = null;
                this.tweens.add({
                    targets: all,
                    alpha: 0,
                    duration: 600,
                    delay: 350,
                    onComplete: () => {
                        all.forEach((o) => o!.destroy());
                        menu.removeAllListeners();
                        resolve(then);
                    }
                });
                this.tweens.add({ targets: this.dim, alpha: 0.12, duration: 1200, delay: 350 });
            });
        });
    }

    /** Fetches the last picture's music while the scene plays, so the two start together. False if it isn't to be had. */
    private async fetchSong(): Promise<boolean> {
        const there = () => this.cache.audio.exists(SONG.key);
        for (let tries = 0; tries < 4 && !there(); tries++) {
            if (tries) await this.wait(4000);
            await new Promise<void>((done) => {
                const loader = new Phaser.Loader.LoaderPlugin(this); // its own: the scene's may be busy
                loader.audio(SONG.key, SONG.urls);
                loader.once(Phaser.Loader.Events.COMPLETE, () => {
                    loader.destroy();
                    done();
                });
                loader.start();
            });
        }
        return there();
    }

    /** The two of them, painted, over the whole screen, with the music from its first second. */
    private async lastPicture(): Promise<void> {
        this.box.setVisible(false);
        stopMusic(700);
        // Nearly always ready long before; on a poor connection the picture doesn't wait for it for long.
        const ready = await Promise.race([this.song, this.wait(2500).then(() => false)]);
        await this.wait(500);
        if (ready) playMusic(this, SONG, 60);
        else {
            playMusic(this, MUSIC.title, 600);
            void this.song.then((ok) => ok && this.sys.isActive() && playMusic(this, SONG, 800));
        }
        this.late = this.add.container(0, 0).setDepth(40).setAlpha(0);
        this.tweens.add({ targets: this.late, alpha: 1, duration: LATE.fadeMs, ease: 'Sine.easeInOut' });
        const key = [LATE.key, STILLS.garden.key].find((k) => this.textures.exists(k));
        if (key) {
            const img = this.add.image(0, 0, key).setOrigin(0);
            const fit = Math.max(GAME_WIDTH / img.width, GAME_HEIGHT / img.height);
            const left = (GAME_WIDTH - img.width * fit) / 2;
            const top = (GAME_HEIGHT - img.height * fit) / 2;
            img.setScale(fit).setPosition(left, top);
            this.late.add(img);
            const more = LATE.zoom - 1;
            if (!reducedMotion()) this.tweens.add({ targets: img, scale: fit * LATE.zoom, x: left - (LATE.x - left) * more, y: top - (LATE.y - top) * more, duration: LATE.ms, ease: 'Sine.easeInOut' });
        }
        if (!reducedMotion()) this.late.add(this.petals());
        if (this.lanterns) this.tweens.add({ targets: this.lanterns, alpha: 0, duration: LATE.fadeMs });
        await this.wait(LATE.fadeMs);
        if (key) this.allDark();
    }

    /** Nothing behind from here on: the map isn't even drawn any more (phones feel it). It shows again when it next starts. */
    private allDark(): void {
        this.dim.setAlpha(1);
        this.world?.scene.setVisible(false);
    }

    /** A few petals drifting down at the sides, clear of the two of them (there are painted ones too). */
    private petals(): Phaser.GameObjects.Particles.ParticleEmitter {
        const key = 'soft-leaf';
        if (!this.textures.exists(key)) {
            const tex = this.textures.createCanvas(key, 24, 16)!;
            const ctx = tex.getContext();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(1, 8);
            ctx.quadraticCurveTo(9, -3, 23, 6);
            ctx.quadraticCurveTo(14, 18, 1, 8);
            ctx.fill();
            tex.refresh();
        }
        return this.add.particles(0, 0, key, {
            x: { onEmit: () => Phaser.Math.Between(0, 320) + (Math.random() < 0.5 ? 0 : GAME_WIDTH - 360) },
            y: -20,
            speedY: { min: 70, max: 130 },
            speedX: { min: -12, max: 12 },
            lifespan: 16000,
            rotate: { start: 0, end: 540 },
            scale: { min: 0.7, max: 1.4 },
            alpha: { min: 0.65, max: 0.95 },
            tint: [0xffd3de, 0xffb3c8, 0xff9fbb],
            frequency: 1500,
            advance: 9000
        });
    }

    /** It stays as long as they like: short presses do nothing, only a long one goes on to the credits. */
    private async holdOn(): Promise<void> {
        this.box.setVisible(false);
        await this.wait(LAST.quietMs);
        const bar = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT - 90, 0, 8, 0xfff1d0, 0.85).setDepth(41);
        await new Promise<void>((resolve) => {
            let held = 0;
            const tick = (_time: number, delta: number) => {
                held = isHeld('a') || this.input.activePointer.isDown ? held + delta : 0;
                bar.setSize((Math.min(held, LAST.holdMs) / LAST.holdMs) * 300, 8).setOrigin(0.5);
                if (held < LAST.holdMs) return;
                this.events.off(Phaser.Scenes.Events.UPDATE, tick);
                resolve();
            };
            this.events.on(Phaser.Scenes.Events.UPDATE, tick);
            this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.UPDATE, tick));
        });
        this.dim.setAlpha(1);
        const gone = this.late;
        this.late = null;
        this.tweens.add({ targets: gone ? [gone, bar] : bar, alpha: 0, duration: 900 });
        await this.wait(1000);
        gone?.destroy();
        bar.destroy();
    }

    // ---------------------------------------------------------------- credits

    /** Logo, the memories, who made what, and the two of them now. A hurries it along; the end waits for a press. */
    private async credits(): Promise<void> {
        setFlag('finale_done');
        autosave();
        this.allDark(); // and the last picture's music plays on
        const roll = this.add.container(0, GAME_HEIGHT + 60).setDepth(50);
        const x = GAME_WIDTH / 2;
        let y = 0;
        const put = (o: Phaser.GameObjects.Image | Phaser.GameObjects.Text, gap: number) => {
            o.setPosition(x, y).setOrigin(0.5, 0);
            roll.add(o);
            y += o.displayHeight + gap;
        };
        if (this.textures.exists('title-logo-hd')) put(this.add.image(0, 0, 'title-logo-hd'), 200);
        const pictures = { w: 880, h: 560 };
        const memory = (id: string, gap: number) => {
            if (!has(`photos.${id}`)) return;
            const key = PHOTOS[id]?.image;
            // A picture that didn't load leaves only its caption, never an empty frame.
            if (key && this.textures.exists(key)) {
                const img = this.add.image(x, y + 24, key).setOrigin(0.5, 0);
                img.setScale(Math.min(pictures.w / img.width, pictures.h / img.height));
                roll.add([this.add.rectangle(x, y, img.displayWidth + 48, img.displayHeight + 48, 0xfbf7ee).setOrigin(0.5, 0), img]);
                y += img.displayHeight + 48 + 26;
            }
            put(addLabel(this, 0, 0, t(`photos.${id}`), 'body').setColor(CREAM).setAlign('center').setWordWrapWidth(1100).setLineSpacing(12), gap);
        };
        for (const id of MEMORIES) memory(id, 106);
        y += 60;
        for (const section of CREDITS) {
            put(addLabel(this, 0, 0, t(`menus.credits.sections.${section.heading}`), 'speaker'), 18);
            for (const line of section.lines) put(addLabel(this, 0, 0, line, 'small').setAlign('center').setWordWrapWidth(1300), 12);
            y += 60;
        }
        // The last picture of the game, alone on the screen: the roll stops with it (and its caption) in the middle.
        y += GAME_HEIGHT / 2;
        const lastTop = y;
        memory(LAST_PICTURE, 0);
        const end = 'epilogue.credits.end'; // optional
        if (has(end)) {
            y += 50;
            put(addLabel(this, 0, 0, t(end), 'logo').setColor(CREAM), 0);
        }
        const stop = Math.round(GAME_HEIGHT / 2 - (lastTop + y) / 2);
        await new Promise<void>((resolve) => {
            const tick = (_time: number, delta: number) => {
                const fast = isHeld('a') || isHeld('b') || this.input.activePointer.isDown;
                roll.y = Math.max(stop, roll.y - (delta / 1000) * (fast ? 600 : 85));
                if (roll.y > stop) return;
                this.events.off(Phaser.Scenes.Events.UPDATE, tick);
                resolve();
            };
            this.events.on(Phaser.Scenes.Events.UPDATE, tick);
            this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.UPDATE, tick));
        });
        await this.wait(700);
        await new Promise<void>((resolve) => (this.advance = resolve));
    }

    private leave(): void {
        this.cameras.main.fadeOut(1200, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            for (const key of ['Hud', 'Overworld']) this.scene.stop(key);
            this.cache.audio.remove(SONG.key); // tens of MB, and only for here
            this.scene.start('Title', { skipPress: true });
        });
    }

    // ---------------------------------------------------------------- text box (the look of Dialogue.ts, calmer)

    private async say(speaker: string, text: string, mood = ''): Promise<void> {
        const withPortrait = speaker !== 'narrator';
        this.layoutText(withPortrait);
        this.box.setY(this.stillIs === 'home' ? BOX_TOP : BOX.y);
        const max = linesThatFit(this.body, BOX.h - 30 - this.body.y);
        for (const page of pagesOf(this.body, text, max)) await this.page(speaker, mood, page);
    }

    private page(speaker: string, mood: string, text: string): Promise<void> {
        const name = speaker === 'narrator' ? '' : t(`names.${speaker}`);
        this.nameText.setText(name);
        this.nameplate.setVisible(name !== '');
        const key = [portraitKey(`${speaker}-${mood}`), portraitKey(speaker), portraitKey('default')].find((k) => this.textures.exists(k));
        const pictured = speaker !== 'narrator' && !!key;
        this.portrait.setVisible(pictured);
        this.portraitFrame.setVisible(pictured);
        if (pictured) this.portrait.setTexture(key).setScale(PORTRAIT.size / Math.max(this.portrait.width, this.portrait.height));
        if (!this.box.visible) {
            this.box.setVisible(true).setAlpha(0);
            this.tweens.add({ targets: this.box, alpha: 1, duration: 250 });
        }
        this.nextMarker.setVisible(false);
        this.body.setText('');
        let shown = 0;
        const timer = this.time.addEvent({
            delay: 1000 / CHARS_PER_SECOND[getSettings().textSpeed],
            loop: true,
            callback: () => {
                if (!this.typing) return;
                this.body.setText(text.slice(0, ++shown));
                if (shown % 3 === 1 && text[shown - 1] !== ' ') playBlip(this, 0.35);
                if (shown >= text.length) this.typing.finish();
            }
        });
        this.typing = {
            finish: () => {
                timer.remove();
                this.typing = null;
                this.body.setText(text);
                this.nextMarker.setVisible(true);
            }
        };
        return new Promise((resolve) => (this.advance = resolve));
    }

    private handle(action: Action | null): void {
        if (this.time.now < this.quietUntil) return;
        if (this.choice) {
            if (action && action !== 'b') this.choice.handle(action);
            return;
        }
        if (action !== 'a' && action !== 'b') return;
        if (this.typing) return this.typing.finish();
        const next = this.advance;
        this.advance = null;
        next?.();
    }

    private buildBox(): void {
        const rtl = isRtl();
        const start = (x: number, w = 0) => (rtl ? BOX.w - x - w : x);
        const panel = drawPanel(this.add.graphics(), 0, 0, BOX.w, BOX.h);
        const px = start(PORTRAIT.inset, PORTRAIT.size);
        this.portraitFrame = this.add.graphics().fillStyle(0x000000, 0.28).fillRect(px, PORTRAIT.inset, PORTRAIT.size, PORTRAIT.size);
        this.portraitFrame.lineStyle(2, 0xf6f1e7, 0.35).strokeRect(px, PORTRAIT.inset, PORTRAIT.size, PORTRAIT.size);
        this.portrait = this.add.image(px + PORTRAIT.size / 2, PORTRAIT.inset + PORTRAIT.size / 2, portraitKey('default'));
        this.body = addLabel(this, start(TEXT_PAD), 46, '', 'dialogue').setOrigin(rtl ? 1 : 0, 0);
        this.nextMarker = this.add.triangle(rtl ? TEXT_PAD : BOX.w - TEXT_PAD, BOX.h - 40, 0, 0, 24, 0, 12, 16, 0xf6f1e7);
        this.tweens.add({ targets: this.nextMarker, y: BOX.h - 32, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        const plateW = 380;
        const plate = drawPanel(this.add.graphics(), start(0, plateW), 0, plateW, 70, 0.95);
        this.nameText = addLabel(this, start(30), 35, '', 'speaker').setOrigin(rtl ? 1 : 0, 0.5);
        this.nameplate = this.add.container(0, -50, [plate, this.nameText]);
        this.box = this.add.container(BOX.x, BOX.y, [panel, this.portraitFrame, this.portrait, this.body, this.nextMarker, this.nameplate]).setDepth(35).setVisible(false);
    }

    private layoutText(withPortrait: boolean): void {
        const lead = withPortrait ? PORTRAIT.inset + PORTRAIT.size + 36 : TEXT_PAD;
        this.body.setX(isRtl() ? BOX.w - lead : lead).setWordWrapWidth(BOX.w - lead - 80);
    }

    // ---------------------------------------------------------------- small things

    private wait(ms: number): Promise<void> {
        return new Promise((resolve) => this.time.delayedCall(ms, resolve));
    }

    private fadeFromBlack(ms: number): Promise<void> {
        this.cameras.main.fadeIn(ms, 0, 0, 0);
        return this.wait(ms);
    }

    /** A soft round light (made once). */
    private glowTexture(): string {
        const key = 'soft-glow';
        if (!this.textures.exists(key)) {
            const tex = this.textures.createCanvas(key, 256, 256)!;
            const ctx = tex.getContext();
            const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
            g.addColorStop(0, 'rgba(255,255,255,1)');
            g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 256, 256);
            tex.refresh();
        }
        return key;
    }

    /** A warm band from above over whatever is behind. */
    private addDusk(): void {
        const g = this.add.graphics().setDepth(5);
        g.fillGradientStyle(0x3a1c48, 0x3a1c48, 0xff9a50, 0xff9a50, 0.45, 0.45, 0.04, 0.04);
        g.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    }

    /** Without the map: an evening sky, hills, and the two of them. */
    private buildBackdrop(): void {
        const g = this.add.graphics();
        g.fillGradientStyle(0x3a2a5c, 0x3a2a5c, 0xff9a5c, 0xff9a5c, 1);
        g.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
        g.fillStyle(0x3a2c44).fillEllipse(500, 900, 1500, 620).fillEllipse(1500, 940, 1400, 600);
        g.fillStyle(0x2a2436).fillRect(0, 820, GAME_WIDTH, 300);
        const stand = (id: string, dir: string, x: number) => {
            const key = `${id}-idle-${dir}`;
            if (this.anims.exists(key)) this.add.sprite(x, 800, key).setOrigin(0.5, 1).setScale(6).play(key);
        };
        stand('anastasia', 'east', 840);
        stand('nati', 'west', 1060);
        stand('grace', 'west', 1250);
        stand('linux', 'west', 1390);
    }
}
