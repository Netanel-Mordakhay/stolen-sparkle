import Phaser from 'phaser';
import { SCRIPTS } from '../content/content';
import type { Facing } from '../placeholder/placeholderArt';
import { hasFlag } from '../state/gameState';
import { reducedMotion } from './feel';

/**
 * The evening Anastasia plays (docs/design/player-swap.md, docs/story/nastia-chapter.md). One rule decides who the player
 * is, everywhere: `nastia_started` set and `nastia_done` not set = her, alone, in the cottage. Nothing else is saved.
 * It starts when the party takes the port's exit to the Dunes and ends there. NASTIA.on = false: the chapter never starts.
 */
export const NASTIA = { on: true };
export const HER_MAP = 'hadera_hearth';
const PORT = 'port_ashdod_tavern';
const DUNES = 'dusty_dunes';
/** The three things to find, in no order. */
const CLUES = ['nastia_clue_window', 'nastia_clue_feather', 'nastia_clue_hook'];

export function playingAsHer(): boolean {
    return hasFlag('nastia_started') && !hasFlag('nastia_done') && !hasFlag('finale_ready');
}

/** The port's exit leads to her first. Not on a save that had already been past the Dunes before the chapter existed. */
export function herChapterStarts(from: string, to: string): boolean {
    if (!NASTIA.on || from !== PORT || to !== DUNES || !hasFlag('port_arrived')) return false;
    if (['nastia_started', 'nastia_done', 'exam_week_beaten', 'seen_dusty_dunes_wadi', 'clue_tower', 'finale_ready'].some((f) => hasFlag(f))) return false;
    return ['nastia_open', 'nastia_window', 'nastia_feather', 'nastia_hook', 'nastia_conclusion'].every((id) => SCRIPTS[id]);
}

/** Where a save really belongs: inside the chapter at the cottage, right after it on the road he had taken. */
export function belongsAt(map: string): { map: string; spawn: string } | null {
    if (playingAsHer()) return map === HER_MAP ? null : { map: HER_MAP, spawn: 'from_route' };
    if (hasFlag('nastia_done') && !hasFlag('nastia_back') && !hasFlag('finale_ready') && map !== DUNES) return { map: DUNES, spawn: 'from_port' };
    return null;
}

export const allCluesFound = () => CLUES.every((f) => hasFlag(f));

interface Thing {
    type: string;
    name: string;
    x: number;
    y: number;
    props: Record<string, string | number | boolean>;
}

/** The clues that stand on no other object; added to the map after its decor, so nothing else moves. Only hers to see. */
export const HER_THINGS = [
    { type: 'inspect' as const, x: 4, y: 3, props: { script: 'nastia_feather', her: true } },
    { type: 'inspect' as const, x: 8, y: 1, props: { script: 'nastia_hook', her: true } }
];
/** Where the pigeon sits: on the garden sign. */
export const PERCH: [number, number] = [14, 15];
/** The same places, seen by her. '' = nothing to say. */
const HERS: Record<string, string> = {
    broken_window: 'nastia_window',
    cat_bowl: 'nastia_bowls',
    anastasia_note: 'nastia_mugs',
    garden_sign: 'nastia_pigeon',
    bed: '',
    home_tv: '',
    moving_in_boxes: ''
};
const CLUE_OF: Record<string, string> = { nastia_window: CLUES[0], nastia_feather: CLUES[1], nastia_hook: CLUES[2] };

/** The cottage as each of them finds it: his people, memories and triggers are not there for her, her clues not for him. */
export function seenBy(her: boolean, objects: Thing[]): Thing[] {
    if (!her) return objects.filter((o) => !o.props.her);
    return objects
        .filter((o) => !['npc', 'trainer', 'foe', 'trigger', 'blocker'].includes(o.type))
        .map((o) => {
            if (o.type === 'warp') return { ...o, type: 'blocker', props: { script: 'nastia_gate' } };
            const { memory: _none, ...props } = o.props;
            const script = String(props.script ?? '');
            return script in HERS ? { ...o, props: { ...props, script: HERS[script] } } : { ...o, props };
        });
}

const TILE = 32;

