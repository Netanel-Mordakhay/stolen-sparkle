/// <reference types="vite/client" />

declare module '*.yaml' {
    const data: unknown;
    export default data;
}

/** Game version from package.json, injected at build time. */
declare const __APP_VERSION__: string;
