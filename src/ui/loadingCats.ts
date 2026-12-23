import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { addLabel } from './Label';

/**
 * The loading screen (round 2, item 12). 'cats': on a dark warm background with the small pixel logo and a vignette,
 * Grace and Linux walk across the bottom as the progress: Grace strolls, Linux overtakes her, stops to sniff and
 * catches up again. Paw prints fade behind them, a funny line (locales loading.yaml) and the percentage sit below.
 * At 100% they sit down, Linux yawns, and it fades to the title. 'bar': the old plain bar.
 * Its sprites load in Boot (small: two strips per cat and the logo).
 */
export const LOADING_STYLE: 'cats' | 'bar' = 'cats';

export const LOADING_ART = [
    { key: 'ld-grace-walk', url: 'assets/characters/grace-walk-east.png', frames: 6 },
    { key: 'ld-grace-idle', url: 'assets/characters/grace-idle-east.png', frames: 8 },
    { key: 'ld-linux-walk', url: 'assets/characters/linux-walk-east.png', frames: 6 },
    { key: 'ld-linux-idle', url: 'assets/characters/linux-idle-east.png', frames: 8 }
];
/** Optional extras (Assets, round 2): the catch-up run, the sniff stop, the yawn and the sit. Missing = the tweens above. */
const LOADING_EXTRA = [
    { key: 'ld-linux-zoom', url: 'assets/characters/linux-zoom-east.png', frames: 9, fps: 16, loop: true },
    { key: 'ld-linux-eat', url: 'assets/characters/linux-eat-east.png', frames: 9, fps: 10, loop: true },
    { key: 'ld-linux-yawn', url: 'assets/characters/linux-yawn-east.png', frames: 9, fps: 9, loop: false },
    { key: 'ld-linux-sit', url: 'assets/characters/linux-sit-east.png', frames: 8, fps: 8, loop: false },
    { key: 'ld-grace-sit', url: 'assets/characters/grace-sit-east.png', frames: 8, fps: 8, loop: false }
];
export const LOADING_LOGO = { key: 'ld-logo', url: 'assets/ui/title-logo.png' };
const LOADING_PAW = { key: 'ld-paw-art', url: 'assets/ui/paw.png' };

/** Called from Boot.preload. */
export function loadLoadingArt(scene: Phaser.Scene): void {
    if (LOADING_STYLE !== 'cats') return;
    for (const a of [...LOADING_ART, ...LOADING_EXTRA]) scene.load.spritesheet(a.key, a.url, { frameWidth: 48, frameHeight: 48 });
    scene.load.image(LOADING_LOGO.key, LOADING_LOGO.url);
    scene.load.image(LOADING_PAW.key, LOADING_PAW.url);
}

const START_X = 300;
const END_X = GAME_WIDTH - 300;
const FLOOR_Y = 860;
const SCALE = 4;
/** Grace never walks faster than this (px/s), so a quick load still shows the walk (about 2 s). */
const MAX_SPEED = 680;
const LINES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

type LinuxState = 'follow' | 'dash' | 'sniff';

export class LoadingCats {
    private readonly grace: Phaser.GameObjects.Sprite;
    private readonly linux: Phaser.GameObjects.Sprite;
    private readonly percent: Phaser.GameObjects.Text;
    private target = 0;
    private shown = 0;
    private state: LinuxState = 'follow';
    private stateTime = 0;
    private dashTo = 0;
    private readonly lastPrint = { grace: START_X, linux: START_X - 90 };
    private printSide = { grace: 1, linux: 1 };

    static possible(scene: Phaser.Scene): boolean {
        return LOADING_STYLE === 'cats' && LOADING_ART.every((a) => scene.textures.exists(a.key));
    }

