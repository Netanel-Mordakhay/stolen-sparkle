import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { onInput } from '../input/Controls';
import { hasFlag, setFlag } from '../state/gameState';
import { addLabel } from '../ui/Label';
import { reducedMotion } from '../world/feel';
import { pixelArt } from '../world/nastia';

/**
 * The travel map: a drawn map of the journey with the party (or Anastasia) walking to the next place. About 2 seconds, any
 * button or a tap skips it, and each road shows it once (flag road_<a>_<b>). It only names places already reached and the
 * one ahead. TRAVEL.on = false: maps just change, as before.
 */
export const TRAVEL = { on: true };
const KEY = 'Travel';

export interface Leg {
    who: 'party' | 'her';
    from: string;
    to: string;
}

/**
 * Real Israel, from latitude and longitude: 550 px per degree north-south, 467 px per degree east-west, with Hadera as the
 * fixed point. So the towns, the coast, the Jordan and the Dead Sea all sit where they really are.
 */
const at = (lat: number, lon: number): { x: number; y: number } => ({ x: Math.round(930 + (lon - 34.92) * 467), y: Math.round(215 + (32.44 - lat) * 550) });
const COAST = [[32.72, 34.95], [32.58, 34.91], [32.44, 34.87], [32.25, 34.82], [32.07, 34.76], [31.94, 34.7], [31.82, 34.625], [31.67, 34.55], [31.5, 34.42], [31.32, 34.21], [31.2, 33.95], [31.1, 33.7], [31.05, 33.49]];
const DEAD_SEA = [[31.77, 35.5], [31.74, 35.56], [31.6, 35.57], [31.45, 35.57], [31.34, 35.53], [31.3, 35.46], [31.2, 35.47], [31.07, 35.42], [31.08, 35.37], [31.22, 35.37], [31.4, 35.38], [31.55, 35.4], [31.68, 35.45]];
const JORDAN = [[32.72, 35.57], [32.6, 35.56], [32.45, 35.58], [32.3, 35.55], [32.15, 35.57], [32.0, 35.53], [31.88, 35.55], [31.77, 35.53]];

/** In the order of the journey. Both Hadera maps are one place; Harbor Road is the bend between two. `label`: beside it, or below. */
const PLACES: { maps: string[]; name: string; x: number; y: number; label: 'l' | 'r' | 'b' }[] = [
    { maps: ['hadera_hearth', 'meadow_road'], name: 'meadow_road', ...at(32.44, 34.92), label: 'r' },
    { maps: ['gatt_gate'], name: 'gatt_gate', ...at(31.61, 34.76), label: 'l' },
    { maps: ['harbor_road'], name: 'harbor_road', ...at(31.71, 34.685), label: 'l' },
    { maps: ['port_ashdod_tavern'], name: 'port_ashdod_tavern', ...at(31.82, 34.65), label: 'l' },
    { maps: ['dusty_dunes'], name: 'dusty_dunes', ...at(31.37, 34.68), label: 'l' },
    { maps: ['pizza_oasis'], name: 'pizza_oasis', ...at(31.25, 34.79), label: 'r' },
    // Made up: north-east of Be'er Sheva, in the hills.
    { maps: ['tower_trail'], name: 'tower_trail', ...at(31.46, 35.06), label: 'b' }
];
const placeOf = (map: string) => PLACES.findIndex((p) => p.maps.includes(map));

const roadFlag = (a: number, b: number) => `road_${PLACES[Math.min(a, b)].name}_${PLACES[Math.max(a, b)].name}`;

/** The legs to show for this step of the journey, if it is a road nobody has seen yet (and marks it seen). */
export function newRoad(from: string, to: string): Leg[] {
    const [a, b] = [placeOf(from), placeOf(to)];
    if (!TRAVEL.on || a < 0 || b < 0 || a === b || hasFlag(roadFlag(a, b))) return [];
    setFlag(roadFlag(a, b));
    return [{ who: 'party', from, to }];
}

