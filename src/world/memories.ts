import Phaser from 'phaser';
import { hasFlag } from '../state/gameState';
import { reducedMotion } from './feel';

/**
 * Round 3: a small picture frame floats over every place that holds a memory. It plays by itself the first time (recall in
 * worldMaps.ts); after that (flag photo_<id>) the frame stays, paler and still, for seeing it again with A.
 * Map objects carry `memory: <photo id>`; the minimap reads the same property. MEMORY_MARKERS = false hides them.
 */
export const MEMORY_MARKERS = true;
export const MEMORY_ART = { key: 'memory-frame', url: 'assets/tiles/objects/memory-frame.png', frame: 20 };

const TILE = 32;

export class MemoryMarkers {
    private readonly list: { id: string; tx: number; ty: number; img: Phaser.GameObjects.Image; y: number; glintAt: number }[] = [];
    private now = 0;

    constructor(scene: Phaser.Scene, objects: { x: number; y: number; props: Record<string, string | number | boolean> }[], private readonly hero: { tx: number; ty: number }) {
        if (!MEMORY_MARKERS || hasFlag('finale_ready') || !scene.textures.exists(MEMORY_ART.key)) return;
        for (const o of objects) {
            const id = String(o.props.memory ?? '');
            if (!id) continue;
            const y = (o.y + 1) * TILE - 40;
            const img = scene.add.image(o.x * TILE + TILE / 2, y, MEMORY_ART.key, 0).setOrigin(0.5, 1).setDepth(150000).setData('groundY', (o.y + 1) * TILE - 3);
            this.list.push({ id, tx: o.x, ty: o.y, img, y, glintAt: 900 + this.list.length * 700 });
        }
    }

    /** Is a frame floating over this tile? */
    shows(x: number, y: number): boolean {
        return this.list.some((m) => m.tx === x && m.ty === y && m.img.visible);
    }

    /** The frame still to be found on one of the eight tiles round him, if any. */
    beside(x: number, y: number): { tx: number; ty: number } | undefined {
        return this.list.find((m) => m.img.visible && !hasFlag(`photo_${m.id}`) && Math.max(Math.abs(m.tx - x), Math.abs(m.ty - y)) === 1);
    }

    private quiet = false;
    /** No frames while a scene plays where one floats (the pigeon lands under it). */
    hush(on: boolean): void {
        this.quiet = on;
        for (const m of this.list) m.img.setVisible(!on);
    }

    update(delta: number): void {
        this.now += delta;
        if (this.quiet) return;
        const still = reducedMotion();
        for (const m of this.list) {
            const seen = hasFlag(`photo_${m.id}`);
            m.img.setAlpha(seen ? 0.6 : 1);
            if (!still) m.img.y = m.y + Math.round(Math.sin(this.now / 420) * 2);
            // Never over his face: when he stands right behind it, it floats beside him.
            const behind = this.hero.tx === m.tx && (this.hero.ty === m.ty - 1 || this.hero.ty === m.ty - 2);
            m.img.x += (m.tx * TILE + TILE / 2 + (behind ? 28 : 0) - m.img.x) * Math.min(1, delta / 90);
            // A glint runs over the glass every few seconds (frames 1 to 3).
            const t = this.now - m.glintAt;
            m.img.setFrame(!seen && t >= 0 && t < 270 ? 1 + Math.floor(t / 90) : 0);
            if (t >= 270) m.glintAt = this.now + 2800;
        }
    }

    destroy(): void {
        for (const m of this.list) m.img.destroy();
        this.list.length = 0;
    }
}