/** Draws `rows` (one letter = one pixel) once. */
export function pixelArt(scene: Phaser.Scene, key: string, rows: string[], colors: Record<string, string>): string {
    if (scene.textures.exists(key)) return key;
    const t = scene.textures.createCanvas(key, rows[0].length, rows.length)!;
    rows.forEach((row, y) =>
        [...row].forEach((c, x) => {
            if (!colors[c]) return;
            t.context.fillStyle = colors[c];
            t.context.fillRect(x, y, 1, 1);
        })
    );
    t.refresh();
    t.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}

/** One long black feather. */
export const featherArt = (scene: Phaser.Scene) =>
    pixelArt(
        scene,
        'black-feather',
        ['...............kkk', '...........kkkkbbk', '.......kkkkbbbbskk', '....kkkbbbbsssskk.', '..kkbbbsssskkkkk..', '.kbbssskkkkkk.....', '.kbskkkkkk........', '..skkk............', '.s................', 's.................'],
        { k: '#15131f', b: '#3a3654', s: '#8f8bb0' }
    );

/** The window's glass, still all over the floor under it: clear pieces with a dark rim. Anyone walks over them. */
export function brokenGlass(scene: Phaser.Scene): void {
    const colors = { k: '#24475c', b: '#8fcbe2', l: '#d8f4fc', w: '#ffffff' };
    const shapes = [
        ['......kk...', '....kkwlk..', '..kkwllbk..', '.kwlllbbbk.', 'kwllbbbbbk.', '.kkkkbbbbbk', '.....kkkkkk'],
        ['..k......', '.kwk.....', '.kwlkk...', 'kwllbbkk.', 'kllbbbbbk', '.kkkkkkk.'],
        ['...kk.', '.kkwlk', 'kwlbbk', '.kkkk.'],
        ['.kk.', 'kwlk', '.kk.']
    ].map((rows, n) => pixelArt(scene, `glass-piece-${n}`, rows, colors));
    const pieces: [number, number, number, boolean][] = [
        [0, 158, 84, false], [1, 176, 80, false], [0, 192, 87, true], [2, 168, 92, false], [1, 148, 94, true], [2, 203, 80, true], [2, 184, 97, false],
        [3, 141, 84, false], [3, 163, 101, false], [3, 197, 99, true], [3, 211, 91, false], [3, 176, 106, false], [3, 152, 104, true]
    ];
    for (const [n, x, y, flip] of pieces) scene.add.image(x, y, shapes[n]).setOrigin(0.5, 1).setFlipX(flip).setDepth(y - 6).setData('groundY', y);
}

/** Two pegs on a board: nothing on the left one, his keys on the right one. */
const hookArt = (scene: Phaser.Scene) =>
    pixelArt(
        scene,
        'peg-board',
        [
            'dddddddddddddddddddddddd',
            'dwwwwwwwwwwwwwwwwwwwwwwd',
            'dwwwwmmwwwwwwwwwwmmwwwwd',
            'dvvvvmmvvvvvvvvvvmmvvvvd',
            'dddddmmddddddddddmmddddd',
            '.....mm..........mm.....',
            '...m.mm........m.mm.....',
            '...mmmm........mmgg.....',
            '................g..g....',
            '................g..g....',
            '.................gg.....',
            '................gg.s....',
            '................g..ss...',
            '................gg.s....',
            '................g..s....',
            '................gg.ss...'
        ],
        { d: '#4a2f1d', w: '#a8733f', v: '#8a5a30', m: '#c9ced8', g: '#f0c04a', s: '#b9c0cc' }
    );

/**
 * The stack of crates on the quay: high in the middle, for a knight with his head sticking up, low at the ends, for cats.
 * One picture made of Assets' crate, standing at the near edge of their row, so whoever is behind it is half hidden.
 */
