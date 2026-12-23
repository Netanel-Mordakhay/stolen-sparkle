/** Opens the late text that vite/yaml-plugin.mjs packs at build time, so it can't be read in the files. */
const K = [83, 112, 97, 114, 107, 108, 101];

export default function unpack(packed: string): unknown {
    const raw = atob(packed);
    const bytes = Uint8Array.from(raw, (c, i) => c.charCodeAt(0) ^ K[i % K.length] ^ (i & 63));
    return JSON.parse(new TextDecoder().decode(bytes));
}
