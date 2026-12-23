import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

/** Files whose text must not be readable in the build (see scripts/check-secret.mjs). Same key as src/epilogue/unpack.ts. */
const PACKED = /\/content\/(epilogue\/[^/]+|locales\/[^/]+\/epilogue)\.yaml$/;
const K = [83, 112, 97, 114, 107, 108, 101];
const UNPACK = fileURLToPath(new URL('../src/epilogue/unpack.ts', import.meta.url));

export function pack(data) {
    const bytes = Buffer.from(JSON.stringify(data), 'utf8');
    return bytes.map((b, i) => b ^ K[i % K.length] ^ (i & 63)).toString('base64');
}

/** Lets the game `import` .yaml content files: they are parsed at build time and bundled as plain data. */
export default function yamlPlugin() {
    return {
        name: 'content-yaml',
        enforce: 'pre',
        /** Pictures next to the last scene go into its chunk as packed data URLs, never out as files. */
        load(id) {
            const file = id.split('?')[0];
            if (!/\/src\/epilogue\/[^/]+\.(png|jpg)$/.test(file)) return null;
            return `import unpack from ${JSON.stringify(UNPACK)};\nexport default unpack(${JSON.stringify(pack(`data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,` + readFileSync(file).toString('base64')))});`;
        },
        transform(code, id) {
            const file = id.split('?')[0];
            if (!file.endsWith('.yaml')) return null;
            const data = parse(code) ?? {};
            if (PACKED.test(file)) return { code: `import unpack from ${JSON.stringify(UNPACK)};\nexport default unpack(${JSON.stringify(pack(data))});`, map: null };
            return { code: `export default ${JSON.stringify(data)};`, map: null };
        }
    };
}
