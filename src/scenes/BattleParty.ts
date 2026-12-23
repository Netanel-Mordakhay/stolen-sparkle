import Phaser from 'phaser';
import { BATTLES, FIGHTERS, MONSTERS, MOVES, PARTY, PARTY_BATTLE, SCRIPTS, TYPES, weakSpots, type BattleDef, type MoveDef } from '../content/content';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { has, t } from '../i18n/i18n';
import { battleFeelOn, reducedMotion } from '../world/feel';
import { battleSpriteKey, placeholderCharacterKey } from '../placeholder/placeholderArt';
import { gameState, hasFlag, setFlag } from '../state/gameState';
import { getSettings } from '../state/settings';
import { playCutin, stopCutin, type CutinId } from '../ui/cutin';
import { addLabel } from '../ui/Label';
import { drawPanel } from '../ui/panel';
import { battleAreaFor, ParallaxStage, type BattleArea } from '../battle/parallax';
import {
    BATTLE_FX_JSON,
    battleFxKey,
    ENEMY_ANIMS_JSON,
    enemyAnimKey,
    MUSIC,
    portraitKey,
    STATUS_FX_JSON,
    statusFxKey,
    type BattleFxDef,
    type EnemyAnimDef,
    type EnemyAnimName,
    type StatusFxDef,
    type StatusFxName
} from '../assets/manifest';
import { playJingle, stopMusic } from '../audio/music';
import { playSfx } from '../audio/sfx';
import { fightSound, loadFightSounds } from '../battle/sounds';
import { ARROW_AT, TURN_ARROW, TURN_ARROW_ROOM, TURN_ARROW_WIDE, TurnArrow } from '../battle/turnArrow';
import { AREAS, DEPTH_25D, TIMES } from '../world/depth25d';
import { FX, isFxEffect, screenFx } from '../world/fxKit';
import { DEPTH_FX, DEPTH_PIPELINE, DepthPipeline } from '../world/depthFx';
import { PARTY_SIDE_JSON, sideAnimKey, sideDef, sideKey, turnHead, TURN_HEADS, type SideAnim, type SideAnimDef } from '../battle/sideArt';
import { BattleAtmosphere, CROW_KING_MOOD, LIGHTING, MOODS } from '../world/lighting25d';
import { FIGHT_INTRO, fightIntro } from '../battle/fightIntro';
import { CROW_KING, FallenCrown, finalPicture, finishPanels, loadCrowKing, throwThings } from '../battle/crowKing';
import { LaserDot, LASER_ROAM } from '../battle/laserDot';
import { HEAD, HOVERS, SCENE_LOOK, SceneLight, loadScene, menuArt, menuCursor, sceneArt, sceneHead, sceneLookFor, sceneReady, sizeMenuArt, stageAreaFor, type MenuArt, type StageArea, type StageSet } from '../battle/sceneLook';
import { inputMode, isHeld, onInputMode, type Action } from '../input/Controls';
import { warmUp } from '../epilogue/gate';
import { isPhone } from '../mobile/device';
import Battle, { type BattleData, type Combatant } from './Battle';

/**
 * Round 2 battle (style "party", docs/notes/plan-round2.md §5): the whole party fights together in a side view on
 * the area's own ground. The party stands on the left, the foes on the right (PARTY_LOOK.side). A portrait bar shows the turn order.
 * Each fighter gets a small menu beside them: Attack / Skills / Snack / Guard. Weak-spot icons under each foe
 * start as "?" and are revealed by a hit of that type. There is no game over (the party gets back up).
 * Numbers: content/party.yaml. Text: locales/en/party_battle.yaml, skills.yaml, battle.yaml.
 */

interface Fighter extends Combatant {
    side: 'party' | 'foe';
    sprite: Phaser.GameObjects.Sprite;
    home: { x: number; y: number };
    guarding: boolean;
    /** Foes: the types that hit them hard, which of those the party has found, and the resisted types already shown. */
    weak: string[];
    known: Set<string>;
    resistShown: Set<string>;
    icons: Phaser.GameObjects.Image[];
    tag: Phaser.GameObjects.Container | null;
    hpBar: Phaser.GameObjects.Rectangle | null;
    hpText: Phaser.GameObjects.Text | null;
    /** Foes: they have had their first turn. */
    opened?: boolean;
    /** Foes: the art id in use, when it isn't their own (the Crow King without his crown). */
    look?: string;
}

type PartyChoice =
    | { kind: 'attack'; target: Fighter }
    | { kind: 'skill'; move: string; target: Fighter }
    | { kind: 'snack' }
    | { kind: 'guard' };

/** Round 2 review switches; the earlier look stays behind each one. */
export const PARTY_LOOK = {
    /** 'left': the party on the left facing right (Netanel, 2026-12-18); 'right': the first layout. */
    side: 'left' as 'left' | 'right',
    /** Assets' side views for the party and the foes (src/battle/sideArt.ts); off = the overworld and front sprites. */
    sideArt: true,
    /** Per-fighter lines and a move-name plate instead of "X used Y!". */
    flavour: true,
    /** The 2.5D post look on the stage: tilt-shift, bloom, the area's grade, split tone and vignette. */
    post: true,
    /** The turn bar in a frame, with arrows and a NOW tag. */
    framedBar: true,
    /** Fight-specific party looks (COSTUMES; none in use: Home Front Command Alert is an armour fight, Netanel 2026-12-18). */
    costumes: true
};

/** A menu row's height: on a phone 44 points or more at 375 points of screen height, what a thumb needs. */
const ROW_H = isPhone ? 128 : 66;
/** The scene look's rows with a mouse or keys (a phone keeps the tall ones). */
const SMALL_ROW_H = 52;
/** The fighter's menu in two columns there, so the taller rows don't cover the party. */
const MENU_COLUMNS = isPhone ? 2 : 1;

/** A frame's pixels (RGBA), read in one go: pixel by pixel (getPixelAlpha) froze the start of a fight on phones. */
function framePixels(fr: Phaser.Textures.Frame): Uint8ClampedArray | null {
    try {
        const c = document.createElement('canvas');
        c.width = fr.width;
        c.height = fr.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(fr.source.image as CanvasImageSource, fr.cutX, fr.cutY, fr.width, fr.height, 0, 0, fr.width, fr.height);
        return g.getImageData(0, 0, fr.width, fr.height).data;
    } catch {
        return null;
    }
}

/** A texture frame's opaque bounds in frame pixels (cached per frame); the whole frame when it can't be read. */
const BOUNDS = new Map<string, { x: number; y: number; x2: number; y2: number }>();
function opaqueBounds(scene: Phaser.Scene, key: string, frame: string | number): { x: number; y: number; x2: number; y2: number } {
    const id = `${key}#${frame}`;
    const hit = BOUNDS.get(id);
    if (hit) return hit;
    const fr = scene.textures.getFrame(key, frame);
    let box = { x: 0, y: 0, x2: fr?.width ?? 1, y2: fr?.height ?? 1 };
    const px = fr && framePixels(fr);
    if (px) {
        let x0 = fr.width, y0 = fr.height, x1 = -1, y1 = -1;
        for (let y = 0; y < fr.height; y++)
            for (let x = 0; x < fr.width; x++) {
                if (px[(y * fr.width + x) * 4 + 3] < 40) continue;
                if (x < x0) x0 = x;
                if (y < y0) y0 = y;
                if (x > x1) x1 = x;
                if (y > y1) y1 = y;
            }
        if (x1 >= 0) box = { x: x0, y: y0, x2: x1 + 1, y2: y1 + 1 };
    }
    BOUNDS.set(id, box);
    return box;
}

/** Per foe: party side art swaps (art id) and special idles from party-side.json. */
const COSTUMES: Record<string, Record<string, { art?: string; idle?: string }>> = {};

/** Auto battle: eat below this share of HP; how long a line that waits for A stays up. */
const AUTO = { snackBelow: 0.35, readMs: 1500 };
/** Holding B: everything runs this much faster, and waiting lines move on. */
const FAST = { speed: 3, readMs: 260 };
/** Every foe's first turn is a hit that lands, except for these: the Red Dot never hits, the Crow King has his own pace. */
const FREE_START = ['red_dot', 'crow_king'];
/** The fight-start overlay goes with the other short effects (FX). */
const introOn = () => FIGHT_INTRO.enabled && FX.enabled;
/** Foes that stay for their last line and act it out (winAct) instead of fading on the last hit. */
const ACTS_OUT = ['night_siren', 'manager_gastro', 'volt_boys', 'freezing_sea_wind', 'exam_week', 'crow_king', 'water_bowl'];
/** The first fight teaches a little: whose first turn each line opens (Story: dialogue/home.yaml). */
const LESSONS: Record<string, Record<string, string>> = { water_bowl_fight: { grace: 'water_bowl_lesson_1', nati: 'water_bowl_lesson_2', water_bowl: 'water_bowl_lesson_3' } };
/** The Water Bowl, as shares of its HP: when it looks nearly empty, and when the floor gets wetter. */
const BOWL = { low: 0.4, wet: [0.85, 0.55, 0.25] };
/** Closing lines (react_after.<id>) that get a cut-in; the rest are acted by the fighter (closerAct). */
const CLOSER_CUTINS: Record<string, CutinId> = { grace_3: 'grace_judge', grace_4: 'grace_stretch', linux: 'linux_eat', nati: 'nati_sword' };
const actsOn = () => FX.enabled && !reducedMotion();
/** The party's line that closed the last fight (kept between fights). */
let lastCloser = '';
const LEFT = PARTY_LOOK.side === 'left';
/** The Water Lady's window opening, as shares of her sprite's drawn size (w, h, and its middle y). */
const WINDOW = { w: 0.62, h: 0.6, y: 0.42 };
/** The way the party faces (toward the foes): +1 right, -1 left. */
const P = LEFT ? 1 : -1;

/** Where everyone stands (feet), in PARTY order (Sir Nati, Grace, Linux). Left layout: a diagonal, Sir Nati in front. */
const PARTY_SPOTS = LEFT
    ? [
          { x: 860, y: 945 },
          { x: 690, y: 878 },
          { x: 540, y: 820 }
      ]
    : [
          { x: 1240, y: 845 },
          { x: 1440, y: 768 },
          { x: 1560, y: 905 }
      ];
const FOE_SPOTS: Record<number, { x: number; y: number }[]> = LEFT
    ? {
          1: [{ x: 1340, y: 900 }],
          2: [
              { x: 1250, y: 850 },
              { x: 1480, y: 975 }
          ],
          3: [
              { x: 1200, y: 885 },
              { x: 1390, y: 828 },
              { x: 1560, y: 985 }
          ]
      }
    : {
          1: [{ x: 560, y: 840 }],
          2: [
              { x: 660, y: 790 },
              { x: 380, y: 900 }
          ],
          3: [
              { x: 680, y: 850 },
              { x: 420, y: 770 },
              { x: 300, y: 925 }
          ]
      };
/** The area art's party spot is placed here, which puts the art's bottom edge on the screen's (120 rows × 9 = 1080). */
const PARTY_FEET_ON_ART = 936;
const PARTY_SCALE = 4.6; // overworld sprites (48 px)
const SIDE_SCALE = 6.4; // Assets' side views (64 px frames, overworld pixel size): about 1.6× the first look
const FOE_SCALE = LEFT ? 3.3 : 3; // battle sprites (96 px)
/** Overworld sheets the fallback party uses: they face the foes. */
const FACE = LEFT ? 'east' : 'west';
/** Nearer the camera (lower on screen) is a little larger. */
const depthScale = (y: number) => 0.84 + ((y - 770) / 140) * 0.16;

const TYPE_COLOR: Record<string, number> = { sharp: 0xfff0b8, fluffy: 0xffb4e4, splashy: 0x6cc8ff, silly: 0xc890ff };
const GROUND_BITS: Record<StageArea, number[]> = {
    meadow: [0x5a9a40, 0x7cc35a, 0x9c7a4a],
    harbour: [0xdce8f0, 0x9cc8e0, 0x8a7a6a],
    dunes: [0xe8c070, 0xd8a850, 0xf0d890],
    tower: [0x7a7088, 0x5a5068, 0x9a90a8],
    city: [0xc8ac88, 0xe0c8a4, 0x9c8468],
    kitchen: [0x9cd8f0, 0xd4f0fc, 0x5fa8d0] // the floor is mostly water by then
};
/** The area's time of day as a multiply tint over the ground (1 = none). */
const TIME_TINT: Record<string, number | null> = { dawn: 0xffe2d4, day: null, noon: 0xfff6e6, dusk: 0xffd2b4, night: 0x9aa4d8 };

/** The Freezing Sea Wind brings its own weather: the sunset goes cold and blue for the fight, so the wind itself reads as ice. */
const COLD: { tint: number; grade: [number, number, number]; mood: Partial<(typeof MOODS)[string]> } = {
    tint: 0xd4e4ff,
    grade: [0.9, 0.99, 1.1],
    mood: { shadow: [0.86, 0.98, 1.14], high: [0.96, 1.03, 1.12], fog: 0xcfe6ff, moteColor: 0xdceeff, bokeh: 0x9cc8ff }
};
/** A light behind a foe that would sink into its backdrop, and the rim it puts on them. */
const BACKLIGHT: Record<string, { glow: number; rim: number }> = { crow_king: { glow: 0xffb070, rim: 0xffe0a0 } };

const BANNER = { x: 360, y: 128, w: 1200, h: 124 };
/** The most lines the battle banner grows to before it pages. */
const BANNER_LINES = 3;
const CARD = { x: LEFT ? 24 : 1000, y: 984, w: 296, h: 82, gap: 10 };
const BAR_W = 100;
const CHARS_PER_SECOND = { slow: 40, normal: 80, fast: 160 };

export default class BattleParty extends Battle {
    private fighters: Fighter[] = [];
    private foes: Fighter[] = [];
    private crew: Fighter[] = [];
    private area: BattleArea = 'meadow';
    private snacks = 0;
    /** This fight's party looks (COSTUMES). */
    private costume: Record<string, { art?: string; idle?: string }> = {};
    private orderBar: Phaser.GameObjects.Container | null = null;
    private banner: Phaser.GameObjects.Graphics | Phaser.GameObjects.NineSlice;
    private targeting: { list: Fighter[]; index: number; arrow: Phaser.GameObjects.Triangle; zones: Phaser.GameObjects.Zone[]; done: (f: Fighter | null) => void } | null = null;
    private strike: BattleData['strike'];
    private glowKey = 'pb-glow';
    /** Auto battle is choosing for the party. */
    private auto = false;
    /** The rounds are running (not the opening or closing lines). */
    private fighting = false;
    private autoTag: Phaser.GameObjects.Container | null = null;
    /** Hands the open menu's choice to Auto. */
    private giveToAuto: (() => void) | null = null;
    private readFor = 0;
    /** Scripted lines the opening had no room for: the foe says them on its turns. */
    private foeLines: string[] = [];
    /** The Red Dot, drawn as a laser pointer's dot (its sprite only marks the spot). */
    private laser: LaserDot | null = null;
    /** The fight-start overlay is up: A ends it early. */
    private skipIntro: (() => void) | null = null;

    /** The Crow King's second stage (src/battle/crowKing.ts): his crown on the floor, and his angry lines with their moves. */
    private crown: FallenCrown | null = null;
    private rage: { text: string; move: string }[] = [];
    private arrow: TurnArrow | null = null;