/** Plays over the (dark) caller; resolves when the next map may open. Never later than a few seconds, whatever happens. */
export function travel(scene: Phaser.Scene, legs: Leg[]): Promise<void> {
    if (!TRAVEL.on || !legs.length) return Promise.resolve();
    const mgr = scene.scene.manager;
    if (!mgr.getScene(KEY)) mgr.add(KEY, Travel, false);
    return new Promise((resolve) => {
        let over = false;
        const done = () => {
            if (over) return;
            over = true;
            if (scene.scene.isActive(KEY)) scene.scene.stop(KEY);
            resolve();
        };
        if (scene.scene.isActive('Hud')) scene.scene.sleep('Hud');
        scene.scene.launch(KEY, { legs, done });
        scene.scene.bringToTop(KEY);
        scene.time.delayedCall(legs.length * (LEG_MS + 250) + 3000, done);
    });
}

const LEG_MS = 1350;
const INK = 0x5a3d25;

class Travel extends Phaser.Scene {
    private over = false;
    private finished: () => void = () => undefined;

    constructor() {
        super(KEY);
    }

    create(data: { legs: Leg[]; done: () => void }): void {
        this.over = false;
        this.finished = data.done;
        this.drawMap(Math.max(...data.legs.flatMap((l) => [placeOf(l.from), placeOf(l.to)])), data.legs);
        playSfx(this, 'paper-open', 0.8);
        this.cameras.main.fadeIn(220, 0, 0, 0);
        onInput(this, (action) => (action === 'a' || action === 'b') && this.leave());
        this.input.once(Phaser.Input.Events.POINTER_DOWN, () => this.leave());
        void this.go(data.legs);
    }

    private leave(): void {
        if (this.over) return;
        this.over = true;
        this.cameras.main.fadeOut(200, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.finished());
    }

    private wait = (ms: number) => new Promise<void>((r) => void this.time.delayedCall(ms, r));

