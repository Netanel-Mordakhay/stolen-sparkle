/**
 * Runs after the build: fails if anything in dist/ gives the ending away.
 * - file names and readable text files must not contain the words below
 * - no line of the epilogue may appear in plain text
 * Also checks that the epilogue's lines, jumps and the keys its scene stages on exist.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'yaml';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');
const errors = [];
const WORDS = [/\bmarry\b/i, /\bmarriage\b/i, /\bpropos(?:al|e|es|ed|ing)\b/i, /\bengage(?:d|ment)\b/i, /\bfianc/i, /\bwedding\b/i, /\bbride\b/i, /\bdiamonds?\b/i, /\bkneel/i, /\bring\b/i, /say yes/i];

const flow = parse(readFileSync(join(root, 'content/epilogue/epilogue.yaml'), 'utf8'));
const text = parse(readFileSync(join(root, 'content/locales/en/epilogue.yaml'), 'utf8'));

// 1. The scene can play: every line has text, every jump a script, and the staged lines are there.
const COMMANDS = ['choice', 'if', 'then', 'else', 'set', 'unset', 'goto', 'photo', 'item', 'move', 'face', 'wait', 'shake', 'fade', 'sfx', 'music', 'warp', 'heal', 'card', 'fx', 'battle'];
const said = new Set();
for (const [id, steps] of Object.entries(flow ?? {})) {
    for (const step of steps ?? []) {
        const jumps = [step.goto, step.then, step.else, ...(step.choice ?? []).map((o) => o.then)];
        for (const j of jumps) if (j && !flow[j]) errors.push(`epilogue ${id}: unknown script '${j}'`);
        const who = Object.keys(step).find((k) => !COMMANDS.includes(k));
        const lines = [...(step.choice ?? []).map((o) => o.say), ...(who ? [String(step[who]).replace(/^\[[^\]]*\]\s*/, '')] : [])];
        for (const l of lines) {
            said.add(`${id}.${l}`);
            if (!(text?.[id]?.[l] ?? text?.finale?.[l])) errors.push(`epilogue ${id}: no text for '${l}'`);
        }
    }
}
for (const key of ['finale.opens', 'finale.question', 'finale_yes.cheer']) if (!said.has(key)) errors.push(`epilogue: the scene needs the line '${key}'`);

// 2. Nothing readable in the build.
const secretLines = [];
const collect = (o) => {
    for (const v of Object.values(o ?? {})) {
        if (typeof v === 'string') v.length >= 12 && secretLines.push(v);
        else collect(v);
    }
};
collect(text);
// The last scene's pictures: not as files in the build or in public/, not as readable data.
const art = readdirSync(join(root, 'src/epilogue')).filter((n) => /\.(png|jpe?g)$/.test(n)).map((n) => ({ n, bytes: readFileSync(join(root, 'src/epilogue', n)) }));
for (const n of ['fx-bloom-08.png', 'still-garden-light.jpg', 'still-garden-late.jpg']) if (!art.some((a) => a.n === n)) errors.push(`src/epilogue: ${n} is missing (the scene would show its stand-in)`);
const names = art.map((a) => a.n.replace(/\.\w+$/, ''));
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
if (!existsSync(dist)) errors.push('dist/ is missing: build first');
else
    for (const file of walk(dist)) {
        const name = relative(dist, file);
        if (/\.(png|jpe?g|webp)$/.test(name)) for (const a of art) if (readFileSync(file).equals(a.bytes)) errors.push(`${a.n} is a plain file: ${name}`);
        if (names.some((n) => name.includes(n))) errors.push(`an ending picture under its own name: ${name}`);
        const spaced = name.replace(/[^a-z]+/gi, ' ');
        for (const w of WORDS) if (w.test(spaced)) errors.push(`file name gives it away: ${name}`);
        if (!/\.(js|html|css|json|txt|svg|webmanifest|map)$/.test(name)) continue;
        if (name.endsWith('.map')) errors.push(`source map in the build: ${name}`);
        const body = readFileSync(file, 'utf8');
        for (const w of WORDS) {
            const m = [...body.matchAll(new RegExp(w.source, 'gi'))].find((m) => !/smoothstep|gl_/.test(body.slice(Math.max(0, m.index - 90), m.index + 90))); // Phaser's own shader code
            if (m) errors.push(`${name}: "${body.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}"`);
        }
        for (const a of art) if (body.includes(a.bytes.toString('base64').slice(0, 200))) errors.push(`${name}: ${a.n} is readable`);
        for (const l of secretLines) if (body.includes(l) || body.includes(JSON.stringify(l).slice(1, -1))) errors.push(`${name}: epilogue text in plain: "${l.slice(0, 40)}…"`);
    }

for (const file of walk(join(root, 'public'))) {
    if (names.some((n) => file.includes(n))) errors.push(`an ending picture is in public/: ${relative(root, file)}`);
    if (/\.(png|jpe?g|webp)$/.test(file)) for (const a of art) if (readFileSync(file).equals(a.bytes)) errors.push(`${a.n} is in public/: ${relative(root, file)}`);
}

for (const e of errors) console.error(`  error    ${e}`);
if (errors.length) {
    console.error(`\nsecret check failed: ${errors.length} problem(s). Do not share this build.`);
    process.exit(1);
}
console.log('secret check ok');
