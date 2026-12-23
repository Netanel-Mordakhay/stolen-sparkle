import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PIXEL_ZOOM } from '../config';
import { SPOTS_MAX } from './depthFx';
import { reducedMotion } from './feel';
import { Weather25D } from './weather25d';
import { LIGHTING, Lighting25D, MOODS, type LightingFrame } from './lighting25d';

/**
 * Real 2.5D prototype (Netanel 2026-12-18: "Yes - keep the current version in case I would want to revert").
 * One switch: `DEPTH_25D.enabled = false` brings back the current look exactly.
 *
 * - The ground (terrain, shadows, water layers, ground decals) is drawn each frame into one world-sized texture and
 *   shown on a tilted plane by a full-screen shader: real perspective, the far edge recedes.
 * - Everything standing (characters, trees, houses, props) stays an upright billboard: just before the frame is
 *   drawn it is moved to where its feet land on the tilted ground and scaled by distance, and put back right after.
 *   Game logic, tweens, collision and warps never see the projected positions.
 * - Lighting: the ground shader lights the terrain from normals derived from its brightness (a low warm sun from the
 *   top-left plus point lights); sprites use Phaser's Light2D with normal maps generated in code.
 * - Foreground branches drift faster than the world near the screen edges; depth of field softens near and far.
 *
 * Dev: with ?testloop the object is live as window.__depth25d; change a number and call window.__depth25d.reapply().
 */
export const DEPTH_25D = {
    enabled: true,
    /** Test any area at another time of day (null = the area's own, from AREAS). */
    forceTime: null as TimeOfDay | null,
    /** Indoors: a steeper, closer camera. */
    interior: { tiltDeg: 42, distance: 1.3, zoom: 3.5 },
    /** Weather per area (AREAS): sea mist, heat shimmer, wind with feathers. */
    weather: true,
    /** Tilt of the ground plane, degrees (0 = flat top-down). */
    tiltDeg: 32,
    /** Camera distance from the focus point, in screen heights (smaller = stronger perspective). */
    distance: 1.6,
    /** The focus point (the player) sits this many screen pixels below the screen centre, to show more ahead. */
    horizonShift: 110,
    /** Camera: follow speed (per second) and how far ahead of a walking player it looks (world px). */
    follow: 4.5,
    lead: 26,
    /** Lamp colour and how bright they are at full strength (each time of day scales them). */
    lampColor: 0xffb060,
    lampIntensity: 1.1,
    /** Bumpiness of the ground lighting (normals from brightness). */
    bump: 2.2,
    /** Sprite lighting with generated normal maps (off on phones). */
    spriteLighting: true,
    /** Depth of field on the ground: blur (world px) at the far and near edges. */
    dof: { far: 1.6, near: 1.0 },
    /** House walls: their south faces stand up instead of lying on the tilted ground. */
    wallFaces: true,
    /** Foreground branch silhouettes at the screen edges. */
    foreground: true,
    /** Netanel 2026-12-18: Assets' drawn silhouettes, small, peeking in from two corners (false = the four code-drawn blobs). */
    foregroundArt: true,
    /** 'auto' picks 'low' on phones and small GPUs, and steps down by itself when frames run slow. */
    quality: 'auto' as 'auto' | 'high' | 'low',
    /** The tilted ground is drawn at this size (then scaled up, pixel-sharp): [high, low]. */
    groundRes: [
        [960, 540],
        [640, 360]
    ] as [number, number][],
    /** How often the flat ground is redrawn (Hz) when something on it moves (cloud shadows, water). */
    groundHz: 10,
    /** Things outside the picture aren't drawn (phones). */
    cull: true,
    /** Dynamic quality: if the average fps stays under this for `slowSeconds`, step down one level. */
    minFps: 50,
    slowSeconds: 2
};

/**
 * Quality levels, best first. 'auto' starts at 0 (1 on phones) and steps down while frames are slow.
 * 0: everything. 1: one ground sample, low-res ground. 2: + no sprite lighting, no bloom, flat ground lighting.
 */
export const QUALITY_LEVELS = 3;

export type TimeOfDay = 'dawn' | 'day' | 'noon' | 'dusk' | 'port' | 'night';
export type Weather = 'mist' | 'heat' | 'wind';

export interface TimeLook {
    /** Azimuth: the direction the light comes FROM, degrees clockwise from up (315 = top-left). */
    sun: { azimuthDeg: number; elevationDeg: number; strength: number; color: number };
    /** Ground ambient light (as a colour). */
    ambient: number;
    /** Ambient for the lit characters (Light2D). */
    spriteAmbient: number;
    /** Tint for everything else that stands (props, trees, walls): white = as drawn. */
    propTint: number;
    /** Lamps and torches: 0 = off, 1 = full. */
    lamps: number;
    /** The player carries a lantern. */
    lantern: boolean;
    /** Colour grade over the whole picture (multipliers). */
    grade: [number, number, number];
    /** Foreground branch tint. */
    branchTint: number;
    /** Ground colour saturation (moonlight drains it). */
    sat: number;
    /** Sun glint on water (0 = none). */
    glint: number;
}

/** The looks per time of day (Netanel 2026-12-18: each area its own time). */
export const TIMES: Record<TimeOfDay, TimeLook> = {
    dawn: {
        sun: { azimuthDeg: 75, elevationDeg: 18, strength: 0.6, color: 0xffb8a0 },
        ambient: 0xa8a0c0,
        spriteAmbient: 0xc0b8d0,
        propTint: 0xf0e0e4,
        lamps: 0.45,
        lantern: false,
        grade: [1.04, 0.98, 1.0],
        branchTint: 0x8a8098,
        sat: 1,
        glint: 0.25
    },
    day: {
        sun: { azimuthDeg: 315, elevationDeg: 32, strength: 0.62, color: 0xffd7a8 },
        ambient: 0xa8a8b4,
        spriteAmbient: 0xd8d8dc,
        propTint: 0xffffff,
        lamps: 0,
        lantern: false,
        grade: [1, 1, 1],
        branchTint: 0xffffff,
        sat: 1,
        glint: 0.12
    },
    noon: {
        sun: { azimuthDeg: 190, elevationDeg: 68, strength: 0.48, color: 0xfff4e0 },
        ambient: 0x949098,
        spriteAmbient: 0xe0dcd4,
        propTint: 0xffffff,
        lamps: 0,
        lantern: false,
        grade: [1.04, 1.02, 0.96],
        branchTint: 0xffffff,
        sat: 1,
        glint: 0.18
    },
    dusk: {
        sun: { azimuthDeg: 255, elevationDeg: 18, strength: 0.95, color: 0xffa050 },
        ambient: 0xb89880,
        spriteAmbient: 0xd0b098,
        propTint: 0xffd4b0,
        lamps: 0.8,
        lantern: false,
        grade: [1.14, 1.0, 0.82],
        branchTint: 0x6a5060,
        sat: 1.12,
        glint: 0.6
    },
    /** The harbour maps' dusk: the same low sun, far less orange (people, floor and walls stay apart). */
    port: {
        sun: { azimuthDeg: 255, elevationDeg: 24, strength: 0.6, color: 0xffcfa0 },
        ambient: 0xa9a0a8,
        spriteAmbient: 0xe0d4d0,
        propTint: 0xe6d8d2,
        lamps: 0.7,
        lantern: false,
        grade: [1.04, 1.0, 0.95],
        branchTint: 0x6a5060,
        sat: 1,
        glint: 0.4
    },
    night: {
        // A cool moon from the top-left stands in for the sun.
        sun: { azimuthDeg: 320, elevationDeg: 40, strength: 0.22, color: 0x9fb4ff },
        ambient: 0x5e6894,
        spriteAmbient: 0x5a6490,
        propTint: 0x6a7294,
        lamps: 1,
        lantern: true,
        grade: [0.94, 0.98, 1.08],
        branchTint: 0x40485c,
        sat: 0.5,
        glint: 0
    }
};

