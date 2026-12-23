import { toTiledJson, type AsciiMap } from '../world/asciiMap';

/** The two small maps used to build and test the slice (Testville, Route 1). Reach them in dev with ?map=test_town. */
const TEST_MAPS: AsciiMap[] = [
    // Layouts are our own (Netanel's rule: genre ideas yes, no copies of famous maps): a village in a clearing
    // around a pond, the path winding around it, the way out to the east.
    {
        id: 'test_town',
        props: { name: 'test_town', dialogue: 'test_town' },
        rows: [
            'TTTTTTTTTTTTTTTTTTTTTTTT',
            'TT.*...TTT.......*...TTT',
            'T.RRRRR..T....RRRR....TT',
            'T.RRRRR.......RRRR.....T',
            'T.WWDWW..*....WDWW.....T',
            'T....,.......,,........T',
            'T*...,,,..,,,,.....T...T',
            'TT....,,,,,..~~~.......T',
            'T..S...,...~~~~~~......T',
            'T......,..~~~~~~~.,,,,,,',
            'T....,,,...~~~~..,,,,,,,',
            'T.RRRR.,T.......,,..FFFT',
            'T.RRRR.,,,,,,,,,,...F**T',
            'T.WDWW.,....*.......FFFT',
            'TT.,,,,,..T......*...TTT',
            'TTTTTTTTTTTTTTTTTTTTTTTT'
        ],
        objects: [
            { type: 'spawn', name: 'start', x: 15, y: 5 },
            { type: 'spawn', name: 'from_route', x: 22, y: 9 },
            { type: 'warp', x: 23, y: 9, props: { map: 'test_route', spawn: 'from_town' } },
            { type: 'warp', x: 23, y: 10, props: { map: 'test_route', spawn: 'from_town' } },
            { type: 'sign', x: 3, y: 8, props: { script: 'town_sign' } },
            { type: 'sign', x: 4, y: 4, props: { script: 'door_locked' } },
            { type: 'sign', x: 15, y: 4, props: { script: 'door_locked' } },
            { type: 'sign', x: 3, y: 13, props: { script: 'door_locked' } },
            { type: 'npc', x: 6, y: 5, props: { npc: 'baker', facing: 'south' } },
            { type: 'npc', x: 19, y: 12, props: { npc: 'grandma', facing: 'west' } }
        ]
    },
    // A meadow running east: a stream crossed at a ford, grass patches of uneven shapes, a trainer watching the path.
    {
        id: 'test_route',
        props: { name: 'test_route', dialogue: 'test_route' },
        rows: [
            'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
            'TT...""""..TTT......~~...TTTTTTT',
            'T...""""""..T......~~~....."""TT',
            'T....""""..........~~~...."""""T',
            'T.S........,,,,,,..~~~...,,,,..T',
            ',,,,,,,,,,,,....,,.....,,,..,,.T',
            ',,,,,,..........,,,,,,,,....,..T',
            'T..."""..T.........~~~...."".,.T',
            'T..""""".......*...~~~..."""".,T',
            'TT.""""....TT......~~~....""..,T',
            'TTT.....TTTTTT.....~~~~........T',
            'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT'
        ],
        objects: [
            { type: 'spawn', name: 'from_town', x: 1, y: 5 },
            { type: 'warp', x: 0, y: 5, props: { map: 'test_town', spawn: 'from_route' } },
            { type: 'warp', x: 0, y: 6, props: { map: 'test_town', spawn: 'from_route' } },
            { type: 'sign', x: 2, y: 4, props: { script: 'route_sign' } },
            { type: 'trainer', x: 24, y: 6, props: { npc: 'bug_kid', battle: 'route_trainer', script: 'bug_kid_spotted', sight: 4, facing: 'west' } }
        ]
    }
];

export const TEST_MAP_IDS = TEST_MAPS.map((m) => m.id);

export function testMapJson(id: string): object {
    const map = TEST_MAPS.find((m) => m.id === id);
    if (!map) throw new Error(`unknown test map ${id}`);
    return toTiledJson(map);
}