    /** This fight is drawn as one scene (src/battle/sceneLook.ts), and its light. */
    private drawn = false;
    private set: StageSet | null = null;
    private light: SceneLight | null = null;
    /** Where the fight is: picks the bits the ground kicks up. */
    private ground: StageArea = 'meadow';
    /** Party members who have had their turn (LESSONS). */
    private taught = new Set<string>();

    constructor() {
        super('BattleParty');
    }

    preload(): void {
        const id = (this.sys.settings.data as BattleData | undefined)?.battle ?? '';
        if (BATTLES[id]?.enemies.includes('crow_king')) warmUp(); // what comes after him
        if (CROW_KING.stage2 && BATTLES[id]?.enemies.includes('crow_king')) loadCrowKing(this);
        const foes = BATTLES[id]?.enemies ?? [];
        loadFightSounds(this, foes, [...foes.flatMap((e) => MONSTERS[e]?.moves ?? []), ...(foes.includes('crow_king') ? CROW_KING.moves : [])]);
        if (sceneLookFor(id)) loadScene(this, stageAreaFor(id, gameState().map));
    }

    create(data: BattleData): void {
        this.strike = data.strike;
        this.fighters = [];
        this.foes = [];
        this.crew = [];
        this.targeting = null;
        this.orderBar = null;
        this.auto = false; // every fight starts in her hands
        this.fighting = false;
        this.autoTag = null;
        this.giveToAuto = null;
        this.readFor = 0;
        this.foeLines = [];
        this.laser = null;
        this.skipIntro = null;
        this.crown = null;
        this.rage = [];
        this.arrow = null;
        this.set = sceneLookFor(data.battle) && this.renderer.type === Phaser.WEBGL ? sceneReady(this, stageAreaFor(data.battle, gameState().map)) : null;
        this.drawn = !!this.set;
        this.taught.clear();
        this.light = null;
        super.create(data);
        onInputMode(this, () => this.showAutoTag());
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.setSpeed(1));
    }

    protected rescue(e: unknown): void {
        super.rescue(e);
        this.fighting = false;
        this.arrow?.hide();
        this.auto = false;
        this.endTargeting();
        this.closeMenu();
        this.skipIntro = null;
        this.setSpeed(1);
    }

    // ---------------------------------------------------------------- stage

    protected buildStage(): void {
        this.area = battleAreaFor(gameState().map);
        this.ground = this.drawn ? stageAreaFor(this.battleId, gameState().map) : this.area;
        this.makeGlow();
        if (this.drawn || ParallaxStage.possible(this)) {
            // The stage positions its own platform spots; this style places everyone itself.
            this.stage = new ParallaxStage(this, { enemy: { x: 0, y: 0 }, ally: { x: 0, y: 0 } }, this.area, PARTY_FEET_ON_ART, this.set, SCENE_LOOK.pixel);
            this.stage.coverTo = GAME_HEIGHT;
        } else {
            const g = this.add.graphics();
            g.fillGradientStyle(0x8fd0ff, 0x8fd0ff, 0xdff3ff, 0xdff3ff, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT * 0.62);
            g.fillGradientStyle(0x86c96a, 0x86c96a, 0x5aa843, 0x5aa843, 1).fillRect(0, GAME_HEIGHT * 0.62, GAME_WIDTH, GAME_HEIGHT * 0.38);
        }
        // The area's time of day over the ground (the UI stays clean above it).
        const foes = BATTLES[this.battleId]?.enemies ?? [];
        const cold = foes.includes('freezing_sea_wind');
        const tint = this.drawn ? null : cold ? COLD.tint : TIME_TINT[DEPTH_25D.forceTime ?? AREAS[gameState().map ?? '']?.time ?? 'day'];
        if (tint !== null && tint !== undefined) this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, tint).setOrigin(0).setBlendMode(Phaser.BlendModes.MULTIPLY).setDepth(900);
        // Item 11: the area's atmosphere on the battle ground; the Crow King gets the moodiest grade.
        const boss = foes.includes('crow_king');
        const own = boss ? CROW_KING_MOOD : MOODS[gameState().map ?? ''] ?? MOODS.meadow_road;
        const mood = this.drawn
            ? { ...own, fogA: 0, bokeh: 0, shafts: null, vignette: SCENE_LOOK.vignette, motes: 'none' as const } // the stage's own light is in its picture
            : cold
              ? { ...own, ...COLD.mood }
              : own;
        const post = PARTY_LOOK.post ? this.postLook(mood, cold ? COLD.grade : null) : false;
        new BattleAtmosphere(this, mood, 910, 820, !post);
        if (this.set && LIGHTING.motes && !reducedMotion())
            this.add
                .particles(0, 0, '__WHITE', {
                    x: { min: 0, max: GAME_WIDTH },
                    y: { min: 420, max: 900 },
                    speedX: { min: -10, max: 10 },
                    speedY: { min: -16, max: -4 },
                    lifespan: { min: 3000, max: 5200 },
                    scale: SCENE_LOOK.pixel / 4, // '__WHITE' is 4 px
                    alpha: { onUpdate: (_p: Phaser.GameObjects.Particles.Particle, _k: string, v: number) => Math.sin(v * Math.PI) * 0.5 },
                    tint: Phaser.Display.Color.HexStringToColor(this.set.light.tint).color,
                    frequency: 600,
                    maxAliveParticles: SCENE_LOOK.motes
                })
                .setDepth(912);
        if (LIGHTING.on && LIGHTING.grade && !post) this.stage?.setVignette(Math.min(1, mood.vignette * 0.9), 0.78);
        this.buildTextBox();
        // Battle's 1-on-1 pieces still exist (some shared helpers touch them), hidden.
        this.enemySprite = this.add.sprite(-500, -500, '__DEFAULT').setVisible(false);
        this.allySprite = this.add.image(-500, -500, '__DEFAULT').setVisible(false);
        const none = { show: () => undefined, hide: () => undefined, setHp: () => Promise.resolve() };
        this.allyPanel = none;
        this.enemyPanel = none;
    }

    /**
     * The overworld's 2.5D post look on the stage (not the UI): a sharp band at the fighters' feet with the sky and the
     * near edge softened, bloom, the area's time-of-day grade, the mood's split tone and its vignette.
     */
    private postLook(mood: (typeof MOODS)[string], grade: [number, number, number] | null): boolean {
        if (!this.stage || !DEPTH_FX.enabled) return false;
        const renderer = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
        if (this.renderer.type !== Phaser.WEBGL) return false;
        if (!renderer.pipelines.has(DEPTH_PIPELINE)) renderer.pipelines.addPostPipeline(DEPTH_PIPELINE, DepthPipeline);
        const pipe = this.stage.setPost<DepthPipeline>(DEPTH_PIPELINE);
        if (!pipe) return false;
        if (this.drawn) {
            // Crisp: no blur, hardly any bloom, and the picture's own colours (the cold wind alone brings its weather).
            pipe.tiltShift = { band: 1, fade: 1, blur: 0 };
            pipe.bloomK = SCENE_LOOK.bloom;
            pipe.grade = grade;
            pipe.vignette = mood.vignette;
            return true;
        }
        pipe.focus = 0.8;
        pipe.tiltShift = { band: 0.2, fade: 0.32, blur: DEPTH_FX.tiltShift.blur };
        pipe.grade = grade ?? TIMES[DEPTH_25D.forceTime ?? AREAS[gameState().map ?? '']?.time ?? 'day']?.grade ?? null;
        if (LIGHTING.on && LIGHTING.grade) {
            pipe.split = { shadow: mood.shadow, high: mood.high };
            pipe.vignette = Math.min(0.9, mood.vignette * 0.85);
        }
        return true;
    }

    /** The move's name on a small plate over the one using it (party gold, foes red), gone in a moment. */
    private movePlate(user: Fighter, name: string, type: string): void {
        const label = addLabel(this, 0, 0, name, 'option').setOrigin(0.5).setFontSize(34).setStroke('#120c18', 6);
        const w = label.width + 56;
        // Sized to its text and kept whole on screen.
        let x = user.home.x;
        // Foes: above their name tag; the party: above the head.
        let over = user.side === 'foe' && user.tag ? user.tag.y - 84 : this.headY(user) - 44;
        // Clear of the turn arrow: over the party's, beside a foe's (no room above it).
        if (this.arrow && !(this.drawn && ARROW_AT[user.id])) {
            const tip = this.overHead(user);
            if (user.side === 'party') over = tip.y - TURN_ARROW_ROOM - 28;
            else {
                const aside = TURN_ARROW_WIDE / 2 + w / 2 + 12;
                x = tip.x + (tip.x + aside + w / 2 > GAME_WIDTH - 20 ? -aside : aside);
                over = tip.y - 36;
            }
        }
        x = Phaser.Math.Clamp(x, w / 2 + 20, GAME_WIDTH - w / 2 - 20);
        const y = Math.max(BANNER.y + this.bannerH + 40, over);
        const h = 58;
        const g = this.add.graphics();
        const frame = this.drawn ? menuArt(this, user.side === 'party' ? 'active' : 'foe', -w / 2, -h / 2, w, h) : null;
        if (!frame) {
            g.fillStyle(user.side === 'party' ? 0x24345a : 0x5a2430, 0.92).fillRoundedRect(-w / 2, -h / 2, w, h, 12);
            g.lineStyle(3, user.side === 'party' ? 0xffd35c : 0xf08070, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
        }
        g.fillStyle(TYPE_COLOR[type] ?? 0xffffff, 1).fillRect(-w / 2 + 12, h / 2 - (frame ? 12 : 8), w - 24, 3);
        const c = this.add.container(x, y, [...(frame ? [frame] : []), g, label]).setDepth(1990).setAlpha(0);
        const still = reducedMotion();
        if (!still) c.setScale(0.7);
        this.tweens.add({ targets: c, alpha: 1, scale: 1, y: y - 10, duration: 160, ease: 'Back.easeOut' });
        this.tweens.add({ targets: c, alpha: 0, y: y - 30, delay: 1150, duration: 260, onComplete: () => c.destroy() });
    }

    /** A menu box: the game's rounded panel, or the scene look's solid frame. */
    private panel(x: number, y: number, w: number, h: number, alpha?: number, art: MenuArt = 'panel'): Phaser.GameObjects.Graphics | Phaser.GameObjects.NineSlice {
        return this.drawn ? menuArt(this, art, x, y, w, h) : drawPanel(this.add.graphics(), x, y, w, h, alpha);
    }

    /** The foe's art now: its own, without his crown, at the scene's pixel size, or nearly empty. */
    private foeArt(f: Fighter): string {
        if (f.id === 'water_bowl' && f.hp <= f.maxHp * BOWL.low) return 'water_bowl_low';
        return f.look ?? (this.drawn ? sceneArt(f.id) : f.id);
    }

    /** How tall someone is drawn: the scene look measures the body, the old one its whole picture. */
    private tall(f: Fighter): number {
        if (!this.drawn) return f.sprite.displayHeight;
        const key = sideKey(f.side === 'party' ? this.artOf(f.id) : this.foeArt(f), 'idle');
        const box = opaqueBounds(this, this.textures.exists(key) ? key : f.sprite.texture.key, 0);
        return (box.y2 - box.y) * SCENE_LOOK.pixel;
    }

    /** Where the turn arrow points: just over a head, or over a foe's name, wherever they have run or been knocked to. */
    private overHead(f: Fighter): { x: number; y: number } {
        const s = f.sprite;
        if (f.side === 'party') {
            const ahead = f.id === 'nati' ? 0 : this.tall(f) * 0.22; // a cat's head is at the front
            return { x: s.x + P * ahead, y: s.y - this.tall(f) - 10 };
        }
        const beside = this.drawn ? ARROW_AT[f.id] : undefined;
        if (beside) return { x: s.x + beside.x, y: s.y + beside.y };
        const name = { x: f.tag?.x ?? s.x, y: (f.tag?.y ?? s.y - this.tall(f)) - 52 };
        if (this.laser) {
            // The dot runs about without its name.
            const { x, y } = this.laser.at;
            return { x, y: Math.abs(x - name.x) < 190 ? Math.min(y - 34, name.y) : y - 34 };
        }
        return { x: name.x + s.x - f.home.x, y: name.y + s.y - f.home.y };
    }

    /** The message banner sits at the top (the ground fills the bottom of the screen). */
    protected buildTextBox(): void {
        this.banner = (this.drawn ? menuArt(this, 'panel', BANNER.x, BANNER.y, BANNER.w, BANNER.h) : this.add.graphics()).setDepth(2000);
        this.message = addLabel(this, BANNER.x + 44, BANNER.y + 26, '', 'dialogue').setWordWrapWidth(BANNER.w - 120).setDepth(2001);
        this.nextMarker = this.add.triangle(0, 0, 0, 0, 24, 0, 12, 16, 0xf6f1e7).setVisible(false).setDepth(2001);
        this.bannerLines = 0;
        this.fitMessageBox(2);
        this.banner.setVisible(false); // no empty box while everyone walks on
    }

    /** Lines shown in the banner now (it grows to fit them: Netanel's bug B1). */
    private bannerLines = 0;
    private markerBob: Phaser.Tweens.Tween | null = null;

    /** The banner grows to fit up to BANNER_LINES lines (at least its usual two-line size); longer text pages. */
    protected fitMessageBox(lines: number): void {
        const n = Phaser.Math.Clamp(lines, this.drawn ? 1 : 2, BANNER_LINES);
        if (n === this.bannerLines) return;
        this.bannerLines = n;
        const keep = this.message.text;
        this.message.setText(Array(n).fill('Mg').join('\n')); // i18n-ignore: a measuring sample, never shown
        const h = Math.max(this.drawn ? 0 : BANNER.h, 26 + this.message.height + 22);
        this.message.setText(keep);
        this.bannerH = h;
        if (this.banner instanceof Phaser.GameObjects.Graphics) drawPanel(this.banner.clear(), BANNER.x, BANNER.y, BANNER.w, h, 0.8);
        else sizeMenuArt(this.banner, BANNER.w, h);
        const my = BANNER.y + h - 34;
        this.markerBob?.remove();
        this.nextMarker.setPosition(BANNER.x + BANNER.w - 46, my);
        this.markerBob = this.tweens.add({ targets: this.nextMarker, y: my + 8, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }

    /** The banner's height now. */
    private bannerH = BANNER.h;

    protected messageMaxLines(): number {
        return BANNER_LINES;
    }

    /** Light behind a dark foe, and a bright edge round it. */
    private backlight(f: Fighter): void {
        if (this.drawn) return; // SceneLight does it
        const look = BACKLIGHT[f.id];
        if (!look) return;
        const s = f.sprite;
        if (this.stage && this.textures.exists(this.glowKey)) {
            const glow = this.add.image(f.home.x, f.home.y - s.displayHeight * 0.42, this.glowKey).setBlendMode(Phaser.BlendModes.ADD).setTint(look.glow).setAlpha(0).setDisplaySize(620, 560);
            this.stage.addBehindActors(glow);
            this.tweens.add({ targets: glow, alpha: 0.75, duration: 900, delay: 300 });
        }
        if (this.renderer.type === Phaser.WEBGL && s.preFX) {
            s.preFX.setPadding(16);
            s.preFX.addGlow(look.rim, 3, 0, false);
        }
    }

    /** A soft round light, for hit flashes (additive). */
    private makeGlow(): void {
        if (this.textures.exists(this.glowKey)) return;
        const size = 256;
        const tex = this.textures.createCanvas(this.glowKey, size, size);
        if (!tex) return;
        const ctx = tex.getContext();
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        tex.refresh();
    }

    // ---------------------------------------------------------------- the fighters

    private makeFighter(id: string, side: 'party' | 'foe', home: { x: number; y: number }, hpScale: number): Fighter {
        const def = side === 'party' ? FIGHTERS[id] : MONSTERS[id];
        const name = side === 'party' ? t(`names.${id}`) : t(`monsters.${id}.name`);
        const base = this.combatant(id, def, name);
        const hp = Math.round(def.stats.hp * hpScale);
        let sprite: Phaser.GameObjects.Sprite;
        const px = this.drawn ? SCENE_LOOK.pixel : 0;
        const k = depthScale(home.y);
        const art = side === 'party' ? this.artOf(id) : px ? sceneArt(id) : id;
        const sideIdle = PARTY_LOOK.sideArt ? sideAnimKey(this, art, 'idle') : null;
        if (side === 'party' && sideIdle) {
            // Side views face east (made for the left layout); feet on row 49 of 64.
            const feet = (sideDef(this, art, 'idle')?.feet_row ?? 49) / 64;
            // The cats a touch larger, so they read next to Sir Nati.
            const cat = id === 'nati' ? 1 : 1.15;
            sprite = this.add.sprite(home.x, home.y, sideKey(art, 'idle'), 0).setOrigin(0.5, feet).setScale(px || SIDE_SCALE * k * cat).setFlipX(!LEFT);
            sprite.setData('side', true);
            this.playParty(sprite, id, 'idle');
        } else if (side === 'party') {
            const key = this.textures.exists(`${id}-idle-${FACE}`) ? `${id}-idle-${FACE}` : placeholderCharacterKey(id, FACE);
            sprite = this.add.sprite(home.x, home.y, key).setOrigin(0.5, 42 / 48).setScale(PARTY_SCALE * k);
            this.playParty(sprite, id, 'idle');
        } else if (sideIdle) {
            // Foe side views face west (made for the left layout), feet on the frame's bottom like the fronts.
            sprite = this.add.sprite(home.x, home.y, sideKey(art, 'idle'), 0).setOrigin(0.5, px ? this.feetRow(art) : 1).setScale(px || FOE_SCALE * k).setFlipX(!LEFT);
            sprite.setData('side', true);
        } else {
            sprite = this.add.sprite(home.x, home.y, battleSpriteKey(this, id, 'front')).setOrigin(0.5, 1).setScale(FOE_SCALE * k).setFlipX(!LEFT);
        }
        sprite.setData('baseScale', { x: sprite.scaleX, y: sprite.scaleY });
        const f: Fighter = {
            ...base,
            hp,
            maxHp: hp,
            side,
            sprite,
            home: { ...home },
            guarding: false,
            weak: side === 'foe' ? weakSpots(id, def.type) : [],
            known: new Set(),
            resistShown: new Set(),
            icons: [],
            tag: null,
            hpBar: null,
            hpText: null
        };
        return f;
    }

    /** Where a foe's feet are in its frame, as a share of the height (most stand well above the frame's bottom). */
    private feetRow(id: string): number {
        const key = sideKey(id, 'idle');
        return (opaqueBounds(this, key, 0).y2 + (HOVERS[id] ?? 0)) / this.textures.getFrame(key, 0).height;
    }

    private playParty(s: Phaser.GameObjects.Sprite, id: string, kind: 'idle' | 'walk'): void {
        if (s.getData('side')) {
            // A costume's own idle (Grace asleep, Linux in his box), else the usual one.
            const special = this.costume[id]?.idle;
            if (special && this.playSpecialIdle(s, id, special)) return;
            const idle = sideAnimKey(this, this.artOf(id), 'idle');
            if (idle) s.play(idle, true);
            return;
        }
        const key = `${id}-${kind}-${FACE}`;
        if (this.anims.exists(key)) s.play(key, true);
        else if (this.anims.exists(`${id}-idle-${FACE}`)) s.play(`${id}-idle-${FACE}`, true);
    }

    /**
     * A side-view pose for a party member (attack, hurt, guard, snack, victory). Resolves on its hit frame (or the end);
     * attack and hurt go back to idle afterwards, the rest hold their last frame. Null without side art.
     */
    private partyPose(f: Fighter, anim: SideAnim): Promise<void> | null {
        const s = f.sprite;
        const def = s.getData('side') ? sideDef(this, this.artOf(f.id), anim) : null;
        const key = def ? sideAnimKey(this, this.artOf(f.id), anim) : null;
        if (!def || !key || !s.active) return null;
        if (reducedMotion()) return Promise.resolve();
        s.off(Phaser.Animations.Events.ANIMATION_UPDATE);
        s.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
        s.play(key);
        if (anim === 'attack' || anim === 'hurt') {
            s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.active && f.hp > 0 && this.playParty(s, f.id, 'idle'));
        }
        const hitAt = def.hitFrame ?? def.frames - 1;
        return new Promise((resolve) => {
            let done = false;
            const go = () => {
                if (!done) {
                    done = true;
                    resolve();
                }
            };
            s.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_a: unknown, frame: Phaser.Animations.AnimationFrame) => frame.index - 1 >= hitAt && go());
            s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, go);
            this.time.delayedCall((def.frames / def.fps) * 1000 + 300, go);
        });
    }

    /** The side-art id for a party member in this fight (Sir Nati in pyjamas for Home Front Command Alert). */
    private artOf(id: string): string {
        return this.costume[id]?.art ?? id;
    }

    /**
     * A special idle from party-side.json (an extra anim beside the usual six): plays once, then loops from `loopFrom`
     * (Grace lies down, then sleeps) or loops whole (Linux in his box). False when the art is missing.
     */
    private playSpecialIdle(s: Phaser.GameObjects.Sprite, id: string, anim: string): boolean {
        const d = (this.cache.json.get(PARTY_SIDE_JSON.key) as Record<string, Record<string, SideAnimDef & { loopFrom?: number }>> | undefined)?.[id]?.[anim];
        const key = sideKey(id, anim as SideAnim);
        if (!d?.frames || !this.textures.exists(key)) return false;
        const loopKey = `${key}-loop`;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: d.frames - 1 }), frameRate: d.fps, repeat: d.loop ? -1 : 0 });
        if (d.loopFrom !== undefined && !this.anims.exists(loopKey))
            this.anims.create({ key: loopKey, frames: this.anims.generateFrameNumbers(key, { start: d.loopFrom, end: d.frames - 1 }), frameRate: d.fps, repeat: -1 });
        // Already lying down (back from an attack): straight to the loop.
        if (d.loopFrom !== undefined && s.getData('specialDone')) {
            s.play(loopKey, true);
            return true;
        }
        s.play(key, true);
        if (d.loopFrom !== undefined)
            s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
                s.setData('specialDone', true);
                if (s.active && s.anims.currentAnim?.key === key) s.play(loopKey);
            });
        return true;
    }

    /** A foe's own animation (Assets' enemy-anims.json); null when it has none. Resolves on the hit frame. */
    private foeAnim(f: Fighter, anim: EnemyAnimName): Promise<void> | null {
        if (!battleFeelOn('enemyIdle')) return null;
        const s = f.sprite;
        let def: { frames: number; fps: number; loop?: boolean; hitFrame?: number } | undefined;
        let key: string;
        if (s.getData('side')) {
            // Round 2 side views (idle / attack / hurt).
            const art = this.foeArt(f);
            const side = anim === 'taunt' ? null : sideDef(this, art, anim);
            if (!side || !s.active) return null;
            def = side;
            key = sideAnimKey(this, art, anim as SideAnim) ?? '';
        } else {
            def = (this.cache.json.get(ENEMY_ANIMS_JSON.key) as Record<string, Record<string, EnemyAnimDef>> | undefined)?.[f.id]?.[anim];
            key = enemyAnimKey(f.id, anim);
            if (!def?.frames || !this.textures.exists(key) || !s.active) return null;
            if (!this.anims.exists(key)) {
                this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: def.loop ? -1 : 0 });
            }
        }
        if (!key) return null;
        if (reducedMotion() && anim !== 'idle') return Promise.resolve();
        s.off(Phaser.Animations.Events.ANIMATION_UPDATE);
        s.off(Phaser.Animations.Events.ANIMATION_COMPLETE);
        s.play(key);
        if (anim === 'idle') return Promise.resolve();
        s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
            if (s.active && f.hp > 0) this.foeAnim(f, 'idle');
        });
        const d = def;
        const hitAt = d.hitFrame ?? 0;
        return new Promise((resolve) => {
            let done = false;
            const go = () => {
                if (!done) {
                    done = true;
                    resolve();
                }
            };
            if (hitAt <= 0) return go();
            s.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_a: unknown, frame: Phaser.Animations.AnimationFrame) => frame.index - 1 >= hitAt && go());
            s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, go);
            this.time.delayedCall((d.frames / d.fps) * 1000 + 400, go);
        });
    }

    /** The banner's inner bottom: battle text pages rather than draw below it. */
    /**
     * Name and HP bar over a foe, weak-spot icons at its feet. Placed from the idle clip's real drawn top and the
     * sprite's centre (opaque pixels, not the frame), so it sits just above the head for every foe, wide or tall (Netanel's bug B2).
     */
    private buildFoeTag(f: Fighter): void {
        const s = f.sprite;
        const box = opaqueBounds(this, s.texture.key, s.frame.name);
        const frameW = s.frame.width;
        const frameH = s.frame.height;
        // The sprite's origin is (0.5, 1) at home; flipX mirrors the columns.
        const left = s.flipX ? frameW - box.x2 : box.x;
        const right = s.flipX ? frameW - box.x : box.x2;
        const cx = f.home.x + ((left + right) / 2 - frameW / 2) * s.scaleX;
        // The highest any idle frame reaches: some foes' frames rise (Exam Week's "?" bubble, the Night Siren).
        // Read from the idle sheet, as the clip itself starts later.
        const key = s.texture.key;
        const frames = key.endsWith('-idle') ? s.texture.getFrameNames() : [];
        const topRow = Math.min(box.y, ...frames.map((name) => opaqueBounds(this, key, name).y));
        const headY = f.home.y - (frameH * s.originY - topRow) * s.scaleY;
        const top = Math.max(BANNER.y + BANNER.h + 50, headY - 22);
        const c = this.add.container(cx, top).setDepth(1500);
        const name = addLabel(this, 0, -30, f.name, 'small').setOrigin(0.5).setFontSize(28).setStroke('#120c18', 6);
        const back = this.drawn ? menuArt(this, 'empty', -114, -10, 228, 21) : this.add.rectangle(-110, 0, 220, 14, 0x120c18, 0.85).setOrigin(0, 0.5).setStrokeStyle(2, 0xf6f1e7, 0.6);
        const bar = this.add.rectangle(-108, 0, 216, 10, 0xe8584a).setOrigin(0, 0.5);
        c.add([name, back, bar]);
        this.dressBar(c, bar, 'foeHp');
        f.tag = c;
        f.hpBar = bar;
        // Weak spots: one icon per weak type, "?" until a hit of that type reveals it.
        const icons = this.textures.exists('weak-icons');
        const n = f.weak.length;
        f.icons = f.weak.map((_, i) => {
            const x = f.home.x + (i - (n - 1) / 2) * 56;
            const img = icons ? this.add.image(x, f.home.y + 40, 'weak-icons', 4) : this.add.image(x, f.home.y + 40, '__WHITE').setDisplaySize(36, 36).setTint(0x404040);
            return img.setScale(icons ? 4 : 1).setDepth(1500);
        });
        void s;
    }

    private refreshFoeBar(f: Fighter): Promise<void> {
        if (!f.hpBar) return Promise.resolve();
        if (f.id === 'water_bowl') this.stage?.setWet(BOWL.wet.filter((share) => f.hp <= f.maxHp * share).length);
        const w = Math.max(0, (216 * f.hp) / f.maxHp);
        return this.tween({ targets: f.hpBar, width: w, duration: 300, ease: 'Quad.easeOut' });
    }

    /** The party's HP cards, bottom right. */
    private buildCards(): void {
        if (this.drawn) return this.buildBlock();
        this.crew.forEach((f, i) => {
            const x = CARD.x + i * (CARD.w + CARD.gap);
            const c = this.add.container(x, CARD.y).setDepth(1800);
            const g = drawPanel(this.add.graphics(), 0, 0, CARD.w, CARD.h, 0.82);
            const face = this.textures.exists(portraitKey(f.id)) ? this.add.image(44, CARD.h / 2, portraitKey(f.id)).setDisplaySize(62, 62) : null;
            const name = addLabel(this, 86, 8, f.name, 'small').setFontSize(26);
            const back = this.add.rectangle(86, 60, BAR_W + 4, 12, 0x120c18).setOrigin(0, 0.5).setStrokeStyle(2, 0xf6f1e7, 0.5);
            const bar = this.add.rectangle(88, 60, BAR_W, 8, 0x7ed36a).setOrigin(0, 0.5);
            const nums = addLabel(this, CARD.w - 12, 46, t('battle.hp_numbers', { hp: f.hp, max: f.maxHp }), 'small').setOrigin(1, 0).setFontSize(22);
            c.add([g, ...(face ? [face] : []), name, back, bar, nums]);
            f.tag = c;
            f.hpBar = bar;
            f.hpText = nums;
        });
    }

    /** The scene look: everybody in one tidy block on the party's own side, with their pixel heads. */
    private buildBlock(): void {
        const w = 306;
        const h = HEAD + 18;
        const x0 = 24;
        const y0 = GAME_HEIGHT - h - 12;
        menuArt(this, 'panel', x0, y0, w * this.crew.length + 12, h).setDepth(1800);
        this.crew.forEach((f, i) => {
            const c = this.add.container(x0 + 6 + i * w, y0).setDepth(1801);
            const mark = menuArt(this, 'row', 4, 5, w - 8, h - 10).setVisible(false);
            const face = sceneHead(this, f.id, 10, 9);
            const name = addLabel(this, 92, 9, f.name, 'small').setFontSize(26);
            const back = menuArt(this, 'empty', 90, 51, BAR_W + 12, 21);
            const bar = this.add.rectangle(96, 61, BAR_W, 8, 0x7ed36a).setOrigin(0, 0.5);
            const nums = addLabel(this, 210, 61, t('battle.hp_numbers', { hp: f.hp, max: f.maxHp }), 'small').setOrigin(0, 0.5).setFontSize(22);
            c.add([mark, ...(face ? [face] : []), name, back, bar, nums]);
            this.dressBar(c, bar, 'hp');
            c.setData('mark', mark);
            f.tag = c;
            f.hpBar = bar;
            f.hpText = nums;
        });
    }

    /** The scene look's health bar: the drawn one follows the plain rectangle, which the tweens move. */
    private dressBar(c: Phaser.GameObjects.Container, bar: Phaser.GameObjects.Rectangle, art: 'hp' | 'foeHp'): void {
        if (!this.drawn) return;
        const full = menuArt(this, art, bar.x - 6, bar.y - 10, bar.width + 12, 21);
        const low = art === 'hp' ? menuArt(this, 'low', bar.x - 6, bar.y - 10, bar.width + 12, 21) : null;
        const most = bar.width;
        bar.setVisible(false);
        c.add(low ? [full, low] : [full]);
        const follow = () => {
            if (!c.active) return;
            const scarce = !!low && bar.width <= most * 0.25;
            for (const o of [full, low]) if (o) sizeMenuArt(o.setVisible(bar.width > 1 && (o === low) === scarce), bar.width + 12, 21);
        };
        follow();
        this.events.on(Phaser.Scenes.Events.POST_UPDATE, follow);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.POST_UPDATE, follow));
    }

    private refreshCard(f: Fighter): Promise<void> {
        if (!f.hpBar) return Promise.resolve();
        f.hpText?.setText(t('battle.hp_numbers', { hp: f.hp, max: f.maxHp }));
        const share = f.hp / f.maxHp;
        f.hpBar.setFillStyle(share > 0.5 ? 0x7ed36a : share > 0.2 ? 0xf2c14e : 0xe8584a);
        return this.tween({ targets: f.hpBar, width: Math.max(0, BAR_W * share), duration: 300, ease: 'Quad.easeOut' });
    }

    private refresh(f: Fighter): Promise<void> {
        return f.side === 'party' ? this.refreshCard(f) : this.refreshFoeBar(f);
    }

    /** Highlights whose turn it is on the cards. */
    private markActive(active: Fighter | null): void {
        if (this.drawn) {
            for (const f of this.crew) {
                f.tag?.setAlpha(f.hp > 0 ? 1 : 0.55);
                (f.tag?.getData('mark') as Phaser.GameObjects.NineSlice | undefined)?.setVisible(f === active);
            }
            return;
        }
        for (const f of this.crew) f.tag?.setAlpha(f.hp > 0 ? 1 : 0.55).setY(CARD.y - (f === active ? 14 : 0));
    }

    // ---------------------------------------------------------------- turn order bar

    private drawOrder(now: Fighter, upcoming: Fighter[]): void {
        if (this.drawn) return this.drawOrderHeads(now, upcoming);
        if (PARTY_LOOK.framedBar) return this.drawOrderFramed(now, upcoming);
        this.orderBar?.destroy();
        const list = [now, ...upcoming.filter((f) => f.hp > 0)].slice(0, 7);
        const size = 76;
        const gap = 14;
        const w = list.length * (size + gap) - gap;
        const c = this.add.container(GAME_WIDTH / 2 - w / 2, 22).setDepth(2100);
        list.forEach((f, i) => {
            const big = i === 0;
            const s = big ? size + 14 : size;
            const x = i * (size + gap) + (big ? -7 : 0);
            const y = big ? -4 : 6;
            const frame = this.add.graphics();
            frame.fillStyle(f.side === 'party' ? 0x24345a : 0x5a2430, 0.92).fillRoundedRect(x, y, s, s, 12);
            frame.lineStyle(big ? 5 : 3, big ? 0xffd35c : 0xf6f1e7, big ? 1 : 0.5).strokeRoundedRect(x, y, s, s, 12);
            c.add(frame);
            let face: Phaser.GameObjects.Image;
            if (f.side === 'party' && this.textures.exists(portraitKey(f.id))) {
                face = this.add.image(x + s / 2, y + s / 2, portraitKey(f.id)).setDisplaySize(s - 10, s - 10);
            } else {
                face = this.add.image(x + s / 2, y + s / 2 + 4, f.sprite.texture.key, 0).setDisplaySize(s + 6, s + 6).setFlipX(f.side === 'foe');
            }
            c.add(face);
            if (i > 0 && f.side === 'foe') frame.setAlpha(0.9);
        });
        this.orderBar = c;
    }

    /** The scene look: the pixel heads in their own small frames, NOW under the first. */
    private drawOrderHeads(now: Fighter, upcoming: Fighter[]): void {
        this.orderBar?.destroy();
        const list = [now, ...upcoming.filter((f) => f.hp > 0)].slice(0, 7);
        const gap = 24;
        const c = this.add.container(Math.round(GAME_WIDTH / 2 - (list.length * (HEAD + gap) + 8) / 2), 14).setDepth(2100);
        list.forEach((f, i) => {
            const x = i * (HEAD + gap) + (i ? 16 : 0);
            if (i === 0) c.add(this.add.rectangle(x - 4, -4, HEAD + 8, HEAD + 8, 0xffd35c).setOrigin(0));
            const head = sceneHead(this, f.look ?? f.id, x, 0);
            if (head) c.add(head);
            if (i === 0) c.add(addLabel(this, x + HEAD / 2, HEAD + 3, t('battle.party.now'), 'small').setOrigin(0.5, 0).setFontSize(20).setColor('#ffd35c').setStroke('#120c18', 6));
            else c.add(this.add.triangle(x - gap / 2 - (i === 1 ? 4 : 0), HEAD / 2, 0, 0, 9, 8, 0, 16, 0xf6f1e7, i === 1 ? 0.95 : 0.6));
        });
        this.orderBar = c;
    }

    /** The turn bar as an order: a frame, NOW under the one acting, small arrows leading to who's next. */
    private drawOrderFramed(now: Fighter, upcoming: Fighter[]): void {
        this.orderBar?.destroy();
        const list = [now, ...upcoming.filter((f) => f.hp > 0)].slice(0, 7);
        const big = 74;
        const size = 56;
        const gap = 34;
        const w = big + (list.length - 1) * (size + gap) + gap - 4;
        const x0 = GAME_WIDTH / 2 - w / 2;
        const c = this.add.container(x0, 10).setDepth(2100);
        const pad = 14;
        c.add(drawPanel(this.add.graphics(), -pad, -4, w + pad * 2, big + 30, 0.78));
        let x = 0;
        list.forEach((f, i) => {
            const s = i === 0 ? big : size;
            const y = i === 0 ? 4 : 4 + (big - size) / 2;
            const ring = this.add.graphics();
            ring.fillStyle(f.side === 'party' ? 0x24345a : 0x5a2430, 0.95).fillRoundedRect(x, y, s, s, 10);
            ring.lineStyle(i === 0 ? 5 : 3, i === 0 ? 0xffd35c : f.side === 'party' ? 0xd8b868 : 0xd86a5a, i === 0 ? 1 : 0.75).strokeRoundedRect(x, y, s, s, 10);
            c.add(ring);
            const head = turnHead(this, f.look ?? f.id);
            let face: Phaser.GameObjects.Image;
            if (head !== null) face = this.add.image(x + s / 2, y + s / 2, TURN_HEADS.key, head).setDisplaySize(s - 6, s - 6);
            else if (f.side === 'party' && this.textures.exists(portraitKey(f.id))) face = this.add.image(x + s / 2, y + s / 2, portraitKey(f.id)).setDisplaySize(s - 8, s - 8);
            else face = this.add.image(x + s / 2, y + s / 2 + 4, f.sprite.texture.key, 0).setDisplaySize(s + 4, s + 4);
            c.add(face);
            if (i > 0) face.setAlpha(0.92);
            if (i === 0) c.add(addLabel(this, x + s / 2, y + s, t('battle.party.now'), 'small').setOrigin(0.5, 0).setFontSize(18).setColor('#ffd35c').setStroke('#120c18', 5));
            x += s + gap;
            // An arrow to the next one.
            if (i < list.length - 1) {
                const ax = x - gap / 2;
                const ay = 4 + big / 2;
                c.add(this.add.triangle(ax, ay, 0, 0, 12, 9, 0, 18, 0xf6f1e7, i === 0 ? 0.95 : 0.55));
            }
        });
        this.orderBar = c;
    }

    // ---------------------------------------------------------------- flow

    protected async run(): Promise<void> {
        const def = BATTLES[this.battleId] ?? { enemies: [] };
        const foeIds = def.enemies.filter((id) => MONSTERS[id]).slice(0, 3);
        if (!foeIds.length) return;
        this.costume = (PARTY_LOOK.costumes && foeIds.map((id) => COSTUMES[id]).find(Boolean)) || {};
        const hpScale = def.foe_hp ?? (foeIds.length === 1 ? PARTY_BATTLE.foe_hp.solo : PARTY_BATTLE.foe_hp.group);
        const spots = (this.drawn && SCENE_LOOK.foes[foeIds.length]) || FOE_SPOTS[foeIds.length];
        const places = this.drawn ? SCENE_LOOK.party : PARTY_SPOTS;
        this.foes = foeIds.map((id, i) => this.makeFighter(id, 'foe', spots[i], hpScale));
        this.crew = PARTY.filter((id) => FIGHTERS[id]).map((id, i) => this.makeFighter(id, 'party', places[i] ?? places[0], 1));
        this.fighters = [...this.foes, ...this.crew];
        // Back to front, so nearer fighters draw over farther ones.
        const sorted = [...this.fighters].sort((a, b) => a.home.y - b.home.y).map((f) => f.sprite);
        const dot = this.foes.find((f) => f.id === 'red_dot');
        if (dot) {
            dot.sprite.setVisible(false).setScale(1.25);
            this.laser = new LaserDot(this, dot.home, this.glowKey);
            this.laser.watch(this.crew.filter((f) => f.id !== 'nati'));
        }
        // Side views get a shadow about as wide as the body (the frames carry a lot of air).
        const body = (s: Phaser.GameObjects.Image) => {
            const b = opaqueBounds(this, s.texture.key, 0);
            return (b.x2 - b.x) * s.scaleX * 0.72;
        };
        const shadowW = (s: Phaser.GameObjects.Image) => (s === dot?.sprite ? 0 : this.drawn ? body(s) : s.getData('side') ? Math.max(120, Math.min(260, s.displayWidth * 0.36)) : null);
        if (this.stage) this.stage.addActors(sorted, shadowW);
        else sorted.forEach((s) => s.setDepth(s.y));
        if (this.set && this.stage) this.light = new SceneLight(this, this.stage, this.glowKey, this.set, sorted);
        for (const f of this.foes) this.backlight(f);
        this.snacks = PARTY_BATTLE.snack.bag + (hasFlag('omer_snacks') ? 1 : 0); // one more from Omer, in Hadera
        this.party = this.crew;
        this.enemies = this.foes;

        await this.enterAll(await this.showIntro());
        this.buildCards();
        for (const f of this.foes) {
            this.buildFoeTag(f);
            if (!this.foeAnim(f, 'idle')) this.breathe(f.sprite, 0.035);
        }
        this.tease();
        this.openingFx(def);
        for (const line of this.openingLines(def, this.foes[0])) await this.say(line);
        this.fighting = true;
        this.showAutoTag();
        this.arrow = TURN_ARROW.on ? new TurnArrow(this) : null;

        for (let round = 0; ; round++) {
            let order = this.roundOrder();
            if (round === 0 && this.strike) order = order.filter((f) => f.side === (this.strike === 'party' ? 'party' : 'foe'));
            for (let i = 0; i < order.length; i++) {
                const f = order[i];
                if (f.hp <= 0) continue;
                await this.everyoneHome(f);
                this.drawOrder(f, [...order.slice(i + 1), ...this.roundOrder()]);
                this.markActive(f.side === 'party' ? f : null);
                this.arrow?.show(f.side, () => this.overHead(f));
                fightSound(this, f.side === 'party' ? 'turn-party' : 'turn-foe');
                f.guarding = false;
                if (f.scared) {
                    f.scared = false;
                    await this.note(t('battle.scared', { name: f.name }));
                    continue;
                }
                await this.lesson(f);
                if (f.side === 'party') await this.partyTurn(f);
                else await this.foeTurn(f);
                if (this.foes.every((e) => e.hp <= 0)) return this.victory();
                if (this.crew.every((p) => p.hp <= 0)) await this.reviveAll();
            }
        }
    }

    /**
     * At most two lines before the first turn: the foe's own entrance, then who strikes first, the party lining up
     * (only in the very first fight) or the foe's scripted line. Scripted lines left over are said on the foe's turns.
     */
    private openingLines(def: BattleDef, foe: Fighter): string[] {
        const intro = `battle_flavour.intro.${foe.id}`;
        const first = (has(intro) && t(intro)) || t('battle.wild_appears', { monster: foe.name });
        this.foeLines = this.foes.flatMap((f) => this.scriptedText(def, f.id));
        const lineUp = hasFlag('seen_party_intro') ? null : this.pickLine(['a', 'b', 'c'].map((k) => `battle_flavour.party_intro.${k}`));
        setFlag('seen_party_intro');
        // The overlay has already said who strikes first.
        const second = this.strike && !introOn() ? t(this.strike === 'party' ? 'battle.party.first_strike' : 'battle.party.ambushed') : lineUp ?? this.foeLines.shift();
        return second ? [first, second] : [first];
    }

    /** `- fx: screen frost` in a foe's scripted lines plays as it arrives, over the fighters and under the menus. */
    private openingFx(def: BattleDef): void {
        for (const f of this.foes)
            for (const step of SCRIPTS[def.scripted?.[f.id] ?? '']?.steps ?? []) {
                const [who, effect] = String((step as Record<string, unknown>).fx ?? '').split(' ');
                if (who === 'screen' && effect && isFxEffect(effect)) void screenFx(this, effect, 1480);
            }
    }

    /** The first fight's light lesson: a line as somebody's first turn begins (LESSONS). */
    private async lesson(f: Fighter): Promise<void> {
        const script = LESSONS[this.battleId]?.[f.id];
        if (!script || this.taught.has(f.id)) return;
        this.taught.add(f.id);
        for (const line of this.scriptText(script)) await this.note(line, 2200);
    }

    /** Whatever the last move did, a turn starts with every fighter in their own place. */
    private async everyoneHome(next: Fighter): Promise<void> {
        await this.laser?.calm();
        for (const f of this.fighters) if (f.hp > 0) f.sprite.setPosition(f.home.x, f.home.y);
        this.tease(next);
    }

    /** Everyone still standing, fastest first (a little luck in it). */
    private roundOrder(): Fighter[] {
        return this.fighters
            .filter((f) => f.hp > 0)
            .map((f) => ({ f, s: f.def.stats.speed * Phaser.Math.FloatBetween(0.9, 1.1) }))
            .sort((a, b) => b.s - a.s)
            .map((x) => x.f);
    }

    /** The fight-start overlay (src/battle/fightIntro.ts), with everyone waiting off stage. True once it has played. */
    private async showIntro(): Promise<boolean> {
        if (!introOn()) return false;
        if (!reducedMotion()) for (const f of this.fighters) f.sprite.x = f.side === 'party' ? -600 : GAME_WIDTH + 600;
        const strike = this.strike && { side: this.strike, text: t(this.strike === 'party' ? 'battle.party.first_strike' : 'battle.party.ambushed') };
        const intro = fightIntro(this, { ...this.foes[0], art: this.foeArt(this.foes[0]) }, this.crew.map((f) => f.id), this.glowKey, strike);
        this.skipIntro = intro.skip;
        await intro.flash;
        this.skipIntro = null;
        return true;
    }

    /** quick: the overlay has introduced everyone, so they only dash in as it opens. */
    private async enterAll(quick = false): Promise<void> {
        const still = reducedMotion();
        const moves: Promise<void>[] = [];
        for (const f of this.fighters) {
            const s = f.sprite;
            const fromRight = (f.side === 'party') !== LEFT;
            const from = fromRight ? GAME_WIDTH + 200 + Math.abs(f.home.x - GAME_WIDTH / 2) * 0.3 : -200 - Math.abs(f.home.x - GAME_WIDTH / 2) * 0.3;
            if (still) continue;
            s.x = from;
            if (f.side === 'party') this.playParty(s, f.id, 'walk');
            moves.push(
                this.tween({ targets: s, x: f.home.x, duration: quick ? 280 : f.side === 'party' ? 700 : 520, delay: quick || f.side === 'foe' ? 0 : 240, ease: 'Cubic.easeOut' }).then(() => {
                    if (f.side === 'party') this.playParty(s, f.id, 'idle');
                })
            );
        }
        if (this.laser) moves.push(this.laser.hold(this.foes[0].home.x, this.foes[0].home.y, quick ? 340 : 500));
        await Promise.all(moves);
        if (!still && !this.laser) this.groundBurst(this.foes[0].home.x, this.foes[0].home.y, 10);
    }

    // ---------------------------------------------------------------- the party's turn

    private async partyTurn(f: Fighter): Promise<void> {
        this.tease(f);
        // The scene look: whoever's turn it is takes a step out of the row.
        if (this.drawn && !this.auto && !reducedMotion()) void this.tween({ targets: f.sprite, x: f.home.x + P * (f.id === 'nati' ? 54 : 24), duration: 160, ease: 'Quad.easeOut' });
        const choice = this.auto ? this.autoChoice(f) : await this.chooseFor(f);
        await this.laser?.calm();
        this.giveToAuto = null;
        this.markActive(null);
        switch (choice.kind) {
            case 'attack': {
                const a = PARTY_BATTLE.attack[f.id] ?? { type: f.def.type, power: 7 };
                const line = PARTY_LOOK.flavour
                    ? this.pickLine([...'abcdefgh'].map((k) => `party_battle.attack.${f.id}.${k}`), { target: choice.target.name }) ?? t('battle.party.attack_line', { user: f.name, target: choice.target.name })
                    : t('battle.used', { user: f.name, move: t('battle.menu.attack') });
                await this.useMove(f, choice.target, { type: a.type, power: a.power }, a.fx ?? '', line, PARTY_LOOK.flavour ? t('battle.menu.attack') : null, true);
                break;
            }
            case 'skill': {
                const move = MOVES[choice.move] ?? { type: 'silly', power: 0 };
                const own = `battle_flavour.skill_vs.${choice.target.id}.${choice.move}`;
                const customs = has(own) ? [own] : ['use', 'use_2', 'use_3'].map((k) => `skills.${choice.move}.${k}`);
                const line = this.pickLine(customs, { user: f.name, target: choice.target.name }) ?? t('battle.used', { user: f.name, move: this.skillName(choice.move) });
                await this.useMove(f, choice.target, move, choice.move, line, PARTY_LOOK.flavour ? this.skillName(choice.move) : null);
                break;
            }
            case 'snack':
                await this.snack(f);
                break;
            case 'guard':
                f.guarding = true;
                fightSound(this, 'guard');
                this.statusOn(f, 'up');
                this.guardPose(f);
                await this.note(this.pickLine(['a', 'b', 'c'].map((k) => `party_battle.guard.${f.id}.${k}`)) ?? t('battle.menu.guard'));
                break;
        }
        if (this.drawn && f.hp > 0) await this.tween({ targets: f.sprite, x: f.home.x, y: f.home.y, duration: 120 });
    }

    /** The dot plays, and the cats with nothing better to do chase it. */
    private tease(...busy: Fighter[]): void {
        this.laser?.play(this.crew.filter((p) => p.hp > 0 && !busy.includes(p)).map((p) => p.sprite));
    }

    private skillName(id: string): string {
        return has(`skills.${id}.name`) ? t(`skills.${id}.name`) : t(`moves.${id}.name`);
    }

    /** The menu beside the fighter: Attack / Skills / Snack / Guard. */
    private chooseFor(f: Fighter): Promise<PartyChoice> {
        return new Promise((resolve) => {
            this.giveToAuto = () => {
                if (this.targeting) this.endTargeting();
                this.closeMenu();
                resolve(this.autoChoice(f));
            };
            const items = [
                { id: 'attack', label: t('battle.menu.attack') },
                { id: 'skills', label: t('battle.menu.skills') },
                { id: 'snack', label: t('battle.party.snacks_left', { count: this.snacks }), enabled: this.snacks > 0 },
                { id: 'guard', label: t('battle.menu.guard') },
                { id: 'auto', label: t('battle.menu.auto') }
            ];
            const box = this.menuBox(f, items.map((i) => i.label), MENU_COLUMNS);
            const { px, py } = box;
            const top = () => {
                this.showPrompt(t('battle.party.your_turn', { fighter: f.name }));
                const panel = this.panel(px, py, box.w, box.h, 0.9, 'active').setDepth(1900);
                const info = (id: string) => {
                    const a = PARTY_BATTLE.attack[f.id];
                    if (id === 'attack') this.showPrompt(t('battle.party.attack_info', { type: t(`battle.types.${a?.type ?? f.def.type}`) }));
                    if (id === 'skills') this.showPrompt(t('battle.party.your_turn', { fighter: f.name }));
                    if (id === 'snack') this.showPrompt(this.snacks > 0 ? t('battle.party.snack_info', { name: f.name }) : t('battle.party.bag_empty'));
                    if (id === 'guard') this.showPrompt(t('battle.party.guard_info', { name: f.name }));
                    if (id === 'auto') this.showPrompt(t('battle.party.auto_info'));
                };
                this.openMenu(
                    items,
                    { x: px + 36, y: py + box.pad + box.row / 2, cellWidth: box.cell, columns: MENU_COLUMNS, cellHeight: box.row },
                    async (id) => {
                        this.closeMenu();
                        if (id === 'attack') {
                            const target = await this.pickTarget(this.foes);
                            return target ? resolve({ kind: 'attack', target }) : top();
                        }
                        if (id === 'skills') return skills();
                        if (id === 'snack') return resolve({ kind: 'snack' });
                        if (id === 'auto') return this.setAuto(true);
                        resolve({ kind: 'guard' });
                    },
                    undefined,
                    info,
                    [panel]
                );
                this.menu?.container.setDepth(1950);
                this.dressMenu(items.map((i) => i.id), box, MENU_COLUMNS);
            };
            const skills = () => {
                const ids = PARTY_BATTLE.skills[f.id] ?? f.def.moves.slice(0, 3);
                const sb = this.menuBox(f, ids.map((id) => this.skillName(id)));
                const panel = this.panel(sb.px, sb.py, sb.w, sb.h, 0.9, 'active').setDepth(1900);
                const describe = (id: string) =>
                    this.showPrompt(t('battle.party.skill_info', { type: t(`battle.types.${MOVES[id]?.type ?? 'silly'}`), desc: has(`skills.${id}.desc`) ? t(`skills.${id}.desc`) : t(`moves.${id}.desc`) }));
                this.openMenu(
                    ids.map((id) => ({ id, label: this.skillName(id) })),
                    { x: sb.px + 36, y: sb.py + sb.pad + sb.row / 2, cellWidth: sb.cell, columns: 1, cellHeight: sb.row },
                    async (id) => {
                        this.closeMenu();
                        const move = MOVES[id];
                        const self = move?.effect === 'buff' || move?.effect === 'heal';
                        const target = self ? f : await this.pickTarget(this.foes);
                        return target ? resolve({ kind: 'skill', move: id, target }) : skills();
                    },
                    () => {
                        this.closeMenu();
                        top();
                    },
                    describe,
                    [panel]
                );
                this.menu?.container.setDepth(1950);
                this.dressMenu(ids, sb, 1);
                describe(ids[0]);
            };
            top();
        });
    }

    /**
     * A menu box sized to its longest line, anchored to the acting fighter: left layout, just above their head and a
     * little toward the foes; right layout, up and to the left (the first look). Kept on screen and under the banner.
     */
    private menuBox(f: Fighter, labels: string[], columns = 1): { px: number; py: number; w: number; h: number; row: number; pad: number; cell: number } {
        const row = this.drawn && !isPhone ? SMALL_ROW_H : ROW_H;
        const pad = this.drawn ? 10 : 17;
        let widest = 0;
        let last = 0; // the widest in the last column
        labels.forEach((l, i) => {
            const probe = addLabel(this, 0, 0, l, 'option');
            widest = Math.max(widest, probe.width);
            if (i % columns === columns - 1) last = Math.max(last, probe.width);
            probe.destroy();
        });
        // 36 to the menu, 40 to the text, then room on the right (the picked line grows a little).
        const full = Math.ceil(36 + (40 + widest * 1.08) * columns + 34);
        const cell = (full - 60) / columns;
        const w = this.drawn ? Math.ceil(full - (widest - last) * 1.08) : full; // no empty room beside short words
        const h = Math.ceil(labels.length / columns) * row + pad * 2;
        let px: number;
        let py: number;
        if (this.drawn) {
            // Over the party's end of the stage, so its middle (the throne) stays open; above whoever stands under it.
            px = Phaser.Math.Clamp(f.home.x + 110 - w, 24, Math.max(24, 650 - w));
            py = Math.min(...this.crew.filter((p) => p.hp > 0 && p.home.x > px - 100 && p.home.x < px + w + 100).map((p) => this.headY(p))) - h - 18 - TURN_ARROW_ROOM;
            return { px, py: Math.max(BANNER.y + BANNER.h + 16, py), w, h, row, pad, cell };
        }
        if (LEFT) {
            const head = this.headY(f);
            px = f.home.x - 70;
            py = head - h - 6;
            // Clear of the foes' names and bars (they stand to the right), and over the heads of whoever is beside the box.
            px = Math.max(20, Math.min(px, ...this.foes.filter((e) => e.hp > 0).map((e) => this.tagLeft(e) - 24 - w)));
            py = Math.min(py, ...this.crew.filter((p) => p.hp > 0 && p.home.x > px - 110 && p.home.x < px + w + 110).map((p) => this.headY(p) - h - 6));
        } else {
            px = f.home.x - 380;
            py = f.home.y - 590;
        }
        px = Phaser.Math.Clamp(px, 20, GAME_WIDTH - w - 20);
        py = Phaser.Math.Clamp(py, BANNER.y + this.bannerH + 16, GAME_HEIGHT - h - 120);
        return { px, py, w, h, row, pad, cell };
    }

    /** The scene look's selected row and cursor, in place of the plain arrow. */
    private dressMenu(ids: string[], box: { w: number; row: number; cell: number }, columns: number): void {
        const menu = this.menu;
        if (!this.drawn || !menu) return;
        (menu.container.list.find((o) => o instanceof Phaser.GameObjects.Triangle) as Phaser.GameObjects.Triangle | undefined)?.setVisible(false);
        const row = menuArt(this, 'row', 0, 0, 60, box.row - 4);
        const cursor = menuCursor(this);
        menu.container.addAt(row, 0);
        menu.container.add(cursor);
        const at = (id: string) => {
            const i = ids.indexOf(id);
            const col = i % columns;
            const x = col * box.cell;
            const y = Math.floor(i / columns) * box.row;
            // The menu starts 36 px into the box; rows keep 12 px from its edges.
            sizeMenuArt(row, col === columns - 1 ? box.w - 48 - x + 24 : box.cell - 6, box.row - 4).setPosition(x - 24, y - box.row / 2 + 2);
            cursor.setPosition(x - 4, y);
        };
        at(menu.selectedId);
        menu.on('select', at);
    }

    /** The left edge of a foe's name (the Red Dot's follows it about, so all of its range counts). */
    private tagLeft(f: Fighter): number {
        const name = f.tag?.getAt(0) as Phaser.GameObjects.Text | undefined;
        const half = Math.max(112, (name?.width ?? 0) / 2);
        return (this.laser ? f.home.x - LASER_ROAM : (f.tag?.x ?? f.home.x)) - half;
    }

    /** The number pops over the body: under a foe's name and bar, and under the menu that opens over the party. */
    protected popNumber(sprite: Phaser.GameObjects.Image, damage: number, mult: number): void {
        const f = this.fighters.find((o) => o.sprite === sprite);
        if (!f) return super.popNumber(sprite, damage, mult);
        const size = mult > 1 ? 88 : mult < 1 ? 48 : 64;
        const drift = 36;
        const top = f.side === 'foe' ? (f.tag?.y ?? this.headY(f)) + 12 : this.headY(f);
        const y = Math.max(top + drift + size * 0.6, f.home.y - (f.home.y - top) * 0.5);
        const label = addLabel(this, f.side === 'foe' ? f.tag?.x ?? f.home.x : f.home.x, y, t('battle.damage_number', { damage }), 'logo')
            .setFontSize(size)
            .setColor(mult > 1 ? '#ffd35c' : mult < 1 ? '#c8c2b8' : '#ffffff')
            .setStroke('#1a1220', 10)
            .setOrigin(0.5)
            .setDepth(1890) // a menu that opens meanwhile goes over it
            .setScale(0.3);
        this.tweens.add({ targets: label, scale: 1, duration: 160, ease: 'Back.easeOut' });
        this.tweens.add({ targets: label, y: y - (reducedMotion() ? 0 : drift), alpha: 0, delay: 520, duration: 520, ease: 'Quad.easeIn', onComplete: () => label.destroy() });
    }

    /** About where the top of a party member's head is (the side frames carry air above the cats). */
    private headY(f: Fighter): number {
        const s = f.sprite;
        const k = s.getData('side') ? (f.id === 'nati' ? 0.58 : 0.4) : 0.8;
        return f.home.y - s.displayHeight * k;
    }

    /** An arrow over a foe; left/right (or up/down) moves it, A picks, B goes back. */
    private pickTarget(list: Fighter[]): Promise<Fighter | null> {
        const live = list.filter((f) => f.hp > 0).sort((a, b) => a.home.x - b.home.x);
        if (live.length === 1) return Promise.resolve(live[0]);
        this.showPrompt(t('battle.party.pick_target'));
        return new Promise((resolve) => {
            const arrow = this.add.triangle(0, 0, 0, 0, 40, 0, 20, 28, 0xffd35c).setStrokeStyle(4, 0x120c18).setDepth(2050);
            this.tweens.add({ targets: arrow, scaleY: 0.8, duration: 300, yoyo: true, repeat: -1 });
            // A foe can be tapped or clicked: its picture, its name above and its weak spots below.
            const zones = live.map((f, i) => {
                const left = i ? (live[i - 1].home.x + f.home.x) / 2 : f.home.x - 230;
                const right = i < live.length - 1 ? (live[i + 1].home.x + f.home.x) / 2 : f.home.x + 230;
                const top = (f.tag?.y ?? f.home.y - 260) - 60;
                return this.add
                    .zone(left, top, right - left, f.home.y + 70 - top)
                    .setOrigin(0)
                    .setInteractive({ useHandCursor: true })
                    .on('pointerover', () => this.aimAt(i))
                    .on('pointerup', () => {
                        this.aimAt(i);
                        this.handle('a');
                    });
            });
            this.targeting = { list: live, index: LEFT ? 0 : live.length - 1, arrow, zones, done: resolve };
            this.moveArrow();
        });
    }

    /** While a foe is picked, a tap beside them goes back; the foes' own zones take the rest. */
    protected tapped(onSomething: boolean): void {
        if (!this.targeting) return super.tapped(onSomething);
        if (!onSomething) this.handle('b');
    }

    private aimAt(i: number): void {
        if (!this.targeting || this.targeting.index === i) return;
        this.targeting.index = i;
        this.moveArrow();
    }

    private moveArrow(): void {
        const tg = this.targeting;
        if (!tg) return;
        const f = tg.list[tg.index];
        tg.arrow.setPosition(f.home.x, (f.tag?.y ?? f.home.y - 260) - 70);
        playSfx(this, 'menu-move', 0.6);
        // The picked foe glows a little.
        for (const o of tg.list) o.sprite.setTint(o === f ? 0xfff2c0 : 0xffffff);
    }

    // ---------------------------------------------------------------- auto battle, fast-forward

    /** Turns Auto on or off, for this fight only. */
    private setAuto(on: boolean): void {
        this.auto = on;
        playSfx(this, on ? 'menu-confirm' : 'menu-back');
        this.showAutoTag();
        if (on) this.giveToAuto?.();
    }

    private showAutoTag(): void {
        this.autoTag?.destroy();
        this.autoTag = null;
        if (!this.auto || !this.fighting) return;
        const label = addLabel(this, 0, 0, t(inputMode() === 'touch' ? 'battle.party.auto_tag_touch' : 'battle.party.auto_tag'), 'small').setOrigin(1, 0.5).setFontSize(26).setColor('#ffd35c');
        const w = label.width + 44;
        const panel = this.panel(-w + 22, -26, w, 52, 0.85);
        this.autoTag = this.add.container(GAME_WIDTH - 46, GAME_HEIGHT - 54, [panel, label]).setDepth(2100);
    }

    /**
     * What Auto does: eats when low, uses the strongest move it knows of (weak spots and resisted types count once the
     * party has seen them), on the foe closest to giving up. Against the Red Dot the cats scare it: their hits never land.
     */
    private autoChoice(f: Fighter): PartyChoice {
        if (f.hp / f.maxHp < AUTO.snackBelow && this.snacks > 0) return { kind: 'snack' };
        const target = this.foes.filter((e) => e.hp > 0).sort((a, b) => a.hp - b.hp)[0];
        const skills = PARTY_BATTLE.skills[f.id] ?? [];
        if (target.def.elusive && f.id !== 'nati') {
            const scare = skills.find((id) => MOVES[id]?.effect === 'scare');
            return scare && !target.scared ? { kind: 'skill', move: scare, target } : { kind: 'guard' };
        }
        const worth = (type: string, power: number, accuracy = 100) => {
            if (target.resistShown.has(type)) return 0; // shrugged off before in this fight
            const known = target.known.has(type) ? PARTY_BATTLE.weak : 1;
            return power * (accuracy / 100) * known * Phaser.Math.FloatBetween(0.85, 1.15); // so it doesn't repeat itself
        };
        const a = PARTY_BATTLE.attack[f.id] ?? { type: f.def.type, power: 7 };
        let best: { choice: PartyChoice; worth: number } = { choice: { kind: 'attack', target }, worth: worth(a.type, a.power) };
        for (const id of skills) {
            const m = MOVES[id];
            if (!m?.power) continue;
            const w = worth(m.type, m.power, m.accuracy);
            if (w > best.worth) best = { choice: { kind: 'skill', move: id, target }, worth: w };
        }
        return best.choice;
    }

    private setSpeed(k: number): void {
        if (this.time.timeScale === k && this.tweens.timeScale === k) return;
        this.time.timeScale = k;
        this.tweens.timeScale = k;
        this.anims.globalTimeScale = k;
    }

    update(_time: number, delta: number): void {
        if (this.laser) {
            this.laser.update(delta);
            const foe = this.foes[0];
            const x = foe.home.x + this.laser.plateShift;
            const ease = Math.min(1, delta / 160);
            if (foe.tag) foe.tag.x += (x - foe.tag.x) * ease;
            foe.icons.forEach((icon, i) => (icon.x += (x + (i - (foe.icons.length - 1) / 2) * 56 - icon.x) * ease));
        }
        const choosing = !!this.menu || !!this.targeting;
        const fast = isHeld('b') && !choosing;
        this.setSpeed(fast ? FAST.speed : 1);
        // Lines that wait for A move on by themselves in Auto, and quickly while B is held.
        const waiting = !choosing && !!this.advance && this.nextMarker.visible;
        const limit = fast ? FAST.readMs : this.auto && this.fighting ? AUTO.readMs : Infinity;
        this.readFor = waiting ? this.readFor + delta : 0;
        if (this.readFor >= limit) {
            this.readFor = 0;
            super.handle('a');
        }
    }

    private endTargeting(): void {
        const tg = this.targeting;
        if (!tg) return;
        this.targeting = null;
        tg.arrow.destroy();
        for (const z of tg.zones) z.destroy();
        for (const o of tg.list) o.sprite.clearTint();
    }

    protected handle(action: Action | null): void {
        if (this.skipIntro) return action === 'a' ? this.skipIntro() : undefined;
        if (this.fighting && action === 'pageRight') return this.setAuto(!this.auto);
        // Anything pressed takes control back (B only hurries things along).
        if (this.fighting && this.auto && action !== 'b') return this.setAuto(false);
        const tg = this.targeting;
        if (!tg) return super.handle(action);
        if (action === 'left' || action === 'up') tg.index = (tg.index + tg.list.length - 1) % tg.list.length;
        else if (action === 'right' || action === 'down') tg.index = (tg.index + 1) % tg.list.length;
        else if (action === 'a' || action === 'b') {
            this.endTargeting();
            playSfx(this, action === 'a' ? 'menu-confirm' : 'menu-back');
            tg.done(action === 'a' ? tg.list[tg.index] : null);
            return;
        } else return;
        this.moveArrow();
    }

    private async snack(f: Fighter): Promise<void> {
        this.snacks = Math.max(0, this.snacks - 1);
        if (f.hp >= f.maxHp) {
            await this.note(has(`party_battle.snack_full.${f.id}`) ? t(`party_battle.snack_full.${f.id}`) : t('battle.nothing_happened'));
            return;
        }
        const line = this.pickLine(['a', 'b', 'c'].map((k) => `party_battle.snack.${f.id}.${k}`));
        fightSound(this, 'snack');
        const eat = this.partyPose(f, 'snack');
        if (line) await this.note(line);
        if (eat) await eat;
        f.hp = Math.min(f.maxHp, f.hp + Math.round(f.maxHp * PARTY_BATTLE.snack.heal));
        playSfx(this, 'heal');
        this.statusOn(f, 'heal');
        this.flashLight(f.sprite.x, f.sprite.y - (this.drawn ? this.tall(f) * 0.5 : 90), 0x9cffb0, 0.7, 1.2);
        await this.refreshCard(f);
        await this.note(t('battle.healed', { name: f.name }));
    }

    private guardPose(f: Fighter): void {
        if (reducedMotion()) return;
        const s = f.sprite;
        const base = s.getData('baseScale') as { x: number; y: number };
        if (this.partyPose(f, 'guard')) {
            // Linux's guard is subtle in the art: a small puff-up helps it read.
            if (f.id === 'linux') this.tweens.add({ targets: s, scaleY: base.y * 1.08, scaleX: base.x * 1.08, duration: 160, yoyo: true, hold: 260, ease: 'Back.easeOut' });
            return;
        }
        this.tweens.add({ targets: s, scaleY: base.y * 0.92, scaleX: base.x * 1.05, duration: 120, yoyo: true, ease: 'Quad.easeOut' });
    }

    // ---------------------------------------------------------------- the foes' turn

    private async foeTurn(f: Fighter): Promise<void> {
        const hits = f.def.moves.filter((id) => (MOVES[id]?.power ?? 0) > 0);
        const opener = !f.opened && !FREE_START.includes(f.id) && hits.length > 0;
        f.opened = true;
        const angry = f.look ? this.rage.shift() : undefined;
        const moveId = angry?.move ?? (Phaser.Utils.Array.GetRandom(opener ? hits : f.def.moves) as string);
        const move: MoveDef = { ...(MOVES[moveId] ?? { type: 'silly', power: 0 }), ...(opener ? { accuracy: 100 } : {}) };
        const live = this.crew.filter((p) => p.hp > 0);
        const self = move.effect === 'buff' || move.effect === 'heal';
        // Guarding fighters are a less tempting target.
        const weights = live.map((p) => (p.guarding ? 0.5 : 1));
        let r = Math.random() * weights.reduce((a, b) => a + b, 0);
        let target = live[0];
        for (let i = 0; i < live.length; i++) {
            r -= weights[i];
            if (r <= 0) {
                target = live[i];
                break;
            }
        }
        const to = self ? f : target;
        const line = !PARTY_LOOK.flavour
            ? t('battle.used', { user: f.name, move: t(`moves.${moveId}.name`) })
            : self
              ? t('battle.party.self_line', { user: f.name })
              : t('battle.party.foe_line', { user: f.name, target: to.name });
        const own = `moves.${moveId}.use`;
        const said = angry?.text ?? this.foeLines.shift() ?? (PARTY_LOOK.flavour && has(own) ? t(own, { user: f.name, target: target.name }) : line); // a move on itself still names somebody else
        await this.useMove(f, to, move, moveId, said, PARTY_LOOK.flavour ? t(`moves.${moveId}.name`) : null);
    }

    // ---------------------------------------------------------------- one move

    private async useMove(user: Fighter, target: Fighter, move: MoveDef, fxId: string, line: string, plate: string | null = null, plain = false): Promise<void> {
        await this.laser?.calm();
        this.tease(user, target);
        // It holds still just long enough for Sir Nati.
        if (this.laser && target.side === 'foe' && user.side === 'party') void this.laser.holdHome();
        await this.useMoveNow(user, target, move, fxId, line, plate, plain);
        await this.laser?.calm();
        if (this.foes.some((e) => e.hp > 0)) this.tease();
    }

    /** plain: the party's Attack, which has its own sounds for setting off and landing. */
    private async useMoveNow(user: Fighter, target: Fighter, move: MoveDef, fxId: string, line: string, plate: string | null, plain: boolean): Promise<void> {
        if (plate) this.movePlate(user, plate, move.type);
        await this.note(line, 700);
        fightSound(this, plain ? `${user.id}-swing` : user.side === 'foe' ? [`${user.id}.${fxId}`, fxId] : fxId);
        // The Red Dot (elusive): the cats can't help chasing it; only Sir Nati's hits land.
        if (target.side === 'foe' && target.def.elusive && user.id !== 'nati' && move.power > 0) {
            if (this.laser) await this.laser.hold(user.home.x + P * 250, user.home.y, 200);
            await this.stepIn(user, target, false);
            this.laser?.dodge();
            fightSound(this, 'miss');
            await this.note(this.pickLine(['a', 'b'].map((k) => `party_battle.distracted.${user.id}.${k}`), { target: target.name }) ?? t('battle.party.distracted', { user: user.name, target: target.name }));
            await this.stepBack(user);
            return;
        }
        if (Math.random() * 100 >= (move.accuracy ?? 100)) {
            await this.stepIn(user, target, false);
            fightSound(this, 'miss');
            await this.note(t('battle.missed'));
            await this.stepBack(user);
            return;
        }
        const strikes = move.power > 0 && target !== user;
        if (strikes || target !== user) await this.stepIn(user, target, true);
        await this.fxOn(fxId, user, target);

        if (move.power > 0) {
            const mult = this.multiplier(move.type, target);
            const guard = target.guarding ? PARTY_BATTLE.guard : 1;
            const raw = (move.power * user.def.stats.attack * user.attackMod) / target.def.stats.defense;
            const hits = target.side === 'foe' ? target.def.hits : undefined;
            const damage = hits ? Math.ceil(target.maxHp / hits) : Math.max(1, Math.round(raw * mult * guard * Phaser.Math.FloatBetween(0.85, 1)));
            target.hp = Math.max(0, target.hp - damage);
            if (this.hasStage2(target)) target.hp = Math.max(1, target.hp); // the crown falls before he does
            const big = mult > 1 || move.power >= PARTY_BATTLE.big_power;
            if (target.guarding) fightSound(this, 'guard-hit');
            await this.impact2(user, target, damage, mult, move.type, big, plain);
            // The Red Dot is never beaten: at this point somebody lets go of the pointer, with its bar not yet empty.
            const off = !!this.laser && target.side === 'foe' && target.hp <= 0;
            // The Crow King keeps a sliver for the finishing blow.
            const last = !!target.look && target.hp <= 0;
            if (off) this.switchOff(target);
            else if (last) void this.sliver(target);
            else await this.refresh(target);
            if (target.guarding && target.side === 'party' && has(`party_battle.guard_hit.${target.id}`)) await this.note(t(`party_battle.guard_hit.${target.id}`));
            if (target.side === 'foe' && !off && !last) await this.weakSpotNews(target, move.type, mult);
        }

        switch (move.effect) {
            case 'heal': {
                const before = user.hp;
                user.hp = Math.min(user.maxHp, user.hp + Math.round(user.maxHp * 0.4));
                if (user.hp > before) this.statusOn(user, 'heal');
                await this.refresh(user);
                await this.note(t(user.hp > before ? 'battle.healed' : 'battle.nothing_happened', { name: user.name }));
                break;
            }
            case 'buff':
                user.attackMod = Math.min(2, user.attackMod * 1.5);
                fightSound(this, 'stat-up');
                this.statusOn(user, 'up');
                await this.note(t('battle.buffed', { name: user.name }));
                break;
            case 'debuff':
                target.attackMod = Math.max(0.5, target.attackMod / 1.5);
                fightSound(this, 'stat-down');
                this.statusOn(target, 'down');
                await this.note(t('battle.debuffed', { name: target.name }));
                break;
            case 'scare':
                if (target.hp > 0 && Math.random() < 0.6) {
                    target.scared = true;
                    fightSound(this, 'scared');
                    this.statusOn(target, 'scared');
                    await this.note(t('battle.scare_worked', { name: target.name }));
                } else if (!target.scared) await this.note(t('battle.scare_failed', { name: target.name })); // still scared from before: it did work
                break;
        }
        await this.stepBack(user);
        if (this.hasStage2(target) && target.hp <= target.maxHp * CROW_KING.at) await this.loseCrown(target);
        if (target.hp <= 0 && target.look) await this.finishingBlow(target);
        if (target.hp <= 0) await this.knockOut(target);
    }

    // ---------------------------------------------------------------- the Crow King's second stage

    /** He still has his crown on, and a second stage to come. */
    private hasStage2(f: Fighter): boolean {
        return CROW_KING.stage2 && f.id === 'crow_king' && !f.look;
    }

    private scriptText(id: string): string[] {
        return this.scriptedText({ enemies: [], scripted: { [id]: id } } as BattleDef, id);
    }

    private setLook(f: Fighter, look: string | undefined): void {
        f.look = look;
        const key = sideKey(look ?? f.id, 'idle');
        if (f.sprite.getData('side') && this.textures.exists(key)) f.sprite.setTexture(key, 0);
        this.foeAnim(f, 'idle');
    }

    /** Clunk: the crown comes off. He is furious, the tower shakes, and from here on he throws things. */
    private async loseCrown(f: Fighter): Promise<void> {
        const [fall, fury, shake] = this.scriptText('crow_king_stage2');
        this.tease(f);
        const s = f.sprite;
        // The crown's middle in his 96 px idle frame: x 44, y 18 (measured by Assets).
        const head = { x: f.home.x + (44 - 48) * s.scaleX * (s.flipX ? -1 : 1), y: f.home.y - (96 * s.originY - 18) * s.scaleY };
        this.crown = new FallenCrown(this, head, { x: f.home.x - P * (this.drawn ? 310 : 250), y: f.home.y - 8 * s.scaleY * 0.8 }, s.scaleY, s.depth + 1);
        this.setLook(f, CROW_KING.look);
        fightSound(this, 'crow_king.crown-off');
        const falling = this.crown.fall();
        if (fall) await this.say(fall);
        await falling;
        f.scared = false;
        f.attackMod = Math.max(1, f.attackMod);
        const stats = f.def.stats;
        f.def = { ...f.def, moves: [...CROW_KING.moves], stats: { ...stats, speed: stats.speed * CROW_KING.speed, attack: stats.attack * CROW_KING.attack } };
        this.foeLines = [];
        this.rage = CROW_KING.rage.flatMap(({ script, move }) => this.scriptText(script).map((text) => ({ text, move })));
        void this.foeAnim(f, 'attack');
        fightSound(this, 'crow_king.rage');
        if (!reducedMotion()) this.cameras.main.shake(260, 0.006);
        if (fury) await this.say(fury);
        if (!reducedMotion()) {
            this.cameras.main.shake(700, 0.009);
            playSfx(this, 'bump');
        }
        if (shake) await this.note(shake);
    }

    private sliver(f: Fighter): Promise<void> {
        return f.hpBar ? this.tween({ targets: f.hpBar, width: 8, duration: 300, ease: 'Quad.easeOut' }) : Promise.resolve();
    }

    /** The last hit is everybody's: three panels with the line, then all three land on him at once. Whoever was down gets up for it. */
    private async finishingBlow(f: Fighter): Promise<void> {
        this.showPrompt('');
        this.arrow?.hide();
        this.markActive(null);
        for (const p of this.crew) {
            if (p.hp > 0) continue;
            p.hp = 1;
            p.sprite.setAngle(0).setAlpha(1).setPosition(p.home.x, p.home.y);
            this.playParty(p.sprite, p.id, 'idle');
            void this.refreshCard(p);
        }
        const panels = finishPanels(this);
        for (const line of this.scriptText('crow_king_finish')) await this.say(line);
        this.showPrompt('');
        await panels.leave();
        await finalPicture(this);
        const still = reducedMotion();
        await Promise.all(
            this.crew.map(async (p, i) => {
                if (!still) {
                    void this.partyPose(p, 'attack');
                    const x = f.home.x - P * (this.drawn ? 180 + i * 50 : 110 + i * 45);
                    const y = f.home.y - (p.id === 'nati' ? 0 : this.drawn ? 220 : 130);
                    await this.tween({ targets: p.sprite, x, y, duration: 260 + i * 90, ease: 'Quad.easeIn' });
                    this.cameras.main.shake(200, 0.01);
                    this.foeAnim(f, 'hurt');
                    this.groundBurst(f.home.x, f.home.y, 16);
                }
                this.hitSound(FIGHTERS[p.id]?.type ?? 'sharp', 2, p);
                this.flashLight(f.home.x, f.home.y - this.tall(f) * 0.45, 0xfff0b8, 1, 1.5);
                this.light?.flash(f.home.x, f.home.y, 0xfff0b8, true);
            })
        );
        void this.refreshFoeBar(f);
        if (!still) {
            this.screenTint(0xfff0b8);
            await Promise.all(this.crew.map((p) => this.tween({ targets: p.sprite, x: p.home.x, y: p.home.y, duration: 320, ease: 'Sine.easeOut' })));
            for (const p of this.crew) this.playParty(p.sprite, p.id, 'idle');
        }
    }

    private multiplier(type: string, target: Fighter): number {
        if (target.side === 'foe') {
            if (target.weak.includes(type)) return PARTY_BATTLE.weak;
            if (TYPES[type]?.weak?.includes(target.def.type)) return PARTY_BATTLE.resist;
            return 1;
        }
        const def = TYPES[type];
        if (def?.strong?.includes(target.def.type)) return PARTY_BATTLE.weak;
        if (def?.weak?.includes(target.def.type)) return PARTY_BATTLE.resist;
        return 1;
    }

    /** A weak spot found (its icon flips over) or a type that bounced off. */
    private async weakSpotNews(f: Fighter, type: string, mult: number): Promise<void> {
        const typeName = t(`battle.types.${type}`);
        if (mult > 1 && !f.known.has(type)) {
            f.known.add(type);
            const icon = f.icons[f.weak.indexOf(type)];
            if (icon) this.revealIcon(icon, type);
            playSfx(this, 'reveal');
            await this.note(t('party_battle.weak.found', { type: typeName }));
            if (has(`party_battle.weak.shout.${type}`)) await this.note(t(`party_battle.weak.shout.${type}`), 500);
        } else if (mult < 1 && !f.resistShown.has(type)) {
            f.resistShown.add(type);
            await this.note(t('party_battle.weak.resist', { monster: f.name, type: typeName }));
        } else if (mult > 1) {
            await this.note(t('battle.super_effective'), 500);
        }
    }

    private revealIcon(icon: Phaser.GameObjects.Image, type: string): void {
        const frame = ['sharp', 'fluffy', 'splashy', 'silly'].indexOf(type);
        const still = reducedMotion();
        if (still || !this.textures.exists('weak-icons')) {
            if (this.textures.exists('weak-icons')) icon.setFrame(frame);
            return;
        }
        const sx = icon.scaleX;
        this.tweens.add({
            targets: icon,
            scaleX: 0,
            duration: 120,
            ease: 'Quad.easeIn',
            onComplete: () => {
                icon.setFrame(frame).setScale(sx * 1.5);
                this.tweens.add({ targets: icon, scaleX: sx, scaleY: sx, duration: 260, delay: 120, ease: 'Back.easeOut' });
            }
        });
        this.flashLight(icon.x, icon.y, TYPE_COLOR[type] ?? 0xffffff, 0.8, 0.6);
    }

    /** The attacker moves toward the target (party: steps forward; foes: their attack animation or a lunge). */
    private async stepIn(user: Fighter, target: Fighter, hits: boolean): Promise<void> {
        if (reducedMotion()) return;
        if (user.side === 'foe') {
            if (this.laser) return this.laser.hold(target.home.x + (target === user ? 0 : P * 30), target.home.y - 20, 260);
            const anim = this.foeAnim(user, 'attack');
            this.stage?.push(P as 1 | -1);
            if (anim) return anim;
            this.stopBreathing(user.sprite);
            await this.tween({ targets: user.sprite, x: user.home.x - P * 90, duration: 160, ease: 'Quad.easeIn' });
            return;
        }
        if (user === target) {
            await this.partyPose(user, 'guard');
            return;
        }
        this.stage?.push(-P as 1 | -1);
        const apart = Math.abs(user.home.x - target.home.x);
        const dx = !hits ? 160 : this.drawn ? apart - 235 : Math.max(260, apart * 0.45); // right up to him
        const run = this.tween({ targets: user.sprite, x: user.home.x + P * dx, y: user.home.y + (target.home.y - user.home.y) * 0.3, duration: 240, ease: 'Quad.easeIn' });
        const swing = this.partyPose(user, 'attack');
        if (swing) {
            await Promise.all([run, swing]);
            return;
        }
        this.playParty(user.sprite, user.id, 'walk');
        await run;
        this.playParty(user.sprite, user.id, 'idle');
    }

    private async stepBack(user: Fighter): Promise<void> {
        const s = user.sprite;
        if (user.hp <= 0 || (s.x === user.home.x && s.y === user.home.y)) return;
        const sideArt = !!s.getData('side');
        if (user.side === 'party' && !sideArt) this.playParty(s, user.id, 'walk');
        await this.tween({ targets: s, x: user.home.x, y: user.home.y, duration: 260, ease: 'Sine.easeOut' });
        if (user.side === 'party' && (!sideArt || !s.anims.isPlaying || s.anims.currentAnim?.repeat === 0)) this.playParty(s, user.id, 'idle');
        else if (!s.anims.isPlaying && !this.foeAnim(user, 'idle')) this.breathe(s, 0.035);
    }

    /** The hit lands: hit-stop, white flash, knockback, number, ground bits, light in the move's colour, push-in on big ones. */
    private async impact2(user: Fighter, target: Fighter, damage: number, mult: number, type: string, big: boolean, plain: boolean): Promise<void> {
        const s = target.sprite;
        const still = reducedMotion();
        this.hitSound(type, mult, plain ? user : undefined);
        if (battleFeelOn('damageNumbers')) this.popNumber(s, damage, mult);
        const feetX = target.home.x;
        const feetY = target.home.y;
        if (!still) {
            this.cameras.main.shake(big ? 240 : 130, big ? 0.008 : 0.0035);
            s.setTintFill(0xffffff);
            this.time.delayedCall(70, () => s.active && s.clearTint());
            this.groundBurst(feetX, feetY, big ? 18 : 10);
            this.light?.flash(feetX, feetY, TYPE_COLOR[type] ?? 0xffffff, big);
            this.flashLight(feetX, feetY - this.tall(target) * 0.45, TYPE_COLOR[type] ?? 0xffffff, (big ? 1 : 0.7) * (this.drawn ? 0.6 : 1), big ? 1.6 : 1.1);
            if (big) this.screenTint(TYPE_COLOR[type] ?? 0xffffff);
            if (target.side === 'foe' && target.hp > 0) this.foeAnim(target, 'hurt');
            if (target.side === 'party' && target.hp > 0) void this.partyPose(target, 'hurt');
            // Knocked back, away from the attacker.
            const dir = target.side === 'foe' ? P : -P;
            this.tweens.add({ targets: s, x: target.home.x + dir * (big ? 46 : 26), duration: 80, yoyo: true, ease: 'Quad.easeOut' });
            if (big && this.stage && !this.laser) {
                void this.stage.focus({ x: (feetX + user.home.x) / 2, y: feetY - 120 }, 1.12, 160, { x: GAME_WIDTH / 2, y: 520 });
                this.time.delayedCall(520, () => this.stage?.focus({ x: 0, y: 0 }, 1, 320));
            }
        }
        if (battleFeelOn('hitStop') && !still) {
            this.tweens.pauseAll();
            for (const fx of this.liveFx) fx.anims.pause();
            await new Promise((r) => setTimeout(r, big ? 130 : 70));
            if (!this.sys.isActive()) return;
            this.tweens.resumeAll();
            for (const fx of this.liveFx) if (fx.active) fx.anims.resume();
        }
    }

    /** A sound per fighter (a plain Attack) or hit type (src/battle/sounds.ts), quieter when it's shrugged off. Before those: Assets' sfx-hit-<type> when there is one, else the plain hit pitched per type. */
    private hitSound(type: string, mult: number, by?: Fighter): void {
        if (fightSound(this, [...(by ? [`${by.id}-hit`] : []), `hit-${type}`], mult < 1 ? 0.6 : 1)) return;
        const own = `hit-${type}`;
        if (this.cache.audio.exists(`sfx-${own}`)) return playSfx(this, own);
        const base = mult > 1 ? 'hit-super' : mult < 1 ? 'hit-weak' : 'hit';
        const level = getSettings().sfx / 100;
        if (level <= 0 || !this.cache.audio.exists(`sfx-${base}`)) return;
        const detune = { sharp: 300, fluffy: -500, splashy: -200, silly: 600 }[type] ?? 0;
        this.sound.play(`sfx-${base}`, { volume: level, detune: detune + Phaser.Math.Between(-60, 60) });
    }

    /** Bits of the ground kick up at someone's feet: grass, sand, spray or stone dust. */
    private groundBurst(x: number, y: number, count: number): void {
        if (reducedMotion()) return;
        const p = this.add.particles(x, y - 6, '__WHITE', {
            speed: { min: 140, max: 420 },
            angle: { min: 200, max: 340 },
            gravityY: 1100,
            lifespan: { min: 380, max: 720 },
            scale: { start: 7, end: 3 },
            alpha: { start: 1, end: 0.2 },
            tint: GROUND_BITS[this.ground],
            emitting: false
        });
        p.setDepth(1400);
        p.explode(count);
        this.time.delayedCall(900, () => p.destroy());
    }

    /** A burst of coloured light (additive). */
    private flashLight(x: number, y: number, color: number, alpha: number, size: number): void {
        if (!this.textures.exists(this.glowKey)) return;
        const g = this.add.image(x, y, this.glowKey).setBlendMode(Phaser.BlendModes.ADD).setTint(color).setAlpha(alpha).setScale(size).setDepth(1450);
        this.tweens.add({ targets: g, alpha: 0, scale: size * 1.5, duration: 420, ease: 'Quad.easeOut', onComplete: () => g.destroy() });
    }

    /** A big move washes the screen in its colour for a moment. */
    private screenTint(color: number): void {
        const r = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, color, this.drawn ? 0.08 : 0.22).setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setDepth(1460);
        this.tweens.add({ targets: r, alpha: 0, duration: 380, onComplete: () => r.destroy() });
    }

    /** Assets' effect for a move on the target (or the user). Drawn for the party attacking right-to-left here, so foes mirror it. */
    private fxOn(moveId: string, user: Fighter, target: Fighter): Promise<void> {
        if (!battleFeelOn('moveFx') || !moveId) return Promise.resolve();
        const thrown = throwThings(this, moveId, { x: user.sprite.x - P * 60, y: user.sprite.y - this.tall(user) * 0.5 }, { x: target.sprite.x, y: target.sprite.y - 70 }, this.drawn ? SCENE_LOOK.pixel : undefined);
        if (thrown) return thrown;
        const all = this.cache.json.get(BATTLE_FX_JSON.key) as Record<string, BattleFxDef> | undefined;
        const id = all?.[moveId] ? moveId : FX_STAND_IN[moveId];
        const def = id ? all?.[id] : undefined;
        const key = id ? battleFxKey(id) : '';
        if (!def?.frames || !this.textures.exists(key)) return Promise.resolve();
        const on = def.on === 'user' ? user : target;
        const s = on.sprite;
        if (!this.anims.exists(key)) {
            this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: 0 });
        }
        // Assets drew the effects for an attack going left-to-right; mirror the ones going the other way.
        const mirrored = LEFT ? user.side === 'foe' : user.side === 'party';
        const [ax, ay] = def.anchor_px;
        const scale = this.drawn ? SCENE_LOOK.pixel : Phaser.Math.Clamp(Math.abs(s.scaleY), 2.6, 5);
        const fx = this.add
            .sprite(s.x, s.y - this.tall(on) * 0.45, key, 0)
            .setScale(scale)
            .setFlipX(mirrored)
            .setOrigin(mirrored ? 1 - ax / def.frame_w : ax / def.frame_w, ay / def.frame_h)
            .setDepth(1420 + (def.layer === 'behind' ? -30 : 0));
        this.liveFx.add(fx);
        return new Promise((resolve) => {
            let landed = false;
            const land = () => {
                if (!landed) {
                    landed = true;
                    resolve();
                }
            };
            const end = () => {
                this.liveFx.delete(fx);
                fx.destroy();
                land();
            };
            fx.on(Phaser.Animations.Events.ANIMATION_UPDATE, (_a: unknown, frame: Phaser.Animations.AnimationFrame) => frame.index - 1 >= def.hitFrame && land());
            fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, end);
            fx.play(key);
            if (def.hitFrame <= 0) land();
            this.time.delayedCall((def.frames / def.fps) * 1000 + 600, () => fx.active && end());
        });
    }

    /** Assets' status effect over a fighter (fire and forget). */
    private statusOn(f: Fighter, name: StatusFxName): void {
        if (!battleFeelOn('statusFx') || reducedMotion()) return;
        const def = (this.cache.json.get(STATUS_FX_JSON.key) as Record<string, StatusFxDef> | undefined)?.[name];
        const key = statusFxKey(name);
        if (!def || !this.textures.exists(key)) return;
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: def.frames - 1 }), frameRate: def.fps, repeat: def.loop ? 1 : 0 });
        const s = f.sprite;
        const fx = this.add
            .sprite(s.x, s.y, key, 0)
            .setScale(this.drawn ? (f.side === 'foe' ? SCENE_LOOK.pixel : 4) : Math.max(2, (s.displayHeight * 1.1) / def.frame[1]))
            .setOrigin(def.origin[0] / def.frame[0], def.origin[1] / def.frame[1])
            .setDepth(1430);
        this.liveFx.add(fx);
        const end = () => {
            this.liveFx.delete(fx);
            fx.destroy();
        };
        fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => (def.loop ? this.tweens.add({ targets: fx, alpha: 0, duration: 220, onComplete: end }) : end()));
        fx.play(key);
        this.time.delayedCall(((def.frames * (def.loop ? 2 : 1)) / def.fps) * 1000 + 900, () => fx.active && end());
    }

    /** The laser pointer is switched off, somewhere: a click, and the dot, its beam and its name are gone. */
    private switchOff(f: Fighter): void {
        this.laser?.clickOff();
        if (!fightSound(this, 'red_dot.down')) playSfx(this, 'menu-back');
        f.icons.forEach((i) => i.setVisible(false));
        f.tag?.setVisible(false);
    }

    /** Nobody won and nobody lost: the cats look for the dot, both ways. No fanfare. */
    private async whereDidItGo(): Promise<void> {
        if (reducedMotion()) return;
        const cats = this.crew.filter((p) => p.id !== 'nati' && p.hp > 0);
        cats.forEach((c, i) => {
            const s = c.sprite;
            const face = s.flipX;
            [1, 0, 1, 0].forEach((turned, n) => this.time.delayedCall(200 + i * 130 + n * 380, () => s.active && s.setFlipX(turned ? !face : face)));
        });
        await new Promise<void>((r) => this.time.delayedCall(800, r));
    }

    private async knockOut(f: Fighter): Promise<void> {
        const closes = f.id === 'water_lady';
        const own = fightSound(this, f.side === 'party' ? 'party-down' : this.laser ? [] : `${f.id}.down`);
        if (!this.laser && !own) playSfx(this, closes ? 'door' : 'faint'); // the dot has already clicked off (switchOff)
        this.stopBreathing(f.sprite);
        const s = f.sprite;
        const stays = f.side === 'foe' && this.foes.length === 1 && ACTS_OUT.includes(f.id) && actsOn();
        if (!closes && !this.laser && !stays) this.statusOn(f, 'faint');
        if (f.side === 'foe') {
            s.anims.stop();
            f.icons.forEach((i) => i.setVisible(false));
            f.tag?.setVisible(false);
            if (closes) await this.closeWindow(f, own);
            else if (stays) await this.tween({ targets: s, y: f.home.y + 8, duration: 160, ease: 'Quad.easeOut' }); // it goes with its last line (winAct)
            else {
                this.crown?.fade();
                await this.tween({ targets: s, y: f.home.y + 40, alpha: 0, duration: 420 });
            }
            // With one foe its last line comes after the fanfare (victory()).
            if (this.foes.some((e) => e.hp > 0)) await this.note(this.winLine(f));
        } else {
            s.anims.stop();
            await this.tween({ targets: s, angle: 80 * P, alpha: 0.55, y: f.home.y - 10, duration: 320, ease: 'Quad.easeIn' });
            this.markActive(null);
            await this.note(t('battle.party.down', { name: f.name }));
        }
    }

    /** The foe's last line, acted out while it is read (battle_flavour.win.<id>). */
    private winAct(f: Fighter): void {
        if (!actsOn() || this.foes.length > 1) return;
        const s = f.sprite;
        const { x, y } = f.home;
        const size = { x: s.scaleX, y: s.scaleY };
        const papers = (count: number) => {
            const p = this.add.particles(x, y - this.tall(f) * 0.5, '__WHITE', {
                speed: { min: 60, max: 260 },
                angle: { min: 200, max: 340 },
                gravityY: 260,
                lifespan: { min: 900, max: 1500 },
                scaleX: { start: 5, end: 4 },
                scaleY: { start: 6, end: 3 },
                rotate: { min: -180, max: 180 },
                alpha: { start: 1, end: 0 },
                tint: [0xffffff, 0xf4ecd8, 0xe4e8f0],
                emitting: false
            });
            p.setDepth(1500).explode(count);
            this.time.delayedCall(1600, () => p.destroy());
        };
        const rattle = (by: object[], ms: number) => this.tweens.chain({ targets: s, tweens: by.map((b) => ({ ...b, duration: ms, ease: 'Sine.easeInOut' })) });
        switch (f.id) {
            case 'night_siren': // it rings itself out, then goes dark
                rattle([18, -18, 16, -16, 12, -12, 8, -8, 4, 0].map((d) => ({ x: x + d })), 55);
                this.tweens.add({ targets: s, alpha: 0, y: y + 40, delay: 900, duration: 600 });
                break;
            case 'manager_gastro': // deflates
                papers(14);
                this.tweens.add({ targets: s, scaleY: size.y * 0.18, scaleX: size.x * 1.25, duration: 900, ease: 'Quad.easeIn' });
                this.tweens.add({ targets: s, alpha: 0, delay: 1100, duration: 500 });
                break;
            case 'exam_week': // limp
                papers(24);
                this.tweens.add({ targets: s, scaleY: size.y * 0.4, scaleX: size.x * 1.15, duration: 700, ease: 'Bounce.easeOut' });
                break;
            case 'water_bowl': // rocks, sloshes once, goes still
                this.groundBurst(x, y - 120, 16);
                rattle([7, -7, 5, -5, 3, -2, 0].map((angle) => ({ angle })), 150);
                break;
            case 'volt_boys': // wobble to a stop
                rattle([5, -5, 4, -3, 2, -1, 0].map((angle) => ({ angle })), 150);
                break;
            case 'freezing_sea_wind': // one sigh, and off
                this.tweens.add({ targets: s, scaleX: size.x * 1.15, scaleY: size.y * 0.85, duration: 450, yoyo: true, ease: 'Sine.easeInOut' });
                this.tweens.add({ targets: s, x: x + 320, y: y - 120, alpha: 0, delay: 800, duration: 1200, ease: 'Sine.easeIn' });
                break;
            case 'crow_king': {
                // Slumps, theatrically; first the crown goes back on, if it was off.
                const slump = () => {
                    this.tweens.add({ targets: s, angle: -5, scaleY: size.y * 1.04, duration: 350, ease: 'Sine.easeOut' });
                    this.tweens.add({ targets: s, angle: 13, scaleY: size.y * 0.8, y: y + 14, delay: 420, duration: 520, ease: 'Bounce.easeOut' });
                };
                if (!this.crown) slump();
                else
                    void this.crown.back().then(() => {
                        if (!s.active) return;
                        f.look = undefined;
                        s.anims.stop();
                        s.setTexture(sideKey(f.id, 'idle'), 0);
                        slump();
                    });
                break;
            }
            case 'water_lady': {
                const nati = this.crew.find((p) => p.id === 'nati' && p.hp > 0);
                if (!nati) break;
                const head = this.headY(nati);
                const drop = this.add.ellipse(nati.home.x, head - 420, 14, 22, 0x9ce0ff).setDepth(1500).setStrokeStyle(3, 0x2a6c94);
                this.tweens.add({
                    targets: drop,
                    y: head,
                    delay: 700,
                    duration: 420,
                    ease: 'Quad.easeIn',
                    onComplete: () => {
                        drop.destroy();
                        playSfx(this, 'hit-weak');
                        this.dip(nati);
                        for (const d of [-1, 0, 1]) {
                            const bit = this.add.ellipse(nati.home.x, head, 9, 9, 0x9ce0ff).setDepth(1500);
                            this.tweens.add({ targets: bit, x: nati.home.x + d * 60, y: head - 36 + Math.abs(d) * 26, alpha: 0, duration: 340, onComplete: () => bit.destroy() });
                        }
                    }
                });
            }
        }
    }

    /** A small dip of the head and shoulders. */
    private dip(f: Fighter): void {
        const s = f.sprite;
        const base = s.getData('baseScale') as { x: number; y: number };
        this.tweens.add({ targets: s, scaleY: base.y * 0.88, duration: 150, yoyo: true, ease: 'Sine.easeInOut', onComplete: () => s.setScale(base.x, base.y) });
    }

    /** The foe's own closing line, else a plain one. */
    private winLine(f: Fighter): string {
        const win = `battle_flavour.win.${f.id}`;
        return (has(win) && t(win)) || t('battle.enemy_fainted', { name: f.name });
    }

    /** The Water Lady doesn't fall: two shutters swing shut over her window. */
    private async closeWindow(f: Fighter, quiet: boolean): Promise<void> {
        const s = f.sprite;
        s.clearTint();
        const box = opaqueBounds(this, s.texture.key, s.frame.name);
        const w = (box.x2 - box.x) * s.scaleX * WINDOW.w;
        const h = (box.y2 - box.y) * s.scaleY * WINDOW.h;
        const cx = f.home.x + ((box.x + box.x2) / 2 - s.frame.width / 2) * s.scaleX * (s.flipX ? -1 : 1);
        const cy = f.home.y - (s.frame.height * s.originY - box.y - (box.y2 - box.y) * WINDOW.y) * s.scaleY;
        const shutter = (side: -1 | 1) => {
            const g = this.add.graphics().setDepth(1300);
            g.fillStyle(0x3f6f5c).fillRect(0, -h / 2, (-side * w) / 2, h);
            g.lineStyle(6, 0x24443a).strokeRect(side < 0 ? 0 : -w / 2, -h / 2, w / 2, h);
            for (let y = -h / 2 + 22; y < h / 2 - 8; y += 20) g.lineBetween(side < 0 ? 12 : -w / 2 + 12, y, side < 0 ? w / 2 - 12 : -12, y);
            return g.setPosition(cx + (side * w) / 2, cy).setScale(0, 1);
        };
        await this.tween({ targets: [shutter(-1), shutter(1)], scaleX: 1, duration: 320, ease: 'Quad.easeIn' });
        if (!quiet) playSfx(this, 'bump');
    }

    /** No game over: everyone gets back up and the fight goes on. */
    private async reviveAll(): Promise<void> {
        this.arrow?.hide();
        await this.say(t('battle.all_down'));
        await this.say(t('battle.revive'));
        for (const p of this.crew) {
            p.hp = p.maxHp;
            p.attackMod = 1;
            p.scared = false;
            p.guarding = false;
            p.sprite.setAngle(0).setAlpha(1).setPosition(p.home.x, p.home.y);
            this.playParty(p.sprite, p.id, 'idle');
            this.statusOn(p, 'heal');
            void this.refreshCard(p);
        }
        this.markActive(null);
    }

    private async victory(): Promise<void> {
        this.fighting = false;
        this.arrow?.hide();
        this.showAutoTag();
        this.showPrompt(''); // the last hit's line is over
        this.orderBar?.destroy();
        this.orderBar = null;
        setFlag(`beat_${this.battleId}`);
        stopMusic(300);
        if (this.laser) {
            // The story goes on with the cats' own idea of who won (tower_trail.yaml).
            await this.whereDidItGo();
            return this.say(this.winLine(this.foes[0]));
        }
        playJingle(this, MUSIC.victory);
        if (battleFeelOn('victory') && !reducedMotion()) {
            const hops = this.crew
                .filter((p) => p.hp > 0)
                .map(
                    (p, i) =>
                        this.partyPose(p, 'victory') ??
                        this.tween({ targets: p.sprite, y: p.home.y - 50, duration: 180, yoyo: true, repeat: 1, delay: i * 110, ease: 'Quad.easeOut' }).then(() => p.sprite.setY(p.home.y))
                );
            const burst = this.add.particles(LEFT ? 600 : 1420, 700, '__WHITE', {
                speed: { min: 260, max: 620 },
                angle: { min: 200, max: 340 },
                gravityY: 900,
                lifespan: { min: 700, max: 1200 },
                scale: { start: 6, end: 2 },
                tint: [0xffd35c, 0xfff2b0, 0xffffff, 0xf2b53c],
                emitting: false
            });
            burst.setDepth(1600);
            burst.explode(48);
            this.time.delayedCall(1400, () => burst.destroy());
            await Promise.all(hops);
        }
        // Two closing lines at most: the foe's, then one of the party.
        const last = this.foes[this.foes.length - 1];
        this.winAct(last);
        await this.say(this.winLine(last));
        if (battleFeelOn('flavour')) {
            const react = this.closer();
            if (react) {
                this.closerAct(react);
                await this.say(t(react));
                stopCutin(this);
            }
        }
    }

    /** Acts out a closing line: a cut-in, or the fighter's own small movement (only someone standing has a line). */
    private closerAct(key: string): void {
        const id = key.split('.').pop() ?? '';
        const cut = CLOSER_CUTINS[id];
        if (cut) return void playCutin(this, cut, { hold: true }); // up until the line is left (victory)
        const f = this.crew.find((p) => p.id === id.split('_')[0] && p.hp > 0);
        if (!f || !actsOn()) return;
        if (id === 'grace') {
            // Two tiny nods, then she is done.
            this.playParty(f.sprite, f.id, 'idle');
            for (const ms of [350, 760]) this.time.delayedCall(ms, () => f.sprite.active && this.dip(f));
        } else void this.partyPose(f, 'victory'); // grace_2: she sits and looks over a paw
    }

    /** One of the party's closing lines (react_after.<who>, <who>_2, <who>_3...), never the one that closed the last fight. */
    private closer(): string | null {
        const up = this.crew.filter((p) => p.hp > 0);
        const lines = (up.length ? up : this.crew)
            .map((p) => {
                const base = `battle_flavour.react_after.${p.id}`;
                const keys = [base];
                for (let i = 2; has(`${base}_${i}`); i++) keys.push(`${base}_${i}`);
                return keys.filter((k) => has(k) && k !== lastCloser);
            })
            .filter((keys) => keys.length > 0);
        if (!lines.length) return null;
        lastCloser = Phaser.Utils.Array.GetRandom(Phaser.Utils.Array.GetRandom(lines));
        return lastCloser;
    }

    // ---------------------------------------------------------------- text

    /**
     * A battle line that moves on by itself after a short read (A skips it), so a three-against-three
     * fight doesn't need a press after every swing. Important lines still use say().
     */
    private async note(text: string, hold = 0): Promise<void> {
        await this.say(text, false);
        const rate = CHARS_PER_SECOND[getSettings().textSpeed];
        const ms = Math.max(hold, 650 + (text.length / rate) * 1000 * 0.6);
        await new Promise<void>((resolve) => {
            const timer = this.time.delayedCall(ms, () => {
                this.advance = null;
                resolve();
            });
            this.advance = () => {
                timer.remove();
                resolve();
            };
        });
    }

    protected showPrompt(text: string): void {
        super.showPrompt(this.agree(text));
        if (this.drawn && text) this.fitMessageBox(this.message.getWrappedText(this.agree(text)).length);
        this.banner?.setVisible(text !== '');
    }

    protected say(text: string, wait = true): Promise<void> {
        this.banner.setVisible(true);
        return super.say(this.agree(text), wait);
    }

    /** "The Neo Rays shrugs" → "shrug": the verb right after a plural foe's name, or one word on ("almost runs") (battle.plural). */
    private agree(text: string): string {
        const plural = (w: string) => (has(`battle.plural.verbs.${w}`) ? t(`battle.plural.verbs.${w}`) : w);
        for (const f of this.foes) {
            if (!has(`battle.plural.foes.${f.id}`)) continue;
            const parts = text.split(`${f.name} `);
            text = parts.map((p, i) => (i === 0 ? p : p.replace(/^([a-z]+)( [a-z]+)?/, (_m, w: string, next = '') => (plural(w) === w && next ? w + ' ' + plural(next.slice(1)) : plural(w) + next)))).join(`${f.name} `);
        }
        return text;
    }
}

/** Moves without an effect of their own borrow a close one. */
const FX_STAND_IN: Record<string, string> = {
    heroic_lunge: 'sword_slash',
    canteen_splash: 'splash',
    water_bowl_tip: 'soak',
    bowl_slosh: 'splash',
    bowl_flood: 'soak',
    bowl_splash_back: 'splash',
    three_on_one: 'zoomies'
};