export interface AreaLook {
    time: TimeOfDay;
    /** Indoors: steeper, closer camera; no foreground branches. */
    interior?: boolean;
    weather?: Weather;
    /** 0..1 */
    weatherStrength?: number;
}

/** Inside the tower: night, but light enough to see what lies in the front half of each room. */
const TOWER_NIGHT: TimeLook = { ...TIMES.night, ambient: 0x9098bc, spriteAmbient: 0xb4b8d4, propTint: 0xc4c8e0 };

/** Every map with the 2.5D look, and its own time of day and weather. */
export const AREAS: Record<string, AreaLook> = {
    hadera_hearth: { time: 'dawn' },
    meadow_road: { time: 'day' },
    gatt_gate: { time: 'day' },
    dusty_dunes: { time: 'noon', weather: 'heat', weatherStrength: 1 },
    pizza_oasis: { time: 'noon', weather: 'heat', weatherStrength: 0.6 },
    harbor_road: { time: 'port', weather: 'mist', weatherStrength: 1 },
    port_ashdod_tavern: { time: 'port', weather: 'mist', weatherStrength: 0.6 },
    tower_trail: { time: 'night', weather: 'wind', weatherStrength: 1 },
    crow_tower_1: { time: 'night', interior: true, weather: 'wind', weatherStrength: 0.35 },
    crow_tower_2: { time: 'night', interior: true, weather: 'wind', weatherStrength: 0.35 },
    crow_tower_3: { time: 'night', interior: true, weather: 'wind', weatherStrength: 0.45 }
};

/** The most light all lamps together may put on one character (1 = one lamp at full strength). */
const LAMP_SUM = 0.95;
/** Torches and lamps on people: warm, but near white, so faces and clothes keep their own colours. */
const LAMP_ON_PEOPLE = 0xffe2c4;

/** Props that give light (texture key contains the word), with their reach in tiles and strength. */
const LIGHT_PROPS: [RegExp, number, number][] = [
    [/lighthouse/, 6, 1],
    [/sconce|amb-torch/, 3.2, 1],
    [/lantern/, 3, 0.9],
    [/candles/, 2.4, 0.8],
    [/bar-table-candle/, 1.4, 0.55],
    [/pizza-oven/, 3, 0.9]
];

/** Warm lights per map: world tile coordinates (x, y), radius in tiles, relative strength. */
const LAMPS: Record<string, { x: number; y: number; r: number; k: number }[]> = {
    hadera_hearth: [
        { x: 5.5, y: 2.2, r: 3.2, k: 0.9 }, // the broken window
        { x: 9.5, y: 3.6, r: 3.6, k: 1 }, // the table inside
        { x: 7.5, y: 7.9, r: 2.8, k: 0.8 }, // the doorway
        { x: 12, y: 17.2, r: 3.2, k: 0.7 } // the gate
    ],
    // The light that falls out of the tower's door onto the road.
    tower_trail: [{ x: 24.5, y: 6.1, r: 4.6, k: 1 }]
};

const GROUND_FRAG = `
precision highp float;
uniform sampler2D iChannel0;
uniform vec2 uScreen;
uniform vec2 uCenter;
uniform float uZoom;
uniform vec2 uTilt;
uniform float uD;
uniform float uShift;
uniform vec2 uWorld;
uniform vec3 uBg;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform float uBump;
uniform vec4 uLights[8];
uniform vec3 uLightColor;
uniform float uLightCount;
uniform vec2 uDof;
uniform float uTaps;
uniform float uSkirt;
uniform float uPix;
uniform float uSat;
uniform float uGlint;
uniform float uTime;
varying vec2 outTexCoord;

// Past the map's edge the ground is mirrored back in and fades out (a skirt), so a tilted view never shows a void.
vec4 sampleWorld(vec2 w) {
    vec2 m = uWorld - abs(uWorld - abs(w));
    m = clamp(m, vec2(0.5), uWorld - 0.5);
    vec4 c = texture2D(iChannel0, m / uWorld);
    vec2 o = max(max(-w, w - uWorld), 0.0);
    float d = max(o.x, o.y);
    if (d <= 0.0) return c;
    return vec4(mix(c.rgb * (1.0 - 0.2 * smoothstep(0.0, 60.0, d)), uBg, smoothstep(0.0, uSkirt, d)), 1.0);
}
float heightAt(vec2 w) { return dot(sampleWorld(w).rgb, vec3(0.3, 0.59, 0.11)); }

void main() {
    vec2 p = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uScreen;
    vec2 r = p - vec2(uScreen.x * 0.5, uScreen.y * 0.5 + uShift);
    float Y = r.y * uD / (uD * uTilt.y + r.y * uTilt.x);
    float z = uD - Y * uTilt.x;
    float X = r.x * z / uD;
    vec2 w = uCenter + vec2(X, Y) / uZoom;
    // World pixels per screen pixel here (grows toward the far edge).
    float fp = (z / uD) / uZoom / uTilt.y;
    float t = r.y / (uScreen.y * 0.5);
    float blur = t < 0.0 ? smoothstep(0.2, 1.0, -t) * uDof.x : smoothstep(0.3, 1.0, t) * uDof.y;
    float s = max(fp * 0.5 * uPix, blur);
    vec4 c;
    if (uTaps > 1.5) {
        c = (sampleWorld(w + vec2(-s, -s)) + sampleWorld(w + vec2(s, -s)) + sampleWorld(w + vec2(-s, s)) + sampleWorld(w + vec2(s, s))) * 0.25;
    } else {
        c = sampleWorld(w);
    }
    // Normals from brightness: bright bits stand up a little (flat when uBump is 0, on the lowest quality).
    vec3 n = vec3(0.0, 0.0, 1.0);
    if (uBump > 0.0) {
        float hc = dot(c.rgb, vec3(0.3, 0.59, 0.11));
        float hr = heightAt(w + vec2(1.0, 0.0));
        float hd = heightAt(w + vec2(0.0, 1.0));
        n = normalize(vec3((hc - hr) * uBump * 2.0, (hc - hd) * uBump * 2.0, 1.0));
    }
    // Moonlight drains colour (uSat < 1); a low sun glints on water (blue-ish ground).
    float luma = dot(c.rgb, vec3(0.3, 0.59, 0.11));
    c.rgb = mix(vec3(luma), c.rgb, uSat);
    vec3 light = uAmbient + uSunColor * max(dot(n, uSunDir), 0.0);
    if (uGlint > 0.0) {
        float water = smoothstep(0.04, 0.16, c.b - max(c.r, c.g * 0.92));
        float sp = sin(w.x * 0.41 + uTime * 1.7) * sin(w.y * 0.93 - uTime * 2.3) * sin((w.x + w.y) * 0.17 + uTime);
        float far = clamp(-t, 0.0, 1.0) * 0.6 + 0.4;
        light += uSunColor * water * smoothstep(0.55, 0.95, sp) * uGlint * 3.0 * far;
    }
    for (int i = 0; i < 8; i++) {
        if (float(i) >= uLightCount) break;
        vec4 L = uLights[i];
        vec2 d = L.xy - w;
        float a = clamp(1.0 - length(d) / L.z, 0.0, 1.0);
        vec3 ld = normalize(vec3(d, 20.0));
        light += uLightColor * a * a * L.w * (0.35 + 0.65 * max(dot(n, ld), 0.0));
    }
    gl_FragColor = vec4(c.rgb * light, 1.0);
}
`;

