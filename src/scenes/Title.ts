import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { MISSING_ASSETS, MUSIC, OPENING_CINEMATIC_ENABLED, TITLE_LIVE, TITLE_MENU_ART, TITLE_VIDEO_ENABLED, TITLE_VIDEO_URLS } from '../assets/manifest';
import { applyMusicVolume, playMusic, stopMusic } from '../audio/music';
import { TITLE_LIVE_PIPELINE, TitleLivePipeline, titleLiveReady } from '../title/TitleLivePipeline';
import { CREDITS } from '../content/content';
import { availableLanguages, currentLanguage, initI18n, t } from '../i18n/i18n';
import { onInput, type Action } from '../input/Controls';
import { creditsSeen } from '../state/album';
import { resetGameState, START } from '../state/gameState';
import { clearSave, hasOldSave, hasSave, loadSave } from '../state/save';
import { getSettings, TEXT_SPEEDS, updateSettings } from '../state/settings';
import { addLabel } from '../ui/Label';
import { TextMenu, type MenuItem } from '../ui/TextMenu';
import { openAlbum } from './Album';
import { openHowTo } from './HowTo';
import { TitleLife, type ParallaxLayer } from '../ui/titleLife';

/** Everything on the right is aligned to this edge; the art's characters fill the left. */
const RIGHT = GAME_WIDTH - 90;
const MENU_TOP = 640;
const MENU_SPACING = 68;
const LOGO_TOP = 70;
/**
 * Title menu under the logo (Netanel 2026-12-18: "update the menu itself to be under the logo, using a matching style font").
 * false = the earlier layout (right-aligned list lower on the right).
 */
const MENU_UNDER_LOGO = true;
/** Under the logo: items centred on the logo, between two gold dividers. */
const LOGO_MENU = { top: 470, spacing: 72, dividerGap: 62 };
/** The logo's colours: deep navy outline, warm cream items, gold selection. */
const LOGO_LOOK = { color: '#f3e6c8', selectedColor: '#ffd35c', disabledColor: '#8a7f6c', stroke: '#141a3a', strokeThickness: 6, glow: '#f2b53c' };
/** How far (px) the right-side shade drifts while it breathes. */
const SHADE_DRIFT = 40;

/** Faces on the 1920×1080 title art (Anastasia, Nati, Grace, Linux): leaves fade out instead of crossing them. */
const TITLE_FACES = [
    { x: 645, y: 215, r: 120 },
    { x: 665, y: 610, r: 85 },
    { x: 206, y: 672, r: 80 },
    { x: 1105, y: 645, r: 85 }
];

/** 1 away from every face, falling to 0 on it (a soft 60 px edge). */
function faceClearance(x: number, y: number): number {
    let alpha = 1;
    for (const f of TITLE_FACES) alpha = Math.min(alpha, Phaser.Math.Clamp((Math.hypot(x - f.x, y - f.y) - f.r) / 60, 0, 1));
    return alpha;
}

function reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A small soft round dot for the drifting motes (made once, kept in the texture manager). */
function softDotTexture(scene: Phaser.Scene): string {
    const key = 'title-mote';
    if (scene.textures.exists(key)) return key;
    const g = scene.make.graphics({}, false);
    for (let r = 8; r >= 1; r--) g.fillStyle(0xffffff, 0.14).fillCircle(8, 8, r);
    g.generateTexture(key, 16, 16);
    g.destroy();
    return key;
}

/**
 * Round 2 item 2 (Netanel's picks): parallax, idle moment, ambient sound, logo moments, slow sky (src/ui/titleLife.ts).
 * All false = the title as it was before.
 */
export const TITLE_LIFE = { parallax: true, idle: true, ambient: true, logo: true, sky: true };

type Mode = 'press' | 'menu' | 'options' | 'credits' | 'leaving' | 'howto' | 'album';

/** The version line in the title's corner (hidden, Netanel 2026-12-18). */
export const SHOW_VERSION = false;

/**
 * Main menu: key art with a black gradient fading in from the right, logo top-right,
 * quiet right-aligned menu bottom-right, version line in the corner.
 */
