import { defineConfig } from 'vite';
import dev from './config.dev.mjs';

// The dev server for play tests: never reloads by itself while other files are being edited. Reload to pick changes up.
export default defineConfig({ ...dev, cacheDir: 'node_modules/.vite-test', server: { ...dev.server, port: 8097, hmr: false } });