/** A warm light on the ground: world position, radius, strength, and this frame's flicker (1 = steady). */
export interface Lamp {
    x: number;
    y: number;
    r: number;
    k: number;
    f?: number;
    /** Flame height above the ground point (world px), for halos and embers. */
    h?: number;
}

function rgb(c: number): [number, number, number] {
    return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}

function startLevel(): number {
    if (DEPTH_25D.quality === 'low') return 2;
    if (DEPTH_25D.quality === 'high') return 0;
    return lowQuality() ? 1 : 0;
}

function lowQuality(): boolean {
    if (DEPTH_25D.quality !== 'auto') return DEPTH_25D.quality === 'low';
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    return coarse || (navigator.hardwareConcurrency ?? 8) <= 4;
}

interface Hooks {
    player: () => { x: number; y: number };
    /** Everyone in the talk that's on (their feet): all of them stay sharp. Empty when nobody talks. */
    speakers?: () => { x: number; y: number }[];
    facing: () => 'north' | 'south' | 'east' | 'west';
    moving: () => boolean;
    worldSize: () => [number, number];
    background: () => string;
    /** House walls (they get upright faces). */
    isWall: (x: number, y: number) => boolean;
    /** The sprites that get real lighting (party and NPCs); everything else is tinted. */
    lit: () => Phaser.GameObjects.Sprite[];
    /** Feet of everyone, and of everything with something to say, most important first: never blurred or dimmed. */
    sharp?: () => { x: number; y: number; wide?: boolean }[];
}

type Billboard = Phaser.GameObjects.Sprite;

/** Which of Assets' foreground silhouettes each outdoor area gets (others: the leafy branch). */
const FG_ART: Record<string, string> = {
    dusty_dunes: 'fg-palm-frond',
    pizza_oasis: 'fg-palm-frond',
    tower_trail: 'fg-branch-bare'
};
/** Assets' silhouettes (public/assets/fx/fg25.json), loaded by Preload. */
export const FG_FILES = ['fg-branch-leafy', 'fg-palm-frond', 'fg-branch-bare'];

/** Where a billboard was before the frame (put back after it). Pooled: no garbage per frame. */
interface Saved {
    o: Billboard;
    x: number;
    y: number;
    sx: number;
    sy: number;
    /** Tint to put back (-1: none was changed). */
    tl: number;
    tr: number;
    bl: number;
    br: number;
}

/** A picture slightly out of focus, blurred once: a live blur redrew it every frame, the dearest thing on a phone. */
function softened(scene: Phaser.Scene, key: string): string {
    const soft = `${key}-soft`;
    if (scene.textures.exists(soft)) return soft;
    const img = scene.textures.get(key).getSourceImage() as HTMLImageElement;
    const [w, h] = [img.width, img.height];
    const tex = scene.textures.createCanvas(soft, w, h);
    if (!tex) return key;
    const c = tex.context;
    c.drawImage(img, 0, 0);
    const data = c.getImageData(0, 0, w, h);
    const d = data.data;
    // Colours weighted by alpha, so the edges don't go dark. A 1-2-1 blur each way.
    let a = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
        const al = d[i * 4 + 3] / 255;
        for (let n = 0; n < 3; n++) a[i * 4 + n] = d[i * 4 + n] * al;
        a[i * 4 + 3] = d[i * 4 + 3];
    }
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = new Float32Array(a.length);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const p = (Math.max(0, y - dy) * w + Math.max(0, x - dx)) * 4;
                const q = (Math.min(h - 1, y + dy) * w + Math.min(w - 1, x + dx)) * 4;
                for (let n = 0; n < 4; n++) b[i + n] = (a[p + n] + 2 * a[i + n] + a[q + n]) / 4;
            }
        a = b;
    }
    for (let i = 0; i < w * h; i++) {
        const al = a[i * 4 + 3] / 255;
        for (let n = 0; n < 3; n++) d[i * 4 + n] = al > 0 ? a[i * 4 + n] / al : 0;
        d[i * 4 + 3] = a[i * 4 + 3];
    }
    c.putImageData(data, 0, 0);
    tex.refresh();
    return soft;
}

/**
 * Normal maps made from a texture's own pixels (alpha and brightness as height), cached per texture.
 * Made from a queue, one per frame, so a new animation sheet never stalls a frame (it is lit flat until ready).
 */
const NORMALS_DONE = new Set<string>();
const NORMALS_QUEUE: string[] = [];
function queueNormalMap(key: string): void {
    if (NORMALS_DONE.has(key) || NORMALS_QUEUE.includes(key)) return;
    NORMALS_QUEUE.push(key);
}
function addNormalMap(scene: Phaser.Scene, key: string): void {
    if (NORMALS_DONE.has(key) || !scene.textures.exists(key)) return;
    NORMALS_DONE.add(key);
    const tex = scene.textures.get(key);
    const img = tex.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    if (!img || !img.width || img.width * img.height > 2048 * 2048) return;
    const W = img.width;
    const H = img.height;
    const src = document.createElement('canvas');
    src.width = W;
    src.height = H;
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    sctx.drawImage(img, 0, 0);
    const d = sctx.getImageData(0, 0, W, H).data;
    const h = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) h[i] = (d[i * 4 + 3] / 255) * (0.55 + 0.45 * ((d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255));
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const octx = out.getContext('2d')!;
    const o = octx.createImageData(W, H);
    const at = (x: number, y: number) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const nx = (at(x - 1, y) - at(x + 1, y)) * 2.5;
            const ny = (at(x, y - 1) - at(x, y + 1)) * 2.5;
            const len = Math.hypot(nx, ny, 1);
            const i = (y * W + x) * 4;
            o.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
            o.data[i + 1] = ((-ny / len) * 0.5 + 0.5) * 255; // Light2D's normal maps point green up
            o.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
            o.data[i + 3] = 255;
        }
    octx.putImageData(o, 0, 0);
    tex.setDataSource(out);
}

/** Leafy branch silhouettes, drawn once in code. */
function makeBranchTexture(scene: Phaser.Scene, key: string, seed: number): void {
    if (scene.textures.exists(key)) return;
    const W = 260;
    const H = 150;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    let r = seed;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    g.lineStyle(7, 0x0c1408, 1);
    g.beginPath();
    g.moveTo(0, 30);
    const pts: [number, number][] = [];
    for (let i = 1; i <= 8; i++) {
        const x = i * 30;
        const y = 30 + Math.sin(i * 0.7 + seed) * 14 + i * 5;
        g.lineTo(x, y);
        pts.push([x, y]);
    }
    g.strokePath();
    for (const [x, y] of pts)
        for (let k = 0; k < 7; k++) {
            g.fillStyle(k % 3 === 0 ? 0x1a2a12 : 0x0e1a0a, 1);
            g.fillEllipse(x + (rnd() - 0.5) * 50, y + (rnd() - 0.3) * 44, 22 + rnd() * 16, 11 + rnd() * 8);
        }
    // Pre-blurred once (shrink, then grow back smoothly) instead of a per-frame blur pass.
    const sharp = `${key}-sharp`;
    g.generateTexture(sharp, W, H);
    g.destroy();
    const img = scene.textures.get(sharp).getSourceImage() as HTMLCanvasElement;
    const small = document.createElement('canvas');
    small.width = Math.ceil(W / 4);
    small.height = Math.ceil(H / 4);
    const sctx = small.getContext('2d')!;
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(img, 0, 0, small.width, small.height);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const octx = out.getContext('2d')!;
    octx.imageSmoothingEnabled = true;
    octx.globalAlpha = 0.6;
    octx.drawImage(small, 0, 0, W, H); // soft
    octx.globalAlpha = 0.55;
    octx.drawImage(img, 0, 0); // a little of the sharp shape on top
    scene.textures.addCanvas(key, out);
    scene.textures.remove(sharp);
}