export default class Title extends Phaser.Scene {
    private mode: Mode = 'press';
    /** "New Game" was pressed once over a save: the next press does it. */
    private sure = false;
    /** Where the menu centres when it sits under the logo. */
    private logoCenterX = RIGHT - 330;
    private prompt: Phaser.GameObjects.Text;
    private menu: TextMenu;
    private options: TextMenu;
    private optionsHeading: Phaser.GameObjects.Text;
    private credits: Phaser.GameObjects.Container;
    private creditsHeading: Phaser.GameObjects.Text;
    private creditsHint: Phaser.GameObjects.Text;
    private creditsScroll = { min: 0, max: 0 };
    private life: TitleLife;
    /** Art layers for the parallax (filled while building the background). */
    private depthLayers: ParallaxLayer[] = [];

    constructor() {
        super('Title');
    }

    /** `skipPress`: come straight to the menu (e.g. back from the game, or after a language change). */
    create(data: { skipPress?: boolean }): void {
        this.mode = 'press';
        this.sure = false;
        this.life = new TitleLife(this, TITLE_LIFE);
        this.depthLayers = [];
        this.addBackground();
        this.addLogo();
        this.addMainMenu();
        this.addOptions();

        this.prompt = addLabel(this, RIGHT, MENU_TOP + MENU_SPACING, t(this.sys.game.device.input.touch ? 'ui.tap_start' : 'ui.press_start'), 'prompt');
        this.prompt.setOrigin(1, 0.5);
        if (MENU_UNDER_LOGO) {
            this.prompt.setPosition(this.logoCenterX, LOGO_MENU.top + LOGO_MENU.spacing).setOrigin(0.5);
            this.prompt.setColor(LOGO_LOOK.color).setStroke(LOGO_LOOK.stroke, LOGO_LOOK.strokeThickness);
        }
        this.tweens.add({ targets: this.prompt, alpha: 0.3, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

        // Netanel 2026-12-18: not needed on the title (SHOW_VERSION).
        if (SHOW_VERSION) addLabel(this, RIGHT, GAME_HEIGHT - 48, t('ui.version', { version: __APP_VERSION__ }), 'small').setFontSize(32).setOrigin(1, 1).setAlpha(0.7); // 32: the pixel font's dots vanish at 24

        this.life.addParallax(this.depthLayers);
        this.life.addIdleMoment(() => this.mode === 'menu' || this.mode === 'press');

        onInput(this, (action) => this.handle(action));
        this.input.on(Phaser.Input.Events.POINTER_UP, () => {
            this.life.poke();
            if (this.mode === 'press') this.showMenu();
            else if (this.mode === 'credits') this.handleCredits('b');
        });

        this.cameras.main.fadeIn(700, 0, 0, 0);
        if (data?.skipPress) this.showMenu();
        // Title music: starts on the first tap or key (browser rule), fades in softly, loops.
        playMusic(this, MUSIC.title, 2500);
    }

    private addBackground(): void {
        // Animated in code when its parts are here: the still without painted leaves, plus leaves that really fall.
        const live = !reducedMotion() && this.textures.exists(TITLE_LIVE.base.key) && this.textures.exists(TITLE_LIVE.leaves.key);
        const bg = this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, live ? TITLE_LIVE.base.key : 'title-bg-hd');
        bg.setScale(Math.max(GAME_WIDTH / bg.width, GAME_HEIGHT / bg.height)); // cover the canvas
        if (TITLE_LIFE.parallax && !reducedMotion()) {
            bg.setScale(bg.scale * 1.008); // a few px of spare edge for the parallax shift
            this.depthLayers.push({ target: bg, depth: 6 });
        }
        this.life.addSlowSky([bg]);
        this.addLivingBackground();
        if (live) {
            this.addLiveShader(bg);
            this.addFallingLeaves();
        }

        // Black gradient from the right edge, fully clear by the middle. Two bands so it eases in softly.
        // It runs past the right edge so it can drift without showing a gap.
        const shade = this.add.graphics();
        const mid = GAME_WIDTH * 0.5;
        const knee = GAME_WIDTH * 0.75;
        shade.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0.35, 0, 0.35);
        shade.fillRect(mid, 0, knee - mid, GAME_HEIGHT);
        shade.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0.35, 0.78, 0.35, 0.78);
        shade.fillRect(knee, 0, GAME_WIDTH - knee, GAME_HEIGHT);
        shade.fillStyle(0x000000, 0.78).fillRect(GAME_WIDTH, 0, SHADE_DRIFT * 2, GAME_HEIGHT);

