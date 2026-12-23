import Phaser from 'phaser';
import { DEPTH_25D, Depth25D, type TimeOfDay } from '../world/depth25d';
import { LEGEND } from '../world/asciiMap';
import { characterSheet, MAP_MUSIC, MUSIC, resolveSprite } from '../assets/manifest';
import { playMusic } from '../audio/music';
import { playSfx, setAmbience } from '../audio/sfx';
import { NPCS, SCRIPTS, type NpcDef } from '../content/content';
import { PIXEL_ZOOM, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { clearTaps, onInput, runHeld, takeDirection, type Direction } from '../input/Controls';
import { PH_TILES, PH_TILESET_KEY, TILE, type Facing } from '../placeholder/placeholderArt';
import { gameState, hasFlag, setFlag, START } from '../state/gameState';
import { autosave } from '../state/save';
import { Actor, ahead, facingBetween, OPPOSITE, RUN_MS } from '../world/Actor';
import { DEPTH_FX, DepthLook } from '../world/depthFx';
import { battleSceneKey } from '../battle/styles';
import { feelOn, reducedMotion } from '../world/feel';
import { showEmote } from '../world/lifeArt';
import { lookLine, nextAmbientLine, propLine, showBubble, WorldLife } from '../world/life';
import { MapArt, mapObjectKey, TOWER_FRONT, TOWER_KIT } from '../world/mapArt';
import { ENCOUNTERS, findWay, WALK_UP_MS, WildFoes, type WildFoe } from '../world/foes';
import { showPrompt } from '../world/promptLayer';
import type { JamBeat } from '../world/jam';
import { Band, LaserBeam } from '../world/stageFx';
import { loadStills, stillReady } from '../world/stills';
import { parseStops, Passersby } from '../world/passersby';
import { sideAnimKey } from '../battle/sideArt';
import { MemoryMarkers } from '../world/memories';
import { EmissiveLayer } from '../world/emissive';
import { actorFx, isFxEffect } from '../world/fxKit';
import { Feeding } from '../world/feeding';
import { walkingFreely } from './Pause';
import { TalkSigns } from '../world/talkSigns';
import { newRoad, travel, type Leg } from './Travel';
import { dressLocal, loadLocals, LocalHabits, LOCALS, LOCALS_ON, type LocalSpot } from '../world/locals';
import { addBowl, addPuddle, floorIsWet, WATER_BOWL } from '../world/waterBowl';
import { flyCrowShadow, isCrowShadow } from '../world/crowShadow';
import { allCluesFound, belongsAt, HER_MAP, brokenGlass, HerCottage, herChapterStarts, PERCH, playingAsHer, portCrates, seenBy, VISITS, type Visit } from '../world/nastia';
import { endingTakesOver } from '../epilogue/gate';

/** Scripts that play at another time of day (script id → time). */
const SCENE_TIME: Record<string, TimeOfDay> = {};

const TO_FACING: Record<Direction, Facing> = { up: 'north', down: 'south', left: 'west', right: 'east' };

type Props = Record<string, string | number | boolean>;

/** A `move:` or `face:` step as written in content. */
type Props2 = { move?: { who: string; path: Direction[] }; face?: { who: string; to: string } };
interface MapObject {
    type: string;
    name: string;
    x: number;
    y: number;
    props: Props;
}

interface Npc {
    actor: Actor;
    id: string;
    def: NpcDef;
    trainer?: { battle: string; script: string; sight: number };
    /** Only there while this flag condition holds (e.g. a guard who steps aside: two npc objects, `!clue` and `clue`). */
    cond?: string;
    /** Walks between these tiles and has nothing to say. */
    stroll?: [number, number][];
    /** Three tiles wide (the Volt Boys on their bikes). */
    wide?: boolean;
    /** The tiles a local who stays put fills. */
    fills?: [number, number][];
    /** Not here for now (clearTheHouse). */
    away?: boolean;
    /** Riding out of the picture after a lost fight. */
    leaving?: boolean;
}

/** Where a scene plays: the party walks there before its first line, and the camera comes close. Tiles; `look` is the camera's point. */
interface Staging {
    at: [number, number];
    facing: Facing;
    cats: [[number, number], [number, number]];
    look: [number, number];
    zoom: number;
    /** The walk comes before this line instead of the first one. The lines before it are read once: `read` is saved. */
    on?: { line: string; read: string };
    /** Only when the place plays by itself, not when he looks at it (he's there already). */
    auto?: boolean;
}
const STAGED: Record<string, Staging> = {
    // Beside Linux's bowl.
    water_bowl: { at: [6, 4], facing: 'west', cats: [[7, 3], [5, 5]], look: [5.6, 6.2], zoom: 4.4 },
    // Beside the phone in the sand, and in the alley under the Water Lady's window.
    midnight_sirens_encounter: { at: [10, 6], facing: 'east', cats: [[9, 5], [9, 7]], look: [10.9, 7], zoom: 4.2 },
    water_lady_porch: { at: [8, 14], facing: 'west', cats: [[9, 13], [9, 15]], look: [7.6, 17], zoom: 3.2 },
    // Beside the first-date table at the water's edge.
    port_arrival: { at: [16, 12], facing: 'east', cats: [[15, 12], [15, 13]], look: [17.8, 14.1], zoom: 4.6 },
    corner_table: { at: [16, 12], facing: 'east', cats: [[15, 12], [15, 13]], look: [17.8, 14.1], zoom: 4.6 },
    // In front of the throne, once the note on the door (at the top of the stairs) is read.
    crow_king_throne: { at: [8, 5], facing: 'north', cats: [[7, 5], [9, 5]], look: [8.5, 4.9], zoom: 4.8, on: { line: 'throne', read: 'throne_note_read' } },
    crow_king_defeated: { at: [8, 5], facing: 'north', cats: [[7, 5], [9, 5]], look: [8.5, 4.9], zoom: 4.8 },
    // The memories that play by themselves (recall in worldMaps.ts).
    home_tv: { at: [6, 5], facing: 'north', cats: [[5, 5], [7, 5]], look: [6.5, 4.4], zoom: 4.4, auto: true },
    moving_in_boxes: { at: [10, 15], facing: 'west', cats: [[11, 14], [11, 16]], look: [10, 14.8], zoom: 4.4, auto: true },
    meeting_bench: { at: [17, 11], facing: 'west', cats: [[18, 10], [18, 12]], look: [16, 11.4], zoom: 3.8, auto: true },
    first_apartment: { at: [4, 16], facing: 'east', cats: [[3, 15], [3, 16]], look: [5.6, 15.8], zoom: 3.6, auto: true },
    caldo_stall: { at: [4, 5], facing: 'north', cats: [[3, 5], [5, 5]], look: [5, 4.4], zoom: 4, auto: true },
    first_show: { at: [17, 4], facing: 'north', cats: [[16, 4], [18, 4]], look: [16.6, 4], zoom: 4, auto: true },
    tower_wall_notes: { at: [11, 1], facing: 'north', cats: [[10, 1], [12, 1]], look: [11.5, 2], zoom: 4.2 }
};

/** Evening light for the chapter she plays; off again on the next map. */
let herDusk = false;

/** Where a guest comes from and goes back to (the cottage door). */
const GUEST_DOOR: Record<string, [number, number]> = { hadera_hearth: [7, 7] };

/** Object types the player can look at with A (Story scripts). They block walking like the thing they stand for. */
const INSPECT_TYPES = ['sign', 'inspect'];

export interface OverworldData {
    /** Map id and spawn point name; omitted = resume at the position in the game state. */
    map?: string;
    spawn?: string;
}

/** The walkable world: one Tiled map at a time, the player with Grace and Linux following, NPCs, signs, warps. */
export default class Overworld extends Phaser.Scene {
    private map: Phaser.Tilemaps.Tilemap;
    private mapId: string;
    private solid: boolean[] = [];
    private objects: MapObject[] = [];
    /** Blockers that show a tile while they block (the Closed Door). */
    private blockerLooks: [MapObject, Phaser.GameObjects.Image][] = [];
    private depthLook: DepthLook | null = null;
    private depth25d: Depth25D | null = null;
    private mapArt: MapArt | null = null;
    private life: WorldLife | null = null;
    /** Round 2 visible wild foes (src/world/foes.ts). */
    private foes: WildFoes | null = null;
    /** Glowing windows and flames (Assets' _e masks, src/world/emissive.ts). */
    private glow: EmissiveLayer | null = null;
    /** Picture frames over the places that hold a memory (src/world/memories.ts). */
    private memories: MemoryMarkers | null = null;
    private band: Band | null = null;
    /** Anastasia is the player (src/world/nastia.ts): alone, in the cottage. */
    private her = false;
    private cottage: HerCottage | null = null;
    private puddle: Phaser.GameObjects.Image | null = null;
    private bowl: Phaser.GameObjects.Image | null = null;
    /** The scene the guest came for, and what she carries away. */
    private visit: Visit | null = null;
    /** A snack for the cats (src/world/feeding.ts). */
    private feeding: Feeding | null = null;
    private passersby: Passersby | null = null;
    private beam: LaserBeam | null = null;
    /** How long he has stood still (the button over what he faces shows after a moment). */
    private stillFor = 0;
    /** The camera looks here instead of at Sir Nati (a foe that just noticed him). */
    private lookAt: { x: number; y: number } | null = null;
    /** Who is in the talk that's on; the camera and the sharp band hold all of them. */
    private speakers: Phaser.GameObjects.Sprite[] = [];
    /** Moved a little sideways for a talk from above or below, so both can be seen (`home` = where they go back to). */
    private nudged: { sprite: Phaser.GameObjects.Sprite; home: () => number }[] = [];
    /** A chain of scripts in progress (encounter setups): what to do when the current one ends. */
    private chainNext: (() => void) | null = null;
    /** Who moves first in the next script battle (a wild foe whose own script starts the fight). */
    private pendingStrike: 'party' | 'foes' | undefined = undefined;
    /** Someone who walks in for one script and leaves after it (Anastasia at the garden gate). */
    private guest: Actor | null = null;
    /** People who came in after the map was built (the guest, or the Epilogue's). */
    private walkers: Actor[] = [];
    /** Gives someone created later what everyone on the map has: a shadow, lamp light and a sharp spot. Gone with the map. */
    addWalker(actor: Actor): void {
        this.walkers.push(actor);
        this.depthLook?.addActorShadow(actor.sprite);
        actor.sprite.once(Phaser.GameObjects.Events.DESTROY, () => (this.walkers = this.walkers.filter((w) => w !== actor)));
    }
    /** Anastasia's messenger pigeon and the note it drops (Story: port_arrival, anastasia_note_2/3). */
    private pigeon: { bird: Phaser.GameObjects.Sprite; note: Phaser.GameObjects.Image | null; dir: 'east' | 'west' } | null = null;
    /** The forced time of day before a script changed it (restored when the script ends). */
    private timeBefore: TimeOfDay | null | undefined = undefined;
    private bumps = 0;
    private lastBump = 0;
    private player: Actor;
    private followers: Actor[] = [];
    private npcs: Npc[] = [];
    /** The extra people (src/world/locals.ts), apart from the story's. */
    private locals: Npc[] = [];
    private dressed: { spot: LocalSpot; actor: Actor }[] = [];
    private habits: LocalHabits | null = null;
    /** True while a dialogue, battle, warp or cutscene has control. */
    private locked = false;
    /** After bumping a blocker's script, the player steps back the way they came. */
    private stepBackTo: Facing | null = null;

    constructor() {
        super('Overworld');
    }

    /** Only the art of the extra people on this map. */
    preload(): void {
        const data = this.scene.settings.data as OverworldData;
        if (!playingAsHer()) loadLocals(this, belongsAt(data.map ?? gameState().map)?.map ?? data.map ?? gameState().map);
    }

    create(data: OverworldData): void {
        this.locked = false;
        this.stepBackTo = null;
        this.npcs = [];
        this.talkSigns = new TalkSigns(this);
        this.locals = [];
        this.dressed = [];
        this.blockerLooks = [];
        clearTaps(); // a tap from a menu (e.g. Down to pick Continue) must not become a first step
        const state = gameState();
        this.mapId = data.map ?? state.map;
        if (!this.cache.tilemap.exists(this.mapId)) {
            // A save from an older build may name a map that's gone: start over at the start spawn.
            this.mapId = START.map;
            data = { map: START.map, spawn: START.spawn };
        }
        // A save from inside her chapter (or right after it) opens where it belongs.
        const place = belongsAt(this.mapId);
        if (place) {
            this.mapId = place.map;
            data = place;
        }
        if (hasFlag('nastia_done') && this.mapId !== HER_MAP) setFlag('nastia_back');
        this.her = playingAsHer();
        if (this.her) DEPTH_25D.forceTime = 'dusk';
        else if (herDusk) DEPTH_25D.forceTime = null;
        herDusk = this.her;
        this.visit = null;
        this.guest = null;
        this.pigeon = null;
        this.buildMap(this.mapId);

        let x = state.x;
        let y = state.y;
        let facing = state.facing;
        if (data.map || x < 0) {
            const spawn = this.objects.find((o) => o.type === 'spawn' && o.name === (data.spawn ?? 'start')) ?? this.objects.find((o) => o.type === 'spawn');
            x = spawn?.x ?? 1;
            y = spawn?.y ?? 1;
        }
        this.player = new Actor(this, this.her ? 'anastasia' : 'nati', x, y, facing);
        this.followers = this.her ? [] : [new Actor(this, 'grace', x, y, facing), new Actor(this, 'linux', x, y, facing)];
        // Followers start beside him where there's room, else on his tile, drawn just behind.
        this.followers.forEach((f, i) => f.sprite.setDepth(f.sprite.depth - 1 - i));
        this.spreadOut();
        this.savePosition();
        autosave();
        this.applyDepthLook();
        const music = MAP_MUSIC[this.mapId];
        if (music) playMusic(this, MUSIC[music], 1500);

        const cam = this.cameras.main;
        cam.setZoom(PIXEL_ZOOM);
        // A map smaller than the view is centred, with a dark surround.
        const w = this.map.widthInPixels;
        const h = this.map.heightInPixels;
        cam.setBounds(Math.min(0, (w - VIEW_WIDTH) / 2), Math.min(0, (h - VIEW_HEIGHT) / 2), Math.max(w, VIEW_WIDTH), Math.max(h, VIEW_HEIGHT));
        cam.setBackgroundColor(String(this.mapProp('background') ?? '#16301a'));
        cam.startFollow(this.player.sprite, true);
        cam.setRoundPixels(true);
        this.applyDepth25D();
        cam.fadeIn(350, 0, 0, 0);
        this.startLife();
        this.startFoes();
        this.memories = new MemoryMarkers(this, this.objects, this.player);
        if (this.mapId === 'port_ashdod_tavern' && this.mapArt) portCrates(this, mapObjectKey('crate'));
        this.puddle = null;
        this.bowl = this.mapId === WATER_BOWL.map ? addBowl(this, mapObjectKey(WATER_BOWL.bowl)) : null;
        this.wetFloor();
        if (this.mapId === HER_MAP && !hasFlag('finale_ready')) brokenGlass(this);
        this.cottage = this.her ? new HerCottage(this, this.objects) : null;
        this.lookAt = null;
        this.speakers = [];
        this.walkers = [];
        this.nudged = [];
        this.arriving = false;
        this.stillFor = 0;
        this.band = this.npcs.some((n) => n.id === 'yonatan') ? new Band(this, this.mapId, (id) => (id === 'nati' ? this.player : this.npcs.find((n) => n.id === id)?.actor)) : null;
        loadStills(this, this.mapId);
        this.habits = this.dressed.length ? new LocalHabits(this, this.dressed, this.player) : null;
        this.passersby = new Passersby(
            this.everyone().filter((n) => n.stroll).map((n) => ({ actor: n.actor, stops: n.stroll!, talks: this.locals.includes(n) })),
            this.player,
            (x, y) => !this.isBlocked(x, y) && !this.objectsAt(x, y).some((o) => o.type !== 'npc' && o.type !== 'trigger') && ![this.player, ...this.followers].some((a) => a.tx === x && a.ty === y),
            () => this.locked || this.battling()
        );
        this.beam = new LaserBeam(
            this,
            () => (this.battling() ? null : (this.foes?.list.find((f) => f.monster === 'red_dot')?.sprite ?? null)),
            (x, y) => this.depth25d?.drawnAt(x, y) ?? [x, y]
        );
        setAmbience(this, this.mapId);
        this.glow = new EmissiveLayer(this, () => this.depth25d?.look.lamps ?? 0);
        this.feeding = new Feeding(this, this.mapId, {
            cats: () => this.followers.filter((f) => f.sprite.active && f.sprite.visible).map((f) => f.id),
            free: () => walkingFreely(this.game) && !this.foes?.chasing(),
            feetY: () => {
                const s = this.player.sprite;
                return this.depth25d?.screenAt(s.x, s.y, 0)?.[1] ?? (s.y - this.cameras.main.worldView.y) * this.cameras.main.zoom;
            }
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.feeding?.destroy();
            this.feeding = null;
            this.glow?.destroy();
            this.glow = null;
            this.band?.destroy();
            this.beam?.destroy();
            setAmbience(this, null); // the next map asks for its own at once, so the same loop just carries on
        });

        onInput(this, (action) => {
            if (action === 'a') this.interact();
        });
        // Scene events outlive a restart, so replace rather than add listeners.
        for (const e of ['script-done', 'script-enter', 'script-line', 'script-fx', 'script-music', 'script-place', 'script-party', 'script-stage', 'script-warp', 'script-jam']) this.events.off(e);
        this.events.on('script-fx', (who: string, effect: string) => this.scriptFx(who, effect));
        this.events.on('script-music', (music: { played: boolean }) => {
            const boys = this.npcs.find((n) => n.wide);
            if (boys) void actorFx(this, boys.actor.sprite, 'notes');
            music.played = !!boys || !!this.band; // the band sends up its own notes as it plays
        });
        this.events.on('script-place', (boxTop: number, ask: { covered: boolean }) => {
            const s = this.player.sprite;
            const [, feet] = this.depth25d?.screenAt(s.x, s.y, 0) ?? [0, (s.y - this.cameras.main.worldView.y) * this.cameras.main.zoom];
            ask.covered = feet > boxTop + 20;
        });
        // The paper card looks for a place clear of the party: where they are on screen, as [left, top, right, bottom].
        this.events.on('script-party', (ask: { box?: [number, number, number, number] }) => {
            const at = [this.player, ...this.followers].map((a) => [this.depth25d?.screenAt(a.sprite.x, a.sprite.y, 0), this.depth25d?.screenAt(a.sprite.x, a.sprite.y, 44)]);
            const pts = at.flat().filter((q): q is [number, number] => !!q);
            if (pts.length) ask.box = [Math.min(...pts.map((q) => q[0])) - 60, Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])) + 60, Math.max(...pts.map((q) => q[1]))];
        });
        this.events.on('script-stage', (step: Props2, done: () => void) => void this.stage(step).then(done, done));
        this.events.on('script-jam', (what: JamBeat | 'start', streak: number, ask?: { wait?: Promise<void> }) => {
            if (ask) ask.wait = this.bandReady ?? undefined;
            else if (what !== 'start') this.jamBeat(what, streak);
        });
        this.events.on('script-warp', (map: string, spawn: string) => this.warp(map, spawn));
        // Scenes that play at another time of day (Story: the Night Siren memory in the cottage).
        this.events.on('script-enter', (id: string) => {
            if (id === 'anastasia_meets' && !this.her) void this.guestWalksIn('anastasia');
            if (id === 'band_join') this.bandReady = this.joinBand();
            const time = SCENE_TIME[id];
            if (time && this.depth25d) {
                this.timeBefore ??= DEPTH_25D.forceTime;
                DEPTH_25D.forceTime = time;
            }
        });
        this.events.on('script-line', (id: string, line: string, ask?: { wait?: Promise<void> }) => {
            const places = STAGED[id];
            if (ask && places?.on?.line === line && !hasFlag(places.on.read)) {
                setFlag(places.on.read);
                ask.wait = this.takePlaces(places).then(() => {
                    if (!this.player.sprite.active) return;
                    autosave(); // a reload from here on goes on at the throne
                    this.gather(id);
                });
            }
            const visit = VISITS.find((v) => v.map === this.mapId && [v.enter, v.hide?.on, v.leave].includes(line));
            if (visit?.enter === line) void this.visitBegins(visit);
            if (ask && visit?.hide?.on === line) ask.wait = this.hideParty(visit.hide);
            if (visit?.leave === line && this.guest) void this.guestLeaves();
            if (line === 'ap_pigeon_pass' && this.guest) this.pigeonArrives({ x: this.guest.sprite.x + 7, y: this.guest.sprite.y - 25, groundY: this.guest.sprite.y, note: false });
            if (line === 'g_turn') {
                const boss = this.foes?.list.find((f) => f.monster === 'manager_gastro');
                if (boss) this.foes!.leave(boss);
            }
            if (line === 'ap_leave' && this.pigeon) this.pigeonLeaves();
            if (line === 'n_pigeon_back') this.pigeonPerches(true);
            if (line === 'pigeon') this.pigeonArrives();
            if (this.guest && !this.speakers.includes(this.guest.sprite)) this.speakers.push(this.guest.sprite);
        });
        this.events.on('script-done', () => {
            this.band?.stop();
            this.lookAt = null;
            this.depth25d?.closeUp(null);
            this.speakers = [];
            this.stepBackTogether();
            if (this.guest) void this.guestLeaves();
            if (this.pigeon && !this.her) this.pigeonLeaves();
            if (this.timeBefore !== undefined) {
                DEPTH_25D.forceTime = this.timeBefore;
                this.timeBefore = undefined;
            }
            const next = this.chainNext;
            this.chainNext = null;
            if (next) next();
            else this.afterScript();
        });
        this.events.off('script-battle');
        this.events.on('script-battle', (battle: string, done: () => void) => {
            const strike = this.pendingStrike;
            this.pendingStrike = undefined;
            const won = () => {
                // The laser is switched off the moment the fight is won.
                const dot = this.foes?.list.find((f) => f.battle === battle && f.monster === 'red_dot');
                if (dot) this.foes!.remove(dot);
                this.wetFloor();
                done();
            };
            this.scene.launch(battleSceneKey(), { battle, strike, done: this.afterBattle(won) });
            this.scene.bringToTop(battleSceneKey());
        });

        if (!this.scene.isActive('Hud')) this.scene.launch('Hud');
        this.scene.bringToTop('Hud');
        this.game.events.emit('map-entered', this.map.properties);

        // The way home after the tower: src/epilogue/gate.ts takes the map from here.
        if (endingTakesOver(this, this.mapId)) {
            this.locked = true;
            return;
        }

        if (this.her) {
            if (hasFlag('nastia_opened')) this.pigeonPerches(false);
            this.locked = true;
            const here = this.player.sprite;
            this.time.delayedCall(300, () => {
                if (hasFlag('nastia_opened') || !SCRIPTS.nastia_open) return this.afterScript();
                void stillReady(this, 'nastia_open').then(() => here.active && this.runScript('nastia_open'));
            });
            return;
        }

        // A map can open with a script (the new-game start at home), once its condition holds.
        const enter = this.mapProp('enter_script');
        const enterIf = this.mapProp('enter_if');
        if (enter && (!enterIf || hasFlag(String(enterIf)))) {
            this.locked = true;
            const here = this.player.sprite;
            this.time.delayedCall(450, () => void stillReady(this, String(enter)).then(() => here.active && this.runScript(String(enter))));
        }
    }

    private mapProp(name: string): string | number | boolean | undefined {
        const list = (this.map.properties ?? []) as { name: string; value: string | number | boolean }[];
        return list.find((p) => p.name === name)?.value;
    }

    /** Back from a talk, a battle or a cutscene: save, show or hide conditional NPCs, maybe step back, unlock. */
    private afterScript(): void {
        autosave(); // checkpoint after every talk or battle (flags may have changed)
        for (const n of this.npcs) if (n.wide && n.actor.sprite.visible && !this.npcHere(n)) this.rideOff(n);
        this.refreshNpcs();
        if (endingTakesOver(this, this.mapId)) {
            this.locked = true;
            return;
        }
        if (this.her) {
            if (hasFlag('nastia_done')) return void this.herWayOut();
            if (allCluesFound() && SCRIPTS.nastia_conclusion) {
                this.stepBackTo = null;
                this.locked = true;
                return void this.time.delayedCall(350, () => this.runScript('nastia_conclusion'));
            }
        }
        const back = this.stepBackTo;
        this.stepBackTo = null;
        this.time.delayedCall(0, () => {
            this.locked = false;
            if (!back) return;
            // Only back off if the way is still shut (meowing the Closed Door open lets you walk on).
            const [fx, fy] = ahead(this.player.tx, this.player.ty, OPPOSITE[back]);
            if (!this.blockerAt(fx, fy)) return;
            const [bx, by] = ahead(this.player.tx, this.player.ty, back);
            if (!this.isBlocked(bx, by)) this.stepPlayer(bx, by);
        });
    }
    update(_time: number, delta: number): void {
        this.life?.update(delta, this.player.facing, this.player.moving);
        this.foes?.update(delta);
        this.glow?.update(delta);
        this.memories?.update(delta);
        this.cottage?.update(delta);
        this.beam?.update();
        this.passersby?.update(delta);
        this.refreshLocals();
        this.habits?.update();
        this.updatePrompt(delta);
        this.talkSigns?.update(this.npcs, this.player, this.locked || !!this.her);
        this.feeding?.update(delta);
        this.depthLook?.update(this.player.sprite, [this.player, ...this.followers, ...this.walkers, ...this.everyone().map((n) => n.actor)].map((a) => a.sprite), delta);
        if (this.locked) {
            clearTaps();
            return;
        }
        if (this.player.moving) return;
        this.arrive();
        if (this.locked) return;
        const dir = takeDirection();
        if (!dir) {
            this.player.idle();
            this.followers.forEach((f) => f.idle());
            return;
        }
        const facing = TO_FACING[dir];
        this.player.face(facing);
        const [nx, ny] = ahead(this.player.tx, this.player.ty, facing);
        // Walking into a wild foe starts the fight (from behind: you strike first).
        const foe = this.foes?.at(nx, ny);
        if (foe) {
            this.player.idle();
            return foe.sentry ? void this.challenge(foe) : this.engageFoe(foe, this.foes!.strikeFromPlayer(foe, facing));
        }
        if (this.isBlocked(nx, ny)) {
            this.player.idle();
            if (this.time.now - this.lastBump > 350) {
                // Walking into the same wall again and again: a sweat drop.
                this.bumps = this.time.now - this.lastBump < 1400 ? this.bumps + 1 : 1;
                this.lastBump = this.time.now;
                playSfx(this, 'bump', 0.7);
                if (this.bumps === 4 && feelOn('emotes')) showEmote(this, this.player.sprite.x, this.player.sprite.y, 'sweat', 700);
            }
            const blocker = this.blockerAt(nx, ny);
            if (blocker?.props.script) {
                this.stepBackTo = OPPOSITE[facing];
                this.runScript(String(blocker.props.script));
            }
            return;
        }
        // Running is for Sir Nati and the cats; Anastasia walks, and scenes always walk.
        this.stepPlayer(nx, ny, !this.her && runHeld() ? RUN_MS : undefined);
    }

    // ---------------------------------------------------------------- map

    /** Creatures, NPC habits, step effects and remarks (src/world/life.ts; switches in FEEL). */
    private startLife(): void {
        this.life?.destroy();
        this.life = new WorldLife(this, this.mapId, {
            player: this.player,
            npcs: () =>
                this.npcs
                    .filter((n) => this.npcHere(n))
                    .map((n) => ({ actor: n.actor, id: n.id, watching: () => this.undefeated(n), stays: !!n.cond || !!n.trainer || !!n.stroll, signed: !!this.talkSigns?.has(n.id) })),
            free: (x, y) => !this.isBlocked(x, y) && this.objectsAt(x, y).length === 0 && !(x === this.player.tx && y === this.player.ty),
            locked: () => this.locked,
            groundAt: (x, y) => this.groundAt(x, y),
            mapSize: () => [this.map.width, this.map.height],
            party: () => this.followers
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.life?.destroy();
            this.life = null;
            this.cameras?.main?.setFollowOffset(0, 0);
        });
    }

    /** The placeholder tile id on the ground layer (-1 off the map). */
    private groundAt(x: number, y: number): number {
        const tile = this.map.getTileAt(x, y, false, 'ground');
        return tile ? tile.index - 1 : -1;
    }

    /** The real 2.5D prototype (src/world/depth25d.ts): tilted ground, upright billboards, lighting. */
    private applyDepth25D(): void {
        this.depth25d?.destroy();
        this.depth25d = null;
        if (import.meta.env.DEV) {
            (window as unknown as { __depth25d: unknown }).__depth25d = Object.assign(DEPTH_25D, {
                reapply: () => this.scene.restart({ map: this.mapId }),
                cost: () => this.depth25d?.costMs
            });
        }
        if (!this.mapArt || !Depth25D.wanted(this, this.mapId)) return;
        const d = new Depth25D(this, this.mapId, {
            player: () => this.lookAt ?? this.talkCentre() ?? this.player.sprite,
            speakers: () => this.speakers,
            facing: () => this.player.facing,
            moving: () => this.player.moving,
            worldSize: () => [this.map.widthInPixels, this.map.heightInPixels],
            background: () => String(this.mapProp('background') ?? '#16301a'),
            // Stone walls stand too, except in the tower, whose kit walls already stand as pieces.
            isWall: (x, y) => !this.mapArt?.isHouse(x, y) && [LEGEND.W, LEGEND.X, ...(TOWER_KIT.maps.has(this.mapId) || this.mapId === TOWER_FRONT.map ? [] : [LEGEND.H])].includes(this.groundAt(x, y)),
            lit: () => [this.player, ...this.followers, ...this.walkers, ...this.everyone().map((n) => n.actor)].map((a) => a.sprite),
            sharp: () => this.worthSeeing()
        });
        this.depth25d = d;
        if (this.depthLook) this.depthLook.tiltShiftOverride = { band: 0.1, fade: 0.28, blur: 7 };
        const focus = () => {
            if (!this.depthLook) return;
            this.depthLook.focusOverride = this.depth25d ? d.focus : null;
            if (this.depthLook.tiltShiftOverride) this.depthLook.tiltShiftOverride.band = d.focusHalf;
            this.depthLook.spots = this.depth25d ? d.spots : [];
            this.depthLook.bloomK = this.depth25d ? d.bloom : 1;
            this.depthLook.lift = this.depth25d ? d.lift : 0;
            this.depthLook.bloomOff = !!this.depth25d && d.level >= 2; // the lowest 2.5D quality drops the bloom
            this.depthLook.gradeOverride = this.depth25d ? d.grade : null;
            this.depthLook.shimmer = this.depth25d ? d.shimmer : 0;
            this.depthLook.splitOverride = this.depth25d ? d.split : null;
            this.depthLook.vignetteOverride = this.depth25d ? d.vignette : null;
        };
        this.events.on(Phaser.Scenes.Events.UPDATE, focus);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.events.off(Phaser.Scenes.Events.UPDATE, focus);
            this.depth25d = null;
        });
    }

    /** Everyone, and everything with something to say, nearest first after the party: the blur and the dim edges leave them alone. */
    private worthSeeing(): { x: number; y: number; wide?: boolean }[] {
        const p = this.player.sprite;
        const party = [p, ...this.followers.map((f) => f.sprite), ...this.speakers];
        const others: { x: number; y: number; wide?: boolean }[] = this.everyone().filter((n) => n.actor.sprite.visible).map((n) => ({ x: n.actor.sprite.x, y: n.actor.sprite.y, wide: n.wide }));
        for (const f of this.foes?.list ?? []) others.push(f.sprite);
        if (this.mapId === 'pizza_oasis') others.push({ x: 6 * TILE, y: 2.4 * TILE, wide: true }); // Caldo's sign
        if (this.pigeon) others.push(this.pigeon.bird);
        for (const w of this.walkers) others.push(w.sprite);
        for (const o of this.objects) if (INSPECT_TYPES.includes(o.type)) others.push({ x: o.x * TILE + TILE / 2, y: (o.y + 1) * TILE });
        const far = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
        return [...party, ...others.sort((a, b) => far(a) - far(b))];
    }

    /** The 2.5D prototype look (src/world/depthFx.ts), on the maps it lists. */
    private applyDepthLook(): void {
        this.depthLook?.destroy();
        this.depthLook = null;
        this.cameras.main.resetPostPipeline();
        if (import.meta.env.DEV) {
            // Live tuning from the console: change window.__depthFx, then call window.__depthFx.reapply().
            (window as unknown as { __depthFx: unknown }).__depthFx = Object.assign(DEPTH_FX, { reapply: () => this.applyDepthLook() });
        }
        if (!DepthLook.wanted(this, this.mapId)) return;
        this.depthLook = new DepthLook(this, this.map, this.mapId);
        for (const a of [this.player, ...this.followers, ...this.everyone().map((n) => n.actor)]) this.depthLook.addActorShadow(a.sprite);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.depthLook?.destroy();
            this.depthLook = null;
        });
    }

    private buildMap(id: string): void {
        this.map = this.make.tilemap({ key: id });
        const tilesets = this.map.tilesets.map((ts) =>
            this.map.addTilesetImage(ts.name, ts.name === 'placeholder' ? PH_TILESET_KEY : ts.name)!
        );
        const solid = new Array<boolean>(this.map.width * this.map.height).fill(false);
        for (const layerData of this.map.layers) {
            const layer = this.map.createLayer(layerData.name, tilesets)!;
            if (layerData.name === 'above') layer.setDepth(100000);
            if (layerData.name === 'collision') layer.setVisible(false);
            layer.forEachTile((tile) => {
                if (tile.index < 0) return;
                if (layerData.name === 'collision' || tile.properties?.collides) solid[tile.y * this.map.width + tile.x] = true;
            });
        }
        this.solid = solid;

        // Assets' map art over the placeholder logic layers (src/world/mapArt.ts); the placeholders hide.
        if (MapArt.ready(this)) {
            const ground = this.map.getLayer('ground')?.tilemapLayer;
            if (ground) {
                const cells: number[] = [];
                ground.forEachTile((t) => cells.push(t.index - 1));
                this.mapArt = new MapArt(this, id, this.map.width, this.map.height, cells);
                ground.setVisible(false);
                this.map.getLayer('above')?.tilemapLayer?.setVisible(false);
                this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
                    this.mapArt?.destroy();
                    this.mapArt = null;
                });
            }
        }

        const raw = this.map.getObjectLayer('objects')?.objects ?? [];
        this.objects = raw.map((o) => ({
            type: (o.type || (o as { class?: string }).class || '') as string,
            name: o.name ?? '',
            x: Math.floor((o.x ?? 0) / TILE),
            y: Math.floor((o.y ?? 0) / TILE),
            props: Object.fromEntries(((o.properties ?? []) as { name: string; value: string | number | boolean }[]).map((p) => [p.name, p.value]))
        }));
        this.objects = seenBy(this.her, this.objects);
        // Decor is drawn only by the map art (src/world/decor.ts); without it there'd be invisible walls.
        if (this.mapArt) this.mapArt.placeDecor(this.objects.filter((o) => o.type === 'decor'));
        else this.objects = this.objects.filter((o) => o.type !== 'decor');

        for (const o of this.objects) {
            const look = o.type === 'blocker' && o.props.look ? PH_TILES[String(o.props.look) as keyof typeof PH_TILES] : undefined;
            if (look !== undefined) {
                const img = this.add.image(o.x * TILE, o.y * TILE, PH_TILESET_KEY, look).setOrigin(0).setDepth(o.y * TILE);
                this.blockerLooks.push([o, img]);
            }
        }

        for (const o of this.objects) {
            if (o.type !== 'npc' && o.type !== 'trainer') continue;
            const npcId = String(o.props.npc);
            const def = NPCS[npcId] ?? { sprite: 'villager_a' };
            // An NPC with its own sprite sheet uses it; others use the sprite npcs.yaml names (or its stand-in).
            const actor = new Actor(this, characterSheet(npcId) ? npcId : resolveSprite(def.sprite), o.x, o.y, (o.props.facing as Facing) ?? 'south');
            const npc: Npc = { actor, id: npcId, def, cond: o.props.if ? String(o.props.if) : undefined };
            if (o.type === 'trainer') npc.trainer = { battle: String(o.props.battle), script: String(o.props.script ?? ''), sight: Number(o.props.sight ?? 4) };
            if (o.props.stroll) npc.stroll = parseStops(o.props.stroll);
            if (npcId === 'volt_boys') {
                // All three of them, on their bikes (the fight's side view).
                const anim = sideAnimKey(this, npcId, 'idle');
                if (anim) {
                    actor.rideOn(anim, 0.56, 91 / 96);
                    npc.wide = true;
                }
            }
            this.npcs.push(npc);
        }
        this.refreshNpcs();
        if (!this.her) this.placeLocals();
    }

    private placeLocals(): void {
        const placed: { spot: LocalSpot; actor: Actor }[] = [];
        for (const spot of LOCALS_ON ? (LOCALS[this.mapId] ?? []) : []) {
            const tiles = spot.tiles ?? 1;
            let actor = placed.find((p) => p.spot.id === spot.sharedWith)?.actor;
            if (spot.sharedWith && !actor) continue;
            if (!actor) {
                actor = new Actor(this, spot.id, spot.x, spot.y, spot.facing);
                if (!dressLocal(this, spot, actor)) {
                    actor.sprite.destroy();
                    continue;
                }
                actor.sprite.x += ((tiles - 1) * TILE) / 2;
                if (spot.lift) {
                    const ground = actor.sprite.y + (spot.front ?? 0);
                    actor.sprite.setY(actor.sprite.y - spot.lift).setDepth(ground).setData('groundY', ground);
                }
                placed.push({ spot, actor });
            }
            this.locals.push({ actor, id: spot.id, def: NPCS[spot.id], stroll: spot.stroll, cond: spot.if, fills: spot.stroll ? undefined : Array.from({ length: tiles }, (_, i) => [spot.x + i, spot.y] as [number, number]) });
        }
        this.refreshLocals();
        this.dressed = placed;
    }

    /** The last one listed wins a shared tile (both backgammon players sit in one picture). */
    private localAt(x: number, y: number): Npc | undefined {
        return [...this.locals].reverse().find((n) => this.npcHere(n) && (n.fills ?? [[n.actor.tx, n.actor.ty]]).some(([fx, fy]) => fx === x && fy === y));
    }

    private refreshLocals(): void {
        for (const n of this.locals) n.actor.sprite.setVisible(this.npcHere(n));
    }

    private everyone(): Npc[] {
        return [...this.npcs, ...this.locals];
    }

    /** When Anastasia comes out of the cottage, Natasha isn't seen inside: two blonde heads at once look like a mistake. Back with the next visit. */
    private clearTheHouse(): void {
        if (this.mapId !== START.map) return;
        for (const n of this.npcs) if (n.id === 'natasha') n.away = true;
        this.refreshNpcs();
    }

    private npcHere(n: Npc): boolean {
        if (n.away) return false;
        // The Volt Boys ride off once they've lost.
        if (n.wide && !this.undefeated(n)) return false;
        return !n.cond || n.cond.split(',').every((f) => hasFlag(f));
    }

    private rideOff(n: Npc): void {
        n.leaving = true;
        n.actor.face('east');
        this.tweens.add({ targets: n.actor.sprite, x: n.actor.sprite.x + 420, duration: 1700, ease: 'Quad.easeIn' });
        this.tweens.add({ targets: n.actor.sprite, alpha: 0, delay: 1300, duration: 400, onComplete: () => ((n.leaving = false), n.actor.sprite.setVisible(false)) });
    }

    /** Linux won. The floor lost. */
    private wetFloor(): void {
        if (this.puddle || this.mapId !== WATER_BOWL.map || !floorIsWet()) return;
        this.puddle = addPuddle(this, mapObjectKey(WATER_BOWL.puddle));
        const empty = mapObjectKey(WATER_BOWL.empty);
        if (this.textures.exists(empty)) this.bowl?.setTexture(empty);
    }

    private refreshNpcs(): void {
        for (const n of this.npcs) n.actor.sprite.setVisible(this.npcHere(n) || !!n.leaving);
        for (const [o, img] of this.blockerLooks) img.setVisible(!o.props.if || hasFlag(String(o.props.if)));
    }

    private blockerAt(x: number, y: number): MapObject | undefined {
        return this.objectsAt(x, y).find((o) => o.type === 'blocker' && (!o.props.if || hasFlag(String(o.props.if))));
    }

    private isBlocked(x: number, y: number): boolean {
        if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return true;
        if (this.solid[y * this.map.width + x]) return true;
        if (this.objectsAt(x, y).some((o) => INSPECT_TYPES.includes(o.type) || (o.type === 'decor' && o.props.blocks))) return true;
        if (this.blockerAt(x, y)) return true;
        if (this.localAt(x, y)) return true;
        // Three bikes fill three tiles, and whoever stood right behind them would be hidden.
        return this.npcs.some((n) => this.npcHere(n) && ((n.actor.tx === x && n.actor.ty === y) || (n.wide && ((Math.abs(n.actor.tx - x) === 1 && n.actor.ty === y) || (n.actor.tx === x && n.actor.ty - 1 === y)))));
    }

    private objectsAt(x: number, y: number): MapObject[] {
        return this.objects.filter((o) => o.x === x && o.y === y);
    }

    // ---------------------------------------------------------------- movement

    private async stepPlayer(nx: number, ny: number, ms?: number): Promise<void> {
        this.tweens.killTweensOf(this.player.sprite); // a step back together that isn't over yet
        const trail: [number, number][] = [[this.player.tx, this.player.ty], ...this.followers.map((f) => [f.tx, f.ty] as [number, number])];
        const moves: Promise<void>[] = [this.player.stepTo(nx, ny, ms)];
        this.life?.onStep(this.player, nx, ny, true);
        this.followers.forEach((f, i) => {
            const [tx, ty] = trail[i];
            if (f.tx !== tx || f.ty !== ty) {
                moves.push(f.stepTo(tx, ty, ms));
                this.life?.onStep(f, tx, ty, false);
            }
        });
        this.arriving = true;
        await Promise.all(moves);
        this.arrive();
    }

    /**
     * The end of a step, once: update() calls it in the very frame he arrives, before a held key starts the next step
     * (otherwise the next step's tile was checked twice, and every exit loaded its map two times).
     */
    private arriving = false;
    private talkSigns?: TalkSigns;
    private arrive(): void {
        if (!this.arriving || this.player.moving) return;
        this.arriving = false;
        this.savePosition();
        if (!this.locked) this.afterStep();
    }

    private afterStep(): void {
        const here = this.objectsAt(this.player.tx, this.player.ty);
        const warp = here.find((o) => o.type === 'warp');
        if (warp) return this.warp(String(warp.props.map), String(warp.props.spawn));
        const trigger = here.find((o) => o.type === 'trigger' && this.triggerArmed(o));
        if (trigger && !this.battling()) return this.fireTrigger(trigger);
        const sentry = this.foes?.watching();
        if (sentry && !this.battling()) return void this.challenge(sentry);
        const trainer = this.trainerWatching();
        if (trainer) this.spotted(trainer);
    }

    /** Step-on triggers: `if` flag condition; `once` = only the first time (flag `seen_<map>_<group or name>`; tiles of one group fire once together). */
    private triggerArmed(o: MapObject): boolean {
        // A step-on battle the visible foes replaced (kept for ENCOUNTERS.wildFoes = false).
        if (o.props.foeless && ENCOUNTERS.wildFoes) return false;
        if (o.props.recall && hasFlag('finale_ready')) return false;
        // Story hasn't written it (yet): it stays armed.
        if (o.props.script && !SCRIPTS[String(o.props.script)]) return false;
        if (o.props.foe && !this.foes?.list.some((f) => f.name === o.props.foe)) return false;
        // Several conditions: all of them, with commas.
        if (o.props.if && !String(o.props.if).split(',').every((f) => hasFlag(f))) return false;
        return !(o.props.once && hasFlag(this.triggerFlag(o)));
    }

    private triggerFlag(o: MapObject): string {
        return `seen_${this.mapId}_${o.props.group || o.name || `${o.x}_${o.y}`}`;
    }

    /** A trigger runs a script, or starts a placed wild battle directly (`battle`, its lines come from battles.yaml). */
    private fireTrigger(o: MapObject): void {
        if (o.props.once) setFlag(this.triggerFlag(o));
        this.player.idle();
        this.followers.forEach((f) => f.idle());
        if (isCrowShadow(o.props.script)) {
            this.locked = true;
            return void this.shadowPasses().then(() => this.player.sprite.active && this.runScript(String(o.props.script), true));
        }
        const foe = o.props.foe && this.foes?.list.find((f) => f.name === o.props.foe);
        if (foe) return void this.challenge(foe);
        if (o.props.script) return this.runScript(String(o.props.script), true);
        if (!o.props.battle) return;
        this.locked = true;
        if (this.scene.isActive('Hud')) this.scene.sleep('Hud');
        this.scene.launch(battleSceneKey(), {
            battle: String(o.props.battle),
            done: this.afterBattle(() => {
                if (this.scene.isSleeping('Hud')) this.scene.wake('Hud');
                this.afterScript();
            })
        });
        this.scene.bringToTop(battleSceneKey());
    }

    // ---------------------------------------------------------------- trainers

    private undefeated(npc: Npc): boolean {
        return !!npc.trainer && !hasFlag(`beat_${npc.trainer.battle}`);
    }

    /** A trainer who hasn't been beaten and can see the player along its facing direction. */
    private trainerWatching(): Npc | undefined {
        return this.npcs.find((npc) => {
            if (!this.undefeated(npc) || !this.npcHere(npc)) return false;
            if (npc.wide) {
                // Three bikes side by side watch three lanes, whatever lies in them: nobody slips past.
                const [dx, dy] = [this.player.tx - npc.actor.tx, this.player.ty - npc.actor.ty];
                return dy > 0 && dy <= npc.trainer!.sight && Math.abs(dx) <= 1;
            }
            let [x, y] = [npc.actor.tx, npc.actor.ty];
            for (let i = 0; i < npc.trainer!.sight; i++) {
                [x, y] = ahead(x, y, npc.actor.facing);
                if (x === this.player.tx && y === this.player.ty) return true;
                if (this.isBlocked(x, y)) return false;
            }
            return false;
        });
    }

    /** "!" over the trainer, it walks up to the player, then its script (which starts the battle) runs. */
    private async spotted(npc: Npc): Promise<void> {
        this.locked = true;
        this.player.idle();
        this.followers.forEach((f) => f.idle());
        // Round 2 challengers: Story's comic setup instead of "!" and the walk-up, then the trainer's own script.
        if (ENCOUNTERS.challengers && SCRIPTS[`setup_${npc.id}`]) {
            npc.actor.face(facingBetween(npc.actor.tx, npc.actor.ty, this.player.tx, this.player.ty));
            this.player.face(facingBetween(this.player.tx, this.player.ty, npc.actor.tx, npc.actor.ty));
            this.runChain([`setup_${npc.id}`], () => this.runScript(npc.trainer!.script));
            return;
        }
        let mark: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image | null = null;
        // Assets' animated emote sheet: the "!" pops in, holds, fades.
        const emote = feelOn('emotes') ? showEmote(this, npc.actor.sprite.x, npc.actor.sprite.y, 'alert', 420) : null;
        if (emote) {
            playSfx(this, 'alert', 0.9);
            // Linux is scared of loud strangers.
            this.followers.find((f) => f.id === 'linux')?.playOnce('flinch');
            await emote;
        } else if (feelOn('emotes') && this.textures.exists('emote-alert')) {
            // Assets' "!" bubble pops in above and a little right of the head (its tail points down-left).
            mark = this.add.image(npc.actor.sprite.x + 8, npc.actor.sprite.y - 42, 'emote-alert').setOrigin(0.5, 1).setDepth(200000).setScale(0.2);
            this.tweens.add({ targets: mark, scale: 1, duration: 220, ease: 'Back.easeOut' });
            playSfx(this, 'reveal', 0.5);
        } else {
            const g = this.add.graphics().setDepth(200000);
            g.fillStyle(0xffffff).fillRoundedRect(-6, -30, 12, 22, 3).fillCircle(0, 0, 4);
            g.lineStyle(2, 0x000000).strokeRoundedRect(-6, -30, 12, 22, 3);
            g.setPosition(npc.actor.sprite.x, npc.actor.sprite.y - 44);
            mark = g;
        }
        if (mark) {
            await new Promise((r) => this.time.delayedCall(700, r));
            mark.destroy();
        }
        // Round 3: round obstacles, and never longer than WALK_UP_MS, so a blocked way can't lock the game.
        const wide = npc.wide;
        npc.wide = false; // they aren't in their own way
        const way = findWay([npc.actor.tx, npc.actor.ty], [this.player.tx, this.player.ty], (x, y) => !this.isBlocked(x, y)) ?? [];
        npc.wide = wide;
        // Three bikes need room: they stop two tiles away.
        while (npc.wide && way.length && Math.max(Math.abs(way[way.length - 1][0] - this.player.tx), Math.abs(way[way.length - 1][1] - this.player.ty)) < 2) way.pop();
        const until = this.time.now + WALK_UP_MS;
        for (const [nx, ny] of way) {
            if (this.time.now > until) break;
            await npc.actor.stepTo(nx, ny);
        }
        npc.actor.face(facingBetween(npc.actor.tx, npc.actor.ty, this.player.tx, this.player.ty));
        npc.actor.idle();
        this.player.face(facingBetween(this.player.tx, this.player.ty, npc.actor.tx, npc.actor.ty));
        this.runScript(npc.trainer!.script);
    }

    /** A sentry sees you (round 3): "!", it walks up, then its script with the fight. */
    private async challenge(foe: WildFoe): Promise<void> {
        this.locked = true;
        this.player.idle();
        this.followers.forEach((f) => f.idle());
        // A fight with its own place: the party walks there first.
        const places = foe.script ? STAGED[foe.script] : undefined;
        if (places) {
            const here = this.player.sprite;
            await this.takePlaces(places);
            if (!here.active) return;
            await this.foes!.notice(foe);
            return this.engageFoe(foe, undefined, true);
        }
        this.player.face(facingBetween(this.player.tx, this.player.ty, foe.tx, foe.ty));
        // The camera leans toward it while it makes up its mind, and comes back with it.
        const s = this.player.sprite;
        this.lookAt = { x: (s.x + foe.sprite.x) / 2, y: (s.y + foe.sprite.y) / 2 };
        await this.foes!.notice(foe);
        this.lookAt = null;
        // The cats get behind him while it comes, so it stops in front of him and not among them.
        this.player.face(facingBetween(this.player.tx, this.player.ty, foe.tx, foe.ty));
        this.makeRoom(true);
        await this.foes!.walkUp(foe);
        this.engageFoe(foe, undefined, true);
    }

    private warp(map: string, spawn: string): void {
        playSfx(this, 'door', 0.8);
        this.locked = true;
        this.cameras.main.fadeOut(250, 0, 0, 0);
        // Between two areas: the travel map, once per road. The port's exit leads to her evening first.
        let legs: Leg[] = [];
        if (herChapterStarts(this.mapId, map)) {
            setFlag('nastia_started');
            legs = [{ who: 'her', from: this.mapId, to: HER_MAP }];
            [map, spawn] = [HER_MAP, 'from_route'];
        } else legs = newRoad(this.mapId, map);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => void this.travelTo(legs, map, spawn));
    }

    private async travelTo(legs: Leg[], map: string, spawn: string): Promise<void> {
        await travel(this, legs);
        if (this.scene.isSleeping('Hud')) this.scene.wake('Hud');
        this.scene.restart({ map, spawn });
    }

    /** She has made up her mind: out through the garden gate. Then it's his turn again, on the road he had taken. */
    private async herWayOut(): Promise<void> {
        this.locked = true;
        const until = this.time.now + 4500;
        const gate = this.objects.find((o) => o.props.script === 'nastia_gate');
        const way = gate ? (findWay([this.player.tx, this.player.ty], [gate.x, gate.y], (x, y) => !this.isBlocked(x, y)) ?? []) : [];
        for (const [x, y] of way) {
            if (this.time.now > until || !this.player.sprite.active) break;
            await this.stepPlayer(x, y);
        }
        if (!this.player.sprite.active) return;
        this.player.idle();
        playSfx(this, 'door', 0.8);
        this.cameras.main.fadeOut(350, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => void this.travelTo([{ who: 'her', from: HER_MAP, to: 'pizza_oasis' }, ...newRoad('port_ashdod_tavern', 'dusty_dunes')], 'dusty_dunes', 'from_port'));
    }

    /** The Crow King's shadow, with a feather for the tile in front of them. */
    private async shadowPasses(): Promise<void> {
        const p = this.player;
        const spot = [ahead(p.tx, p.ty, p.facing), [p.tx + 1, p.ty], [p.tx - 1, p.ty], [p.tx, p.ty + 1]].find(([x, y]) => !this.isBlocked(x, y)) ?? [p.tx, p.ty];
        await flyCrowShadow(this, { x: spot[0] * TILE + TILE / 2 + 5, y: (spot[1] + 1) * TILE - 5 });
    }

    private savePosition(): void {
        const s = gameState();
        s.map = this.mapId;
        s.x = this.player.tx;
        s.y = this.player.ty;
        s.facing = this.player.facing;
    }

    // ---------------------------------------------------------------- interaction

    /** A: talk to whoever (or read whatever) is in front of the player. */
    /** Any battle scene running over the map (all styles' keys start with "Battle"). */
    private battling(): boolean {
        return this.scene.manager.getScenes(true).some((s) => s.scene.key.startsWith('Battle'));
    }

    /** Wraps a battle's done: the press that closes the battle must not also talk to whatever the player faces. */
    private afterBattle(done: () => void): () => void {
        return () => {
            this.quietUntil = this.time.now + 350;
            done();
        };
    }

    private quietUntil = 0;

    /** Over a person or a thing with something to say, the button that does it. Nothing on touch (its button is on screen). */
    private personAt(x: number, y: number): Npc | undefined {
        return this.npcs.find((n) => this.npcHere(n) && n.actor.sprite.visible && n.actor.tx === x && n.actor.ty === y) ?? this.localAt(x, y);
    }

    /**
     * Which way there's someone or something with a thing to say, right beside him: the one he faces first, then people,
     * then things. With the tilted view it's hard to tell which tile he looks at, so facing it isn't asked for.
     */
    private talkSide(): Facing | null {
        const p = this.player;
        const sides: Facing[] = [p.facing, ...(['north', 'east', 'west', 'south'] as Facing[]).filter((f) => f !== p.facing)];
        const person = (f: Facing) => !!this.personAt(...ahead(p.tx, p.ty, f))?.def.talk?.length;
        const thing = (f: Facing) => this.objectsAt(...ahead(p.tx, p.ty, f)).some((o) => INSPECT_TYPES.includes(o.type) && !!SCRIPTS[String(o.props.script)]);
        if (person(p.facing) || thing(p.facing)) return p.facing;
        return sides.find(person) ?? sides.find(thing) ?? null;
    }

    private updatePrompt(delta: number): void {
        const idle = !this.locked && !this.player.moving && !this.battling();
        this.stillFor = idle ? this.stillFor + delta : 0;
        const show = this.stillFor > 220 && feelOn('prompt');
        const side = show && this.talkSide();
        if (!side) return;
        const [fx, fy] = ahead(this.player.tx, this.player.ty, side);
        const npc = this.personAt(fx, fy);
        // Clear of the head, the sign or the memory frame it belongs to.
        const lift = (npc ? 58 : this.memories?.shows(fx, fy) ? 76 : 48) + (reducedMotion() ? 0 : Math.sin(this.time.now / 260));
        // Looking down at something, the place over it is his own face: the button goes beside it.
        const down = side === 'south';
        const [wx, wy] = [fx * TILE + TILE / 2 + (down ? 28 : 0), (fy + 1) * TILE - 3];
        const cam = this.cameras.main;
        const [x, y] = this.depth25d?.screenAt(wx, wy, down ? lift - 34 : lift) ?? [(wx - cam.worldView.x) * cam.zoom, (wy - lift - cam.worldView.y) * cam.zoom];
        showPrompt(this.game, x, Math.max(40, y));
    }

    private interact(): void {
        if (this.locked || this.player.moving || this.battling() || this.time.now < this.quietUntil) return;
        // Beside him but not in front: he turns to it first. Never past a door or gate he is facing.
        const side = this.blockerAt(...ahead(this.player.tx, this.player.ty, this.player.facing))?.props.script ? null : this.talkSide();
        if (side) this.player.face(side);
        const [fx, fy] = ahead(this.player.tx, this.player.ty, this.player.facing);
        const npc = this.personAt(fx, fy);
        if (npc) {
            npc.actor.face(OPPOSITE[this.player.facing]);
            if (this.undefeated(npc)) return this.runScript(npc.trainer!.script);
            const rule = npc.def.talk?.find((r) => !r.if || hasFlag(r.if));
            if (!rule) return;
            // After their main talk, NPCs answer with a short ambient line in a bubble (a, b, c, then the main talk again).
            const heard = `heard_${rule.say}`;
            if (feelOn('bubbles') && hasFlag(heard)) {
                const line = nextAmbientLine(npc.id);
                if (line) return showBubble(this, npc.actor.sprite, line);
            }
            if (SCRIPTS[rule.say]) setFlag(heard);
            this.runScript(rule.say);
            return;
        }
        const thing = this.objectsAt(fx, fy).find((o) => INSPECT_TYPES.includes(o.type) || (o.type === 'blocker' && o.props.script));
        if (thing?.props.script) return this.runScript(String(thing.props.script));
        // Anything else you face: a describing line, if Story wrote one for it.
        const decor = this.objectsAt(fx, fy).find((o) => o.type === 'decor');
        const line = !feelOn('props') || thing ? null : decor ? lookLine(String(decor.props.look)) : propLine(this.mapId, this.groundAt(fx, fy));
        if (line) {
            this.locked = true;
            this.scene.launch('Dialogue', { script: '', lines: [line], caller: this.scene.key });
            this.scene.bringToTop('Dialogue');
            return;
        }
        // Nothing in front of him, but a memory's frame floats right beside him: he turns to it.
        const near = thing ? undefined : this.memories?.beside(this.player.tx, this.player.ty);
        const memory = near && this.objectsAt(near.tx, near.ty).find((o) => o.props.memory && o.props.script);
        if (!near || !memory) return;
        this.player.face(facingBetween(this.player.tx, this.player.ty, near.tx, near.ty));
        this.runScript(String(memory.props.script));
    }

    // ---------------------------------------------------------------- encounters (round 2, item 7)

    private startFoes(): void {
        this.foes?.destroy();
        const list = this.objects.filter((o) => o.type === 'foe');
        this.foes = list.length
            ? new WildFoes(this, list, {
                  player: this.player,
                  followers: this.followers,
                  free: (x, y) => !this.isBlocked(x, y) && !this.objectsAt(x, y).some((o) => o.type !== 'foe') && !this.npcs.some((n) => this.npcHere(n) && n.actor.tx === x && n.actor.ty === y),
                  busy: () => this.locked || this.battling(),
                  engage: (foe, strike) => this.engageFoe(foe, strike)
              })
            : null;
    }

    /**
     * A wild foe is touched: its setup line (Story's setup_<monster>), who-strikes-first line, then the battle.
     * Winning sets beat_<battle>, so it's gone for good.
     */
    private engageFoe(foe: WildFoe, strike: 'party' | 'foes' | undefined, met = false): void {
        if (this.locked && !met) return;
        this.locked = true;
        this.player.idle();
        this.followers.forEach((f) => f.idle());
        this.player.face(facingBetween(this.player.tx, this.player.ty, foe.tx, foe.ty));
        const pick = (base: string) => Phaser.Utils.Array.GetRandom(['a', 'b', 'c'].map((k) => `${base}_${k}`).filter((id) => SCRIPTS[id])) as string | undefined;
        const strikeLine = strike === 'party' ? pick('first_strike') : strike === 'foes' ? pick('ambushed') : undefined;
        // A foe with its own Story script (it holds the battle and sets the story flag): the strike line, then that script.
        if (foe.script && SCRIPTS[foe.script]) {
            this.pendingStrike = strike;
            this.runChain([strikeLine, foe.script].filter((id): id is string => !!id), () => {
                this.pendingStrike = undefined;
                if (hasFlag(`beat_${foe.battle}`) && this.foes?.list.includes(foe)) this.foes.leave(foe);
                this.afterScript();
            });
            return;
        }
        const lines = [`setup_${foe.monster}`, strikeLine].filter((id): id is string => !!id);
        this.runChain(lines, () => {
            if (this.scene.isActive('Hud')) this.scene.sleep('Hud');
            this.scene.launch(battleSceneKey(), {
                battle: foe.battle,
                strike,
                done: this.afterBattle(() => {
                    this.foes?.remove(foe);
                    if (this.scene.isSleeping('Hud')) this.scene.wake('Hud');
                    this.afterScript();
                })
            });
            this.scene.bringToTop(battleSceneKey());
        });
    }

    /** Sir Nati walks up beside Eli, the camera turns to the stage, and they play until the script is over. */
    private async joinBand(): Promise<void> {
        const eli = this.npcs.find((n) => n.id === 'eli')?.actor;
        if (!eli || !this.band) return;
        this.lookAt = { x: (eli.tx + 1.5) * TILE, y: (eli.ty + 1) * TILE };
        const way = findWay([this.player.tx, this.player.ty], [eli.tx + 3, eli.ty], (x, y) => !this.isBlocked(x, y) && !this.objectsAt(x, y).length) ?? [];
        for (const [x, y] of way.slice(0, 8)) {
            if (!this.lookAt) return; // the script is already over
            await this.stepPlayer(x, y);
        }
        if (!this.lookAt) return;
        this.player.face('south');
        this.player.idle();
        this.followers.forEach((f) => f.idle());
        // With `jam: band` in the script the player makes the music: the camera comes close and the cats sit down to listen.
        const playable = !!SCRIPTS.band_join?.steps.some((s) => 'jam' in s);
        this.band.start(!playable);
        if (!playable) return;
        this.lookAt = { x: (eli.tx + 2) * TILE, y: (eli.ty + 1.6) * TILE };
        this.depth25d?.closeUp(4);
        await Promise.all(
            this.followers.map(async (f, i) => {
                const seat: [number, number] = [eli.tx + 1 + i * 2, eli.ty + 1];
                for (const [x, y] of findWay([f.tx, f.ty], seat, (x, y) => !this.isBlocked(x, y)) ?? []) await f.stepTo(x, y, 170);
                if (f.tx !== seat[0] || f.ty !== seat[1]) await f.stepTo(seat[0], seat[1], 170);
                f.face('north');
                f.idle();
            })
        );
    }
    private bandReady: Promise<void> | null = null;

    /** The stage answers the jam: good streaks get the cats dancing, a missed note gets Linux's opinion. */
    private jamBeat(what: JamBeat, streak: number): void {
        if (what === 'hit') this.band?.beat(streak);
        if (what === 'hit' && streak >= 4 && streak % 2 === 0) this.scriptFx(streak % 4 === 0 ? 'linux' : 'grace', 'hop');
        if (what === 'miss') this.scriptFx('linux', 'shake');
    }

    /**
     * Anastasia steps out of the cottage door (the only door on the home map) and comes over; she goes back in after the
     * script. Story: anastasia_meets, once, as he first leaves.
     */
    private async visitBegins(v: Visit): Promise<void> {
        if (this.guest) return;
        this.visit = v;
        const guest = new Actor(this, v.who, v.from[0], v.from[1], v.facing ?? 'south');
        this.guest = guest;
        this.addWalker(guest);
        if (v.look) {
            this.lookAt = { x: v.look[0] * TILE, y: v.look[1] * TILE };
            this.depth25d?.closeUp(v.zoom ?? null);
        }
        if (v.door) playSfx(this, 'door-open', 0.7);
        guest.sprite.setAlpha(0);
        this.tweens.add({ targets: guest.sprite, alpha: 1, duration: 300 });
        const p = this.player;
        const free = (x: number, y: number) => !this.isBlocked(x, y) && !this.foes?.list.some((f) => !f.window && f.tx === x && f.ty === y) && ![p, ...this.followers].some((a) => a.tx === x && a.ty === y);
        // Up to the party: on the far side of whoever he is facing, so nobody stands in front of anybody.
        const other = this.foes?.list.find((f) => !f.window && Math.abs(f.tx - p.tx) + Math.abs(f.ty - p.ty) === 1);
        const beyond: [number, number] | null = other && free(2 * other.tx - p.tx, 2 * other.ty - p.ty) && other.ty === p.ty ? [2 * other.tx - p.tx, other.ty] : null;
        const exact = v.to !== 'party' || !!beyond;
        const to: [number, number] = v.to === 'party' ? (beyond ?? [p.tx, p.ty]) : v.to;
        const there = guest.tx === to[0] && guest.ty === to[1];
        const way = there ? [] : (findWay([guest.tx, guest.ty], to, free) ?? []);
        // findWay stops beside its goal: a tile of her own is one step more.
        if (exact && !there) way.push(to);
        for (const [x, y] of way) {
            if (this.guest !== guest || !guest.sprite.active) return;
            await guest.stepTo(x, y, 250);
        }
        if (this.guest !== guest || !guest.sprite.active) return;
        guest.face(v.to === 'party' ? facingBetween(guest.tx, guest.ty, p.tx, p.ty) : (v.facing ?? 'south'));
        guest.idle();
        if (v.to !== 'party') return;
        p.face(facingBetween(p.tx, p.ty, guest.tx, guest.ty));
        this.makeRoom();
    }

    /** Everybody hide! Each to his own bad idea. */
    private async hideParty(to: NonNullable<Visit['hide']>): Promise<void> {
        const here = this.player.sprite;
        const run = async (a: Actor, at: [number, number], ms: number) => {
            const way = a.tx === at[0] && a.ty === at[1] ? [] : [...(findWay([a.tx, a.ty], at, (x, y) => !this.isBlocked(x, y)) ?? []), at];
            for (const [x, y] of way) {
                if (!here.active) return;
                await a.stepTo(x, y, ms);
            }
            a.face(to.facing);
            a.idle();
        };
        await Promise.all([run(this.player, to.nati, 150), ...this.followers.map((f, i) => run(f, to.cats[i], 130))]);
        if (here.active) this.savePosition();
    }

    private async guestWalksIn(id: string): Promise<void> {
        const door = GUEST_DOOR[this.mapId];
        if (this.guest || !door) return;
        const p = this.player;
        const guest = new Actor(this, id, door[0], door[1], 'south');
        this.guest = guest;
        this.addWalker(guest);
        this.clearTheHouse();
        guest.sprite.setAlpha(0);
        playSfx(this, 'door-open', 0.7);
        this.tweens.add({ targets: guest.sprite, alpha: 1, duration: 250 });
        p.face(facingBetween(p.tx, p.ty, p.tx, door[1]));
        const way = findWay(door, [p.tx, p.ty], (x, y) => !this.isBlocked(x, y)) ?? [];
        for (const [x, y] of way.slice(0, -1)) {
            if (this.guest !== guest) return;
            await guest.stepTo(x, y, 260);
        }
        if (this.guest !== guest) return;
        guest.face(facingBetween(guest.tx, guest.ty, p.tx, p.ty));
        guest.idle();
        this.makeRoom();
    }

    /**
     * The messenger pigeon flies in and lands with a note: on the first-date table if the map has it, else in front of
     * Sir Nati. Assets: characters/pigeon-{idle,fly}-{east,west}.png (24 px frames), tiles/objects/note-folded.png.
     */
    private pigeonArrives(spot?: { x: number; y: number; groundY: number; note: boolean; now?: boolean }): void {
        if (this.pigeon || !this.textures.exists('pigeon-fly-west')) return;
        const table = this.objects.find((o) => o.type === 'decor' && o.props.prop === 'bar-table-candle');
        const [ax, ay] = table ? [table.x, table.y] : ahead(this.player.tx, this.player.ty, this.player.facing);
        // Beside the candle, not on it.
        const x = spot?.x ?? ax * TILE + TILE / 2 + (table ? -8 : 0);
        // On the table top: it stands that high over the table's foot.
        const y = spot?.y ?? (table ? (ay + 1) * TILE - 27 : (ay + 1) * TILE - 6);
        const groundY = spot?.groundY ?? (ay + 1) * TILE;
        const fromEast = x < this.cameras.main.worldView.centerX;
        const dir: 'east' | 'west' = fromEast ? 'west' : 'east';
        const bird = this.add.sprite(x + (fromEast ? 260 : -260), y - 200, `pigeon-fly-${dir}`, 0).setOrigin(0.5, 21 / 24).setDepth(groundY + 12).setData('groundY', groundY);
        bird.play(`pigeon-fly-${dir}`);
        if (!spot?.now) playSfx(this, 'pigeon-wings', 0.7);
        this.pigeon = { bird, note: null, dir };
        this.memories?.hush(true);
        const p = this.pigeon;
        this.tweens.add({
            targets: bird,
            x,
            y,
            duration: spot?.now || reducedMotion() ? 10 : 1100,
            ease: 'Sine.easeOut',
            onComplete: () => {
                if (!bird.active) return;
                bird.play(`pigeon-idle-${dir}`);
                if (!spot?.now) playSfx(this, 'pigeon-coo', 0.7);
                if (spot?.note !== false && this.textures.exists(mapObjectKey('note-folded'))) {
                    p.note = this.add.image(x + (table ? 19 : fromEast ? -12 : 12), y - 1, mapObjectKey('note-folded')).setOrigin(0.5, 1).setDepth(groundY + 11).setData('groundY', groundY);
                    this.tweens.add({ targets: p.note, y: { from: y - 14, to: y - 1 }, duration: 220, ease: 'Bounce.easeOut' });
                }
            }
        });
    }

    /** In her chapter it sits on the garden sign, and stays. */
    private pigeonPerches(fly: boolean): void {
        const floor = (PERCH[1] + 1) * TILE;
        this.pigeonArrives({ x: PERCH[0] * TILE + TILE / 2, y: floor - 27, groundY: floor, note: false, now: !fly });
    }

    /** Off it goes; the note stays a moment, then fades. */
    private pigeonLeaves(): void {
        const p = this.pigeon;
        this.pigeon = null;
        if (!p) return;
        this.memories?.hush(false);
        // It leaves the way it was heading.
        const dir = p.dir;
        if (p.bird.active) {
            p.bird.play(`pigeon-fly-${dir}`);
            playSfx(this, 'pigeon-wings', 0.5);
            this.tweens.add({ targets: p.bird, x: p.bird.x + (dir === 'east' ? 300 : -300), y: p.bird.y - 240, duration: 1000, ease: 'Sine.easeIn', onComplete: () => p.bird.destroy() });
        }
        if (p.note) this.tweens.add({ targets: p.note, alpha: 0, delay: 1200, duration: 500, onComplete: () => p.note?.destroy() });
    }

    /** She walks back to the door and goes in; he can already move on. */
    private async guestLeaves(): Promise<void> {
        const guest = this.guest;
        const visit = this.visit;
        const door = visit?.out ?? GUEST_DOOR[this.mapId];
        this.guest = null;
        this.visit = null;
        if (!guest) return;
        if (visit?.carries) this.carryGlass(guest);
        const way = door ? [...(findWay([guest.tx, guest.ty], door, (x, y) => !this.isBlocked(x, y)) ?? []), door] : [];
        for (const [x, y] of way) {
            if (!guest.sprite.active) return;
            await guest.stepTo(x, y, 260);
        }
        if (!guest.sprite.active) return;
        if (!visit) playSfx(this, 'door-close', 0.6);
        this.tweens.add({ targets: guest.sprite, alpha: 0, duration: 250 });
        this.time.delayedCall(280, () => guest.sprite.destroy());
    }

    /** The new window pane, nearly as big as she is. */
    private carryGlass(a: Actor): void {
        const key = 'glass-pane';
        if (!this.textures.exists(key)) {
            const t = this.textures.createCanvas(key, 26, 32)!;
            const c = t.context;
            c.fillStyle = 'rgba(176,222,240,0.55)';
            c.fillRect(0, 0, 26, 32);
            c.fillStyle = 'rgba(255,255,255,0.75)';
            for (let i = 0; i < 12; i++) c.fillRect(5 + i, 20 - i, 3, 1);
            for (let i = 0; i < 7; i++) c.fillRect(13 + i, 24 - i, 1, 1);
            c.strokeStyle = 'rgba(96,140,164,0.95)';
            c.strokeRect(0.5, 0.5, 25, 31);
            t.refresh();
            t.setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        const pane = this.add.image(0, 0, key).setOrigin(0.5, 1);
        const follow = () => {
            if (!a.sprite.active) {
                this.events.off(Phaser.Scenes.Events.UPDATE, follow);
                return pane.destroy();
            }
            const side = a.facing === 'west' ? -9 : 9;
            pane.setPosition(a.sprite.x + side, a.sprite.y - 5).setDepth(a.sprite.y + 1).setData('groundY', a.sprite.y + 1).setAlpha(a.sprite.alpha);
        };
        follow();
        this.events.on(Phaser.Scenes.Events.UPDATE, follow);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.UPDATE, follow));
    }

    // ---------------------------------------------------------------- staging for scripts (round 3)

    /** Who a script means: the party, an npc id, the guest, or a foe's monster id. */
    private cast(who: string): { sprite: Phaser.GameObjects.Sprite; actor?: Actor } | null {
        if (who === this.player.id) return { sprite: this.player.sprite, actor: this.player };
        const actor = this.followers.find((f) => f.id === who) ?? (this.guest?.id === who ? this.guest : undefined) ?? this.npcs.find((n) => n.id === who && this.npcHere(n))?.actor ?? this.locals.find((n) => n.id === who || n.def.sprite === who)?.actor;
        if (actor) return { sprite: actor.sprite, actor };
        const foe = this.foes?.list.find((f) => f.monster === who || f.name === who);
        return foe ? { sprite: foe.sprite } : null;
    }

    private scriptFx(who: string, effect: string): void {
        const c = this.cast(who);
        if (!c || !isFxEffect(effect)) return;
        // Cats duck behind Sir Nati; Grace's bonk is for Linux; anyone else turns on Sir Nati.
        const other = effect === 'bonk' && who === 'grace' ? this.cast('linux') : who === this.player.id ? null : this.cast(this.player.id);
        const facing = c.actor?.facing;
        void actorFx(this, c.sprite, effect, {
            other: other?.sprite,
            // The party's one-offs have no back view: they turn round for them.
            playOnce: c.actor && ((anim) => ((facing === 'north' && c.actor!.face('south')), c.actor!.playOnce(anim)))
        });
    }

    /** `move: { who, path: [up, left] }` and `face: { who, to: <direction or someone> }`. A blocked step ends the walk. */
    private async stage(step: Props2): Promise<void> {
        if (step.move) {
            const a = this.cast(step.move.who)?.actor;
            if (!a) return;
            for (const dir of step.move.path ?? []) {
                const [x, y] = ahead(a.tx, a.ty, TO_FACING[dir]);
                if (this.isBlocked(x, y)) break;
                await a.stepTo(x, y, 240);
            }
            return a.idle();
        }
        const f = step.face;
        const a = f && this.cast(f.who)?.actor;
        if (!a) return;
        const to = this.cast(f.to)?.actor;
        a.face(to ? facingBetween(a.tx, a.ty, to.tx, to.ty) : (TO_FACING[f.to as Direction] ?? a.facing));
    }

    /** Plays scripts one after another (missing ones are skipped), then `then`. */
    private runChain(ids: string[], then: () => void): void {
        const [first, ...rest] = ids.filter((id) => SCRIPTS[id]);
        if (!first) return then();
        this.locked = true;
        this.chainNext = () => this.runChain(rest, then);
        this.makeRoom();
        this.gather(first);
        this.scene.launch('Dialogue', { script: first, caller: this.scene.key });
        this.scene.bringToTop('Dialogue');
    }

    /** The people of this script who are near enough to share the picture. */
    private gather(id: string): void {
        const p = this.player.sprite;
        const named = new Set(SCRIPTS[id].steps.flatMap((s) => Object.keys(s)));
        const others = [...named].map((who) => (who === this.player.id ? undefined : this.cast(who)?.sprite));
        this.speakers = [...new Set([p, ...others])].filter((s): s is Phaser.GameObjects.Sprite => !!s && Math.abs(s.x - p.x) < 8 * TILE && Math.abs(s.y - p.y) < 6 * TILE);
        this.nudgeApart();
    }

    /** A talk from above or below: the nearer one would hide the other, so they stand a little apart. */
    private nudgeApart(): void {
        const p = this.player.sprite;
        const other = this.speakers.find((s) => s !== p && !this.followers.some((f) => f.sprite === s) && Math.abs(s.x - p.x) < 10 && Math.abs(s.y - p.y) < 1.5 * TILE);
        if (!other || this.nudged.length) return;
        const npc = this.everyone().find((n) => n.actor.sprite === other);
        if ((npc?.fills?.length ?? 1) > 1) return; // nobody pushes a camel
        const x = other.x;
        // Only onto ground they could walk on: never over water or into a wall. Both a little, or one of them further, or nobody.
        const [ox, oy] = npc ? [npc.actor.tx, npc.actor.ty] : [Math.floor(x / TILE), Math.floor((other.y - 1) / TILE)];
        const room = (who: 'p' | 'o', side: number) => (who === 'p' ? !this.isBlocked(this.player.tx + side, this.player.ty) : !this.isBlocked(ox + side * (npc?.wide ? 2 : 1), oy));
        const far = npc?.wide ? 30 : 12;
        const way = ([[-12, far], [12, -far], [-20, 0], [20, 0], [0, 20], [0, -20]] as const).find(([a, b]) => (!a || room('p', Math.sign(a))) && (!b || room('o', Math.sign(b))));
        if (!way) return;
        this.nudged = [
            { sprite: p, home: () => this.player.tx * TILE + TILE / 2 },
            { sprite: other, home: () => (npc ? npc.actor.tx * TILE + TILE / 2 : x) }
        ];
        if (way[0]) this.tweens.add({ targets: p, x: p.x + way[0], duration: 160, ease: 'Sine.easeOut' });
        if (way[1]) this.tweens.add({ targets: other, x: x + way[1], duration: 160, ease: 'Sine.easeOut' });
    }

    private stepBackTogether(): void {
        for (const { sprite, home } of this.nudged) if (sprite.active) this.tweens.add({ targets: sprite, x: home(), duration: 160, ease: 'Sine.easeOut' });
        this.nudged = [];
    }

    /** The camera rests between the speakers, a little low so the text box covers none of them. */
    private talkCentre(): { x: number; y: number } | null {
        const on = this.speakers.filter((s) => s.active);
        if (on.length < 2) return null;
        const [xs, ys] = [on.map((s) => s.x), on.map((s) => s.y)];
        return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 + 14 };
    }

    /** Before a talk, a cat that stands behind Sir Nati or the other speaker (or on the same tile), or far off, comes beside them. */
    private makeRoom(foeComes = false): void {
        if (!feelOn('room') || this.battling()) return;
        const p = this.player;
        const people: [number, number][] = [[p.tx, p.ty]];
        for (const n of this.everyone()) if (this.npcHere(n)) people.push(...((n.wide ? [-1, 0, 1] : n.fills ? n.fills.map(([x]) => x - n.actor.tx) : [0]).map((d) => [n.actor.tx + d, n.actor.ty]) as [number, number][]));
        if (this.guest) people.push([this.guest.tx, this.guest.ty]);
        for (const f of this.foes?.list ?? []) if (!f.window) people.push([f.tx, f.ty]);
        const id = (x: number, y: number) => `${x},${y}`;
        // Nobody stands on them, or right behind them where they'd be hidden.
        const taken = new Set(people.flatMap(([x, y]) => [id(x, y), id(x, y - 1)]));
        taken.add(id(...ahead(p.tx, p.ty, p.facing)));
        // With a foe in front of him, nobody stands on its side.
        const [ax, ay] = ahead(0, 0, p.facing);
        const front = foeComes || !!this.foes?.list.some((f) => !f.window && f.tx === p.tx + ax && f.ty === p.ty + ay);
        const behind = (x: number, y: number) => !front || (x - p.tx) * ax + (y - p.ty) * ay <= 0;
        for (const f of this.followers) {
            const near = Math.abs(f.tx - p.tx) <= 2 && Math.abs(f.ty - p.ty) <= 1 && behind(f.tx, f.ty);
            if (near && !taken.has(id(f.tx, f.ty))) {
                taken.add(id(f.tx, f.ty));
                continue;
            }
            let best: { x: number; y: number; cost: number } | null = null;
            for (let dy = -1; dy <= 1; dy++)
                for (let dx = -2; dx <= 2; dx++) {
                    const [x, y] = [p.tx + dx, p.ty + dy];
                    if (taken.has(id(x, y)) || !behind(x, y) || this.isBlocked(x, y) || this.objectsAt(x, y).some((o) => o.type !== 'decor')) continue;
                    const cost = Math.abs(dx) + Math.abs(dy) * 1.5 + 0.6 * (Math.abs(x - f.tx) + Math.abs(y - f.ty));
                    if (!best || cost < best.cost) best = { x, y, cost };
                }
            if (!best) continue;
            taken.add(id(best.x, best.y));
            const to = best;
            void f.stepTo(to.x, to.y, 160 + 60 * (Math.abs(to.x - f.tx) + Math.abs(to.y - f.ty))).then(() => {
                if (!f.sprite.active) return;
                if (to.x !== p.tx) f.face(facingBetween(to.x, to.y, p.tx, to.y));
                f.idle();
            });
        }
    }

    /** Runs a dialogue script in the Dialogue overlay (milestone M2). A script Story hasn't written yet does nothing. */
    private runScript(id: string, auto = false): void {
        // Map scripts never open over a battle (a battle's own lines come from the battle scene).
        if (this.battling()) return;
        if (!SCRIPTS[id]) {
            this.stepBackTo = null;
            return;
        }
        this.locked = true;
        const places = STAGED[id]?.auto && !auto ? undefined : STAGED[id];
        const read = !!places?.on && hasFlag(places.on.read);
        const open = () => {
            this.makeRoom();
            this.gather(id);
            this.scene.launch('Dialogue', { script: id, from: read ? places.on!.line : undefined, caller: this.scene.key });
            this.scene.bringToTop('Dialogue');
        };
        if (!places || (places.on && !read)) return open();
        const here = this.player.sprite;
        void this.takePlaces(places).then(() => here.active && open());
    }

    /** The party walks to where a scene plays, and the camera goes there with them. */
    private async takePlaces(to: Staging): Promise<void> {
        const p = this.player;
        const here = p.sprite;
        this.lookAt = { x: to.look[0] * TILE, y: to.look[1] * TILE };
        this.depth25d?.closeUp(to.zoom);
        const onto = (from: [number, number], at: [number, number]): [number, number][] =>
            from[0] === at[0] && from[1] === at[1] ? [] : [...(findWay(from, at, (x, y) => !this.isBlocked(x, y)) ?? []), at];
        for (const [x, y] of onto([p.tx, p.ty], to.at)) {
            await this.stepPlayer(x, y);
            if (!here.active) return;
        }
        p.face(to.facing);
        p.idle();
        await Promise.all(
            this.followers.map(async (f, i) => {
                for (const [x, y] of onto([f.tx, f.ty], to.cats[i])) {
                    await f.stepTo(x, y, 170);
                    if (!here.active) return;
                }
                f.face(to.facing);
                f.idle();
            })
        );
        this.savePosition();
    }

    /** At the start of a map the cats stand beside or behind him, not inside him, where there's room. */
    private spreadOut(): void {
        const p = this.player;
        const taken = new Set([`${p.tx},${p.ty}`]);
        const back = ahead(0, 0, OPPOSITE[p.facing]);
        const [bx, by] = back;
        // Beside him, or behind at a slant; straight above or below he'd hide them (or they him), so that comes last.
        const spots = (bx ? [back, [bx, 1], [bx, -1], [0, -1], [0, 1]] : [[-1, 0], [1, 0], [-1, by], [1, by], back]) as [number, number][];
        for (const f of this.followers) {
            const at = spots.map(([dx, dy]) => [p.tx + dx, p.ty + dy]).find(([x, y]) => !taken.has(`${x},${y}`) && !this.isBlocked(x, y) && !this.objectsAt(x, y).some((o) => o.type !== 'decor'));
            if (!at) continue;
            taken.add(`${at[0]},${at[1]}`);
            f.place(at[0], at[1]);
        }
    }
}
