/** Dev only (`?testloop`): counts the graphics memory the page has asked for. `window.__gpu()` gives MB. */
export function countGraphicsMemory(): void {
    const textures = new Map<WebGLTexture, number>();
    const buffers = new Map<WebGLRenderbuffer, number>();
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as WebGLRenderingContext[]) {
        const { texImage2D, deleteTexture, renderbufferStorage, deleteRenderbuffer } = proto;
        proto.texImage2D = function (this: WebGLRenderingContext, ...a: unknown[]) {
            const s = a[5] as { videoWidth?: number; videoHeight?: number; naturalWidth?: number; naturalHeight?: number; width: number; height: number };
            const size = a.length >= 9 ? (a[3] as number) * (a[4] as number) : (s.videoWidth || s.naturalWidth || s.width) * (s.videoHeight || s.naturalHeight || s.height);
            const t = this.getParameter(this.TEXTURE_BINDING_2D) as WebGLTexture | null;
            if (t) textures.set(t, size * 4);
            return (texImage2D as (...args: unknown[]) => void).apply(this, a);
        } as typeof proto.texImage2D;
        proto.deleteTexture = function (t) {
            if (t) textures.delete(t);
            deleteTexture.call(this, t);
        };
        proto.renderbufferStorage = function (target, format, w, h) {
            const r = this.getParameter(this.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null;
            if (r) buffers.set(r, w * h * 4);
            renderbufferStorage.call(this, target, format, w, h);
        };
        proto.deleteRenderbuffer = function (r) {
            if (r) buffers.delete(r);
            deleteRenderbuffer.call(this, r);
        };
    }
    const sum = (m: Map<unknown, number>) => Math.round([...m.values()].reduce((a, b) => a + b, 0) / 1e6);
    (window as unknown as { __gpu: () => object }).__gpu = () => ({ textures: sum(textures), buffers: sum(buffers), total: sum(textures) + sum(buffers), count: textures.size });
}
