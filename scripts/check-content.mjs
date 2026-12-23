/**
 * npm run check: validates content/ and the use of text in src/.
 * - every YAML file in content/ parses
 * - every language has the same keys as English (missing / unused)
 * - every t('literal.key') in src/ exists in English
 * - no hard-coded player-facing text in src/ (add.text / setText / addLabel with a string literal)
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse } from 'yaml';

const root = new URL('..', import.meta.url).pathname;
const errors = [];
const warnings = [];

const walk = (dir, ext) =>
    !existsSync(dir)
        ? []
        : readdirSync(dir).flatMap((name) => {
              const path = join(dir, name);
              return statSync(path).isDirectory() ? walk(path, ext) : path.endsWith(ext) ? [path] : [];
          });

// 1. YAML parses
const parsed = new Map();
for (const file of walk(join(root, 'content'), '.yaml')) {
    try {
        parsed.set(file, parse(readFileSync(file, 'utf8')) ?? {});
    } catch (e) {
        errors.push(`${relative(root, file)}: YAML error: ${e.message.split('\n')[0]}`);
    }
}

// 2. Locale keys
const localesDir = join(root, 'content', 'locales');
const flatten = (obj, prefix, out) => {
    for (const [k, v] of Object.entries(obj ?? {})) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v !== null && typeof v === 'object') flatten(v, key, out);
        else out.add(key);
    }
    return out;
};
const keysFor = (lang) => {
    const out = new Set();
    for (const file of walk(join(localesDir, lang), '.yaml')) {
        const ns = relative(join(localesDir, lang), file).slice(0, -'.yaml'.length).split(sep).join('.');
        flatten(parsed.get(file), ns, out);
    }
    return out;
};
const languages = existsSync(localesDir) ? readdirSync(localesDir).filter((d) => statSync(join(localesDir, d)).isDirectory()) : [];
const english = keysFor('en');
if (!languages.includes('en')) errors.push('content/locales/en/ is missing');
for (const lang of languages.filter((l) => l !== 'en')) {
    const keys = keysFor(lang);
    for (const k of english) if (!keys.has(k)) warnings.push(`[${lang}] missing translation: ${k}`);
    for (const k of keys) if (!english.has(k)) warnings.push(`[${lang}] key not in English: ${k}`);
}

// 3 + 4. Text use in src/
const literalText = /(?:\.add\.text\(\s*[^,]+,\s*[^,]+,\s*|\.setText\(\s*|addLabel\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*)(['"`])([^'"`]*[A-Za-z][^'"`]*)\1/g;
const usedKey = /\bt\(\s*['"]([\w.]+)['"]/g;
for (const file of walk(join(root, 'src'), '.ts')) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
        const where = `${relative(root, file)}:${i + 1}`;
        if (line.includes('i18n-ignore')) return;
        for (const m of line.matchAll(literalText)) errors.push(`${where}: hard-coded text "${m[2]}" (use t('key'))`);
        for (const m of line.matchAll(usedKey)) if (!english.has(m[1])) errors.push(`${where}: unknown text key '${m[1]}'`);
    });
}

// 5. Dialogue scripts: line keys, jump targets, speakers; NPC talk rules
const COMMANDS = new Set(['choice', 'if', 'then', 'else', 'set', 'unset', 'goto', 'battle', 'photo', 'item', 'move', 'face', 'wait', 'shake', 'fade', 'sfx', 'music', 'warp', 'heal', 'card', 'fx', 'cutin', 'jam', 'title']);
// Frozen in docs/notes/plan-round3.md; built in src/world/fxKit.ts.
const FX = ['hop', 'shake', 'hide', 'ball', 'bonk', 'sigh', 'sweat', 'heart', 'anger', 'alert', 'question', 'zzz', 'frost', 'splash', 'crumbs', 'notes', 'glow', 'stage'];
// Cut-ins: the list in src/ui/cutin.ts.
const CUTINS = [...(/CUTIN_IDS = \[([^\]]*)\]/.exec(readFileSync(join(root, 'src', 'ui', 'cutin.ts'), 'utf8'))?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
if (!CUTINS.length) errors.push('src/ui/cutin.ts: CUTIN_IDS not found (keep the list on one line)');
const SCREEN_FX = ['frost', 'splash', 'glow', 'stage', 'notes', 'shake'];
const DIRS = ['up', 'down', 'left', 'right'];
const scripts = new Map();
for (const file of walk(join(root, 'content', 'dialogue'), '.yaml')) {
    const name = relative(join(root, 'content', 'dialogue'), file).slice(0, -'.yaml'.length);
    for (const [id, steps] of Object.entries(parsed.get(file) ?? {})) {
        if (scripts.has(id)) errors.push(`content/dialogue/${name}.yaml: script id '${id}' also in ${scripts.get(id).file}.yaml (ids must be unique)`);
        scripts.set(id, { file: name, steps: steps ?? [] });
    }
}
const actors = new Set(['nati', 'grace', 'linux', 'anastasia', ...Object.keys(parsed.get(join(root, 'content', 'npcs.yaml')) ?? {}), ...Object.keys(parsed.get(join(root, 'content', 'monsters.yaml')) ?? {})]);
const target = (where, id) => id && !scripts.has(String(id)) && errors.push(`${where}: unknown script '${id}'`);
for (const [id, { file, steps }] of scripts) {
    const where = `content/dialogue/${file}.yaml → ${id}`;
    if (!Array.isArray(steps)) { errors.push(`${where}: must be a list of steps`); continue; }
    for (const [at, step] of steps.entries()) {
        if (!step || typeof step !== 'object') { errors.push(`${where}: bad step ${JSON.stringify(step)}`); continue; }
        if ('goto' in step) target(where, step.goto);
        if ('photo' in step && !english.has(`photos.${step.photo}`)) errors.push(`${where}: photo '${step.photo}' has no caption (photos.${step.photo})`);
        if ('heal' in step && step.heal !== 'party') errors.push(`${where}: heal supports only 'party'`);
        if ('shake' in step && !['small', 'big'].includes(step.shake) && !Number(step.shake)) errors.push(`${where}: shake is small, big or a number of ms`);
        if ('card' in step && step.card !== 'close' && !english.has(`dialogue.${file}.${id}.${step.card}`)) errors.push(`${where}: missing text dialogue.${file}.${id}.${step.card} (card)`);
        if ('fx' in step) {
            const [who, effect, ...rest] = String(step.fx).trim().split(/\s+/);
            if (!FX.includes(effect) || rest.length) errors.push(`${where}: fx is '<who> <effect>', effects: ${FX.join(', ')} (got '${step.fx}')`);
            else if (who === 'screen' && !SCREEN_FX.includes(effect)) errors.push(`${where}: fx screen can be ${SCREEN_FX.join(', ')} (got '${effect}')`);
            else if (who !== 'screen' && !actors.has(who)) errors.push(`${where}: fx: unknown '${who}' (nati, grace, linux, an npc id, a monster id or screen)`);
        }
        if ('cutin' in step) {
            if (!CUTINS.includes(step.cutin)) errors.push(`${where}: unknown cutin '${step.cutin}' (${CUTINS.join(', ')})`);
            // It belongs to the line right after it (effects and sounds may stand between).
            const next = steps.slice(at + 1).find((s) => !['fx', 'sfx', 'music'].some((k) => k in (s ?? {})));
            const who = next && Object.keys(next).find((k) => !COMMANDS.has(k));
            if (!who || String(next[who]) === 'sign') errors.push(`${where}: cutin '${step.cutin}' must stand right before a spoken or narrated line`);
        }
        if ('title' in step && !english.has(`dialogue.${file}.${id}.${step.title}`)) errors.push(`${where}: missing text dialogue.${file}.${id}.${step.title} (title)`);
        if ('jam' in step && step.jam !== 'band') errors.push(`${where}: jam is 'band'`);
        if ('fade' in step && !['in', 'out'].includes(step.fade)) errors.push(`${where}: fade is in or out`);
        if ('item' in step && !english.has(`items.${step.item}.name`)) errors.push(`${where}: item '${step.item}' has no name (items.${step.item}.name)`);
        if ('warp' in step && !(step.warp?.map && step.warp?.spawn)) errors.push(`${where}: warp is { map: <id>, spawn: <name> }`);
        if ('move' in step && !(actors.has(step.move?.who) && Array.isArray(step.move.path) && step.move.path.every((d) => DIRS.includes(d)))) errors.push(`${where}: move is { who: <id>, path: [up, down, left, right] }`);
        if ('face' in step && !(actors.has(step.face?.who) && (DIRS.includes(step.face.to) || actors.has(step.face.to)))) errors.push(`${where}: face is { who: <id>, to: <direction or id> }`);
        if ('if' in step) { target(where, step.then); target(where, step.else); }
        if ('choice' in step) for (const o of step.choice ?? []) {
            if (!english.has(`dialogue.${file}.${id}.${o.say}`)) errors.push(`${where}: missing text dialogue.${file}.${id}.${o.say}`);
            target(where, o.then);
        }
        const speaker = Object.keys(step).find((k) => !COMMANDS.has(k));
        if (speaker) {
            const line = String(step[speaker] ?? '').replace(/^\[[^\]]*\]\s*/, '');
            if (!english.has(`dialogue.${file}.${id}.${line}`)) errors.push(`${where}: missing text dialogue.${file}.${id}.${line}`);
            if (speaker !== 'narrator' && !english.has(`names.${speaker}`)) errors.push(`${where}: unknown speaker '${speaker}' (add names.${speaker})`);
        }
    }
}
// Painted stills hang on script lines (src/world/stills.ts): they must still exist after a rewrite.
for (const [, script, from, to] of readFileSync(join(root, 'src', 'world', 'stills.ts'), 'utf8').matchAll(/script: '(\w+)', from: '(\w+)', to: '(\w*)'/g))
    // (A scene Story hasn't written yet is no mistake.)
    for (const line of [from, to].filter(Boolean)) if (scripts.has(script) && ![...english].some((k) => (Array.isArray(k) ? k[0] : k).endsWith(`.${script}.${line}`))) errors.push(`src/world/stills.ts: no line '${line}' in script '${script}'`);

