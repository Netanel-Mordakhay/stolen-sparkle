import Phaser from 'phaser';
import type { AsciiMap } from './asciiMap';

/**
 * Parked cars (Netanel, 2026-12-19): many in Be'er Sheva, a few beside the dunes road. Solid, and only where nobody has
 * to walk: never on the way through, a trigger line, someone's stroll or a story spot. Added after the decor, so nothing
 * else moves. PARKED_CARS.on = false: none.
 */
export const PARKED_CARS = { on: true };

/** [x, y, car]: front = one tile; side = two tiles, from x to x + 1, pointing right, or left with '<'. */
const CARS: Record<string, [number, number, string][]> = {
    pizza_oasis: [
        // The street behind the houses, parked along its far side.
        [28, 9, 'a-silver-front'], [28, 11, 'b-red-front'], [28, 13, 'a-white-front'], [28, 15, 'b-grey-front'], [28, 17, 'a-blue-front'],
        // The old street, on the sand beside it.
        [2, 7, 'b-white-front'], [2, 13, 'a-grey-front'], [2, 15, 'b-silver-front'], [2, 17, 'a-white-front'],
        // The bottom street's two ends, and across from the mall.
        [1, 20, 'b-red-side'], [26, 20, 'a-silver-side<'], [20, 5, 'a-blue-side<']
    ],
    dusty_dunes: [
        [15, 3, 'a-white-side'], [24, 7, 'b-silver-side<'], [24, 14, 'b-red-side'], [19, 24, 'a-grey-side<']
    ]
};

export function withCars(map: AsciiMap): AsciiMap {
    const cars = PARKED_CARS.on ? CARS[map.id] : undefined;
    if (!cars) return map;
    const added = cars.flatMap(([x, y, car]) => {
        const side = car.includes('-side');
        const props = { prop: `car-${car.replace('<', '')}`, look: '', blocks: true, flip: car.endsWith('<'), wide: side };
        const here: AsciiMap['objects'] = [{ type: 'decor', x, y, props }];
        // Its second tile: solid, nothing drawn.
        if (side) here.push({ type: 'decor', x: x + 1, y, props: { prop: '', look: '', blocks: true } });
        return here;
    });
    return { ...map, objects: [...map.objects, ...added] };
}

/** All car pictures in one texture, so a street full of them is one draw on a phone. Made once; the loose pictures are freed. */
export const CAR_SHEET = 'parked-cars';
const COLOURS = { a: ['white', 'silver', 'grey', 'blue'], b: ['white', 'silver', 'grey', 'red'] };
export function carSheet(scene: Phaser.Scene, keyOf: (name: string) => string): Phaser.Textures.Texture {
    const tex = scene.textures;
    if (tex.exists(CAR_SHEET)) return tex.get(CAR_SHEET);
    const [w, h] = [72, 46];
    const names = Object.entries(COLOURS).flatMap(([c, all]) => all.flatMap((k) => [`car-${c}-${k}-side`, `car-${c}-${k}-front`]));
    const sheet = tex.createCanvas(CAR_SHEET, w * 4, h * 4)!;
    names.forEach((name, i) => {
        const key = keyOf(name);
        if (!tex.exists(key)) return;
        const img = tex.get(key).getSourceImage() as HTMLImageElement;
        const [x, y] = [(i % 4) * w + 1, Math.floor(i / 4) * h + 1];
        sheet.context.drawImage(img, x, y);
        sheet.add(name, 0, x, y, img.width, img.height);
        tex.remove(key);
    });
    sheet.refresh();
    sheet.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return sheet;
}
