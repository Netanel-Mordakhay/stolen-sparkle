import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import yamlPlugin from './yaml-plugin.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Production build: every output file is named by hash only, no source maps, no console output.
export default defineConfig({
    base: './',
    logLevel: 'warning',
    build: {
        sourcemap: false,
        rollupOptions: {
            output: {
                manualChunks: { phaser: ['phaser'] },
                entryFileNames: 'assets/[hash].js',
                chunkFileNames: 'assets/[hash].js',
                assetFileNames: 'assets/[hash][extname]'
            }
        },
        minify: 'terser',
        terserOptions: {
            compress: { passes: 2, drop_console: true, drop_debugger: true },
            mangle: true,
            format: { comments: false }
        }
    },
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [yamlPlugin()]
});
