import Phaser from 'phaser';

/**
 * Fingers are less exact than a mouse:
 * - A tap that just misses something takes the nearest thing within SLOP canvas pixels. Not for things marked
 *   `setData('exact', true)`: buttons that would do harm by accident, such as Skip during the band jam.
 * - The black borders beside the picture count as its edge (thumbs rest there).
 * - A finger that went down before a scene opened doesn't act on that scene when it lifts (the press that starts a talk
 *   would also skip its first line).
 * - A touch the phone takes away (a call, a system gesture) is never a tap.
 */
const SLOP = [0, 26, 52, 76];
const AROUND = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
const EDGE = 2;

interface Plugin extends Phaser.Input.InputPlugin {
    openedAt?: number;
    hitTestPointer(pointer: Phaser.Input.Pointer): Phaser.GameObjects.GameObject[];
    update(type: number, pointers: Phaser.Input.Pointer[]): boolean;
    processOutEvents(pointer: Phaser.Input.Pointer): number;
    start(): void;
    isActive(): boolean;
}

/** Call before the game is made. */
export function patchTouch(): void {
    const { TOUCH_START, TOUCH_END, TOUCH_CANCEL } = Phaser.Input as unknown as Record<string, number>;
    const proto = Phaser.Input.InputPlugin.prototype as unknown as Plugin;
    const { hitTestPointer, update, start } = proto;
    let near = false;

    proto.start = function (this: Plugin) {
        this.openedAt = performance.now();
        start.call(this);
    };
    proto.hitTestPointer = function (this: Plugin, pointer: Phaser.Input.Pointer) {
        if (!pointer.wasTouch) return hitTestPointer.call(this, pointer);
        const { x, y } = pointer.position;
        const { width, height } = this.systems.scale;
        const cx = Phaser.Math.Clamp(x, EDGE, width - EDGE);
        const cy = Phaser.Math.Clamp(y, EDGE, height - EDGE);
        let over: Phaser.GameObjects.GameObject[] = [];
        for (const r of near ? SLOP : [0]) {
            for (const [dx, dy] of r ? AROUND : [[0, 0]]) {
                pointer.position.set(cx + dx * r, cy + dy * r);
                over = hitTestPointer.call(this, pointer);
                if (r) over = over.filter((o) => !o.getData('exact'));
                if (over.length) break;
            }
            if (over.length) break;
        }
        pointer.position.set(x, y);
        return over;
    };
    proto.update = function (this: Plugin, type: number, pointers: Phaser.Input.Pointer[]) {
        if (type === TOUCH_CANCEL) {
            if (!this.isActive()) return false;
            for (const p of pointers) {
                this.processOutEvents(p);
                this.emit(Phaser.Input.Events.POINTER_UP_OUTSIDE, p);
            }
            return false;
        }
        if (type === TOUCH_END) {
            const old = pointers.filter((p) => p.downTime < (this.openedAt ?? 0));
            if (old.length) {
                pointers = pointers.filter((p) => !old.includes(p));
                if (this.isActive()) for (const p of old) this.emit(Phaser.Input.Events.POINTER_UP_OUTSIDE, p);
                if (!pointers.length) return false;
            }
        }
        near = type === TOUCH_START || type === TOUCH_END;
        try {
            return update.call(this, type, pointers);
        } finally {
            near = false;
        }
    };
    // A touch that starts or ends on the borders is on the game too.
    const pointer = Phaser.Input.Pointer.prototype as unknown as { touchstart(t: Touch, e: TouchEvent): void; touchend(t: Touch, e: TouchEvent): void; manager: Phaser.Input.InputManager; downElement: unknown; upElement: unknown };
    const { touchstart, touchend } = pointer;
    pointer.touchstart = function (t, e) {
        touchstart.call(this, t, e);
        this.downElement = this.manager.game.canvas;
    };
    pointer.touchend = function (t, e) {
        touchend.call(this, t, e);
        this.upElement = this.manager.game.canvas;
    };
}

/** No scrolling, zooming, selecting, long-press menu or pull to refresh. */
export function quietBrowser(): void {
    const stop = (e: Event) => e.cancelable && e.preventDefault();
    for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'gesturechange', 'contextmenu', 'selectstart', 'dblclick', 'dragstart'])
        document.addEventListener(type, stop, { passive: false });
}
