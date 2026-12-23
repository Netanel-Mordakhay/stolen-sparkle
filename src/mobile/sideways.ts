import Phaser from 'phaser';

/**
 * The game is always sideways on a phone. Held upright, #app is turned a quarter turn clockwise by CSS (style.css,
 * `.turned`), so the picture keeps its 16:9 and fills the long side. Phaser measures elements by their outer box,
 * which is wrong once they are turned, so its sizes come from the layout instead and taps are turned back.
 */
let turned = false;

function look(): boolean {
    const next = window.innerHeight > window.innerWidth;
    const changed = next !== turned;
    turned = next;
    document.documentElement.classList.toggle('turned', turned);
    return changed;
}

/** A point on the page as it would be if the game weren't turned (the canvas's top left corner stays the origin). */
export function upright(x: number, y: number, canvas: HTMLCanvasElement): [number, number] {
    if (!turned) return [x, y];
    const r = canvas.getBoundingClientRect();
    return [r.left + (y - r.top), r.top + (r.right - x)];
}

type Scale = Phaser.Scale.ScaleManager & { parent: HTMLElement; canvasBounds: Phaser.Geom.Rectangle; dirty: boolean };

/** Call before the game is made. */
export function patchSideways(): void {
    document.documentElement.classList.add('phone');
    look();
    const scale = Phaser.Scale.ScaleManager.prototype as unknown as Scale & Record<string, unknown>;
    scale.getParentBounds = function (this: Scale): boolean {
        if (!this.parent) return false;
        const turnedNow = look();
        const { clientWidth: w, clientHeight: h } = this.parent;
        if (this.parentSize.width !== w || this.parentSize.height !== h) {
            this.parentSize.setSize(w, h);
            return true;
        }
        if (!this.canvas) return turnedNow;
        const r = this.canvas.getBoundingClientRect();
        return turnedNow || r.x !== this.canvasBounds.x || r.y !== this.canvasBounds.y;
    };
    scale.updateCenter = function (this: Scale): void {
        this.canvas.style.marginLeft = `${Math.floor((this.parentSize.width - this.canvas.offsetWidth) / 2)}px`;
        this.canvas.style.marginTop = `${Math.floor((this.parentSize.height - this.canvas.offsetHeight) / 2)}px`;
    };
    scale.updateBounds = function (this: Scale): void {
        const r = this.canvas.getBoundingClientRect();
        this.canvasBounds.setTo(r.left, r.top, this.canvas.offsetWidth, this.canvas.offsetHeight);
    };
    const input = Phaser.Input.InputManager.prototype;
    const transform = input.transformPointer;
    input.transformPointer = function (pointer, pageX, pageY, wasMove) {
        const [x, y] = upright(pageX, pageY, this.game.canvas);
        transform.call(this, pointer, x, y, wasMove);
    };
}

/** iPhones report the old size for a moment after a turn, so it is measured again a few times. */
export function followTurns(game: Phaser.Game): void {
    const again = () => {
        for (const ms of [0, 80, 250, 600, 1200]) window.setTimeout(() => (look(), game.scale.refresh()), ms);
    };
    window.addEventListener('resize', again);
    window.addEventListener('orientationchange', again);
    window.visualViewport?.addEventListener('resize', again);
    document.addEventListener('visibilitychange', again);
}
