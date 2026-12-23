/**
 * Every player-facing string goes through t(). Text lives in content/locales/<lang>/*.yaml;
 * a key is the file path plus the path inside the file: 'menus.title.new_game'.
 * Only the active language (plus English as fallback) is loaded.
 */
type Tree = { [key: string]: string | Tree };

export const DEFAULT_LANGUAGE = 'en';
const RTL_LANGUAGES = ['he', 'ar'];
const ROOT = '/content/locales/';

// The epilogue's text is loaded separately, only when it is reached.
const loaders = import.meta.glob(['/content/locales/*/**/*.yaml', '!/content/locales/*/epilogue.yaml']);

let language = DEFAULT_LANGUAGE;
let current: Tree = {};
let fallback: Tree = {};

export function availableLanguages(): string[] {
    const codes = new Set(Object.keys(loaders).map((path) => path.slice(ROOT.length).split('/')[0]));
    return [...codes].sort();
}

export function currentLanguage(): string {
    return language;
}

export function isRtl(): boolean {
    return RTL_LANGUAGES.includes(language);
}

export async function initI18n(code: string = DEFAULT_LANGUAGE): Promise<void> {
    fallback = await loadLanguage(DEFAULT_LANGUAGE);
    const wanted = availableLanguages().includes(code) ? code : DEFAULT_LANGUAGE;
    current = wanted === DEFAULT_LANGUAGE ? fallback : await loadLanguage(wanted);
    language = wanted;
}

/** Adds text that is loaded later than the rest (the ending), under its file's namespace. */
export function addText(namespace: string, english: unknown, translated?: unknown): void {
    insert(fallback, [namespace], (english ?? {}) as Tree);
    if (current !== fallback) insert(current, [namespace], (translated ?? {}) as Tree);
}

/** Whether a key has text (in this language or the fallback). */
export function has(key: string): boolean {
    return (lookup(current, key) ?? lookup(fallback, key)) !== undefined;
}

/** Text for a key, with {name} placeholders filled from vars. */
export function t(key: string, vars?: Record<string, string | number>): string {
    let text = lookup(current, key) ?? lookup(fallback, key);
    if (text === undefined) {
        if (import.meta.env.DEV) console.warn(`[i18n] missing key: ${key}`);
        return import.meta.env.DEV ? `⟦${key}⟧` : '';
    }
    if (vars) {
        text = text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
    }
    return text;
}

async function loadLanguage(code: string): Promise<Tree> {
    const tree: Tree = {};
    const prefix = `${ROOT}${code}/`;
    const files = Object.entries(loaders).filter(([path]) => path.startsWith(prefix));
    await Promise.all(
        files.map(async ([path, load]) => {
            const module = (await load()) as { default: unknown };
            const namespace = path.slice(prefix.length, -'.yaml'.length).split('/');
            insert(tree, namespace, (module.default ?? {}) as Tree);
        })
    );
    return tree;
}

function insert(tree: Tree, path: string[], value: Tree): void {
    let node = tree;
    for (const part of path.slice(0, -1)) {
        if (typeof node[part] !== 'object') node[part] = {};
        node = node[part] as Tree;
    }
    node[path[path.length - 1]] = value;
}

function lookup(tree: Tree, key: string): string | undefined {
    let node: string | Tree | undefined = tree;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = node[part];
    }
    return typeof node === 'string' ? node : typeof node === 'number' ? String(node) : undefined;
}