    constructor(private readonly scene: Phaser.Scene) {
        scene.cameras.main.setBackgroundColor(0x1c1214);
        makeTextures(scene);
        if (scene.textures.exists(LOADING_PAW.key)) scene.textures.get(LOADING_PAW.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const a of LOADING_ART) {
            scene.textures.get(a.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
            if (!scene.anims.exists(a.key)) {
                const walk = a.key.endsWith('walk');
                scene.anims.create({ key: a.key, frames: scene.anims.generateFrameNumbers(a.key, { start: 0, end: a.frames - 1 }), frameRate: walk ? 10 : 6, repeat: -1 });
            }
        }
        for (const a of LOADING_EXTRA) {
            if (!scene.textures.exists(a.key)) continue;
            scene.textures.get(a.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
            if (!scene.anims.exists(a.key)) scene.anims.create({ key: a.key, frames: scene.anims.generateFrameNumbers(a.key, { start: 0, end: a.frames - 1 }), frameRate: a.fps, repeat: a.loop ? -1 : 0 });
        }
        // A warm glow in the middle, darker toward the edges.
        scene.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'ld-vignette').setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
        // The floor line the cats walk on.
        scene.add.rectangle(START_X - 120, FLOOR_Y + 6, END_X - START_X + 240, 3, 0x4a3430).setOrigin(0, 0.5);
        if (scene.textures.exists(LOADING_LOGO.key)) {
            scene.textures.get(LOADING_LOGO.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
            const logo = scene.add.image(GAME_WIDTH / 2, 330, LOADING_LOGO.key).setScale(2);
            scene.tweens.add({ targets: logo, y: 322, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        }
        this.grace = scene.add.sprite(START_X, FLOOR_Y, 'ld-grace-walk').setOrigin(0.5, 1).setScale(SCALE).setDepth(10);
        this.linux = scene.add.sprite(START_X - 90, FLOOR_Y + 4, 'ld-linux-walk').setOrigin(0.5, 1).setScale(SCALE).setDepth(11);
        this.grace.play('ld-grace-idle');
        this.linux.play('ld-linux-idle');
        // Story's lines written for this screen (loading.cats.*), else the older loading.a-h.
        const cats = LINES.map((k) => `loading.cats.${k}`).filter((k) => has(k));
        const pool = cats.length ? cats : LINES.map((k) => `loading.${k}`).filter((k) => has(k));
        const line = Phaser.Utils.Array.GetRandom(pool);
        addLabel(scene, GAME_WIDTH / 2, FLOOR_Y + 70, line ? t(line) : t('ui.loading'), 'body').setOrigin(0.5, 0).setFontSize(34).setColor('#e8d8c0');
        this.percent = addLabel(scene, GAME_WIDTH / 2, FLOOR_Y + 130, t('ui.loading_percent', { percent: 0 }), 'prompt').setOrigin(0.5, 0).setColor('#ffd98a');
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.update, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.UPDATE, this.update, this));
    }

    setProgress(p: number): void {
        this.target = Phaser.Math.Clamp(p, 0, 1);
    }

    /** Waits for Grace to reach the end, then they sit, Linux yawns, and the screen fades out. */
    async finish(): Promise<void> {
        this.target = 1;
        await new Promise<void>((resolve) => {
            const check = () => (this.shown >= 0.999 ? resolve() : this.scene.time.delayedCall(50, check));
            check();
        });
        this.state = 'follow';
        await this.wait(350);
        const anim = (k: string) => this.scene.anims.exists(k);
        if (anim('ld-linux-yawn') && anim('ld-linux-sit') && anim('ld-grace-sit')) {
            // Assets' poses: Grace sits, Linux yawns standing up, then sits too.
            this.grace.play('ld-grace-sit');
            this.linux.play('ld-linux-yawn');
            await new Promise<void>((r) => {
                this.linux.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => r());
                this.scene.time.delayedCall(1600, r);
            });
            this.linux.play('ld-linux-sit');
            await this.wait(900);
        } else {
            // They sit: a settle into the idle pose.
            for (const [cat, key] of [
                [this.grace, 'ld-grace-idle'],
                [this.linux, 'ld-linux-idle']
            ] as const) {
                cat.play(key);
                this.scene.tweens.add({ targets: cat, scaleY: SCALE * 0.9, scaleX: SCALE * 1.04, duration: 220, ease: 'Quad.easeOut' });
            }
            await this.wait(450);
            // Linux yawns: a long stretch up, then back.
            await new Promise<void>((r) => this.scene.tweens.add({ targets: this.linux, scaleY: SCALE * 1.1, scaleX: SCALE * 0.96, duration: 380, yoyo: true, hold: 260, ease: 'Sine.easeInOut', onComplete: () => r() }));
            await this.wait(250);
        }
        this.scene.cameras.main.fadeOut(450, 0, 0, 0);
        await this.wait(470);
    }

    private wait(ms: number): Promise<void> {
        return new Promise((r) => this.scene.time.delayedCall(ms, r));
    }

    private update(_t: number, delta: number): void {
        const dt = Math.min(delta, 100) / 1000;
        // Grace: toward the progress, at a stroll.
        const before = this.grace.x;
        const want = START_X + (END_X - START_X) * this.target;
        const gx = Math.min(want, before + MAX_SPEED * dt);
        this.grace.x = gx;
        this.shown = (gx - START_X) / (END_X - START_X);
        this.percent.setText(t('ui.loading_percent', { percent: Math.round(this.shown * 100) }));
        const graceMoving = gx - before > 0.5;
        this.walkOrIdle(this.grace, 'ld-grace', graceMoving);

        // Linux: follows, dashes ahead, stops to sniff, catches up.
        this.stateTime += dt;
        let lx = this.linux.x;
        if (this.state === 'follow') {
            const behind = gx - 90;
            lx += Phaser.Math.Clamp(behind - lx, -MAX_SPEED * 1.6 * dt, MAX_SPEED * 1.6 * dt);
            if (this.stateTime > 1.1 && graceMoving && gx < END_X - 360) this.setState('dash', gx + 240);
        } else if (this.state === 'dash') {
            lx = Math.min(this.dashTo, lx + MAX_SPEED * 2 * dt);
            if (lx >= this.dashTo - 1) this.setState('sniff');
        } else if (this.state === 'sniff') {
            // A little nose-down bob.
            this.linux.y = FLOOR_Y + 4 + Math.abs(Math.sin(this.stateTime * 9)) * 6;
            if (this.stateTime > 0.9 || gx > lx + 40) {
                this.linux.y = FLOOR_Y + 4;
                this.setState('follow');
            }
        }
        const linuxMoving = lx - this.linux.x > 0.5;
        const fast = lx - this.linux.x > MAX_SPEED * 1.2 * dt;
        this.linux.x = Math.min(lx, END_X + 60);
        if (this.state === 'sniff' && this.scene.anims.exists('ld-linux-eat')) {
            if (this.linux.anims.currentAnim?.key !== 'ld-linux-eat') this.linux.play('ld-linux-eat');
        } else if (fast && this.scene.anims.exists('ld-linux-zoom')) {
            if (this.linux.anims.currentAnim?.key !== 'ld-linux-zoom') this.linux.play('ld-linux-zoom');
        } else this.walkOrIdle(this.linux, 'ld-linux', linuxMoving && this.state !== 'sniff');
        this.paws('grace', this.grace.x);
        this.paws('linux', this.linux.x);
    }

    private setState(s: LinuxState, dashTo = 0): void {
        this.state = s;
        this.stateTime = 0;
        this.dashTo = dashTo;
    }

    private walkOrIdle(cat: Phaser.GameObjects.Sprite, base: string, moving: boolean): void {
        const key = `${base}-${moving ? 'walk' : 'idle'}`;
        if (cat.anims.currentAnim?.key !== key) cat.play(key);
    }

    /** Paw prints every few steps, fading out behind. */
    private paws(who: 'grace' | 'linux', x: number): void {
        if (x - this.lastPrint[who] < 46) return;
        this.lastPrint[who] = x;
        this.printSide[who] *= -1;
        const y = FLOOR_Y + (who === 'linux' ? 14 : 8) + this.printSide[who] * 5;
        const art = this.scene.textures.exists(LOADING_PAW.key);
        const p = this.scene.add
            .image(x - 26, y, art ? LOADING_PAW.key : 'ld-paw')
            .setScale(art ? 3.4 : 3)
            .setAlpha(0.55)
            .setTint(who === 'grace' ? 0x9a8a90 : 0x6a5a5e);
        this.scene.tweens.add({ targets: p, alpha: 0, duration: 1800, delay: 300, onComplete: () => p.destroy() });
    }
}

function makeTextures(scene: Phaser.Scene): void {
    if (!scene.textures.exists('ld-paw')) {
        const g = scene.make.graphics({}, false);
        g.fillStyle(0xffffff);
        g.fillRect(3, 5, 5, 4); // pad
        g.fillRect(2, 2, 2, 2);
        g.fillRect(5, 1, 2, 2);
        g.fillRect(8, 2, 2, 2); // toes
        g.generateTexture('ld-paw', 11, 10);
        g.destroy();
        scene.textures.get('ld-paw').setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    if (!scene.textures.exists('ld-vignette')) {
        const tex = scene.textures.createCanvas('ld-vignette', 480, 270)!;
        const ctx = tex.getContext();
        const g = ctx.createRadialGradient(240, 150, 20, 240, 135, 290);
        g.addColorStop(0, 'rgba(70,42,36,1)');
        g.addColorStop(0.55, 'rgba(38,24,24,1)');
        g.addColorStop(1, 'rgba(8,4,6,1)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 480, 270);
        tex.refresh();
    }
}