export class Depth25D {
    static wanted(scene: Phaser.Scene, mapId: string): boolean {
        return DEPTH_25D.enabled && !!AREAS[mapId] && scene.renderer.type === Phaser.WEBGL;
    }

    /** Current quality level (0 best); see QUALITY_LEVELS. */
    level = startLevel();
    private readonly groundRT: Phaser.GameObjects.RenderTexture;
    private shader!: Phaser.GameObjects.Shader;
    private view!: Phaser.GameObjects.RenderTexture;
    private viewLevelRes = -1;
    private readonly base: Phaser.Display.BaseShader;
    private readonly pool: Saved[] = [];
    private used = 0;
    private readonly hidden: Phaser.GameObjects.GameObject[] = [];
    private readonly groundList: Phaser.GameObjects.GameObject[] = [];
    private groundAge = Infinity;
    private readonly lights: Phaser.GameObjects.Light[] = [];
    private sunLight?: Phaser.GameObjects.Light;
    private lantern?: Phaser.GameObjects.Light;
    private readonly walls: Phaser.GameObjects.RenderTexture[] = [];
    private readonly fg: { img: Phaser.GameObjects.Image; bx: number; by: number; k: number; sway?: number }[] = [];
    private readonly center = new Phaser.Math.Vector2();
    private readonly lead = new Phaser.Math.Vector2();
    private readonly want = new Phaser.Math.Vector2();
    private readonly k = { zoom: 3, sin: 0, cos: 1, D: 1000, shift: 0, cx: 0, cy: 0 };
    private readonly lamps: Lamp[] = [];
    private bg = { r: 0, g: 0, b: 0 };
    private litSet = new Set<Phaser.GameObjects.GameObject>();
    private slowFor = 0;
    private age = 0;
    private fpsAvg = 60;
    private readonly area: AreaLook;
    private weather?: Weather25D;
    private lighting?: Lighting25D;
    /** Every light-giving prop on the map (world px); the nearest few are used each frame. */
    private readonly lampSources: Lamp[] = [];
    /** Cost of the added CPU work, ms per frame, averaged. */
    costMs = 0;

    /** This area's look (or the forced test time). */
    get look(): TimeLook {
        const time = DEPTH_25D.forceTime ?? this.area.time;
        return time === 'night' && this.area.interior ? TOWER_NIGHT : TIMES[time];
    }

    /** The colour grade and heat shimmer for the camera pass (src/world/depthFx.ts). */
    /** Torch light: deeper orange indoors. */
    get lampColor(): number {
        return this.area.interior ? 0xff9238 : DEPTH_25D.lampColor;
    }

    get grade(): [number, number, number] {
        return this.look.grade;
    }
    get shimmer(): number {
        return this.weather?.shimmer ?? 0;
    }

