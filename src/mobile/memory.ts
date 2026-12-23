import Phaser from 'phaser';

/**
 * Graphics memory. Three things Phaser 3.80 does that a phone can't afford:
 *
 * 1. Destroying a camera keeps its post pipelines alive with their full-screen buffers: 16 MB lost on every map change.
 *    Fixed for every device (nothing on screen changes).
 * 2. At start it makes over a hundred render targets (about 500 MB), most of them never used here.
 *    On phones a target gets its memory the first time something draws into it or reads it.
 * 3. Every switch between shaders asks again where each vertex attribute is, and the answers for unused ones are kept
 *    for ever: about 1,000 objects a second, in a list that is searched each time. Fixed for every device.
 */
export function freeCameraEffects(): void {
    const camera = Phaser.Cameras.Scene2D.Camera.prototype as unknown as { destroy(): void; resetPostPipeline(resetData?: boolean): void };
    const destroy = camera.destroy;
    camera.destroy = function () {
        this.resetPostPipeline(true);
        destroy.call(this);
    };
}

type Program = Phaser.Renderer.WebGL.Wrappers.WebGLProgramWrapper;
type Location = Phaser.Renderer.WebGL.Wrappers.WebGLAttribLocationWrapper;

/** An attribute's place never changes while its program lives, so each is looked up once. */
export function rememberAttributes(): void {
    const proto = Phaser.Renderer.WebGL.WebGLRenderer.prototype as unknown as {
        createAttribLocation(program: Program, name: string): Location; // Phaser's own types say it returns nothing
        deleteAttribLocation(place: Location): void;
        deleteProgram(program: Program): unknown;
    };
    const { createAttribLocation, deleteAttribLocation, deleteProgram } = proto;
    const known = new WeakMap<Program, Map<string, Location>>();
    proto.createAttribLocation = function (program, name) {
        let places = known.get(program);
        if (!places) known.set(program, (places = new Map()));
        let place = places.get(name);
        if (!place) places.set(name, (place = createAttribLocation.call(this, program, name)));
        return place;
    };
    proto.deleteAttribLocation = function () {
        /* kept until its program goes */
    };
    proto.deleteProgram = function (program) {
        known.get(program)?.forEach((place) => deleteAttribLocation.call(this, place));
        known.delete(program);
        return deleteProgram.call(this, program);
    };
}

type Gl = WebGLRenderingContext;
type Wrapper = Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper;
type Framebuffer = Phaser.Renderer.WebGL.Wrappers.WebGLFramebufferWrapper;

/** Phaser's RenderTarget, with the fields this file adds. */
interface Target {
    renderer: Phaser.Renderer.WebGL.WebGLRenderer | null;
    width: number;
    height: number;
    scale: number;
    minFilter: number;
    forceClamp: boolean;
    autoResize: boolean;
    hasDepthBuffer: boolean;
    texture: Wrapper | null;
    framebuffer: Framebuffer | null;
    lazyTexture: Wrapper | null;
    lazyFramebuffer: Framebuffer | null;
    resize(width: number, height: number): Target;
    destroy(): void;
}

/**
 * Buffers a target made at another size, kept for when it goes back to it. Phaser draws every texture through one shared
 * target and remakes it at each change of size; the ground and its shadows took turns in it about 23 times a second.
 */
const PARKED = { sizes: 2, largest: 1280 * 1280 };
type Parked = { size: string; texture: Wrapper; framebuffer: Framebuffer };
const parked = new WeakMap<Target, Parked[]>();
const sizeOf = (target: Target) => `${target.width}x${target.height}`;

function park(target: Target): void {
    if (!target.lazyTexture || !target.lazyFramebuffer) return;
    if (target.width * target.height > PARKED.largest) return release(target);
    const list = parked.get(target) ?? [];
    parked.set(target, list);
    list.push({ size: sizeOf(target), texture: target.lazyTexture, framebuffer: target.lazyFramebuffer });
    target.lazyTexture = null;
    target.lazyFramebuffer = null;
    if (list.length > PARKED.sizes) free(target, list.shift()!);
}

function unpark(target: Target): void {
    const list = parked.get(target);
    const i = list?.findIndex((p) => p.size === sizeOf(target)) ?? -1;
    if (i < 0) return;
    const [p] = list!.splice(i, 1);
    target.lazyTexture = p.texture;
    target.lazyFramebuffer = p.framebuffer;
}

function free(target: Target, p: Parked): void {
    target.renderer?.deleteFramebuffer(p.framebuffer);
    target.renderer?.deleteTexture(p.texture);
}

function allocate(target: Target): void {
    const renderer = target.renderer;
    if (!renderer || target.lazyTexture || target.width <= 0) return;
    // This can happen in the middle of a draw: leave the bindings as they were.
    const gl = renderer.gl as Gl;
    const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const renderbuffer = gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null;
    const texture = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    target.lazyTexture = renderer.createTextureFromSource(null as unknown as object, target.width, target.height, target.minFilter, target.forceClamp) as Wrapper;
    target.lazyFramebuffer = renderer.createFramebuffer(target.width, target.height, target.lazyTexture, target.hasDepthBuffer) as Framebuffer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
    gl.bindTexture(gl.TEXTURE_2D, texture);
}

function release(target: Target): void {
    if (target.lazyFramebuffer) target.renderer?.deleteFramebuffer(target.lazyFramebuffer);
    if (target.lazyTexture) target.renderer?.deleteTexture(target.lazyTexture);
    target.lazyFramebuffer = null;
    target.lazyTexture = null;
}

/** Call before the game is made. */
export function makeRenderTargetsLazy(): void {
    const proto = Phaser.Renderer.WebGL.RenderTarget.prototype as unknown as Target;
    Object.defineProperty(proto, 'texture', {
        get(this: Target) {
            allocate(this);
            return this.lazyTexture;
        },
        set(this: Target, value: Wrapper | null) {
            this.lazyTexture = value;
        }
    });
    Object.defineProperty(proto, 'framebuffer', {
        get(this: Target) {
            allocate(this);
            return this.lazyFramebuffer;
        },
        set(this: Target, value: Framebuffer | null) {
            this.lazyFramebuffer = value;
        }
    });
    proto.resize = function (this: Target, width: number, height: number): Target {
        const w = Math.max(1, Math.round(width * this.scale));
        const h = Math.max(1, Math.round(height * this.scale));
        if (this.autoResize && (w !== this.width || h !== this.height)) {
            park(this);
            this.width = w;
            this.height = h;
            unpark(this);
        }
        return this;
    };
    proto.destroy = function (this: Target): void {
        this.renderer?.off(Phaser.Renderer.Events.RESIZE, this.resize, this);
        parked.get(this)?.forEach((p) => free(this, p));
        parked.delete(this);
        release(this);
        this.renderer = null;
    };
}