const npcsFile = join(root, 'content', 'npcs.yaml');
for (const [id, npc] of Object.entries(parsed.get(npcsFile) ?? {})) {
    for (const rule of npc?.talk ?? []) target(`content/npcs.yaml → ${id}`, rule.say);
    if (!english.has(`names.${id}`)) warnings.push(`content/npcs.yaml → ${id}: no name (names.${id})`);
}

// Battles: monsters exist (with names and moves), the trainer has a name, scripted lines point at scripts.
const data = (name) => parsed.get(join(root, 'content', name)) ?? {};
const monsters = data('monsters.yaml');
const moves = data('moves.yaml');
for (const [id, m] of Object.entries(monsters)) {
    if (!english.has(`monsters.${id}.name`)) errors.push(`content/monsters.yaml → ${id}: no name (monsters.${id}.name)`);
    for (const mv of m?.moves ?? []) if (!moves[mv]) errors.push(`content/monsters.yaml → ${id}: unknown move '${mv}'`);
}
for (const [id, b] of Object.entries(data('battles.yaml'))) {
    const where = `content/battles.yaml → ${id}`;
    for (const e of b?.enemies ?? []) if (!monsters[e]) errors.push(`${where}: unknown monster '${e}'`);
    if (b?.trainer && !english.has(`names.${b.trainer}`)) errors.push(`${where}: trainer '${b.trainer}' has no name (names.${b.trainer})`);
    for (const [mon, script] of Object.entries(b?.scripted ?? {})) {
        if (!(b.enemies ?? []).includes(mon)) errors.push(`${where}: scripted '${mon}' is not one of its enemies`);
        target(where, script);
    }
}
// Script `battle:` steps point at battles that exist.
for (const { file, steps } of scripts.values()) {
    for (const step of Array.isArray(steps) ? steps : []) {
        if (step?.battle && !data('battles.yaml')[step.battle]) errors.push(`content/dialogue/${file}.yaml: unknown battle '${step.battle}'`);
    }
}