    /** Lamps: the map's listed ones plus every prop that gives light (lanterns, torches, candles, the oven, the lighthouse). */
    private findLamps(): void {
        for (const l of LAMPS[this.mapId] ?? []) this.lampSources.push({ x: l.x * 32, y: l.y * 32, r: l.r * 32, k: l.k });
        for (const o of this.scene.children.list) {
            const t = o as unknown as Billboard;
            const key = t.texture?.key;
            if (!key || t.x === undefined) continue;
            const kind = LIGHT_PROPS.find(([re]) => re.test(key));
            if (!kind) continue;
            const x = t.x + (0.5 - (t.originX ?? 0.5)) * t.displayWidth;
            const y = t.y + (1 - (t.originY ?? 0.5)) * t.displayHeight;
            if (this.lampSources.some((l) => Math.hypot(l.x - x, l.y - y) < 40)) continue; // a torch and its sconce: one light
            // Indoors the torches carry the room (Main 2026-12-18: bigger, warmer pools in the tower).
            const big = this.area.interior ? 1.7 : 1;
            // A torch on a wall lights the floor in front of it: its pool sits a little into the room.
            const wall = /sconce|amb-torch/.test(key) ? 36 : 0;
            this.lampSources.push({ x, y: y + wall, r: kind[1] * 32 * big, k: kind[2] * (this.area.interior ? 1.6 : 1), h: t.displayHeight * 0.72 + wall });
        }
    }
    /** The player's screen position on the tilted view (0..1 of the height), for the tilt-shift focus. */
    focus = 0.6;
    /** Half the height of the sharp band round it: wider while people of different rows talk. */
    focusHalf = 0.1;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly mapId: string,
        private readonly hooks: Hooks
    ) {
        const [ww, wh] = hooks.worldSize();
        this.groundRT = scene.make.renderTexture({ x: 0, y: 0, width: ww, height: wh }, false);
        this.groundRT.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
        this.base = new Phaser.Display.BaseShader('ground25d', GROUND_FRAG, undefined, {
            uScreen: { type: '2f', value: { x: GAME_WIDTH, y: GAME_HEIGHT } },
            uCenter: { type: '2f', value: { x: 0, y: 0 } },
            uZoom: { type: '1f', value: 3 },
            uTilt: { type: '2f', value: { x: 0, y: 1 } },
            uD: { type: '1f', value: 1000 },
            uShift: { type: '1f', value: 0 },
            uWorld: { type: '2f', value: { x: ww, y: wh } },
            uBg: { type: '3f', value: { x: 0, y: 0, z: 0 } },
            uSat: { type: '1f', value: 1 },
            uGlint: { type: '1f', value: 0 },
            uTime: { type: '1f', value: 0 },
            uSunDir: { type: '3f', value: { x: 0, y: 0, z: 1 } },
            uSunColor: { type: '3f', value: { x: 1, y: 1, z: 1 } },
            uAmbient: { type: '3f', value: { x: 1, y: 1, z: 1 } },
            uBump: { type: '1f', value: 2 },
            uLights: { type: '4fv', value: new Float32Array(32) },
            uLightColor: { type: '3f', value: { x: 1, y: 0.7, z: 0.4 } },
            uLightCount: { type: '1f', value: 0 },
            uDof: { type: '2f', value: { x: 0, y: 0 } },
            uTaps: { type: '1f', value: 4 },
            uSkirt: { type: '1f', value: AREAS[mapId]?.interior ? 24 : 170 },
            uPix: { type: '1f', value: 2 }
        });
        const bg = Phaser.Display.Color.HexStringToColor(hooks.background());
        this.bg = { r: bg.redGL, g: bg.greenGL, b: bg.blueGL };
        this.area = AREAS[mapId] ?? { time: 'day' };
        if (this.area.interior) scene.cameras.main.setZoom(DEPTH_25D.interior.zoom);
        this.buildView();
        scene.game.registry.set('depth25d.level', this.level);

        const cam = scene.cameras.main;
        cam.stopFollow();
        cam.removeBounds();
        const p = hooks.player();
        this.center.set(p.x, p.y - 12);
        this.updateParams();
        this.clampCenter();
        this.applyCamera();

        scene.lights.enable();
        this.sunLight = scene.lights.addLight(0, 0, 4000, this.look.sun.color, 0);
        for (let i = 0; i < 7; i++) this.lights.push(scene.lights.addLight(0, 0, 100, DEPTH_25D.lampColor, 0));
        this.lantern = scene.lights.addLight(0, 0, 110, DEPTH_25D.lampColor, 0);
        this.findLamps();
        // Normal maps for every sheet of the lit characters, made ahead (one per frame).
        const prefixes = new Set(hooks.lit().map((s) => s.texture.key.split('-')[0] + '-'));
        for (const key of scene.textures.getTextureKeys()) if ([...prefixes].some((pre) => key.startsWith(pre))) queueNormalMap(key);

        if (DEPTH_25D.foreground && !this.area.interior && !reducedMotion()) this.addForeground();
        if (DEPTH_25D.wallFaces) this.standWalls();
        if (DEPTH_25D.weather && this.area.weather) this.weather = new Weather25D(scene, this.area.weather, this.area.weatherStrength ?? 1, !!this.area.interior);
        if (LIGHTING.on) this.lighting = new Lighting25D(scene, MOODS[mapId] ?? MOODS.meadow_road);

        scene.game.events.on(Phaser.Core.Events.PRE_RENDER, this.preRender, this);
        scene.game.events.on(Phaser.Core.Events.POST_RENDER, this.postRender, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
    }

    destroy(): void {
        this.scene.game.events.off(Phaser.Core.Events.PRE_RENDER, this.preRender, this);
        this.scene.game.events.off(Phaser.Core.Events.POST_RENDER, this.postRender, this);
        this.scene.game.registry.remove('depth25d.level');
        this.groundRT.destroy();
        this.dropView();
        this.fg.forEach((f) => f.img.destroy());
        this.walls.forEach((w) => w.destroy());
        this.weather?.destroy();
        this.lighting?.destroy();
        const lm = this.scene.lights;
        if (lm) {
            [...this.lights, this.sunLight, this.lantern].forEach((l) => l && lm.removeLight(l));
            lm.disable();
        }
    }

    /** The tilted ground: the shader draws into a small texture, shown full-screen with sharp (nearest) pixels. */
    private buildView(): void {
        const res = this.level >= 1 ? 1 : 0;
        if (res === this.viewLevelRes) return;
        this.dropView();
        this.viewLevelRes = res;
        const [rw, rh] = DEPTH_25D.groundRes[res];
        const s = this.scene;
        // A full-size shader (its quad spans the game size) drawn into a small texture: only rw × rh pixels run.
        this.shader = s.make.shader({ key: this.base, x: 0, y: 0, width: GAME_WIDTH, height: GAME_HEIGHT }, false).setOrigin(0);
        this.shader.setSampler2DBuffer('iChannel0', this.groundRT.frame.glTexture!, this.groundRT.width, this.groundRT.height, 0);
        // Scroll factor 0 objects are still zoomed about the screen centre: a view-sized texture centred there fills it.
        const cam = s.cameras.main;
        const vw = GAME_WIDTH / cam.zoom;
        const vh = GAME_HEIGHT / cam.zoom;
        this.view = s.add
            .renderTexture((GAME_WIDTH - vw) / 2, (GAME_HEIGHT - vh) / 2, rw, rh)
            .setOrigin(0)
            .setDisplaySize(vw, vh)
            .setScrollFactor(0)
            .setDepth(-1000);
        this.view.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }

    private dropView(): void {
        this.view?.destroy();
        this.shader?.destroy();
    }

    /** Ground: flat layers at ground depth (terrain, shadow and water layers, wall shading, cloud shadows). */
    private isGround(o: Phaser.GameObjects.GameObject): boolean {
        if (this.walls.includes(o as Phaser.GameObjects.RenderTexture)) return false;
        const d = (o as unknown as { depth: number }).depth;
        if (d <= 1.5) return true;
        return o.type === 'TileSprite' && (o as Phaser.GameObjects.TileSprite).width >= this.hooks.worldSize()[0];
    }

    /**
     * Every run of wall cells with open floor or ground south of it gets an upright copy of its own art, standing on
     * its south edge (the flat copy underneath is hidden by it). Cut once from the baked ground.
     */
    private standWalls(): void {
        const art = this.scene.children.list.find((o) => o.type === 'RenderTexture' && (o as Phaser.GameObjects.RenderTexture).depth === -10) as
            | Phaser.GameObjects.RenderTexture
            | undefined;
        if (!art) return;
        const [ww, wh] = this.hooks.worldSize();
        const T = 32;
        for (let y = 0; y < wh / T - 1; y++) {
            let x = 0;
            while (x < ww / T) {
                const face = (cx: number) => this.hooks.isWall(cx, y) && !this.hooks.isWall(cx, y + 1);
                if (!face(x)) {
                    x++;
                    continue;
                }
                const x0 = x;
                while (x < ww / T && face(x)) x++;
                const w = (x - x0) * T;
                const rt = this.scene.make.renderTexture({ x: x0 * T, y: (y + 1) * T, width: w, height: T }, true);
                rt.draw(art, -x0 * T, -y * T);
                rt.setOrigin(0, 1).setDepth((y + 1) * T - 1);
                // The sun side (top) a little lighter; by night it takes the ambient (lamps add to it per frame).
                rt.setTint(0xffffff, 0xffffff, 0xb8b4b0, 0xb8b4b0);
                this.walls.push(rt);
            }
        }
    }

    private addForeground(): void {
        const s = this.scene;
        const zoom = s.cameras.main.zoom;
        if (DEPTH_25D.foregroundArt && this.addDrawnForeground(zoom)) return;
        makeBranchTexture(s, 'fg25d-branch-a', 7);
        makeBranchTexture(s, 'fg25d-branch-b', 23);
        // Screen-space spots (px); they hang in from the top corners and poke up at the bottom.
        const spots: [string, number, number, boolean, boolean, number][] = [
            ['fg25d-branch-a', 170, 120, false, false, 1.6],
            ['fg25d-branch-b', 1750, 110, true, false, 1.9],
            ['fg25d-branch-a', 1720, 1000, true, true, 2.3],
            ['fg25d-branch-b', 190, 1010, false, true, 2.1]
        ];
        for (const [key, x, y, fx, fy, k] of spots) {
            const img = s.add
                .image(0, 0, key)
                .setScrollFactor(0)
                .setDepth(300000)
                .setFlip(fx, fy)
                .setAlpha(0.92)
                .setScale(2.4 / zoom);
            if (this.look.branchTint !== 0xffffff) img.setTint(this.look.branchTint);
            this.fg.push({ img, bx: x, by: y, k });
        }
    }

    /**
     * Assets' foreground silhouettes (fx/fg25.json): one per area kind, peeking in from the top-left and bottom-right
     * corners only (the minimap has the top right), small, a little see-through and tinted like the area's sprites.
     */
    private addDrawnForeground(zoom: number): boolean {
        const s = this.scene;
        const kind = FG_ART[this.mapId] ?? 'fg-branch-leafy';
        if (!s.textures.exists(kind)) return false;
        const tex = s.textures.get(kind).getSourceImage() as { width: number; height: number };
        // About 230 px tall on screen, whatever the art's own size.
        const scale = 230 / Math.max(tex.height, tex.width * 0.7);
        const spots: { x: number; y: number; ox: number; oy: number; fx: boolean; fy: boolean; k: number; m: number }[] = [
            { x: -18, y: -14, ox: 0, oy: 0, fx: false, fy: false, k: 1.5, m: 1 },
            { x: GAME_WIDTH + 4, y: GAME_HEIGHT + 4, ox: 1, oy: 1, fx: true, fy: true, k: 1.8, m: 1.15 }
        ];
        for (const p of spots) {
            const img = s.add
                .image(0, 0, softened(s, kind))
                .setScrollFactor(0)
                .setDepth(300000)
                .setOrigin(p.ox, p.oy)
                .setFlip(p.fx, p.fy)
                .setAlpha(0.68)
                .setTint(this.look.spriteAmbient)
                .setScale((scale * p.m) / zoom);
            this.fg.push({ img, bx: p.x, by: p.y, k: p.k, sway: p.x * 0.01 });
        }
        return true;
    }

    // ------------------------------------------------------------------ per frame

    private applyCamera(): void {
        const cam = this.scene.cameras.main;
        cam.setScroll(Math.round((this.center.x - cam.width / 2) * cam.zoom) / cam.zoom, Math.round((this.center.y - cam.height / 2) * cam.zoom) / cam.zoom);
    }

    private updateParams(): void {
        const cam = this.scene.cameras.main;
        const tilt = Phaser.Math.DegToRad(this.area.interior ? DEPTH_25D.interior.tiltDeg : DEPTH_25D.tiltDeg);
        const k = this.k;
        k.zoom = cam.zoom;
        k.sin = Math.sin(tilt);
        k.cos = Math.cos(tilt);
        k.D = (this.area.interior ? DEPTH_25D.interior.distance : DEPTH_25D.distance) * GAME_HEIGHT;
        k.shift = DEPTH_25D.horizonShift;
        k.cx = cam.scrollX + cam.width / 2;
        k.cy = cam.scrollY + cam.height / 2;
    }

    /**
     * Keep the view on the map: how far the tilted view reaches from its centre (world px) up to the top edge, down
     * to the bottom edge, and sideways at the bottom (near) edge. The far corners may still show a little past the map.
     */
    private clampCenter(): void {
        const k = this.k;
        const reach = (ry: number) => (ry * k.D) / (k.D * k.cos + ry * k.sin) / k.zoom;
        // A close-up may look a little past the top edge (the throne stands right at it).
        const up = -reach(-(GAME_HEIGHT / 2 + k.shift)) - (this.zoomWant ? 64 : this.mapId === 'pizza_oasis' ? 44 : 0); // (and Caldo's sign stands over the first row)
        const down = reach(GAME_HEIGHT / 2 - k.shift);
        const nearZ = k.D - down * k.zoom * k.sin;
        const side = ((GAME_WIDTH / 2) * nearZ) / k.D / k.zoom;
        const [ww, wh] = this.hooks.worldSize();
        const c = this.center;
        c.x = ww <= side * 2 ? ww / 2 : Phaser.Math.Clamp(c.x, side, ww - side);
        c.y = wh <= up + down ? (up + wh - down) / 2 : Phaser.Math.Clamp(c.y, up, wh - down);
    }

    /** World point on the ground → screen x, y and scale (written into `out`). */
    private project(wx: number, wy: number, out: [number, number, number]): [number, number, number] {
        const k = this.k;
        const X = (wx - k.cx) * k.zoom;
        const Y = (wy - k.cy) * k.zoom;
        const s = k.D / (k.D - Y * k.sin);
        out[0] = GAME_WIDTH / 2 + X * s;
        out[1] = GAME_HEIGHT / 2 + k.shift + Y * k.cos * s;
        out[2] = s;
        return out;
    }
    private readonly tmp: [number, number, number] = [0, 0, 0];

    /** Where a ground point is drawn, as a point of the unmoved world (for lines drawn over the map). */
    drawnAt(x: number, y: number): [number, number] {
        const [sx, sy] = this.project(x, y, [0, 0, 0]);
        return [this.unscreenX(sx), this.unscreenY(sy)];
    }

    /** The screen point `lift` px above a ground point. */
    screenAt(x: number, y: number, lift: number): [number, number] {
        const [sx, sy, s] = this.project(x, y, [0, 0, 0]);
        return [sx, sy - lift * s * this.k.zoom];
    }

    /** Screen point → the world point that the (unmoved) camera draws there. */
    private unscreenX(sx: number): number {
        return this.k.cx + (sx - GAME_WIDTH / 2) / this.k.zoom;
    }
    private unscreenY(sy: number): number {
        return this.k.cy + (sy - GAME_HEIGHT / 2) / this.k.zoom;
    }

    private save(o: Billboard): Saved {
        let s = this.pool[this.used];
        if (!s) this.pool.push((s = { o, x: 0, y: 0, sx: 1, sy: 1, tl: -1, tr: 0, bl: 0, br: 0 }));
        this.used++;
        s.o = o;
        s.x = o.x;
        s.y = o.y;
        s.sx = o.scaleX;
        s.sy = o.scaleY;
        s.tl = -1;
        return s;
    }

    private preRender(): void {
        if (!this.scene.sys.isActive() || !this.scene.sys.settings.visible) return;
        const t0 = performance.now();
        const delta = Math.min(this.scene.game.loop.delta, 100);
        this.adaptQuality(this.scene.game.loop.delta);
        const lit = this.level < 2 && DEPTH_25D.spriteLighting;
        const look = this.look;
        const tintProps = look.propTint !== 0xffffff || (look.lamps > 0 && this.lamps.length > 0);

        // Smooth follow with a small lead in the walking direction.
        const p = this.hooks.player();
        this.want.set(0, 0);
        if (this.hooks.moving()) {
            const f = this.hooks.facing();
            this.want.set(f === 'east' ? 1 : f === 'west' ? -1 : 0, f === 'south' ? 1 : f === 'north' ? -1 : 0).scale(DEPTH_25D.lead);
        }
        this.lead.lerp(this.want, 1 - Math.exp((-delta / 1000) * 2.5));
        const b = 1 - Math.exp((-delta / 1000) * DEPTH_25D.follow);
        this.center.x += (p.x + this.lead.x - this.center.x) * b;
        this.center.y += (p.y - 12 + this.lead.y - this.center.y) * b;
        this.updateZoom(delta);
        this.updateParams();
        this.clampCenter();
        this.applyCamera();
        this.updateParams();
        this.updateLamps();

        // 1) The flat ground, into one texture: drawn once, then only ~10 times a second while something on it moves.
        const list = this.scene.children.list;
        this.groundList.length = 0;
        for (const o of list) {
            const t = o as unknown as Billboard;
            if (!t.visible || t.scrollFactorX === 0) continue;
            if (this.isGround(o)) this.groundList.push(o);
        }
        this.groundAge += delta;
        if (this.groundAge >= 1000 / DEPTH_25D.groundHz) {
            this.groundRT.clear();
            this.groundRT.draw(this.groundList);
            this.groundAge = 0;
        }
        for (const o of this.groundList) {
            (o as unknown as Billboard).visible = false;
            this.hidden.push(o);
        }

        // What stays sharp. Before 2): that moves the sprites, and their places would be projected twice (worst in the top
        // rows, where the focus band then missed the party).
        let [top, low] = [Infinity, -Infinity];
        for (const q of this.hooks.speakers?.() ?? []) {
            top = Math.min(top, this.screenAt(q.x, q.y, 50)[1]);
            low = Math.max(low, this.screenAt(q.x, q.y, 0)[1]);
        }
        const talk = low > top;
        const at = (talk ? (top + low) / 2 : this.project(p.x, p.y - 16, this.tmp)[1]) / GAME_HEIGHT;
        const half = talk ? Math.max(0.1, (low - top) / 2 / GAME_HEIGHT + 0.02) : 0.1;
        const ease = Math.min(1, delta / 220);
        this.focus += (at - this.focus) * (this.talked || talk ? ease : 1);
        this.focusHalf += (half - this.focusHalf) * ease;
        this.talked = talk || (this.talked && Math.abs(at - this.focus) > 0.005);

        this.findSpots();

        // 2) Everything standing: moved to where its feet land on the tilted ground, scaled by distance.
        this.litSet.clear();
        if (lit) for (const s of this.hooks.lit()) this.litSet.add(s);
        let budget = 1; // normal maps made this frame
        for (const o of list) {
            const t = o as unknown as Billboard;
            if (!t.visible || t.scrollFactorX === 0 || o === this.view || o === this.shader) continue;
            if (o.type === 'Graphics' || o.type === 'ParticleEmitter' || t.x === undefined) continue;
            const w = t.displayWidth ?? 0;
            const h = t.displayHeight ?? 0;
            const ox = t.originX ?? 0.5;
            const oy = t.originY ?? 0.5;
            const fx = t.x + (0.5 - ox) * w;
            const fy = t.y + (1 - oy) * h;
            // Something in the air over someone (`groundY`: where they stand) keeps its height instead of lying further back.
            const ground = o.data?.values.groundY as number | undefined;
            const lift = ground === undefined ? 0 : ground - fy;
            const [sx, sy, s] = this.project(fx, fy + lift, this.tmp);
            // Out of the picture: not drawn at all this frame (an upright thing reaches up from its feet, so more room below).
            if (DEPTH_25D.cull && w > 0 && h > 0 && !t.rotation) {
                const px = s * this.k.zoom;
                const half = (w * 0.5 + 24) * px;
                const tall = (h + 24) * px;
                const base = sy - lift * px;
                if (sx + half < 0 || sx - half > GAME_WIDTH || base + 24 * px < 0 || base - tall > GAME_HEIGHT) {
                    t.visible = false;
                    this.hidden.push(o);
                    continue;
                }
            }
            const saved = this.save(t);
            t.scaleX *= s;
            t.scaleY *= s;
            t.x = this.unscreenX(sx) - (0.5 - ox) * w * s;
            t.y = this.unscreenY(sy) - lift * s - (1 - oy) * h * s;
            if (this.litSet.has(o)) {
                if (budget > 0 && !NORMALS_DONE.has(t.texture.key)) {
                    addNormalMap(this.scene, t.texture.key);
                    budget--;
                }
                if (t.pipeline?.name !== 'Light2D') t.setPipeline('Light2D');
            } else {
                if (t.pipeline?.name === 'Light2D') t.resetPipeline();
                if (tintProps && !o.data?.values.ownLight && typeof t.setTint === 'function') this.tintByLamps(t, saved, fx, fy);
            }
        }
        if (budget > 0 && NORMALS_QUEUE.length) addNormalMap(this.scene, NORMALS_QUEUE.shift()!);

        // 3) Lights, ground shader and foreground.
        this.updateLights(lit);
        this.updateShader();
        this.renderGround();
        this.updateForeground();
        this.weather?.update(delta, this.center.x * this.k.zoom, this.center.y * this.k.zoom);
        if (this.lighting) this.updateLighting(delta);
        this.costMs = this.costMs * 0.95 + (performance.now() - t0) * 0.05;
    }

    private talked = false;

    /** Where the people and things of `hooks.sharp` are on screen: centre and half size, in fractions, y from the top. */
    readonly spots: [number, number, number, number][] = [];
    private findSpots(): void {
        this.spots.length = 0;
        for (const q of this.hooks.sharp?.() ?? []) {
            if (this.spots.length >= SPOTS_MAX) return;
            const [sx, sy, s] = this.project(q.x, q.y, this.tmp);
            const px = s * this.k.zoom;
            if (sx < -80 || sx > GAME_WIDTH + 80 || sy < -20 || sy > GAME_HEIGHT + 60 * px) continue;
            this.spots.push([sx / GAME_WIDTH, (sy - 20 * px) / GAME_HEIGHT, ((q.wide ? 62 : 27) * px) / GAME_WIDTH, (34 * px) / GAME_HEIGHT]);
        }
    }
    /** Dark clothes and fur are lifted at dusk and night, a little by day. */
    get bloom(): number {
        return (DEPTH_25D.forceTime ?? this.area.time) === 'port' ? 0.25 : 1;
    }
    get lift(): number {
        return this.look.lamps > 0 ? 0.6 : 0.15;
    }

    /** A closer camera for a scene (null = the map's own), eased in and out. */
    private zoomWant: number | null = null;
    closeUp(zoom: number | null): void {
        this.zoomWant = zoom;
    }
    private updateZoom(delta: number): void {
        const cam = this.scene.cameras.main;
        const want = this.zoomWant ?? (this.area.interior ? DEPTH_25D.interior.zoom : PIXEL_ZOOM);
        if (cam.zoom === want) return;
        const next = cam.zoom + (want - cam.zoom) * (1 - Math.exp((-delta / 1000) * 2.6));
        cam.setZoom(Math.abs(next - want) < 0.004 ? want : next);
        // The ground view fills the screen at any zoom.
        this.view.setPosition((GAME_WIDTH - GAME_WIDTH / cam.zoom) / 2, (GAME_HEIGHT - GAME_HEIGHT / cam.zoom) / 2).setDisplaySize(GAME_WIDTH / cam.zoom, GAME_HEIGHT / cam.zoom);
    }

    private readonly frame: LightingFrame = {
        delta: 0,
        project: (wx, wy) => this.project(wx, wy, this.tmpL),
        zoom: 1,
        lamps: [],
        lampColor: 0xffffff,
        cx: 0,
        cy: 0,
        world: [0, 0],
        level: 0,
        interior: false,
        sun: [0, 0]
    };
    private readonly tmpL: [number, number, number] = [0, 0, 0];

    private updateLighting(delta: number): void {
        const f = this.frame;
        const look = this.look;
        f.delta = delta;
        f.zoom = this.k.zoom;
        f.lampColor = this.lampColor;
        f.cx = this.center.x;
        f.cy = this.center.y;
        f.world = this.hooks.worldSize();
        f.level = this.level;
        f.interior = !!this.area.interior;
        const [dx, dy] = this.sunDir();
        f.sun = [dx, dy];
        f.lamps = look.lamps > 0 ? this.lamps.filter((l) => l !== this.lantern25).map((l) => ({ x: l.x, y: l.y, h: l.h ?? 14, r: l.r, k: l.k * (l.f ?? 1) * look.lamps })) : [];
        this.lighting!.update(f);
    }

    /** Item 11: the area's split tone and vignette for the post pass. */
    get split() {
        return this.lighting?.split ?? null;
    }
    get vignette(): number | null {
        return this.lighting?.vignette ?? null;
    }

    private postRender(): void {
        for (const o of this.hidden) (o as unknown as Billboard).visible = true;
        this.hidden.length = 0;
        for (let i = 0; i < this.used; i++) {
            const s = this.pool[i];
            const o = s.o;
            o.x = s.x;
            o.y = s.y;
            o.scaleX = s.sx;
            o.scaleY = s.sy;
            if (s.tl !== -1) o.setTint(s.tl, s.tr, s.bl, s.br);
        }
        this.used = 0;
    }

    /** For things without real lighting: the time of day's tint plus each lamp near its feet (cheap, per object). */
    private tintByLamps(t: Billboard, saved: Saved, fx: number, fy: number): void {
        const look = this.look;
        const amb = look.propTint;
        let r = ((amb >> 16) & 255) / 255;
        let g = ((amb >> 8) & 255) / 255;
        let b = (amb & 255) / 255;
        const lc = this.lampColor;
        for (const l of this.lamps) {
            const a = Math.max(0, 1 - Math.hypot(l.x - fx, l.y - fy) / l.r);
            const k = a * a * l.k * (l.f ?? 1) * DEPTH_25D.lampIntensity * look.lamps;
            r += (((lc >> 16) & 255) / 255) * k;
            g += (((lc >> 8) & 255) / 255) * k;
            b += ((lc & 255) / 255) * k;
        }
        const c = (Math.min(255, r * 255) << 16) | (Math.min(255, g * 255) << 8) | Math.min(255, b * 255);
        saved.tl = t.tintTopLeft;
        saved.tr = t.tintTopRight;
        saved.bl = t.tintBottomLeft;
        saved.br = t.tintBottomRight;
        t.setTint(c);
    }

    /** Dynamic quality: step down one level when the average fps stays under `minFps` for `slowSeconds`. */
    private adaptQuality(rawDelta: number): void {
        if (DEPTH_25D.quality !== 'auto' || this.level >= QUALITY_LEVELS - 1) return;
        if (rawDelta > 250 || document.hidden) return; // a hidden tab or a hitch, not slowness
        this.age += rawDelta;
        if (this.age < 3000) return; // the map's first seconds (loading hitches) don't count
        this.fpsAvg = this.fpsAvg * 0.95 + (1000 / Math.max(1, rawDelta)) * 0.05;
        this.slowFor = this.fpsAvg < DEPTH_25D.minFps ? this.slowFor + rawDelta : 0;
        if (this.slowFor < DEPTH_25D.slowSeconds * 1000) return;
        this.level++;
        this.slowFor = 0;
        this.fpsAvg = 60;
        this.buildView();
        this.scene.game.registry.set('depth25d.level', this.level);
    }

    private sunDir(): [number, number, number] {
        const az = Phaser.Math.DegToRad(this.look.sun.azimuthDeg);
        const el = Phaser.Math.DegToRad(this.look.sun.elevationDeg);
        // Toward the sun, in world axes (x right, y down, z up).
        return [Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el)];
    }

    /** The lights this frame: the 7 lamps nearest the camera (when this time of day has lamps), plus the lantern. */
    private updateLamps(): void {
        const look = this.look;
        this.lamps.length = 0;
        if (look.lamps <= 0) return;
        const cx = this.center.x;
        const cy = this.center.y;
        const near = this.lampSources.length > 7 ? [...this.lampSources].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)) : this.lampSources;
        const time = this.age / 1000;
        for (let i = 0; i < Math.min(7, near.length); i++) {
            const l = near[i];
            // Fire flickers: two slow waves and a fast one, different for each lamp.
            const seed = l.x * 0.013 + l.y * 0.007;
            l.f = LIGHTING.on && LIGHTING.flicker ? 0.86 + 0.08 * Math.sin(time * 7.3 + seed * 11) + 0.06 * Math.sin(time * 13.1 + seed * 3) + 0.04 * Math.sin(time * 23 + seed) : 1;
            this.lamps.push(l);
        }
        this.lantern25 = undefined;
        if (look.lantern) {
            const p = this.hooks.player();
            this.lanternLamp.x = p.x + 6;
            this.lanternLamp.y = p.y - 4;
            this.lamps.push(this.lanternLamp);
            this.lantern25 = this.lanternLamp;
        }
    }
    private readonly lanternLamp: Lamp = { x: 0, y: 0, r: 150, k: 0.95 };
    private lantern25?: Lamp;

    private updateLights(lit: boolean): void {
        if (!this.sunLight) return;
        const look = this.look;
        const k = this.k;
        this.scene.lights.setAmbientColor(look.spriteAmbient);
        const [dx, dy] = this.sunDir();
        // The sun for sprites: a very wide light far off toward it.
        const [sx, sy] = this.project(k.cx + dx * 900, k.cy + dy * 900, this.tmp);
        this.sunLight.setPosition(this.unscreenX(sx), this.unscreenY(sy));
        this.sunLight.setColor(look.sun.color);
        this.sunLight.setIntensity(!lit ? 0 : look.sun.strength * 0.9);
        const placed = this.lamps.filter((l) => l !== this.lantern25);
        const put = (light: Phaser.GameObjects.Light, l: Lamp | undefined) => {
            if (!l || !lit) return light.setIntensity(0);
            const [lx, ly, s] = this.project(l.x, l.y, this.tmp);
            light.setPosition(this.unscreenX(lx), this.unscreenY(ly) - 10);
            light.setRadius(l.r * s * 1.1);
            light.setIntensity(DEPTH_25D.lampIntensity * l.k * (l.f ?? 1) * look.lamps);
            light.setColor(LAMP_ON_PEOPLE);
        };
        this.lights.forEach((light, i) => put(light, placed[i]));
        put(this.lantern!, this.lantern25);
        // Lamps add up: between three torches a black cat turned pink and a grey one white. The sum on whoever stands
        // in the most light is held to LAMP_SUM, the others dim with it.
        if (!lit) return;
        const all = [...this.lights, this.lantern!].filter((l) => l.intensity > 0);
        let most = 0;
        for (const s of this.litSet) {
            const o = s as unknown as Billboard;
            if (!o.visible) continue;
            const y = o.y - (o.displayHeight ?? 0) * 0.3;
            most = Math.max(most, all.reduce((sum, l) => sum + l.intensity * Math.max(0, 1 - ((l.x - o.x) ** 2 + (l.y - y) ** 2) / l.radius ** 2), 0));
        }
        if (most > LAMP_SUM) all.forEach((l) => l.setIntensity((l.intensity * LAMP_SUM) / most));
    }

    private updateShader(): void {
        const sh = this.shader;
        const k = this.k;
        const look = this.look;
        const amb = rgb(look.ambient);
        const sunK = look.sun.strength;
        const sun = rgb(look.sun.color);
        const [dx, dy, dz] = this.sunDir();
        const u = sh.uniforms as Record<string, { value: { x: number; y: number; z?: number } | number | Float32Array }>;
        const v2 = (name: string, x: number, y: number) => {
            const o = u[name].value as { x: number; y: number };
            o.x = x;
            o.y = y;
        };
        const v3 = (name: string, x: number, y: number, z: number) => {
            const o = u[name].value as { x: number; y: number; z: number };
            o.x = x;
            o.y = y;
            o.z = z;
        };
        v2('uCenter', k.cx, k.cy);
        u.uZoom.value = k.zoom;
        v2('uTilt', k.sin, k.cos);
        u.uD.value = k.D;
        u.uShift.value = k.shift;
        v3('uBg', this.bg.r, this.bg.g, this.bg.b);
        v3('uSunDir', dx, dy, dz);
        v3('uSunColor', sun[0] * sunK, sun[1] * sunK, sun[2] * sunK);
        v3('uAmbient', amb[0], amb[1], amb[2]);
        u.uBump.value = this.level >= 2 ? 0 : DEPTH_25D.bump;
        const arr = u.uLights.value as Float32Array;
        this.lamps.forEach((l, i) => arr.set([l.x, l.y, l.r, DEPTH_25D.lampIntensity * l.k * (l.f ?? 1) * look.lamps], i * 4));
        u.uLightCount.value = this.lamps.length;
        const lc = rgb(this.lampColor);
        v3('uLightColor', lc[0], lc[1], lc[2]);
        v2('uDof', DEPTH_25D.dof.far, DEPTH_25D.dof.near);
        u.uTaps.value = this.level >= 1 ? 1 : 4;
        u.uPix.value = GAME_WIDTH / this.view.width;
        u.uSat.value = look.sat;
        u.uGlint.value = look.glint;
        u.uTime.value = this.age / 1000;
    }

    private renderGround(): void {
        this.view.clear();
        this.view.draw(this.shader);
    }

    private updateForeground(): void {
        if (!this.fg.length) return;
        const z = this.scene.cameras.main.zoom;
        const [ww, wh] = this.hooks.worldSize();
        for (const f of this.fg) {
            // Faster than the world: k × the camera's travel from the map centre (bounded by the map, so never a jump).
            const sx = f.bx - (this.center.x - ww / 2) * z * (f.k - 1) * 0.22;
            const sy = f.by - (this.center.y - wh / 2) * z * (f.k - 1) * 0.12;
            // Undo the camera zoom about the screen centre for these scroll-factor-0 images.
            f.img.setPosition(GAME_WIDTH / 2 + (sx - GAME_WIDTH / 2) / z, GAME_HEIGHT / 2 + (sy - GAME_HEIGHT / 2) / z);
            // The drawn pieces sway a little in the breeze.
            if (f.sway !== undefined && !reducedMotion()) f.img.setRotation(Math.sin(this.age / 1900 + f.sway) * 0.025);
        }
    }
}