        if (reducedMotion()) return;
        // Alive: the edge breathes in and out slowly...
        this.tweens.add({ targets: shade, x: -SHADE_DRIFT, alpha: 0.9, duration: 5200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        // ...and a few soft gold motes rise through the dark side, behind the logo and menu.
        const motes = this.add.particles(0, 0, softDotTexture(this), {
            x: { min: GAME_WIDTH * 0.58, max: GAME_WIDTH },
            y: { min: GAME_HEIGHT * 0.25, max: GAME_HEIGHT + 20 },
            speedY: { min: -26, max: -10 },
            speedX: { min: -8, max: 8 },
            lifespan: { min: 7000, max: 12000 },
            scale: { min: 0.35, max: 1 },
            alpha: { values: [0, 0.55, 0.4, 0], interpolation: 'catmull' },
            tint: [0xffe2a0, 0xfff4d6, 0xffc86a],
            blendMode: Phaser.BlendModes.ADD,
            frequency: 420,
            maxAliveParticles: 30,
            advance: 8000 // start already populated
        });
        this.depthLayers.push({ target: motes, depth: 14 });
    }

    /**
     * The looping video version of the art, on top of the still image. It streams in on this screen (not in Preload),
     * and fades in once it really plays. Its first frame matches the image, so the switch can't be seen.
     * If the browser can't or won't play it (no support, data saver, reduced motion), the still image stays.
     */
    /** Clouds, sun rays, river glints and the cape/hair sway, drawn by one shader over the still (WebGL only). */
    private addLiveShader(bg: Phaser.GameObjects.Image): void {
        const renderer = this.game.renderer;
        if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) || !titleLiveReady(this)) return;
        if (!renderer.pipelines.getPostPipeline(TITLE_LIVE_PIPELINE)) renderer.pipelines.addPostPipeline(TITLE_LIVE_PIPELINE, TitleLivePipeline);
        bg.setPostPipeline(TITLE_LIVE_PIPELINE);
    }

    /**
     * Leaves and petals drifting down-right across the art, tumbling through their 4 drawn frames (no rotation, so they
     * stay pixel-crisp; positions are whole pixels). A small pool is recycled: as one leaves the screen, it starts again.
     */
    private addFallingLeaves(): void {
        const key = TITLE_LIVE.leaves.key;
        this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const [name, first] of [['leaf-green', 0], ['leaf-pink', 4]] as const) {
            if (!this.anims.exists(name)) this.anims.create({ key: name, frames: this.anims.generateFrameNumbers(key, { start: first, end: first + 3 }), frameRate: 7, repeat: -1 });
        }
        interface Leaf { sprite: Phaser.GameObjects.Sprite; x: number; y: number; vx: number; vy: number; sway: number; phase: number }
        const rand = Phaser.Math.FloatBetween;
        const reset = (leaf: Leaf, anywhere: boolean) => {
            // Enter from the top or the left edge, or (at start) anywhere, so the screen isn't empty at first.
            const fromTop = Math.random() < 0.6;
            leaf.x = anywhere ? rand(0, GAME_WIDTH) : fromTop ? rand(-200, GAME_WIDTH * 0.75) : -40;
            leaf.y = anywhere ? rand(0, GAME_HEIGHT) : fromTop ? -40 : rand(0, GAME_HEIGHT * 0.6);
            leaf.vx = rand(38, 70); // px per second: a slow drift, ~25–40 s to cross
            leaf.vy = rand(22, 42);
            leaf.sway = rand(10, 26);
            leaf.phase = rand(0, Math.PI * 2);
            const pink = Math.random() < 0.4;
            leaf.sprite.play({ key: pink ? 'leaf-pink' : 'leaf-green', startFrame: Phaser.Math.Between(0, 3), frameRate: rand(6, 8.5) });
            leaf.sprite.setFlipX(Math.random() < 0.5);
        };
        const leaves: Leaf[] = [];
        const layer = this.add.container(0, 0); // nearest art layer: moves most in the parallax
        this.depthLayers.push({ target: layer, depth: 22 });
        for (let i = 0; i < 8; i++) {
            const leaf: Leaf = { sprite: this.add.sprite(0, 0, key, 0), x: 0, y: 0, vx: 0, vy: 0, sway: 0, phase: 0 };
            layer.add(leaf.sprite);
            reset(leaf, true);
            leaves.push(leaf);
        }
        const drift = (time: number, delta: number) => {
            const dt = delta / 1000;
            for (const leaf of leaves) {
                leaf.x += leaf.vx * dt;
                leaf.y += leaf.vy * dt;
                const sway = Math.sin(time / 1400 + leaf.phase) * leaf.sway;
                leaf.sprite.setPosition(Math.round(leaf.x + sway), Math.round(leaf.y));
                leaf.sprite.setAlpha(faceClearance(leaf.sprite.x, leaf.sprite.y));
                if (leaf.x > GAME_WIDTH + 60 || leaf.y > GAME_HEIGHT + 60) reset(leaf, false);
            }
        };
        this.events.on(Phaser.Scenes.Events.UPDATE, drift);
        // Scene events outlive a restart: drop this one so it can't touch the old (destroyed) leaves.
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.UPDATE, drift));
    }

    private addLivingBackground(): void {
        if (!TITLE_VIDEO_ENABLED || reducedMotion()) return;
        const video = this.add.video(GAME_WIDTH / 2, GAME_HEIGHT / 2).setAlpha(0);
        video.once(Phaser.GameObjects.Events.VIDEO_CREATED, (_v: Phaser.GameObjects.Video, w: number, h: number) => {
            video.setScale(Math.max(GAME_WIDTH / w, GAME_HEIGHT / h));
        });
        // Fade in on the first frame. The browser's 'playing' event can come before Phaser listens, so the texture event counts too.
        let shown = false;
        const fadeIn = () => {
            if (shown || !video.active) return;
            shown = true;
            this.tweens.add({ targets: video, alpha: 1, duration: 400 });
        };
        video.once(Phaser.GameObjects.Events.VIDEO_TEXTURE, fadeIn);
        video.once(Phaser.GameObjects.Events.VIDEO_PLAYING, fadeIn);
        const giveUp = () => video.destroy();
        video.once(Phaser.GameObjects.Events.VIDEO_ERROR, giveUp);
        video.once(Phaser.GameObjects.Events.VIDEO_UNSUPPORTED, giveUp);
        video.loadURL(TITLE_VIDEO_URLS, true);
        video.play(true);
    }

    private addLogo(): void {
        // The logo image for the current language; falls back to the English one, then to the title as text.
        const missing: string[] = this.registry.get(MISSING_ASSETS) ?? [];
        const usable = (key: string) => this.textures.exists(key) && !missing.includes(key);
        const lang = currentLanguage();
        const key = [`title-logo-hd-${lang}`, 'title-logo-hd'].find(usable); // 2× (Netanel: "use 2x")
        if (!key) {
            addLabel(this, RIGHT, 90, t('menus.title.logo_text'), 'logo').setOrigin(1, 0);
            return;
        }
        const logo = this.add.image(RIGHT, LOGO_TOP, key).setOrigin(1, 0);
        this.logoCenterX = Math.round(RIGHT - logo.displayWidth / 2);
        this.life.addLogoMoments(logo); // before the gloss, so the gloss band stays on top of the split logo
        this.addGloss(logo);
    }

    /** A diagonal light band sweeps across the logo every few seconds, masked to the logo's own pixels. */
    private addGloss(logo: Phaser.GameObjects.Image): void {
        if (reducedMotion() || this.game.renderer.type !== Phaser.WEBGL) return; // bitmap masks need WebGL
        const b = logo.getBounds();
        const bandW = Math.round(b.height * 0.8); // scales with the logo
        const band = this.add.graphics();
        // Soft edges: clear → bright → clear across the band's width.
        band.fillGradientStyle(0xffffff, 0xffffff, 0xffffff, 0xffffff, 0, 0.9, 0, 0.9);
        band.fillRect(-bandW / 2, -b.height, bandW / 2, b.height * 3);
        band.fillGradientStyle(0xffffff, 0xffffff, 0xffffff, 0xffffff, 0.9, 0, 0.9, 0);
        band.fillRect(0, -b.height, bandW / 2, b.height * 3);
        band.setPosition(b.left - bandW, b.centerY).setAngle(20).setBlendMode(Phaser.BlendModes.ADD);
        // The mask is the logo itself (same alpha as Assets' silhouette), so other languages' logos work too.
        const maskImage = this.make.image({ x: logo.x, y: logo.y, key: logo.texture.key, add: false }).setOrigin(1, 0);
        band.setMask(maskImage.createBitmapMask());

        const sweep = () => {
            band.x = b.left - bandW;
            this.tweens.add({
                targets: band,
                x: b.right + bandW,
                duration: 1100,
                ease: 'Sine.easeInOut',
                onComplete: () => this.time.delayedCall(Phaser.Math.Between(6000, 8000), sweep)
            });
        };
        this.time.delayedCall(900, sweep); // once soon after the screen appears, then every 6–8 s
    }

    private addMainMenu(): void {
        const items: MenuItem[] = [
            { id: 'new', label: () => t(!this.sure ? 'menus.title.new_game' : hasOldSave() ? 'menus.title.new_game_old' : 'menus.title.new_game_sure') },
            { id: 'continue', label: () => t('menus.title.continue'), enabled: hasSave },
            { id: 'howto', label: () => t('menus.title.how_to') },
            // Only once the story has been seen to its end.
            ...(creditsSeen() ? [{ id: 'memories', label: () => t('menus.title.memories') }] : []),
            { id: 'options', label: () => t('menus.title.options') }
        ];
        if (MENU_UNDER_LOGO) {
            const still = reducedMotion();
            this.menu = new TextMenu(this, this.logoCenterX, LOGO_MENU.top, items, {
                spacing: LOGO_MENU.spacing,
                style: 'menu',
                markerSize: 22,
                align: 'center',
                look: { ...LOGO_LOOK, cursor: { key: TITLE_MENU_ART.cursor.key, frames: 4, scale: 3 }, still }
            });
            // Thin gold dividers above and below the list, echoing the logo's crossguard.
            // (Inside the menu's container, so they show, hide and fade with it.)
            if (this.textures.exists(TITLE_MENU_ART.divider.key)) {
                const below = LOGO_MENU.spacing * (items.length - 1) + LOGO_MENU.dividerGap;
                for (const y of [-LOGO_MENU.dividerGap, below]) this.menu.container.add(this.add.image(0, y, TITLE_MENU_ART.divider.key).setScale(3));
            }
        } else {
            this.menu = new TextMenu(this, RIGHT, MENU_TOP, items, { spacing: MENU_SPACING, style: 'menu', markerSize: 22, align: 'right' });
        }
        this.menu.selectId('continue'); // with a save, Continue is the likely pick
        this.menu.setVisible(false);
        this.menu.on('confirm', (id: string) => this.onMainMenu(id));
    }

    private addOptions(): void {
        this.optionsHeading = addLabel(this, RIGHT, MENU_TOP - 80, t('menus.options.heading'), 'heading').setOrigin(1, 0.5).setVisible(false);

        const s = () => getSettings();
        const row = (label: string, value: string) => t('menus.options.row', { label: t(`menus.options.${label}`), value });
        const percent = (n: number) => t('menus.options.percent', { n });
        const items: MenuItem[] = [
            { id: 'music', label: () => row('music', percent(s().music)) },
            { id: 'sfx', label: () => row('sfx', percent(s().sfx)) },
            { id: 'text_speed', label: () => row('text_speed', t(`menus.options.speeds.${s().textSpeed}`)) },
            {
                id: 'fullscreen',
                label: () => row('fullscreen', t(this.scale.isFullscreen ? 'menus.options.on' : 'menus.options.off')),
                enabled: () => this.scale.fullscreen.available
            }
        ];
        if (availableLanguages().length > 1) {
            items.push({ id: 'language', label: () => row('language', s().language.toUpperCase()) });
        }
        items.push({ id: 'credits', label: () => t('menus.options.credits') });
        items.push({ id: 'back', label: () => t('menus.options.back') });

        if (MENU_UNDER_LOGO) {
            // Same place and look as the main menu; the heading takes the top divider's spot.
            this.optionsHeading.setPosition(this.logoCenterX, LOGO_MENU.top - LOGO_MENU.dividerGap).setOrigin(0.5);
            this.optionsHeading.setColor(LOGO_LOOK.selectedColor).setStroke(LOGO_LOOK.stroke, LOGO_LOOK.strokeThickness);
            this.options = new TextMenu(this, this.logoCenterX, LOGO_MENU.top + 4, items, {
                spacing: 58,
                style: 'option',
                markerSize: 20,
                align: 'center',
                look: { ...LOGO_LOOK, cursor: { key: TITLE_MENU_ART.cursor.key, frames: 4, scale: 3 }, still: reducedMotion() }
            });
        } else {
            this.options = new TextMenu(this, RIGHT, MENU_TOP, items, { spacing: 60, style: 'option', markerSize: 20, align: 'right' });
        }
        this.options.setVisible(false);
        this.options.on('confirm', (id: string) => (id === 'back' ? this.closeOptions() : id === 'credits' ? this.openCredits() : this.changeOption(id, 1)));
        this.options.on('adjust', (id: string, step: number) => this.changeOption(id, step));
        this.options.on('back', () => this.closeOptions());

        const refresh = () => this.options.refresh();
        this.scale.on(Phaser.Scale.Events.ENTER_FULLSCREEN, refresh);
        this.scale.on(Phaser.Scale.Events.LEAVE_FULLSCREEN, refresh);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.scale.off(Phaser.Scale.Events.ENTER_FULLSCREEN, refresh);
            this.scale.off(Phaser.Scale.Events.LEAVE_FULLSCREEN, refresh);
        });
    }

    private handle(action: Action | null): void {
        this.life.poke();
        if (this.mode === 'press') this.showMenu();
        else if (this.mode === 'menu' && action) {
            if (this.sure && action !== 'a') {
                this.sure = false;
                this.menu.refresh();
            }
            this.menu.handle(action);
        }
        else if (this.mode === 'options' && action) this.options.handle(action);
        else if (this.mode === 'credits' && action) this.handleCredits(action);
    }

    private showMenu(): void {
        this.mode = 'menu';
        this.tweens.killTweensOf(this.prompt);
        this.prompt.setVisible(false);
        this.menu.refresh();
        this.fadeIn(this.menu.container);
    }

    private onMainMenu(id: string): void {
        if (this.mode !== 'menu') return;
        if (id === 'options') return this.openOptions();
        if (id === 'howto') {
            this.mode = 'howto';
            return openHowTo(this, () => (this.mode = 'menu'));
        }
        if (id === 'memories') {
            this.mode = 'album';
            return openAlbum(this, () => (this.mode = 'menu'));
        }
        // Starting over wipes the save: ask once.
        if (id === 'new' && (hasSave() || hasOldSave()) && !this.sure) {
            this.sure = true;
            return this.menu.refresh();
        }
        this.mode = 'leaving';
        this.life.leave();
        stopMusic(900);
        this.cameras.main.fadeOut(450, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () =>
            this.startGame(id === 'continue')
        );
    }

    private startGame(resume: boolean): void {
        if (resume && loadSave()) {
            this.scene.start('Overworld', {}); // resumes at the saved map and tile
        } else {
            resetGameState();
            clearSave();
            const game = { scene: 'Overworld', data: { map: START.map, spawn: START.spawn } };
            // New Game opens with the cinematic; Continue skips it.
            if (OPENING_CINEMATIC_ENABLED) this.scene.start('Cinematic', { id: 'opening', next: game });
            else this.scene.start(game.scene, game.data);
        }
    }

    private openOptions(): void {
        this.mode = 'options';
        this.menu.setVisible(false);
        this.options.refresh();
        this.fadeIn(this.options.container);
        this.fadeIn(this.optionsHeading);
    }

    // ---------------------------------------------------------------- credits

    /** Right-aligned under the logo, like the menu; scrolls with up/down when it's longer than the space. */
    private buildCredits(): void {
        const TOP = 300;
        const BOTTOM = GAME_HEIGHT - 150;
        this.creditsHeading = addLabel(this, RIGHT, TOP - 60, t('menus.credits.heading'), 'heading').setOrigin(1, 0.5);
        this.credits = this.add.container(0, TOP);
        let y = 0;
        if (CREDITS.length === 0) {
            this.credits.add(addLabel(this, RIGHT, y, t('menus.credits.none'), 'small').setOrigin(1, 0));
            y += 40;
        }
        for (const section of CREDITS) {
            this.credits.add(addLabel(this, RIGHT, y, t(`menus.credits.sections.${section.heading}`), 'speaker').setOrigin(1, 0).setFontSize(30));
            y += 46;
            for (const line of section.lines) {
                const label = addLabel(this, RIGHT, y, line, 'small').setOrigin(1, 0).setFontSize(26).setWordWrapWidth(GAME_WIDTH * 0.45);
                this.credits.add(label);
                y += label.height + 8;
            }
            y += 28;
        }
        const room = BOTTOM - TOP;
        this.creditsScroll = { min: Math.min(0, room - y), max: 0 };
        const shape = this.make.graphics({}, false).fillRect(0, TOP, GAME_WIDTH, room);
        this.credits.setMask(shape.createGeometryMask());
        this.creditsHint = addLabel(this, RIGHT, BOTTOM + 40, t('menus.credits.hint'), 'small').setOrigin(1, 0.5).setAlpha(0.6);
        this.creditsHint.setVisible(this.creditsScroll.min < 0);
    }

    private openCredits(): void {
        this.mode = 'credits';
        this.options.setVisible(false);
        this.optionsHeading.setVisible(false);
        if (!this.credits) this.buildCredits();
        this.credits.y = 300;
        this.fadeIn(this.credits);
        this.fadeIn(this.creditsHeading);
        if (this.creditsScroll.min < 0) this.fadeIn(this.creditsHint);
    }

    private handleCredits(action: Action): void {
        if (action === 'up' || action === 'down') {
            const y = this.credits.y - 300 + (action === 'up' ? 60 : -60);
            this.credits.y = 300 + Phaser.Math.Clamp(y, this.creditsScroll.min, this.creditsScroll.max);
            return;
        }
        // Any other button goes back to Options.
        this.credits.setVisible(false);
        this.creditsHeading.setVisible(false);
        this.creditsHint.setVisible(false);
        this.openOptions();
    }

    private closeOptions(): void {
        this.mode = 'menu';
        this.options.setVisible(false);
        this.optionsHeading.setVisible(false);
        this.fadeIn(this.menu.container);
    }

    private fadeIn(target: Phaser.GameObjects.Container | Phaser.GameObjects.Text): void {
        target.setVisible(true).setAlpha(0);
        this.tweens.add({ targets: target, alpha: 1, duration: 250 });
    }

    private changeOption(id: string, step: number): void {
        const s = getSettings();
        const cycle = <T>(list: T[], value: T) => list[(list.indexOf(value) + step + list.length) % list.length];
        switch (id) {
            case 'music':
            case 'sfx': {
                const next = s[id] + step * 10;
                updateSettings({ [id]: next > 100 ? 0 : next < 0 ? 100 : next });
                if (id === 'music') applyMusicVolume();
                break;
            }
            case 'text_speed':
                updateSettings({ textSpeed: cycle(TEXT_SPEEDS, s.textSpeed) });
                break;
            case 'fullscreen':
                this.scale.toggleFullscreen();
                break;
            case 'language': {
                updateSettings({ language: cycle(availableLanguages(), s.language) });
                initI18n(getSettings().language).then(() => this.scene.restart({ skipPress: true }));
                return;
            }
        }
        this.options.refresh();
    }
}
