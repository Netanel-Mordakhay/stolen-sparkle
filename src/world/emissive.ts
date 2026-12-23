import Phaser from 'phaser';
import { reducedMotion } from './feel';

/**
 * Round 2 item 11 leftover: Assets' emissive masks (`<file>_e.png` beside the source: white = glows). Every object
 * whose texture has a mask gets an additive copy on top, with the source's frame and transform, so window panes,
 * flames and the lighthouse lamp light up at dusk and night (TIMES[...].lamps) and flames flicker a little.
 * The 2.5D pass projects each object from its own transform, so the copy lands exactly on its source.
 */
export const EMISSIVE = { enabled: true };

/** Files (under public/assets/) that have an `_e` mask. Assets' list: asset-list.md "emissive masks". */
const MASKED = [
    'fx/amb-lantern-flame', 'fx/amb-torch',
    'tiles/objects/bar-table-candle', 'tiles/objects/tower-candles', 'tiles/objects/lighthouse-above', 'tiles/objects/lighthouse',
    'tiles/objects/h25-adobe-house-front', 'tiles/objects/h25-adobe-house', 'tiles/objects/adobe-house', 'tiles/objects/adobe-house-base',
    'tiles/objects/h25-cottage-front', 'tiles/objects/h25-cottage', 'tiles/objects/cottage', 'tiles/objects/cottage-base',
    'tiles/objects/pizza-oven', 'tiles/objects/tower-wall-sconce', 'tiles/objects/lantern-anim', 'tiles/objects/lantern',
    'tiles/objects/tower-window-stained'
];
const FLAME = /torch|flame|candle|lantern|sconce|oven/;
const maskKey = (file: string) => `emissive:${file}`;
/** Source texture key → its mask texture key (filled in by finishEmissive). */
const MASK_OF = new Map<string, string>();

/** Texture key → the file it was loaded from (Phaser's images come through blob URLs, so record the real ones). */
const URL_OF = new Map<string, string>();

export function loadEmissive(scene: Phaser.Scene): void {
    if (!EMISSIVE.enabled) return;
    for (const f of MASKED) scene.load.image(maskKey(f), `assets/${f}_e.png`);
    scene.load.on(Phaser.Loader.Events.FILE_LOAD, (file: Phaser.Loader.File) => {
        if (typeof file.url === 'string') URL_OF.set(file.key, file.url);
    });
}

/** Matches every loaded texture to its mask by the image's file, and copies the source's frames onto the mask. */
export function finishEmissive(scene: Phaser.Scene): void {
    if (!EMISSIVE.enabled) return;
    const tex = scene.textures;
    for (const key of tex.getTextureKeys()) {
        if (key.startsWith('emissive:')) continue;
        const url = URL_OF.get(key) ?? '';
        const file = MASKED.find((f) => url.endsWith(`assets/${f}.png`));
        const mk = file && maskKey(file);
        if (!mk || !tex.exists(mk)) continue;
        const source = tex.get(key);
        const mask = tex.get(mk);
        for (const name of source.getFrameNames()) {
            if (mask.has(name)) continue;
            const fr = source.get(name);
            mask.add(name, 0, fr.cutX, fr.cutY, fr.cutWidth, fr.cutHeight);
        }
        mask.setFilter(Phaser.Textures.FilterMode.NEAREST);
        MASK_OF.set(key, mk);
    }
}

const GLOW = 'emissive-glow';
type Shown = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

/** The glow copies on one map. `strength()` is 0 (day) to 1 (night). */
export class EmissiveLayer {
    private readonly pairs: { src: Shown; glow: Phaser.GameObjects.Image; flame: boolean; lantern: boolean; cap: number; seed: number }[] = [];
    private scanAge = 1e9;
    private t = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly strength: () => number
    ) {}

    /** Call every frame before the 2.5D pass (world-space transforms). */
    update(delta: number): void {
        if (!EMISSIVE.enabled || !MASK_OF.size) return;
        this.t += delta;
        this.scanAge += delta;
        if (this.scanAge > 1000) this.scan();
        const k = this.strength();
        for (let i = this.pairs.length - 1; i >= 0; i--) {
            const { src, glow, flame, lantern, cap, seed } = this.pairs[i];
            if (!src.active) {
                glow.destroy();
                this.pairs.splice(i, 1);
                continue;
            }
            // Flames glow a little even by day; windows and street lanterns only once it's dark (each glow costs a phone two draws).
            const base = flame && !lantern ? Math.max(k, 0.3) : k;
            const flicker = flame && !reducedMotion() ? 0.82 + 0.18 * Math.sin(this.t / 90 + seed) * Math.sin(this.t / 230 + seed * 2) : 1;
            const a = base * flicker * src.alpha;
            glow.setVisible(src.visible && a > 0.02);
            if (!glow.visible) continue;
            if (glow.frame.name !== src.frame.name) glow.setFrame(src.frame.name);
            glow.setPosition(src.x, src.y)
                .setOrigin(src.originX, src.originY)
                .setScale(src.scaleX, src.scaleY)
                .setFlip(src.flipX, src.flipY)
                .setRotation(src.rotation)
                .setDepth(src.depth + 0.01)
                .setAlpha(Math.min(cap, a));
        }
    }

    private scan(): void {
        this.scanAge = 0;
        const have = new Set(this.pairs.map((p) => p.src));
        // A copy of the list: adding a glow while walking the live one would loop forever, and a stained-glass glow
        // shares its source's texture, so glows are skipped by name too.
        for (const o of [...this.scene.children.list]) {
            if (o.name === GLOW) continue;
            if (o.type !== 'Image' && o.type !== 'Sprite') continue;
            const s = o as Shown;
            if (have.has(s) || s.scrollFactorX === 0) continue;
            const mk = MASK_OF.get(s.texture.key);
            if (!mk) continue;
            // Coloured glass glows in its own colours (the white mask would wash it out); the rest glow warm.
            const stained = /stained/.test(mk);
            const glow = this.scene.add.image(s.x, s.y, stained ? s.texture.key : mk, s.frame.name).setBlendMode(Phaser.BlendModes.ADD);
            glow.setName(GLOW);
            const ground = s.data?.get('groundY');
            if (ground !== undefined) glow.setData('groundY', ground);
            if (!stained) glow.setTint(FLAME.test(mk) ? 0xffb868 : 0xffd9a0);
            this.pairs.push({ src: s, glow, flame: FLAME.test(mk), lantern: /objects\/lantern/.test(mk), cap: stained ? 0.7 : 1, seed: (s.x * 0.37 + s.y * 0.11) % 6.28 });
        }
    }

    destroy(): void {
        for (const p of this.pairs) p.glow.destroy();
        this.pairs.length = 0;
    }
}