// Credits: known section headings with text, and plain lines.
for (const [i, sec] of (data('credits.yaml').sections ?? []).entries()) {
    const where = `content/credits.yaml section ${i + 1}`;
    if (!english.has(`menus.credits.sections.${sec?.heading}`)) errors.push(`${where}: heading '${sec?.heading}' has no text (menus.credits.sections.${sec?.heading})`);
    if (!Array.isArray(sec?.lines) || sec.lines.some((l) => typeof l !== 'string')) errors.push(`${where}: lines must be a list of text lines`);
}

// Memory pictures: every id has a caption, every file is there.
for (const [id, p] of Object.entries(data('photos.yaml') ?? {})) {
    const where = `content/photos.yaml → ${id}`;
    if (!english.has(`photos.${id}`)) errors.push(`${where}: no caption (photos.${id})`);
    if (!p?.image || !p?.file) errors.push(`${where}: needs image and file`);
    else if (!existsSync(join(root, 'public', 'assets', 'photos', p.file))) errors.push(`${where}: public/assets/photos/${p.file} is missing`);
}

for (const w of warnings) console.warn(`  warning  ${w}`);
for (const e of errors) console.error(`  error    ${e}`);
if (errors.length) {
    console.error(`\ncontent check failed: ${errors.length} error(s)`);
    process.exit(1);
}
console.log(`content check ok: ${parsed.size} YAML files, ${english.size} English keys, ${scripts.size} scripts, ${languages.length} language(s)`);
