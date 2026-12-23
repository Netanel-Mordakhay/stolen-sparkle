import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { addLabel } from '../ui/Label';
import { reducedMotion } from '../world/feel';
import { sideAnimKey, sideDef, sideKey } from './sideArt';

/**
 * The fight-start overlay (docs/notes/plan-overlays.md, B): the foe slides in from the right and the party from the
 * left on two slanted strips in the foe's colours, its name lands in the middle, a flash, and the fight is there.
 * Existing side sprites only, at whole-number scales. The Crow King's is longer and has feathers.
 */
export const FIGHT_INTRO = { enabled: true, ms: 1200, bossMs: 2000 };

interface Look {
    /** The foe's strip, the party's strip, and the bright edge and speed lines. */
    foe: number;
    party: number;
    edge: number;
}
const LOOKS: Record<string, Look> = {
    night_siren: { foe: 0x35358c, party: 0x1c2050, edge: 0xff6a78 },
    water_lady: { foe: 0x2a7c94, party: 0x17465e, edge: 0xb4f0ff },
    manager_gastro: { foe: 0x9a4a2c, party: 0x54281f, edge: 0xffcf7a },
    volt_boys: { foe: 0x6c2f9c, party: 0x351a5a, edge: 0xf6ff5c },
    freezing_sea_wind: { foe: 0x5a94c4, party: 0x274a78, edge: 0xf0fbff },
    exam_week: { foe: 0x8c7440, party: 0x4c3c26, edge: 0xfff0c0 },
    red_dot: { foe: 0x2a1420, party: 0x180c18, edge: 0xff3a3a },
    crow_king: { foe: 0x4c2668, party: 0x1e1030, edge: 0xffc84a },
    water_bowl: { foe: 0x3a86b8, party: 0x1f4c72, edge: 0xe8f8ff }
};
const PLAIN: Look = { foe: 0x8a3a3a, party: 0x24345a, edge: 0xffd35c };

/** Foes drawn small in their frame: larger here, to fill the strip like the rest. */
const SMALL: Record<string, number> = { manager_gastro_6: 9, volt_boys_6: 8, water_bowl: 9 };

const DEPTH = 3000;
/** How much the strips climb from left to right. */
const RISE = 90;
const FOE_BAND = { y: 300, h: 440 };
const PARTY_BAND = { y: 830, h: 330 };
const PARTY_X: Record<string, number> = { nati: 690, grace: 420, linux: 170 };

export interface FightIntro {
    /** Resolves as the overlay starts to leave (the flash): put the fighters in place now. */
    flash: Promise<void>;
    skip(): void;
}

