import { reducedMotion } from './feel';
import Phaser from 'phaser';
import { PH_TILES, TILE } from '../placeholder/placeholderArt';
import { DESERT_MAPS, MAP_ART, MapArt } from './mapArt';

/**
 * 2.5D look (prototype, Netanel 2026-12-18: "Prototype it"). Every effect has its own switch and numbers here.
 * In dev with ?testloop the object is live as window.__depthFx: change a number, then re-enter the map
 * (or call window.__depthFx.reapply()) to see it.
 */
export const DEPTH_FX = {
    /** Maps that get the look ('*' = every map). */
    maps: ['*'] as string[],
    /** Indoor maps: no cloud shadows. */
    indoorMaps: ['crow_tower_1', 'crow_tower_2', 'crow_tower_3'] as string[],
    /** Master switch: false = the flat look everywhere (overworld and battles). */
    enabled: true,

    /** Tilt-shift: sharp band around the player, soft blur toward the top and bottom of the screen. */
    tiltShift: {
        on: true,
        band: 0.17, // half-height of the sharp band, as a fraction of the screen height
        fade: 0.3, // how far (fraction of the screen) the blur takes to reach full strength
        blur: 5 // full blur radius in screen pixels (one game pixel = 3 screen pixels)
    },
    /** Gentle glow around bright highlights. */
    bloom: { on: true, threshold: 0.7, strength: 0.55, radius: 7 },
    /** Darker screen corners. */
    vignette: { on: true, strength: 0.32 },
    /** Warm grade: lifts reds, cools blues a little. */
    warmth: { on: true, amount: 0.05 },

    /** Soft shadows from one light (top-left), so they fall down and to the right. */
    shadows: {
        on: true,
        alpha: 0.26,
        dx: 7, // world pixels the shadows are pushed right
        dy: 5, // … and down
        characters: true
    },
    /** Darker base and light top edge on walls, so they read as standing up. */
    wallBase: { on: true, base: 0.3, rim: 0.16 },
    /** Tree tops fade when a character walks under them. */
    canopyFade: { on: true, alpha: 0.55 },
    /** Battles: the route backdrop in parallax layers, soft far layers, shadows and a vignette. */
    battle: { on: true, farBlur: 1.2, vignette: 0.25, shadow: 0.28 },
    /** Slow cloud shadows drifting over the ground (off under reduced motion). */
    clouds: { on: true, alpha: 0.13, speedX: 5, speedY: 2 }
};

// ---------------------------------------------------------------- what the tiles are

const WALLS = new Set<number>([PH_TILES.wall, PH_TILES.stoneWall, PH_TILES.brokenWindow, PH_TILES.gate, PH_TILES.roof, PH_TILES.lighthouse]);
const TREES = new Set<number>([PH_TILES.tree, PH_TILES.fruitTree, PH_TILES.palm, PH_TILES.cactus]);
const PROPS = new Set<number>([
    PH_TILES.bench, PH_TILES.sign, PH_TILES.crate, PH_TILES.rock, PH_TILES.laundry, PH_TILES.fence, PH_TILES.fountain,
    PH_TILES.container, PH_TILES.lantern, PH_TILES.catTree, PH_TILES.jukebox, PH_TILES.counter, PH_TILES.crane,
    PH_TILES.hoard, PH_TILES.throne, PH_TILES.canopy, PH_TILES.tv, PH_TILES.mirror, PH_TILES.table, PH_TILES.bed, PH_TILES.cucumbers
]);

// ---------------------------------------------------------------- camera pass

const FRAG = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uBand;
uniform float uFade;
uniform float uBlur;
uniform float uBloom;
uniform float uThreshold;
uniform float uBloomRadius;
uniform float uVignette;
uniform float uWarmth;
uniform vec3 uGrade;
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform float uShimmer;
uniform float uTime;
uniform vec4 uSpots[16];
uniform float uSpotCount;
uniform float uLift;
varying vec2 outTexCoord;

