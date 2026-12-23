/** Play-test helper (dev server only, imported by hand from the console): runs fights on Auto and reports their length. */
import { BATTLES } from '../content/content';
import { setFlag } from '../state/gameState';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function fights(game: Any, ids = Object.keys(BATTLES).filter((b) => b !== 'route_trainer')): Promise<string[]> {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const out: string[] = [];
    setFlag('seen_party_intro');
    for (const id of ids) {
        const ow = game.scene.getScene('Overworld');
        ow.locked = true;
        let over = false;
        const t0 = performance.now();
        ow.scene.launch('BattleParty', { battle: id, done: () => (over = true) });
        game.scene.bringToTop('BattleParty');
        await wait(700);
        const b = game.scene.getScene('BattleParty');
        b.setAuto(true);
        let turns = 0;
        let nati = 0;
        let last: unknown = null;
        let downs = 0;
        while (!over && performance.now() - t0 < 240000) {
            if (!b.fighting && b.advance && b.nextMarker?.visible) {
                await wait(1200); // reading time
                b.handle('a');
            }
            if (b.orderBar && b.orderBar !== last) {
                last = b.orderBar;
                turns++;
            }
            nati = Math.max(nati, b.crew.filter((c: Any) => c.hp <= 0).length);
            downs = nati;
            await wait(60);
        }
        out.push(`${id}: ${Math.round((performance.now() - t0) / 1000)} s, ${turns} turns, most down at once ${downs}, hp ${b.crew.map((c: Any) => c.hp).join('/')}`);
        await wait(700);
    }
    return out;
}
