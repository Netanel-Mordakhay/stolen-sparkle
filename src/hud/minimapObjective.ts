import { hasFlag } from '../state/gameState';

/**
 * The current objective for the minimap star, from Story's optional content/objectives.yaml:
 *
 *   - done: quest_started      # the flag that completes this step
 *     map: hadera_hearth       # the map the star belongs on
 *     at: garden_gate          # an npc id, an object's script id, or `warp:<map_id>` (the exit to that map)
 *     via: { meadow_road: hadera_hearth }   # optional: on map X, point at the exit to map Y instead
 *     if: nastia_started       # optional: the step counts only once this flag is set, and then comes before all others
 *
 * The first step whose `done` flag is not set (and whose `if` holds) is current. No file (or no step left) = no star.
 */
export interface ObjectiveStep {
    done: string;
    map: string;
    at?: string;
    via?: Record<string, string>;
    if?: string;
}

const files = import.meta.glob('/content/objectives.yaml', { eager: true }) as Record<string, { default?: unknown }>;
const raw = Object.values(files)[0]?.default;
const STEPS: ObjectiveStep[] = Array.isArray(raw) ? (raw as ObjectiveStep[]).filter((s) => s && typeof s.done === 'string' && typeof s.map === 'string') : [];

export function currentObjective(): ObjectiveStep | null {
    if (hasFlag('finale_ready')) return null; // the map never points at the last scene
    const open = STEPS.filter((s) => !hasFlag(s.done) && (!s.if || hasFlag(s.if)));
    return open.find((s) => s.if) ?? open[0] ?? null;
}

/** npc: an npc id, or else an object's script id. warp: the exit to that map. */
export type ObjectiveTarget = { kind: 'npc'; id: string } | { kind: 'warp'; map: string };

/**
 * Where the star goes on this map: the step's own target here, or the exit leading toward its map.
 * neighbours(map) = the maps its warps lead to. With it, the star on any map points at the first exit of the
 * shortest way to the objective's map (`via` still wins where Story set it).
 */
export function objectiveTargetOn(mapId: string, neighbours?: (map: string) => string[]): ObjectiveTarget | null {
    const step = currentObjective();
    if (!step) return null;
    if (step.map === mapId) {
        if (!step.at) return null;
        if (step.at.startsWith('warp:')) return { kind: 'warp', map: step.at.slice(5) };
        return { kind: 'npc', id: step.at }; // the caller falls back to a script id if no such NPC is here
    }
    const via = step.via?.[mapId] ?? (neighbours ? firstStep(mapId, step.map, neighbours) : null);
    return { kind: 'warp', map: via ?? step.map };
}

/** Breadth-first search over the warp graph: the neighbour of `from` on the shortest way to `to`. */
function firstStep(from: string, to: string, neighbours: (map: string) => string[]): string | null {
    const first = new Map<string, string>();
    const queue: string[] = [];
    for (const n of neighbours(from)) {
        if (n === from || first.has(n)) continue;
        first.set(n, n);
        queue.push(n);
    }
    while (queue.length) {
        const map = queue.shift()!;
        if (map === to) return first.get(map)!;
        for (const n of neighbours(map)) {
            if (n === from || first.has(n)) continue;
            first.set(n, first.get(map)!);
            queue.push(n);
        }
    }
    return null;
}
