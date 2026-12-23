import { WALK_UP_MS } from './foes';
import type { Actor } from './Actor';

/**
 * People walking through town (round 3): map objects {"type": "npc", "props": {"npc": <sprite>, "stroll": "x,y x,y"}}.
 * They go back and forth between the points, one tile at a time, wait when someone is in the way, never come right up to
 * Sir Nati, and make way when he comes up to them, so nobody is ever shut in by one. They have nothing to say, so A does nothing on them.
 */
export interface Stroller {
    actor: Actor;
    stops: [number, number][];
    /** Has something to say: stands still for a moment when he comes up, and while they talk. */
    talks?: boolean;
}
export const PASSERSBY = true;
const STEP = 340;

export const parseStops = (v: unknown): [number, number][] => String(v).split(' ').map((p) => p.split(',').map(Number) as [number, number]);

export class Passersby {
    private readonly state: { at: number; wait: number; met?: boolean }[];

    constructor(
        private readonly list: Stroller[],
        private readonly player: Actor,
        private readonly free: (x: number, y: number) => boolean,
        private readonly busy: () => boolean
    ) {
        this.state = list.map((_, i) => ({ at: 0, wait: i * 700 }));
    }

    update(delta: number): void {
        if (!PASSERSBY) return;
        this.list.forEach(({ actor: a, stops, talks }, i) => {
            const st = this.state[i];
            if (a.moving) return;
            st.wait -= delta;
            const close = Math.abs(a.tx - this.player.tx) + Math.abs(a.ty - this.player.ty) <= 1;
            const far = (x: number, y: number) => Math.abs(x - this.player.tx) + Math.abs(y - this.player.ty);
            if (this.busy()) {
                // Someone is talking here: they walk on until they're out of the picture's middle.
                const now = far(a.tx, a.ty);
                if (talks && now === 1) {
                    st.wait = 1500;
                    return a.idle();
                }
                const away = now > 3 ? undefined : ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [a.tx + dx, a.ty + dy] as [number, number]).filter(([x, y]) => far(x, y) > now && this.free(x, y))[0];
                return away ? void a.stepTo(away[0], away[1], STEP) : a.idle();
            }
            if (!close) st.met = false;
            else if (talks && !st.met) {
                st.met = true;
                st.wait = 2500;
            }
            if (close) {
                // He's right here: a moment, then out of his way (sideways if there's room).
                if (!talks) st.wait = Math.min(st.wait, 350);
                if (st.wait > 0) return a.idle();
                const [px, py] = [a.tx - this.player.tx, a.ty - this.player.ty];
                const off = ([[py, px], [-py, -px], [px, py]] as const).map(([dx, dy]) => [a.tx + dx, a.ty + dy] as [number, number]).find(([x, y]) => this.free(x, y));
                if (off) return void a.stepTo(off[0], off[1], STEP);
                st.wait = 350;
                return a.idle();
            }
            if (st.wait > 0) return a.idle();
            const [gx, gy] = stops[st.at];
            if (a.tx === gx && a.ty === gy) {
                st.at = (st.at + 1) % stops.length;
                st.wait = WALK_UP_MS * (0.4 + Math.random());
                return;
            }
            const [dx, dy] = [Math.sign(gx - a.tx), Math.sign(gy - a.ty)];
            const tries: [number, number][] = [[a.tx + dx, a.ty], [a.tx, a.ty + dy]];
            const next = tries.find(([x, y]) => (x !== a.tx || y !== a.ty) && far(x, y) > 1 && this.free(x, y));
            if (next) void a.stepTo(next[0], next[1], STEP);
            else st.wait = 600;
        });
    }
}