    private async go(legs: Leg[]): Promise<void> {
        // Everybody already on the map from the start; each leg moves its own people.
        const parties = new Map<Leg['who'], Phaser.GameObjects.Container>();
        for (const leg of legs) if (!parties.has(leg.who)) parties.set(leg.who, this.people(leg.who, PLACES[placeOf(leg.from)]));
        if (legs.length === 1 && legs[0].who === 'her') parties.set('party', this.people('party', PLACES[placeOf(legs[0].from)], 70));
        await this.wait(reducedMotion() ? 60 : 320);
        for (const leg of legs) {
            const [a, b] = [PLACES[placeOf(leg.from)], PLACES[placeOf(leg.to)]];
            const group = parties.get(leg.who)!;
            if (reducedMotion()) {
                group.setPosition(b.x, b.y);
                await this.wait(900);
                continue;
            }
            const dir = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) * 0.8 ? (b.x > a.x ? 'east' : 'west') : b.y > a.y ? 'south' : 'north';
            for (const s of group.list as Phaser.GameObjects.Sprite[]) {
                const walk = `${s.name}-walk-${dir}`;
                if (this.anims.exists(walk)) s.play(walk);
            }
            const curve = this.road(a, b, leg.who === 'her' ? 90 : 34);
            const at = { k: 0 };
            await new Promise<void>((done) => {
                this.tweens.add({
                    targets: at,
                    k: 1,
                    duration: LEG_MS,
                    ease: 'Sine.easeInOut',
                    onUpdate: () => {
                        const p = curve.getPoint(at.k);
                        group.setPosition(p.x, p.y);
                    },
                    onComplete: () => done()
                });
            });
            for (const s of group.list as Phaser.GameObjects.Sprite[]) if (this.anims.exists(`${s.name}-idle-south`)) s.play(`${s.name}-idle-south`);
            await this.wait(200);
        }
        await this.wait(120);
        this.leave();
    }

    /** Who walks: Sir Nati between the cats, or Anastasia alone. */
    private people(who: Leg['who'], at: { x: number; y: number }, beside = 0): Phaser.GameObjects.Container {
        const ids: [string, number, number][] = who === 'her' ? [['anastasia', 0, 0]] : [['grace', -62, 4], ['linux', 62, 4], ['nati', 0, 10]];
        const box = this.add.container(at.x + beside, at.y).setDepth(20);
        for (const [id, dx, dy] of ids) {
            const idle = `${id}-idle-south`;
            if (!this.anims.exists(idle)) continue;
            const s = this.add.sprite(dx, dy, this.anims.get(idle).frames[0].textureKey).setOrigin(0.5, 0.94).setScale(2.6).setName(id);
            s.play(idle);
            box.add(s);
        }
        return box;
    }

    private road(a: { x: number; y: number }, b: { x: number; y: number }, bend: number): Phaser.Curves.QuadraticBezier {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const len = Math.hypot(dx, dy) || 1;
        return new Phaser.Curves.QuadraticBezier(new Phaser.Math.Vector2(a.x, a.y), new Phaser.Math.Vector2((a.x + b.x) / 2 - (dy / len) * bend, (a.y + b.y) / 2 + (dx / len) * bend), new Phaser.Math.Vector2(b.x, b.y));
    }

    // ---------------------------------------------------------------- the drawing

    private drawMap(far: number, legs: Leg[]): void {
        this.cameras.main.setBackgroundColor('#1d130c');
        const rnd = new Phaser.Math.RandomDataGenerator(['stolen']);
        const g = this.add.graphics();
        const [l, top, r, b] = [250, 60, GAME_WIDTH - 250, GAME_HEIGHT - 60];
        // A sheet of parchment with worn edges, on its own shadow.
        const edge: Phaser.Math.Vector2[] = [];
        for (let x = l; x < r; x += 46) edge.push(new Phaser.Math.Vector2(x, top + rnd.between(-7, 7)));
        for (let y = top; y < b; y += 46) edge.push(new Phaser.Math.Vector2(r + rnd.between(-7, 7), y));
        for (let x = r; x > l; x -= 46) edge.push(new Phaser.Math.Vector2(x, b + rnd.between(-7, 7)));
        for (let y = b; y > top; y -= 46) edge.push(new Phaser.Math.Vector2(l + rnd.between(-7, 7), y));
        g.fillStyle(0x000000, 0.35).fillPoints(edge.map((p) => new Phaser.Math.Vector2(p.x + 10, p.y + 14)), true);
        g.fillStyle(0xecd9ad).fillPoints(edge, true);
        const line = (points: number[][], n: number, closed = false) => new Phaser.Curves.Spline((closed ? [...points, points[0]] : points).map(([lat, lon]) => { const p = at(lat, lon); return new Phaser.Math.Vector2(p.x, p.y); })).getPoints(n);
        // The sea: the coast slants from the north down to the south-west.
        const shore = line(COAST, 80).filter((p) => p.x > l + 12 && p.y > top + 10);
        const [first, last] = [shore[0], shore[shore.length - 1]];
        g.fillStyle(0xa9c4bd).fillPoints([...shore, new Phaser.Math.Vector2(l + 14, last.y), new Phaser.Math.Vector2(l + 14, first.y)], true);
        g.lineStyle(5, INK, 0.75).strokePoints(shore);
        g.lineStyle(3, 0x7fa39d, 0.8);
        const wave = (x: number, y: number) => g.beginPath().arc(x, y, 11, Math.PI, 0).strokePath().beginPath().arc(x + 22, y, 11, Math.PI, 0).strokePath();
        for (let i = 0; i < 26; i++) {
            const y = rnd.between(110, 900);
            const limit = shore.reduce((best, p) => (Math.abs(p.y - y) < Math.abs(best.y - y) ? p : best)).x - 70;
            if (limit > l + 60) wave(rnd.between(l + 40, limit), y);
        }
        // The Jordan runs down into the Dead Sea.
        g.lineStyle(6, 0x8fb3ab, 0.9).strokePoints(line(JORDAN, 60).filter((p) => p.y > top + 10));
        const salt = line(DEAD_SEA, 70, true);
        g.fillStyle(0xa9c4bd).fillPoints(salt, true);
        g.lineStyle(4, INK, 0.65).strokePoints(salt, true);
        g.lineStyle(3, 0x7fa39d, 0.8);
        for (const y of [640, 730, 800]) wave(1190, y);
        // Fields along the coast, sand in the south, hills down the middle and beyond the Jordan.
        g.lineStyle(4, 0x8a9a55, 0.55);
        for (const [x, y] of [[1010, 130], [1120, 150], [980, 330], [1010, 480], [910, 470], [1060, 300]]) g.lineBetween(x, y, x - 8, y - 22).lineBetween(x, y, x, y - 28).lineBetween(x, y, x + 8, y - 22);
        g.lineStyle(4, 0xb98f4e, 0.6);
        for (const [x, y] of [[660, 900], [560, 950], [760, 940], [740, 860], [980, 960], [1080, 930], [870, 965], [430, 985]]) g.beginPath().arc(x, y, 26, Math.PI * 1.1, Math.PI * 1.9).strokePath();
        g.lineStyle(4, INK, 0.4);
        for (const [x, y] of [[1110, 400], [1150, 470], [1080, 560], [1330, 420], [1400, 520], [1340, 640], [1450, 720], [1360, 830], [1500, 600], [1310, 250]]) g.lineBetween(x - 34, y, x, y - 46).lineBetween(x, y - 46, x + 34, y);
        g.lineStyle(6, INK, 0.5).strokePoints(edge, true);
        this.compass(g, 1570, 175);

        // The roads so far, dotted; the ones being walked now in red.
        const dots = (from: number, to: number, bend: number, color: number, alpha: number) => {
            for (const p of this.road(PLACES[from], PLACES[to], bend).getSpacedPoints(Math.max(6, Math.round(Math.hypot(PLACES[to].x - PLACES[from].x, PLACES[to].y - PLACES[from].y) / 24)))) g.fillStyle(color, alpha).fillCircle(p.x, p.y, 5);
        };
        const now = legs.map((leg) => [placeOf(leg.from), placeOf(leg.to), leg.who] as const);
        for (let i = 1; i <= far; i++) if (!now.some(([a, c, who]) => who === 'party' && Math.min(a, c) === i - 1 && Math.max(a, c) === i)) dots(i - 1, i, 34, INK, 0.5);
        for (const [a, c, who] of now) dots(a, c, who === 'her' ? 90 : 34, 0xb8402c, 0.85);

        const house = pixelArt(this, 'travel-house', ['....r....', '...rrr...', '..rrrrr..', '.rrrrrrr.', '.wwwwwww.', '.wwdddww.', '.wwdddww.'], { r: '#b8502f', w: '#fff6df', d: '#5a3d25' });
        const ends = new Set(now.map(([, c]) => c));
        PLACES.slice(0, far + 1).forEach((p, i) => {
            g.fillStyle(INK).fillCircle(p.x, p.y, 13).fillStyle(ends.has(i) ? 0xe0563c : 0xfff6df).fillCircle(p.x, p.y, 8);
            if (i === 0) this.add.image(p.x - 6, p.y - 22, house).setOrigin(0.5, 1).setScale(5).setAlpha(0.9);
            const [dx, dy, ox] = { l: [-108, 6, 1], r: [108, 6, 0], b: [70, 56, 0.5] }[p.label];
            const label = addLabel(this, p.x + dx, p.y + dy, t(`names.map.${p.name}`), 'prompt')
                .setOrigin(ox, 0.5)
                .setColor(ends.has(i) ? '#8c2f1c' : '#5a3d25')
                .setStroke('#ecd9ad', 8)
                .setShadow(0, 0, '#000000', 0, false, false)
                .setDepth(10);
            if (!ends.has(i)) label.setFontSize(32).setAlpha(0.85);
        });
    }

    private compass(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
        g.lineStyle(4, INK, 0.7).strokeCircle(x, y, 44);
        g.fillStyle(0xb8402c, 0.9).fillTriangle(x - 11, y, x + 11, y, x, y - 62);
        g.fillStyle(INK, 0.7).fillTriangle(x - 11, y, x + 11, y, x, y + 62);
    }
}
