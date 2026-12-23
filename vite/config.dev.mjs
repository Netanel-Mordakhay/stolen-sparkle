import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import yamlPlugin from './yaml-plugin.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Dev server listens on this computer only. `npm run start:lan` adds --host for phone testing
// (anyone on the same Wi-Fi can then open it, so use it only for short tests).
export default defineConfig({
    base: './',
    server: {
        host: 'localhost',
        port: 8090,
        strictPort: true
    },
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [yamlPlugin()]
});