/** strike: what the strip says about who goes first, and whose side it is. */
export function fightIntro(scene: Phaser.Scene, foe: { id: string; name: string; art?: string }, party: string[], glowKey: string, strike?: { text: string; side: 'party' | 'foes' }): FightIntro {
    const look = LOOKS[foe.id] ?? PLAIN;
    const boss = foe.id === 'crow_king';
    const still = reducedMotion();
    const total = boss ? FIGHT_INTRO.bossMs : FIGHT_INTRO.ms;
    const exit = 200;
    const tweens: Phaser.Tweens.Tween[] = [];
    const timers: Phaser.Time.TimerEvent[] = [];
    const tween = (config: Phaser.Types.Tweens.TweenBuilderConfig) => {
        const tw = scene.tweens.add(config);
        tweens.push(tw);
        return tw;
    };
    const root = scene.add.container(0, 0).setDepth(DEPTH);

    root.add(scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x07060f, 1).setOrigin(0));

    /** A strip with its speed lines; everything in it slides together. `dir`: the way it comes from (1 = right). */
    const strip = (band: { y: number; h: number }, color: number, dir: 1 | -1): Phaser.GameObjects.Container => {
        const w = GAME_WIDTH + 400;
        const yAt = (x: number) => -(x / GAME_WIDTH) * RISE;
        const quad = (g: Phaser.GameObjects.Graphics, top: number, h: number, x0 = -w / 2, x1 = w / 2) =>
            g.fillPoints([{ x: x0, y: yAt(x0) + top }, { x: x1, y: yAt(x1) + top }, { x: x1, y: yAt(x1) + top + h }, { x: x0, y: yAt(x0) + top + h }], true);
        const g = scene.add.graphics();
        g.fillStyle(look.edge);
        quad(g, -band.h / 2 - 10, band.h + 20);
        g.fillStyle(color);
        quad(g, -band.h / 2, band.h);
        // Lighter toward the middle, in steps (it is pixel art).
        for (const [share, alpha] of [[0.72, 0.06], [0.4, 0.07]]) {
            g.fillStyle(0xffffff, alpha);
            quad(g, (-band.h * share) / 2, band.h * share);
        }
        const c = scene.add.container(GAME_WIDTH / 2, band.y, [g]);
        for (let i = 0; i < 12; i++) {
            const len = Phaser.Math.Between(160, 520);
            const line = scene.add.graphics();
            line.fillStyle(look.edge, Phaser.Math.FloatBetween(0.14, 0.34));
            quad(line, 0, Phaser.Math.RND.pick([4, 4, 8]), 0, len);
            const x = Phaser.Math.Between(-w / 2, w / 2 - len);
            const at = Phaser.Math.Between(-band.h / 2 + 14, band.h / 2 - 22);
            line.setPosition(x, at + yAt(x));
            c.add(line);
            if (!still) {
                const to = x - dir * Phaser.Math.Between(700, 1300);
                tween({ targets: line, x: to, y: at + yAt(to), duration: total + 200 });
            }
        }
        root.add(c);
        return c;
    };

    /** A fighter standing on a strip: feet at (x, y) from the strip's centre, as large as fits `maxH`. */
    const stand = (c: Phaser.GameObjects.Container, id: string, x: number, y: number, scale: number): Phaser.GameObjects.Sprite | null => {
        const key = sideAnimKey(scene, id, 'idle');
        if (!key) return null;
        const def = sideDef(scene, id, 'idle');
        const s = scene.add.sprite(x, y, sideKey(id, 'idle'), 0).setScale(scale);
        s.setOrigin(0.5, def?.feet_row ? def.feet_row / def.frame_h : 1);
        if (!still) s.play(key);
        c.add(s);
        return s;
    };

    const foeBand = boss ? { y: 330, h: 540 } : FOE_BAND;
    const top = strip(foeBand, look.foe, 1);
    const bottom = strip(PARTY_BAND, look.party, -1);

    const foeX = 470;
    const foeFeet = foeBand.h / 2 - (foeX / GAME_WIDTH) * RISE - 14;
    let foeSprite: Phaser.GameObjects.Sprite | null = null;
    if (foe.id === 'red_dot') {
        // Its sprite only marks the spot: it is a laser pointer's dot.
        const y = 10 - (foeX / GAME_WIDTH) * RISE;
        const beam = scene.add.graphics().lineStyle(8, look.edge, 0.22).lineBetween(1100, -420, foeX, y).lineStyle(3, look.edge, 0.8).lineBetween(1100, -420, foeX, y);
        const halo = scene.add.image(foeX, y, glowKey).setTint(0xff1a1a).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(620, 420);
        const core = scene.add.graphics().fillStyle(0xff1a1a).fillEllipse(foeX, y, 150, 100).fillStyle(0xff8a80).fillEllipse(foeX, y, 86, 56).fillStyle(0xffffff).fillEllipse(foeX, y, 42, 28);
        top.add([beam, halo, core]);
        if (!still) tween({ targets: halo, alpha: 0.55, duration: 90, yoyo: true, repeat: -1 });
    } else {
        // Painted to fill its frame: 5 frame-pixels high fits the strip with the head just over its edge.
        foeSprite = stand(top, foe.art ?? foe.id, foeX, foeFeet, boss ? 6 : SMALL[foe.art ?? foe.id] ?? 5);
    }
    // Back to front, so Sir Nati is nearest.
    for (const id of [...party].reverse()) {
        const x = (PARTY_X[id] ?? 420) - GAME_WIDTH / 2 + 60;
        stand(bottom, id, x, PARTY_BAND.h / 2 - (x / GAME_WIDTH) * RISE - 22, id === 'nati' ? 9 : 10);
    }

    // The name, over the seam between the strips.
    const nameY = boss ? 588 : 590;
    const name = addLabel(scene, 0, 0, foe.name, 'logo').setOrigin(0.5).setFontSize(boss ? 132 : 108).setStroke('#0c0a16', 18).setAlign('center');
    const plate = scene.add.graphics();
    const pw = name.width / 2 + 90;
    const ph = name.height / 2 + 2;
    plate.fillStyle(look.edge).fillPoints([{ x: -pw + 30, y: -ph - 8 }, { x: pw + 38, y: -ph - 8 }, { x: pw - 30, y: ph + 8 }, { x: -pw - 38, y: ph + 8 }], true);
    plate.fillStyle(0x0c0a16).fillPoints([{ x: -pw + 30, y: -ph }, { x: pw + 24, y: -ph }, { x: pw - 30, y: ph }, { x: -pw - 24, y: ph }], true);
    const title = scene.add.container(GAME_WIDTH / 2, nameY, [plate, name]).setRotation(-Math.atan(RISE / GAME_WIDTH));
    title.setScale(Math.min(1, (GAME_WIDTH - 120) / (pw * 2)));
    root.add(title);

    let call: Phaser.GameObjects.Container | null = null;
    if (strike) {
        const ours = strike.side === 'party';
        const label = addLabel(scene, 0, 0, strike.text, 'logo').setOrigin(0.5).setFontSize(60).setColor(ours ? '#1c1408' : '#fff4ec').setShadow(0, 0, '#000000', 0, false, false);
        const w = label.width / 2 + 36;
        const h = label.height / 2 + 10;
        const tag = scene.add.graphics().fillStyle(ours ? 0xffd35c : 0xd83a34).fillPoints([{ x: -w + 16, y: -h }, { x: w + 16, y: -h }, { x: w - 16, y: h }, { x: -w - 16, y: h }], true);
        // In the empty half of the strip of whoever goes first.
        call = scene.add.container(ours ? 1420 : 500, ours ? 830 : foeBand.y + 10, [tag, label]).setRotation(-Math.atan(RISE / GAME_WIDTH));
        root.add(call);
    }

    let over = false;
    let resolveFlash: () => void = () => undefined;
    const flash = new Promise<void>((r) => (resolveFlash = r));
    const clean = () => {
        for (const tw of tweens) tw.remove();
        for (const tm of timers) tm.remove();
        root.destroy();
    };
    const leave = () => {
        if (over) return;
        over = true;
        scene.events.off(Phaser.Scenes.Events.SHUTDOWN, gone);
        for (const tm of timers) tm.remove();
        resolveFlash();
        if (still) {
            scene.tweens.add({ targets: root, alpha: 0, duration: exit, onComplete: clean });
            return;
        }
        // The strips open like a curtain, under one soft flash.
        const light = scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0xfff6e0, 0.5).setOrigin(0).setDepth(DEPTH + 1);
        scene.tweens.add({ targets: light, alpha: 0, duration: 260, onComplete: () => light.destroy() });
        scene.tweens.add({ targets: top, x: top.x + GAME_WIDTH + 500, duration: exit, ease: 'Quad.easeIn' });
        scene.tweens.add({ targets: bottom, x: bottom.x - GAME_WIDTH - 500, duration: exit, ease: 'Quad.easeIn' });
        scene.tweens.add({ targets: [title, call, root.first].filter(Boolean), alpha: 0, duration: exit * 0.7 });
        scene.time.delayedCall(exit + 20, clean);
    };
    const gone = () => {
        over = true;
        resolveFlash();
    };
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, gone);
    const at = (ms: number, then: () => void) => timers.push(scene.time.delayedCall(ms, then));

    if (still) {
        root.setAlpha(0);
        tween({ targets: root, alpha: 1, duration: 200 });
        at(total, leave);
        return { flash, skip: leave };
    }

    // The wipe is still sweeping off for the first third of a second, so the strips arrive behind it.
    const start = 120;
    const second = boss ? 620 : 70;
    const land = boss ? 1050 : 430;
    const topX = top.x;
    const bottomX = bottom.x;
    top.x = topX + GAME_WIDTH + 400;
    bottom.x = bottomX - GAME_WIDTH - 400;
    tween({ targets: top, x: topX, duration: 300, delay: start, ease: 'Cubic.easeOut' });
    tween({ targets: bottom, x: bottomX, duration: 300, delay: start + second, ease: 'Cubic.easeOut' });
    // A slow drift while they are read.
    at(start + second + 310, () => {
        tween({ targets: top, x: topX - 26, duration: total });
        tween({ targets: bottom, x: bottomX + 26, duration: total });
    });
    title.setAlpha(0);
    const size = title.scale;
    at(land, () => {
        title.setAlpha(1).setScale(size * 1.7);
        tween({ targets: title, scale: size, duration: 130, ease: 'Quad.easeIn', onComplete: () => scene.cameras.main.shake(boss ? 320 : 130, boss ? 0.008 : 0.004) });
    });
    if (call) {
        const c = call.setAlpha(0);
        at(land + 170, () => {
            c.setAlpha(1).setScale(1.5);
            tween({ targets: c, scale: 1, duration: 120, ease: 'Quad.easeIn' });
        });
    }
    if (boss) {
        const king = foeSprite;
        const act = sideAnimKey(scene, foe.id, 'attack');
        const idle = sideAnimKey(scene, foe.id, 'idle');
        if (king && act && idle)
            at(land - 350, () => {
                king.play(act);
                king.chain(idle);
            });
        for (let i = 0; i < 26; i++) {
            const size = Phaser.Math.RND.pick([2, 3, 3, 4]);
            const f = scene.add.graphics({ x: Phaser.Math.Between(200, GAME_WIDTH + 300), y: Phaser.Math.Between(-500, 500) });
            f.fillStyle(Phaser.Math.RND.pick([0x0c0814, 0x1c1430, 0x2c2044]));
            for (const [x, y, w] of [[0, 0, 2], [1, 1, 4], [2, 2, 5], [3, 3, 5], [5, 4, 4], [7, 5, 4]]) f.fillRect(x * size * 2, y * size * 2, w * size * 2, size * 2);
            root.add(f);
            tween({ targets: f, x: f.x - Phaser.Math.Between(300, 900), y: f.y + Phaser.Math.Between(700, 1100), angle: Phaser.Math.Between(-140, 140), duration: Phaser.Math.Between(1500, 2300), ease: 'Sine.easeIn' });
        }
        root.bringToTop(title);
        if (call) root.bringToTop(call);
    }
    at(total - exit, leave);
    return { flash, skip: leave };
}