export function portCrates(scene: Phaser.Scene, crate: string): void {
    const spot = WORLD_CRATES;
    if (!scene.textures.exists(crate)) return;
    const key = 'port-crates';
    if (!scene.textures.exists(key)) {
        const img = scene.textures.get(crate).getSourceImage() as HTMLImageElement;
        const t = scene.textures.createCanvas(key, 92, 41)!;
        for (let i = 0; i < 2; i++) t.context.drawImage(img, 28 + i * 18, 0);
        for (let i = 0; i < 5; i++) t.context.drawImage(img, 1 + i * 18, 17);
        t.refresh();
        t.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    const ground = spot.y * TILE + 12;
    scene.add.image((spot.x + 0.5) * TILE, ground, key).setOrigin(0.5, 1).setDepth(ground).setData('groundY', ground);
}
const WORLD_CRATES = { x: 12, y: 11 };

/** What only she finds in the cottage, with a glint now and then on every clue still to be found. */
export class HerCottage {
    private readonly glints: { flag: string; img: Phaser.GameObjects.Image; at: number }[] = [];
    private now = 0;

    constructor(scene: Phaser.Scene, objects: Thing[]) {
        const star = pixelArt(scene, 'clue-glint', ['...w...', '...w...', '..wyw..', 'wwyyyww', '..wyw..', '...w...', '...w...'], { w: '#fff6c8', y: '#ffffff' });
        for (const o of objects) {
            const flag = CLUE_OF[String(o.props.script ?? '')];
            if (!flag) continue;
            const [x, floor] = [o.x * TILE + TILE / 2, (o.y + 1) * TILE];
            const wall = o.y === 1;
            if (o.props.script === 'nastia_feather') scene.add.image(x, floor - 8, featherArt(scene)).setOrigin(0.5, 1).setDepth(floor - 8).setData('groundY', floor - 8);
            if (o.props.script === 'nastia_hook') scene.add.image(x, floor - 11, hookArt(scene)).setOrigin(0.5, 1).setDepth(floor + 1).setData('groundY', floor);
            const img = scene.add.image(x + 8, floor - (wall ? 20 : 18), star).setDepth(150000).setAlpha(0).setData('groundY', floor + (wall ? 1 : 0));
            this.glints.push({ flag, img, at: 700 + this.glints.length * 800 });
        }
    }

    update(delta: number): void {
        this.now += delta;
        for (const g of this.glints) {
            const t = this.now - g.at;
            if (hasFlag(g.flag)) g.img.setAlpha(0);
            else if (reducedMotion()) g.img.setAlpha(0.9);
            else if (t >= 0) {
                const k = Math.sin(Math.min(1, t / 700) * Math.PI);
                g.img.setAlpha(k).setScale(0.5 + k * 0.9).setAngle(t / 12);
                if (t > 700) g.at = this.now + 1900;
            }
        }
    }
}

// ---------------------------------------------------------------- scenes she walks into

/**
 * Someone who comes into a scene on one of its lines and leaves on another. `hide`: on that line the party runs to its
 * places. Lines are keys of Story's scripts; a line that never comes is no harm (the guest leaves when the script ends).
 */
export interface Visit {
    who: string;
    map: string;
    enter: string;
    from: [number, number];
    /** A tile, or 'party': up to Sir Nati's side. */
    to: [number, number] | 'party';
    facing?: Facing;
    /** Through a door: its sound, and she fades in. */
    door?: boolean;
    leave: string;
    out: [number, number];
    carries?: 'glass';
    hide?: { on: string; nati: [number, number]; cats: [[number, number], [number, number]]; facing: Facing };
    /** The camera's point (tiles) and zoom while she's there. */
    look?: [number, number];
    zoom?: number;
}

export const VISITS: Visit[] = [
    {
        who: 'anastasia', map: 'gatt_gate', enter: 'kg_see', from: [19, 9], to: [9, 9], facing: 'west', leave: 'kg_leave', out: [21, 8],
        hide: { on: 'kg_hide', nati: [4, 8], cats: [[6, 9], [5, 7]], facing: 'south' }, look: [9.5, 10.6], zoom: 3.4
    },
    {
        who: 'anastasia', map: PORT, enter: 'ap_see', from: [20, 9], to: [20, 9], facing: 'east', leave: 'ap_leave', out: [25, 10],
        hide: { on: 'ap_hide', nati: [12, 10], cats: [[13, 10], [11, 10]], facing: 'east' }, look: [16.6, 13], zoom: 3
    },
    { who: 'anastasia', map: 'pizza_oasis', enter: 'g_again', from: [24, 4], to: 'party', door: true, leave: 'g_look', out: [4, 12], carries: 'glass' }
];
