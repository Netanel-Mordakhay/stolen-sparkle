import Phaser from 'phaser';

/**
 * The living title background (Netanel, 2026-12-18: "Animate in code"), as one post-FX pass over the still.
 * Assets' grayscale masks (white = full effect) decide where each effect applies:
 *   sway   – Nati's cape and the ends of Anastasia's hair move sideways by at most ~2 px; faces never move
 *   clouds – a seamless band of painted cloud wisps drifts slowly right, only inside the sky
 *   rays   – soft warm bands turn slowly around the sun behind her head
 *   water  – small glints twinkle on the river
 * All offsets are whole screen pixels, so the art stays crisp. One full-screen pass with six texture reads: cheap on phones.
 */
export const TITLE_LIVE_PIPELINE = 'TitleLive';

/** Texture keys the shader reads, in texture-unit order (unit 0 is the still itself). */
export const TITLE_LIVE_TEXTURES = {
    sway: 'title-mask-sway',
    water: 'title-mask-water',
    clouds: 'title-mask-clouds',
    rays: 'title-mask-rays',
    cloudBand: 'title-clouds-drift'
} as const;

/** The sun's centre on the 1920×1080 art (Assets). */
const SUN = { x: 640, y: 165 };
/** The cloud band: 1920 wide, the top 540 px of the sky; it wraps every 960 px. */
const CLOUD_BAND = { w: 1920, h: 540 };

const FRAG = `
precision mediump float;

uniform sampler2D uMainSampler;
uniform sampler2D uSway;
uniform sampler2D uWater;
uniform sampler2D uClouds;
uniform sampler2D uRays;
uniform sampler2D uCloudBand;
uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uSun;
uniform vec2 uBand;

varying vec2 outTexCoord;

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
    // Art pixel coordinates, y down (the render target's y runs up).
    vec2 art = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * vec2(1920.0, 1080.0);
    vec2 maskUv = art / vec2(1920.0, 1080.0);
    vec2 px = 1.0 / uResolution;

    // 1. Sway: a slow wave travels down the cape and hair; the mask fades it to nothing where they attach.
    float sway = texture2D(uSway, maskUv).r;
    float wave = sin(uTime * 1.3 - art.y * 0.018) * 0.65 + sin(uTime * 0.7 - art.y * 0.011 + 1.7) * 0.35;
    float shift = floor(sway * wave * 2.4 + 0.5); // whole pixels only
    vec2 uv = outTexCoord + vec2(shift * px.x, 0.0);
    vec4 color = texture2D(uMainSampler, uv);

    // 2. Clouds: the painted band, scrolled right by whole pixels and wrapped, blended only where the sky is.
    float cloudMask = texture2D(uClouds, maskUv).r;
    if (art.y < uBand.y && cloudMask > 0.01) {
        float scroll = floor(uTime * 9.0);
        vec2 band = vec2(mod(art.x - scroll, uBand.x) / uBand.x, art.y / uBand.y);
        vec4 cloud = texture2D(uCloudBand, band);
        cloud.rgb /= max(cloud.a, 0.001); // Phaser uploads textures with premultiplied alpha
        // Fade the band out towards its lower edge so it never ends in a line.
        float fade = 1.0 - smoothstep(uBand.y * 0.7, uBand.y, art.y);
        // Use only the wisps' brightness: they lighten the sky under them and keep its local colour
        // (mixing in their own colour muddies the sky, since they were cut from other parts of it).
        float lum = dot(cloud.rgb, vec3(0.299, 0.587, 0.114));
        color.rgb += color.rgb * lum * cloud.a * 0.32 * cloudMask * fade;
    }

    // 3. Sun rays: warm bands turning slowly around the sun, breathing in and out.
    float rays = texture2D(uRays, maskUv).r;
    if (rays > 0.01) {
        vec2 d = art - uSun;
        float angle = atan(d.y, d.x);
        float bands = 0.5 + 0.5 * sin(angle * 14.0 + uTime * 0.35) * sin(angle * 5.0 - uTime * 0.22);
        float breathe = 0.75 + 0.25 * sin(uTime * 0.9);
        color.rgb += vec3(1.0, 0.85, 0.55) * rays * bands * breathe * 0.10;
    }

    // 4. River glints: a few bright specks on a coarse grid, each blinking for a moment.
    float water = texture2D(uWater, maskUv).r;
    if (water > 0.05) {
        vec2 cell = floor(art / 6.0);
        float slot = floor(uTime * 1.6 + hash(cell) * 10.0);
        float on = step(0.975, hash(cell + slot));
        float life = fract(uTime * 1.6 + hash(cell) * 10.0);
        float glint = on * sin(life * 3.14159);
        color.rgb += vec3(0.85, 0.95, 1.0) * glint * water * 0.55;
        // and a gentle shimmer of the whole surface
        color.rgb *= 1.0 + water * 0.04 * sin(art.x * 0.05 + art.y * 0.11 - uTime * 2.0);
    }

    gl_FragColor = color;
}
`;

export class TitleLivePipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
    constructor(game: Phaser.Game) {
        super({ game, name: TITLE_LIVE_PIPELINE, fragShader: FRAG });
    }

    onPreRender(): void {
        this.set1f('uTime', this.game.loop.time / 1000);
        this.set2f('uResolution', this.renderer.width, this.renderer.height);
        this.set2f('uSun', SUN.x, SUN.y);
        this.set2f('uBand', CLOUD_BAND.w, CLOUD_BAND.h);
        this.set1i('uSway', 1);
        this.set1i('uWater', 2);
        this.set1i('uClouds', 3);
        this.set1i('uRays', 4);
        this.set1i('uCloudBand', 5);
    }

    onDraw(renderTarget: Phaser.Renderer.WebGL.RenderTarget): void {
        const keys = [TITLE_LIVE_TEXTURES.sway, TITLE_LIVE_TEXTURES.water, TITLE_LIVE_TEXTURES.clouds, TITLE_LIVE_TEXTURES.rays, TITLE_LIVE_TEXTURES.cloudBand];
        keys.forEach((key, i) => {
            const glTexture = this.game.textures.get(key).source[0].glTexture;
            if (glTexture) this.bindTexture(glTexture, i + 1);
        });
        this.bindAndDraw(renderTarget);
        // We bound textures behind Phaser's back: forget every pipeline's cached bindings so the next sprites rebind theirs.
        for (const pipeline of this.renderer.pipelines.pipelines.values()) {
            (pipeline as unknown as { activeTextures?: unknown[] }).activeTextures?.splice(0);
        }
        this.gl.activeTexture(this.gl.TEXTURE0);
    }
}

/** True when every texture the shader needs has loaded. */
export function titleLiveReady(scene: Phaser.Scene): boolean {
    return Object.values(TITLE_LIVE_TEXTURES).every((key) => scene.textures.exists(key));
}