vec3 tap(vec2 uv, vec2 o) { return texture2D(uMainSampler, uv + o).rgb; }
vec3 glow(vec2 uv, vec2 o) { return max(texture2D(uMainSampler, uv + o).rgb - vec3(uThreshold), 0.0); }

void main() {
    vec2 uv = outTexCoord;
    // Heat shimmer: a gentle sideways wobble, strongest toward the far (top) edge.
    if (uShimmer > 0.0) {
        float far = smoothstep(0.35, 1.0, uv.y);
        uv.x += sin(uv.y * 140.0 + uTime * 5.0) * 0.0014 * uShimmer * far;
        uv.y += sin(uv.x * 90.0 + uTime * 3.3) * 0.0008 * uShimmer * far;
    }
    vec4 base = texture2D(uMainSampler, uv);
    vec3 color = base.rgb;
    vec2 px = 1.0 / uResolution;

    // Round each person and thing to talk to (uSpots: centre and half size): 1 there, 0 further out.
    // nearIt is the same, wider and with no edge of its own: the tones change inside it, and an edge would show as an oval.
    float keep = 0.0;
    float nearIt = 0.0;
    for (int i = 0; i < 16; i++) {
        if (float(i) >= uSpotCount) break;
        float away = length((uv - uSpots[i].xy) / uSpots[i].zw);
        keep = max(keep, 1.0 - smoothstep(0.72, 1.25, away));
        nearIt = max(nearIt, 1.0 - smoothstep(0.0, 2.6, away));
    }
    // Tilt-shift: no blur inside the band or on people, so the pixel art stays exact there.
    float amount = smoothstep(uBand, uBand + uFade, abs(uv.y - uFocus)) * (1.0 - keep);
    if (uBlur > 0.0 && amount > 0.02) {
        vec2 r = px * uBlur * amount;
        vec2 h = r * 0.5;
        vec3 acc = color * 2.0;
        acc += tap(uv, vec2(h.x, 0.0)) + tap(uv, vec2(-h.x, 0.0)) + tap(uv, vec2(0.0, h.y)) + tap(uv, vec2(0.0, -h.y));
        acc += tap(uv, vec2(r.x, 0.0)) + tap(uv, vec2(-r.x, 0.0)) + tap(uv, vec2(0.0, r.y)) + tap(uv, vec2(0.0, -r.y));
        acc += tap(uv, r * 0.7) + tap(uv, -r * 0.7) + tap(uv, vec2(r.x, -r.y) * 0.7) + tap(uv, vec2(-r.x, r.y) * 0.7);
        color = acc / 14.0;
    }

    // Bloom: the bright parts of the neighbourhood, added back softly.
    if (uBloom > 0.0) {
        vec2 b = px * uBloomRadius;
        vec3 g = glow(uv, vec2(b.x, 0.0)) + glow(uv, vec2(-b.x, 0.0)) + glow(uv, vec2(0.0, b.y)) + glow(uv, vec2(0.0, -b.y));
        g += glow(uv, b * 0.7) + glow(uv, -b * 0.7) + glow(uv, vec2(b.x, -b.y) * 0.7) + glow(uv, vec2(-b.x, b.y) * 0.7);
        color += g * (uBloom / 8.0) * vec3(1.0, 0.92, 0.78);
    }

    color *= vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.35, 1.0 - uWarmth * 0.7);
    color *= mix(uGrade, vec3(1.0), nearIt * 0.4);
    // Split tone (item 11): shadows and highlights each pushed toward their own colour (teal/magenta at the tower...).
    float lum = dot(color, vec3(0.3, 0.59, 0.11));
    color *= mix(mix(uShadowTint, uHighTint, smoothstep(0.08, 0.75, lum)), vec3(1.0), nearIt * 0.5);
    // Dark clothes and black fur lift out of a dim scene.
    color = mix(color, pow(max(color, vec3(0.0)), vec3(0.72)), nearIt * uLift * (1.0 - smoothstep(0.12, 0.45, lum)));

    vec2 c = uv - 0.5;
    c.x *= uResolution.x / uResolution.y;
    color *= 1.0 - uVignette * smoothstep(0.42, 1.05, length(c)) * (1.0 - nearIt * 0.75);

    gl_FragColor = vec4(color, base.a);
}
`;

export const DEPTH_PIPELINE = 'DepthLook';
/** People and things to talk to never blur or dim, wherever they are on the screen (false = only the band is sharp). */
export const SHARP_PEOPLE = true;
export const SPOTS_MAX = 16;

export class DepthPipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
    /** Where the sharp band sits: the player's height on screen, 0 = top, 1 = bottom. */
    focus = 0.5;
    tiltShift: { band: number; fade: number; blur: number } | null = null;
    bloomOff = false;
    bloomK = 1;
    /** Set by the 2.5D view: the time of day's colour grade, and heat shimmer. */
    grade: [number, number, number] | null = null;
    shimmer = 0;
    /** Set by the 2.5D lighting (item 11): split-tone tints and a stronger vignette; null = none / the default. */
    split: { shadow: [number, number, number]; high: [number, number, number] } | null = null;
    vignette: number | null = null;
    /** People and things to talk to, always sharp and lit: centre x, y and half size, as fractions (y from the bottom). */
    readonly spots = new Float32Array(SPOTS_MAX * 4);
    spotCount = 0;
    /** How much the dark tones of those spots are lifted (dusk and night). */
    lift = 0;

    constructor(game: Phaser.Game) {
        super({ game, name: DEPTH_PIPELINE, fragShader: FRAG });
    }

    onPreRender(): void {
        const fx = DEPTH_FX;
        const on = (o: { on: boolean }) => fx.enabled && o.on;
        this.set2f('uResolution', this.renderer.width, this.renderer.height);
        this.set1f('uFocus', 1 - this.focus); // the shader's y runs bottom-up
        const ts = this.tiltShift ?? fx.tiltShift;
        this.set1f('uBand', ts.band);
        this.set1f('uFade', ts.fade);
        this.set1f('uBlur', on(fx.tiltShift) ? ts.blur : 0);
        this.set1f('uBloom', on(fx.bloom) && !this.bloomOff ? fx.bloom.strength * this.bloomK : 0);
        this.set1f('uThreshold', fx.bloom.threshold);
        this.set1f('uBloomRadius', fx.bloom.radius);
        this.set1f('uVignette', this.vignette ?? (on(fx.vignette) ? fx.vignette.strength : 0));
        const sp = this.split;
        this.set3f('uShadowTint', sp ? sp.shadow[0] : 1, sp ? sp.shadow[1] : 1, sp ? sp.shadow[2] : 1);
        this.set3f('uHighTint', sp ? sp.high[0] : 1, sp ? sp.high[1] : 1, sp ? sp.high[2] : 1);
        this.set1f('uWarmth', on(fx.warmth) ? fx.warmth.amount : 0);
        const g = this.grade ?? [1, 1, 1];
        this.set3f('uGrade', g[0], g[1], g[2]);
        this.set1f('uShimmer', this.shimmer);
        this.set4fv('uSpots', this.spots as unknown as number[]);
        this.set1f('uSpotCount', fx.enabled && SHARP_PEOPLE ? this.spotCount : 0);
        this.set1f('uLift', this.lift);
        this.set1f('uTime', (performance.now() / 1000) % 1000);
    }
}

// ---------------------------------------------------------------- world layers

/** The 2.5D look for one map: built when the map is built, updated every frame by the Overworld. */
export class DepthLook {
    private readonly objects: Phaser.GameObjects.GameObject[] = [];
    private readonly actorShadows: [Phaser.GameObjects.Sprite, Phaser.GameObjects.Image][] = [];
    private clouds?: Phaser.GameObjects.TileSprite;
    private pipeline?: DepthPipeline;
    private fadedCrowns: Phaser.Tilemaps.Tile[] = [];
    /** Set by the real 2.5D view (src/world/depth25d.ts): where the player is on screen, and a stronger tilt-shift. */
    focusOverride: number | null = null;
    tiltShiftOverride: { band: number; fade: number; blur: number } | null = null;
    bloomOff = false;
    gradeOverride: [number, number, number] | null = null;
    shimmer = 0;
    splitOverride: DepthPipeline['split'] = null;
    vignetteOverride: number | null = null;
    /** Filled in by the 2.5D view: [centre x, centre y, half width, half height] in screen fractions, y from the top. */
    spots: [number, number, number, number][] = [];
    lift = 0;
    /** Times the usual bloom (less at the harbour, where white gulls and foam lit up like lamps). */
    bloomK = 1;

    static wanted(scene: Phaser.Scene, mapId: string): boolean {
        const listed = DEPTH_FX.maps.includes('*') || DEPTH_FX.maps.includes(mapId);
        return DEPTH_FX.enabled && listed && scene.renderer.type === Phaser.WEBGL;
    }

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly map: Phaser.Tilemaps.Tilemap,
        private readonly mapId = ''
    ) {
        this.houseArt = MAP_ART.houses && MapArt.ready(scene);
        this.build();
    }

    private readonly houseArt: boolean;

    private build(): void {
        const fx = DEPTH_FX;
        if (fx.shadows.on) this.addTileShadows();
        if (fx.wallBase.on) this.addWallShading();
        if (fx.clouds.on && !reducedMotion() && !fx.indoorMaps.includes(this.mapId)) this.addClouds();

        const renderer = this.scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
        if (!renderer.pipelines.has(DEPTH_PIPELINE)) renderer.pipelines.addPostPipeline(DEPTH_PIPELINE, DepthPipeline);
        const cam = this.scene.cameras.main;
        cam.setPostPipeline(DEPTH_PIPELINE);
        this.pipeline = cam.getPostPipeline(DEPTH_PIPELINE) as DepthPipeline;
    }

    /** Takes everything away again (map change, or a knob turned off). */
    destroy(): void {
        this.objects.forEach((o) => o.destroy());
        this.objects.length = 0;
        this.actorShadows.forEach(([, s]) => s.destroy());
        this.actorShadows.length = 0;
        this.clouds = undefined;
        this.fadedCrowns.forEach((t) => t.setAlpha(1));
        this.fadedCrowns = [];
        this.scene.cameras?.main?.resetPostPipeline(); // gone already when the scene is shutting down
    }

    private groundAt(x: number, y: number): number {
        if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return -1;
        const tile = this.map.getTileAt(x, y, false, 'ground');
        const id = tile ? tile.index - 1 : -1; // the placeholder tileset starts at gid 1
        // With Assets' house objects drawn, house tiles cast nothing (the 3×3 block would show as a dark box).
        if (this.houseArt && (id === PH_TILES.wall || id === PH_TILES.roof || id === PH_TILES.door)) return -1;
        // Desert cliffs (rocks in 2×2 blocks, drawn as sandstone walls by MapArt) cast no prop shadow per tile.
        if (this.houseArt && id === PH_TILES.rock && DESERT_MAPS.has(this.mapId) && this.inRockBlock(x, y)) return -1;
        return id;
    }

    private inRockBlock(x: number, y: number): boolean {
        const rock = (cx: number, cy: number) => (this.map.getTileAt(cx, cy, false, 'ground')?.index ?? 0) - 1 === PH_TILES.rock;
        for (const [ox, oy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]])
            if (rock(x + ox, y + oy) && rock(x + ox + 1, y + oy) && rock(x + ox, y + oy + 1) && rock(x + ox + 1, y + oy + 1)) return true;
        return false;
    }

    /** Shadows of walls, trees and props, cast down-right; drawn as one picture so overlaps don't darken twice. */
    private addTileShadows(): void {
        const { dx, dy, alpha } = DEPTH_FX.shadows;
        const w = this.map.widthInPixels;
        const h = this.map.heightInPixels;
        const g = this.scene.make.graphics({}, false).fillStyle(0x10081a, 1);
        const holes = this.scene.make.graphics({}, false).fillStyle(0xffffff, 1);
        for (let y = 0; y < this.map.height; y++) {
            for (let x = 0; x < this.map.width; x++) {
                const t = this.groundAt(x, y);
                const px = x * TILE;
                const py = y * TILE;
                if (WALLS.has(t)) {
                    // The wall's footprint slid down-right: a slanted strip along its foot and its right side.
                    g.fillRect(px + dx, py + dy, TILE, TILE);
                    holes.fillRect(px, py, TILE, TILE);
                } else if (TREES.has(t)) {
                    g.fillEllipse(px + TILE / 2 + dx, py + TILE - 4 + dy / 2, TILE + 8, 13); // under the trunk
                    g.fillEllipse(px + TILE / 2 + dx * 2.2, py + 4 + dy, TILE + 4, TILE - 6); // the crown's shadow
                } else if (PROPS.has(t)) {
                    g.fillEllipse(px + TILE / 2 + dx * 0.6, py + TILE - 5 + dy * 0.4, TILE - 4, 9);
                }
            }
        }
        const rt = this.scene.add.renderTexture(0, 0, w, h).setOrigin(0).setDepth(1).setAlpha(alpha);
        rt.draw(g);
        rt.erase(holes); // walls stand on top of their own shadow
        g.destroy();
        holes.destroy();
        this.objects.push(rt);
    }

    /** Ambient-occlusion band at the foot of each wall face and a light line on its top edge. */
    private addWallShading(): void {
        const { base, rim } = DEPTH_FX.wallBase;
        const g = this.scene.add.graphics().setDepth(1.5);
        for (let y = 0; y < this.map.height; y++) {
            for (let x = 0; x < this.map.width; x++) {
                if (!WALLS.has(this.groundAt(x, y))) continue;
                const px = x * TILE;
                const py = y * TILE;
                if (!WALLS.has(this.groundAt(x, y + 1))) {
                    // Darker toward the foot, in whole-pixel steps (stays pixel art).
                    for (let i = 0; i < 4; i++) g.fillStyle(0x0c0612, base * (i + 1) / 4).fillRect(px, py + TILE - 8 + i * 2, TILE, 2);
                }
                if (!WALLS.has(this.groundAt(x, y - 1))) g.fillStyle(0xfff2c8, rim).fillRect(px, py, TILE, 2);
            }
        }
        this.objects.push(g);
    }

    /** A soft, seamless cloud-shadow texture (made once), drifting slowly across the whole map. */
    private addClouds(): void {
        const key = 'depth-cloud-shadows';
        if (!this.scene.textures.exists(key)) {
            const size = 256;
            const tex = this.scene.textures.createCanvas(key, size, size)!;
            const ctx = tex.getContext();
            const rnd = new Phaser.Math.RandomDataGenerator(['clouds']);
            for (let i = 0; i < 9; i++) {
                const cx = rnd.between(0, size);
                const cy = rnd.between(0, size);
                const r = rnd.between(30, 70);
                for (const ox of [-size, 0, size]) {
                    for (const oy of [-size, 0, size]) {
                        const grad = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
                        grad.addColorStop(0, 'rgba(0,0,0,0.9)');
                        grad.addColorStop(0.6, 'rgba(0,0,0,0.45)');
                        grad.addColorStop(1, 'rgba(0,0,0,0)');
                        ctx.fillStyle = grad;
                        ctx.beginPath();
                        ctx.ellipse(cx + ox, cy + oy, r * 1.6, r, 0, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            tex.refresh();
        }
        // Over everything in the world, tree tops included (they're under the same sky).
        this.clouds = this.scene.add
            .tileSprite(0, 0, this.map.widthInPixels, this.map.heightInPixels, key)
            .setOrigin(0)
            .setDepth(100001)
            .setAlpha(DEPTH_FX.clouds.alpha)
            .setTileScale(2);
        this.objects.push(this.clouds);
    }

    /** A soft oval under a character's feet, a little toward the light's far side. */
    addActorShadow(sprite: Phaser.GameObjects.Sprite): void {
        if (!DEPTH_FX.shadows.on || !DEPTH_FX.shadows.characters) return;
        const key = 'depth-foot-shadow';
        if (!this.scene.textures.exists(key)) {
            const g = this.scene.make.graphics({}, false);
            // Whole-pixel rings: a crisp pixel-art oval, darker in the middle.
            g.fillStyle(0x10081a, 0.45).fillEllipse(10, 4, 20, 8);
            g.fillStyle(0x10081a, 0.4).fillEllipse(10, 4, 14, 5);
            g.generateTexture(key, 20, 8);
            g.destroy();
        }
        const shadow = this.scene.add.image(sprite.x, sprite.y, key).setDepth(2);
        this.actorShadows.push([sprite, shadow]);
    }

    /** Every frame: shadows follow their characters, clouds drift, the sharp band follows the player, tree tops fade. */
    update(player: Phaser.GameObjects.Sprite, walkers: Phaser.GameObjects.Sprite[], delta: number): void {
        const { dx, dy } = DEPTH_FX.shadows;
        for (const [sprite, shadow] of this.actorShadows) {
            shadow.setVisible(sprite.visible).setAlpha(sprite.alpha); // fades in and out with them
            shadow.setPosition(Math.round(sprite.x + dx * 0.3), Math.round(sprite.y + 1 + dy * 0.2));
        }
        if (this.clouds) {
            this.clouds.tilePositionX -= (DEPTH_FX.clouds.speedX * delta) / 1000 / 2;
            this.clouds.tilePositionY -= (DEPTH_FX.clouds.speedY * delta) / 1000 / 2;
        }
        if (this.pipeline) {
            const cam = this.scene.cameras.main;
            this.pipeline.focus = this.focusOverride ?? Phaser.Math.Clamp(((player.y - 16 - cam.worldView.y) * cam.zoom) / cam.height, 0, 1);
            this.pipeline.tiltShift = this.tiltShiftOverride;
            this.pipeline.bloomOff = this.bloomOff;
            this.pipeline.grade = this.gradeOverride;
            this.pipeline.shimmer = this.shimmer;
            this.pipeline.split = this.splitOverride;
            this.pipeline.vignette = this.vignetteOverride;
            this.pipeline.lift = this.lift;
            this.pipeline.bloomK = this.bloomK;
            this.pipeline.spotCount = Math.min(SPOTS_MAX, this.spots.length);
            for (let i = 0; i < this.pipeline.spotCount; i++) {
                const [x, y, w, h] = this.spots[i];
                this.pipeline.spots.set([x, 1 - y, w, h], i * 4);
            }
        }
        if (DEPTH_FX.canopyFade.on) this.fadeCrowns(walkers);
    }

    private fadeCrowns(walkers: Phaser.GameObjects.Sprite[]): void {
        this.fadedCrowns.forEach((t) => t.setAlpha(1));
        this.fadedCrowns = [];
        for (const s of walkers) {
            const tx = Math.floor(s.x / TILE);
            // The crown tile the character stands in, and the one their head reaches into.
            for (const ty of [Math.floor((s.y - 1) / TILE), Math.floor((s.y - 20) / TILE)]) {
                const tile = this.map.getTileAt(tx, ty, false, 'above');
                if (tile && tile.index >= 0) {
                    tile.setAlpha(DEPTH_FX.canopyFade.alpha);
                    this.fadedCrowns.push(tile);
                }
            }
        }
    }
}
