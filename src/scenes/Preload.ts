import Phaser from 'phaser';
import { AREA_LAYER_ANIMS, AREA_LAYER_NAMES, AREA_LAYERS_ANIMATED, AREA_LAYERS_JSON, BATTLE_AREAS, BATTLE_BG, areaLayerAnimKey, areaLayerKey, areaLayerUrl } from '../battle/parallax';
import { loadBarks, SFX_NAMES, sfxUrls } from '../audio/sfx';
import { BAND_ART } from '../world/stageFx';
import { MEMORY_ART } from '../world/memories';
import { finishEmissive, loadEmissive } from '../world/emissive';
import { STATUS_FX_JSON, statusFxKey, type StatusFxDef, type StatusFxName, BATTLE_FX_JSON, battleFxKey, type BattleFxDef, ENEMY_ANIMS_JSON, enemyAnimKey, type EnemyAnimDef, type EnemyAnimName, BATTLE_SPRITES, CARD_ART, CHARACTER_FRAME, CHARACTERS, DIRECTIONS, IMAGES, MISSING_ASSETS, PORTRAIT_IDS, portraitKey, TITLE_LIVE, TITLE_MENU_ART } from '../assets/manifest';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { PHOTOS } from '../content/content';
import { TITLE_LIVE_TEXTURES } from '../title/TitleLivePipeline';
import { FOLK_JSON } from '../world/locals';
import { queueLifeArt } from '../world/lifeArt';
import { GROUND_ANIMS, LOOSE_PROPS, TOWER_KIT, MAP_OBJECT_ANIMS_JSONS, MAP_OBJECT_JSONS, MAP_TILESETS, mapObjectAnimKey, mapObjectKey, type MapObjectAnimDef } from '../world/mapArt';
import { makeBattlePlaceholders, makePlaceholderArt } from '../placeholder/placeholderArt';
import { TEST_MAP_IDS, testMapJson } from '../placeholder/testMaps';
import { WORLD_MAP_IDS, worldMapJson } from '../world/worldMaps';
import { t } from '../i18n/i18n';
import { addLabel } from '../ui/Label';
import { JAM_ART } from '../world/jam';
import { LoadingCats } from '../ui/loadingCats';
import { finishSideArt, loadSideArt } from '../battle/sideArt';
import { FG_FILES } from '../world/depth25d';

/** Loads everything in the manifest; any missing file becomes a labelled placeholder so the game still runs. */
export default class Preload extends Phaser.Scene {
    private readonly failed = new Set<string>();
    private cats: LoadingCats | null = null;

    constructor() {
        super('Preload');
    }

    preload(): void {
        // Round 2: the cats walk across as the progress (LOADING_STYLE in src/ui/loadingCats.ts); else the plain bar.
        this.cats = LoadingCats.possible(this) ? new LoadingCats(this) : null;
        if (this.cats) {
            const cats = this.cats;
            this.load.on(Phaser.Loader.Events.PROGRESS, (p: number) => cats.setProgress(p));
        } else {
            const barWidth = 640;
            const x = (GAME_WIDTH - barWidth) / 2;
            const y = GAME_HEIGHT / 2;
            addLabel(this, GAME_WIDTH / 2, y - 60, t('ui.loading'), 'prompt').setOrigin(0.5);
            this.add.rectangle(x, y, barWidth, 24).setOrigin(0, 0.5).setStrokeStyle(3, 0xfff8e8);
            const bar = this.add.rectangle(x + 4, y, 0, 16, 0xffd98a).setOrigin(0, 0.5);
            this.load.on(Phaser.Loader.Events.PROGRESS, (p: number) => (bar.width = (barWidth - 8) * p));
        }
        this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => this.failed.add(file.key));

        for (const image of IMAGES) this.load.image(image.key, image.url);
        // Sound effects: small, loaded up front; a missing one is silent.
        for (const name of SFX_NAMES) this.load.audio(`sfx-${name}`, sfxUrls(name));
        loadBarks(this);
        loadEmissive(this);
        // Anastasia's messenger pigeon (24 px frames) and its note.
        for (const a of ['idle', 'fly']) for (const d of ['east', 'west']) this.load.spritesheet(`pigeon-${a}-${d}`, `assets/characters/pigeon-${a}-${d}.png`, { frameWidth: 24, frameHeight: 24 });
        this.load.image(mapObjectKey('note-folded'), 'assets/tiles/objects/note-folded.png');
        // Music loads when first played (src/audio/music.ts), so a missing track costs nothing here.
        // Living title parts: optional, no placeholders (the title falls back to the still).
        this.load.image(TITLE_LIVE.base.key, TITLE_LIVE.base.url);
        for (const key of Object.values(TITLE_LIVE_TEXTURES)) this.load.image(key, `assets/ui/${key}.png`);
        this.load.spritesheet(TITLE_MENU_ART.cursor.key, TITLE_MENU_ART.cursor.url, { frameWidth: TITLE_MENU_ART.cursor.frame, frameHeight: TITLE_MENU_ART.cursor.frame });
        this.load.image(TITLE_MENU_ART.divider.key, TITLE_MENU_ART.divider.url);
        this.load.spritesheet(TITLE_LIVE.leaves.key, TITLE_LIVE.leaves.url, { frameWidth: TITLE_LIVE.leaves.frame, frameHeight: TITLE_LIVE.leaves.frame });
        // Battle art: optional (placeholders stand in); the backdrop is used by the 2.5D battle look.
        for (const [view, ids] of Object.entries(BATTLE_SPRITES)) for (const id of ids) this.load.image(`${id}-battle-${view}`, `assets/battle/${id}-battle-${view}.png`);
        this.load.image(BATTLE_BG.key, BATTLE_BG.url);
        this.load.json(AREA_LAYERS_JSON.key, AREA_LAYERS_JSON.url);
        // Move overlays: the list comes from Assets' fx.json, so new effects need no code.
        this.load.once(`filecomplete-json-${BATTLE_FX_JSON.key}`, (_key: string, _type: string, data: Record<string, BattleFxDef>) => {
            for (const [move, fx] of Object.entries(data ?? {})) {
                if (!fx?.file || !fx.frame_w) continue;
                this.load.spritesheet(battleFxKey(move), `assets/battle/fx/${fx.file}`, { frameWidth: fx.frame_w, frameHeight: fx.frame_h });
            }
        });
        this.load.json(BATTLE_FX_JSON.key, BATTLE_FX_JSON.url);
        // Round 2 side views and turn-bar heads (src/battle/sideArt.ts).
        loadSideArt(this);
        for (const k of FG_FILES) this.load.image(k, `assets/fx/${k}.png`);
        this.load.spritesheet(MEMORY_ART.key, MEMORY_ART.url, { frameWidth: MEMORY_ART.frame, frameHeight: MEMORY_ART.frame });
        for (const k of Object.values(BAND_ART)) this.load.spritesheet(k, `assets/characters/${k}.png`, { frameWidth: 64, frameHeight: 64 });
        for (const k of CARD_ART) this.load.image(k, `assets/ui/${k}.png`);
        // The band jam (src/world/jam.ts).
        for (const k of [JAM_ART.line, JAM_ART.lane]) this.load.image(k, `assets/ui/${k}.png`);
        this.load.atlas(JAM_ART.pieces, `assets/ui/${JAM_ART.pieces}.png`, `assets/ui/${JAM_ART.pieces}.json`);
        for (const [name, url] of Object.entries(LOOSE_PROPS)) this.load.image(mapObjectKey(name), url);
        this.load.once(`filecomplete-json-${STATUS_FX_JSON.key}`, (_key: string, _type: string, data: Record<string, StatusFxDef>) => {
            for (const [name, fx] of Object.entries(data ?? {})) {
                if (!fx?.file || !fx.frame) continue;
                this.load.spritesheet(statusFxKey(name as StatusFxName), `assets/battle/fx/${fx.file}`, { frameWidth: fx.frame[0], frameHeight: fx.frame[1] });
            }
        });
        this.load.json(STATUS_FX_JSON.key, STATUS_FX_JSON.url);
        // Enemy idle/attack/hurt strips, listed by Assets' enemy-anims.json.
        this.load.once(`filecomplete-json-${ENEMY_ANIMS_JSON.key}`, (_key: string, _type: string, data: Record<string, Record<string, EnemyAnimDef | string>>) => {
            for (const [id, anims] of Object.entries(data ?? {})) {
                if (id.startsWith('_') || typeof anims !== 'object') continue;
                for (const [anim, a] of Object.entries(anims)) {
                    if (typeof a !== 'object' || !a.file) continue;
                    this.load.spritesheet(enemyAnimKey(id, anim as EnemyAnimName), `assets/battle/${a.file}`, { frameWidth: a.frame_w, frameHeight: a.frame_h });
                }
            }
        });
        this.load.json(ENEMY_ANIMS_JSON.key, ENEMY_ANIMS_JSON.url);
        // Map art (src/world/mapArt.ts): the tilesets, then every object the object tables list.
        for (const ts of Object.values(MAP_TILESETS)) this.load.spritesheet(ts.key, ts.url, { frameWidth: 32, frameHeight: 32 });
        this.load.json(MAP_TILESETS.walls.json, MAP_TILESETS.walls.jsonUrl);
        this.load.image(TOWER_KIT.key, TOWER_KIT.url);
        this.load.image(TOWER_KIT.roofKey, TOWER_KIT.roofUrl);
        this.load.json(TOWER_KIT.json, TOWER_KIT.jsonUrl);
        for (const a of GROUND_ANIMS) {
            this.load.spritesheet(a.key, a.url, { frameWidth: 32, frameHeight: 32 });
            this.load.json(a.json, a.jsonUrl);
        }
        for (const j of MAP_OBJECT_JSONS) {
            this.load.once(`filecomplete-json-${j.key}`, (_k: string, _t: string, data: Record<string, unknown>) => {
                for (const name of Object.keys(data ?? {})) {
                    if (name.startsWith('_')) continue;
                    const file = `${j.prefix ?? ''}${name}`;
                    this.load.image(mapObjectKey(file), `assets/tiles/objects/${file}.png`);
                }
            });
            this.load.json(j.key, j.url);
        }
        for (const j of MAP_OBJECT_ANIMS_JSONS) {
            this.load.once(`filecomplete-json-${j.key}`, (_k: string, _t: string, data: Record<string, MapObjectAnimDef & { canvas?: number[] }>) => {
                for (const [key, a] of Object.entries(data ?? {})) {
                    if (key.startsWith('_') || !a?.file) continue;
                    if (a.frame_w) this.load.spritesheet(mapObjectAnimKey(key.replace(/-anim$/, '')), `assets/tiles/objects/${a.file}`, { frameWidth: a.frame_w, frameHeight: a.frame_h });
                    else if (a.canvas) this.load.image(mapObjectKey(key), `assets/tiles/objects/${a.file}`);
                }
            });
            this.load.json(j.key, j.url);
        }
        // Overworld life (src/world/lifeArt.ts): creature clips, ambient loops, small FX, emotes.
        queueLifeArt(this.load);
        this.load.json(FOLK_JSON.key, FOLK_JSON.url); // the extra people; their sheets load with their map
        for (const area of BATTLE_AREAS) for (const l of AREA_LAYER_NAMES) this.load.image(areaLayerKey(area, l), areaLayerUrl(area, l));
        if (AREA_LAYERS_ANIMATED)
            for (const a of AREA_LAYER_ANIMS)
                this.load.spritesheet(areaLayerAnimKey(a.area, a.layer), `assets/battle/layers/battle-${a.area}-${a.layer}-anim.png`, { frameWidth: a.w, frameHeight: a.h });
        // Party battle: Assets' weak-spot icons (12×12: sharp, fluffy, splashy, silly, ?).
        this.load.spritesheet('weak-icons', 'assets/battle/weak-icons.png', { frameWidth: 12, frameHeight: 12 });
        // Dialogue portraits: missing ones fall back to default.png, then to a placeholder (Dialogue decides).
        for (const id of [...PORTRAIT_IDS, 'default']) this.load.image(portraitKey(id), `assets/portraits/${id}.png`);
        // Memory pictures: a missing file just shows the placeholder frame (Dialogue draws it).
        for (const photo of Object.values(PHOTOS)) if (photo?.image && photo.file) this.load.image(photo.image, `assets/photos/${photo.file}`);
        for (const c of CHARACTERS)
            for (const [anim, spec] of Object.entries(c.anims))
                for (const dir of spec.dirs ?? DIRECTIONS) {
                    const key = `${c.id}-${anim}-${dir}`;
                    this.load.spritesheet(key, `assets/characters/${key}.png`, { frameWidth: CHARACTER_FRAME, frameHeight: CHARACTER_FRAME });
                }
    }

    create(): void {
        for (const image of IMAGES) {
            if (this.failed.has(image.key)) this.makePlaceholder(image.key, image.width, image.height);
            if (image.pixel) this.textures.get(image.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        for (const id of [...PORTRAIT_IDS, 'default']) {
            if (this.textures.exists(portraitKey(id))) this.textures.get(portraitKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        // Shown smaller than they are, and one day real photos: smooth.
        for (const photo of Object.values(PHOTOS)) if (photo?.image && this.textures.exists(photo.image)) this.textures.get(photo.image).setFilter(Phaser.Textures.FilterMode.LINEAR);
        // The drifting cloud band is pixel art: keep it crisp. The masks stay smooth (they're scaled ×2).
        if (this.textures.exists('weak-icons')) this.textures.get('weak-icons').setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const k of [TITLE_MENU_ART.cursor.key, TITLE_MENU_ART.divider.key]) if (this.textures.exists(k)) this.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
        if (this.textures.exists(TITLE_LIVE_TEXTURES.cloudBand)) this.textures.get(TITLE_LIVE_TEXTURES.cloudBand).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const [view, ids] of Object.entries(BATTLE_SPRITES))
            for (const id of ids) if (this.textures.exists(`${id}-battle-${view}`)) this.textures.get(`${id}-battle-${view}`).setFilter(Phaser.Textures.FilterMode.NEAREST);
        if (this.textures.exists(BATTLE_BG.key)) this.textures.get(BATTLE_BG.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const area of BATTLE_AREAS) for (const l of AREA_LAYER_NAMES) {
            const key = areaLayerKey(area, l);
            if (this.textures.exists(key)) this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        }
        for (const a of AREA_LAYER_ANIMS) {
            const key = areaLayerAnimKey(a.area, a.layer);
            if (!this.textures.exists(key) || this.failed.has(key)) continue;
            this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
            this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: a.frames - 1 }), frameRate: a.fps, repeat: -1 });
        }
        this.makeCharacterAnims();
        finishSideArt(this);
        for (const name of Object.keys(LOOSE_PROPS)) if (this.textures.exists(mapObjectKey(name))) this.textures.get(mapObjectKey(name)).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const a of ['idle', 'fly'] as const)
            for (const d of ['east', 'west']) {
                const k = `pigeon-${a}-${d}`;
                if (!this.textures.exists(k)) continue;
                this.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
                this.anims.create({ key: k, frames: this.anims.generateFrameNumbers(k, { start: 0, end: 3 }), frameRate: a === 'fly' ? 11 : 5, repeat: -1 });
            }
        if (this.textures.exists(MEMORY_ART.key)) this.textures.get(MEMORY_ART.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const k of Object.values(BAND_ART)) if (this.textures.exists(k)) this.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
        for (const k of CARD_ART) if (this.textures.exists(k)) this.textures.get(k).setFilter(Phaser.Textures.FilterMode.NEAREST);
        if (this.textures.exists(mapObjectKey('note-folded'))) this.textures.get(mapObjectKey('note-folded')).setFilter(Phaser.Textures.FilterMode.NEAREST);
        finishEmissive(this);
        makePlaceholderArt(this);
        makeBattlePlaceholders(this);
        for (const id of WORLD_MAP_IDS) {
            if (!this.cache.tilemap.exists(id)) this.cache.tilemap.add(id, { format: Phaser.Tilemaps.Formats.TILED_JSON, data: worldMapJson(id) });
        }
        for (const id of TEST_MAP_IDS) {
            this.cache.tilemap.add(id, { format: Phaser.Tilemaps.Formats.TILED_JSON, data: testMapJson(id) });
        }
        this.registry.set(MISSING_ASSETS, [...this.failed]);
        if (this.cats) this.cats.finish().then(() => this.scene.start('Title'));
        else this.scene.start('Title');
    }

    /** One animation per character, animation and direction, keyed like its file. A missing strip is skipped (placeholder art is used). */
    private makeCharacterAnims(): void {
        for (const c of CHARACTERS)
            for (const [anim, spec] of Object.entries(c.anims))
                for (const dir of spec.dirs ?? DIRECTIONS) {
                    const key = `${c.id}-${anim}-${dir}`;
                    if (this.failed.has(key) || !this.textures.exists(key)) continue;
                    this.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
                    this.anims.create({
                        key,
                        frames: this.anims.generateFrameNumbers(key, { start: 0, end: spec.frames - 1 }),
                        duration: spec.frames * spec.ms,
                        repeat: spec.loop ? -1 : 0
                    });
                }
    }

    private makePlaceholder(key: string, width: number, height: number): void {
        if (this.textures.exists(key)) this.textures.remove(key);
        const g = this.add.graphics();
        g.fillStyle(0x5b3a74).fillRect(0, 0, width, height);
        g.lineStyle(4, 0xffd98a).strokeRect(2, 2, width - 4, height - 4);
        g.lineBetween(0, 0, width, height).lineBetween(width, 0, 0, height);
        g.generateTexture(key, width, height);
        g.destroy();
        if (import.meta.env.DEV) console.warn(`[assets] placeholder used for missing "${key}"`);
    }
}
