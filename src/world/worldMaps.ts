import { BUILDINGS, type Building, toTiledJson, type AsciiMap, type MapObject, type Props } from './asciiMap';
import { withCars } from './cars';
import { withDecor } from './decor';
import { HER_MAP, HER_THINGS } from './nastia';

/**
 * The story maps, built from Story's area shapes (docs/story/world.md) with placeholder tiles.
 * Generated from a layout script and checked so every exit, person and object can be reached.
 * Layouts are our own (Netanel: genre ideas yes, no copies of famous maps).
 */
/** The same trigger on every tile of a stretch of one row. */
const row = (x0: number, x1: number, y: number, name: string, props: Props): MapObject[] =>
    Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ type: 'trigger', x: x0 + i, y, name: `${name}_${x0 + i}`, props }));

/** The same trigger down a stretch of one column. */
const col = (x: number, y0: number, y1: number, name: string, props: Props): MapObject[] =>
    Array.from({ length: y1 - y0 + 1 }, (_, i) => ({ type: 'trigger', x, y: y0 + i, name: `${name}_${x}_${y0 + i}`, props }));
/**
 * A memory that plays by itself the first time he gets here (Netanel: none may be missed). The tiles lie right across the
 * way, so there is no going round them; `recall` = until its picture has been seen, also on an older save.
 * Order on the main path, always with something else in between:
 * show_night, moving_in, how_we_met, first_date (in port_arrival), our_first_apartment, caldo, first_show.
 */
const recall = (script: string, photo: string, needs = ''): Props => ({ script, recall: true, if: `${needs ? `${needs},` : ''}!photo_${photo}` });

/** The Crow King's shadow (src/world/crowShadow.ts), once, and only on the way to the tower: never later on an old save. */
const shadow = (n: number, when: string): Props => ({ script: `crow_shadow_${n}`, once: true, group: `crow_shadow_${n}`, if: when });

/**
 * A fight nobody misses (Netanel, 2026-12-19): stepping here makes the foe of that name start it, until it's won. The
 * tiles lie right across the way. `when` leaves out saves that are already further on, so nobody is ever held up there.
 */
const meets = (foe: string, when: string): Props => ({ foe, if: when });
/** Every tile `far` steps from a spot: whoever leaves the spot crosses it, whichever way they go. */
const ring = (x: number, y: number, far: number, w: number, h: number, name: string, props: Props): MapObject[] =>
    Array.from({ length: w * h }, (_, i) => [i % w, Math.floor(i / w)])
        .filter(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) === far)
        .map(([tx, ty]) => ({ type: 'trigger' as const, x: tx, y: ty, name: `${name}_${tx}_${ty}`, props }));

const WORLD_MAPS: AsciiMap[] = [
    {
        id: 'hadera_hearth',
        props: {"name": "hadera_hearth", "dialogue": "home", "enter_script": "after_theft", "enter_if": "!quest_started", "background": "#1c2a14"},
        rows: [
            "HHHHHHHHHHHHHHHHHHHHHHHH",
            "HWWWWXWWWWWWWW.........H",
            "HWB_________AW.*.......H",
            "HWB___v__tt__W.......Y.H",
            "HW___________W....Y....H",
            "HW___________W.........H",
            "HW___________W......Y..H",
            "HWWWWWW_WWWWWW.*.,.....H",
            "H......,.........,.....H",
            "H......,.........,.bb..H",
            "H......,,,,,,,,,,,.....H",
            "H..LLL.....,.........*.H",
            "H..........,...........H",
            "H..........,,...*......H",
            "H...........,.......*..H",
            "H..*....xx..,.S........H",
            "H...........,..........H",
            "HHHHHHHHHHHGGHHHHHHHHHHH",
        ],
        objects: [
            {"type": "spawn", "x": 11, "y": 5, "name": "start"},
            {"type": "spawn", "x": 12, "y": 16, "name": "from_route"},
            {"type": "inspect", "x": 5, "y": 1, "props": {"script": "broken_window"}},
            {"type": "inspect", "x": 2, "y": 2, "props": {"script": "bed"}},
            {"type": "inspect", "x": 2, "y": 3, "props": {"script": "bed"}},
            {"type": "inspect", "x": 9, "y": 3, "props": {"script": "anastasia_note"}},
            {"type": "inspect", "x": 10, "y": 3, "props": {"script": "anastasia_note"}},
            {"type": "inspect", "x": 4, "y": 5, "props": {"script": "cat_bowl"}},
            {"type": "inspect", "x": 14, "y": 15, "props": {"script": "garden_sign"}},
            {"type": "inspect", "x": 6, "y": 3, "props": {"script": "home_tv", "memory": "show_night"}},
            // The old moving boxes, by the garden gate.
            {"type": "inspect", "x": 9, "y": 15, "props": {"script": "moving_in_boxes", "memory": "moving_in"}},
            {"type": "inspect", "x": 8, "y": 15, "props": {"script": "moving_in_boxes"}},
            ...col(8, 2, 6, "home_tv", recall("home_tv", "show_night")),
            ...row(1, 22, 15, "moving_in", recall("moving_in_boxes", "moving_in", "quest_started")),
            // Anastasia steps out of the cottage as he first leaves (once): the whole width of the garden on the way to the gate.
            ...row(1, 22, 12, "anastasia_meets", {"script": "anastasia_meets", "once": true, "if": "quest_started", "group": "anastasia_meets"}),
            // Linux and his water bowl (waterBowl.ts): across the room, so nobody reaches the door without it. Not for a
            // save that had already left home.
            ...col(7, 2, 6, "water_bowl", {"script": "water_bowl", "once": true, "group": "water_bowl", "if": "quest_started,!beat_water_bowl_fight,!seen_hadera_hearth_anastasia_meets,!anastasia_met_1,!volt_boys_beaten"}),
            {"type": "npc", "x": 10, "y": 5, "props": {"npc": "natasha", "facing": "south", "if": "!crow_king_beaten"}},
            {"type": "blocker", "x": 11, "y": 17, "props": {"script": "garden_gate", "if": "!quest_started"}},
            {"type": "warp", "x": 11, "y": 17, "props": {"map": "meadow_road", "spawn": "from_home"}},
            {"type": "blocker", "x": 12, "y": 17, "props": {"script": "garden_gate", "if": "!quest_started"}},
            {"type": "warp", "x": 12, "y": 17, "props": {"map": "meadow_road", "spawn": "from_home"}},
        ]
    },
    {
        id: 'meadow_road',
        props: {"name": "meadow_road", "dialogue": "route1"},
        rows: [
            "TTTTT,TTTTTTTTTTTTTTTTTTTTTTTTTT",
            "TTTTT,TTTTTTTTTTTTTTTTTTTTTTTTTT",
            "T.T..,...\"\"\"\"\".RRR..RRR.T......T",
            "T....,S..\"\"\"\"\".WWW..WWW........T",
            "T....,.........WDW..WDW....RRR.T",
            "T....,......,,,,,,,,,......WWW.T",
            "T.T..,,,..,,,,.....,,,,....WDW.T",
            "T.RRR..,,,,...........,,,......T",
            "T.WWW..,,,.....~~~.....,,,.\"\"\"\"T",
            "T.WDW.,,,...~~~~~~~~~...,,,\"\"\"\"T",
            "T.....,,...~~~~~~~~~~~...,,\"\"\"\"T",
            "T.....,,..~~~~~~~~~~~~~..,,\"\"\"\"T",
            "T.....,,..~~~~~~~~~~~~~..,,...FT",
            "T.*...,,..~~~~~~~~~~~~~..,,...FT",
            "T.....,,...~~~~~~~~~~~...,,..*FT",
            "T.....,,,...~~~~~~~~~...,,,...FT",
            "T.\"\"\"..,,,.....~~~.....,,,.....T",
            "T.\"\"\"...,,,.....S.....,,,,,,...T",
            "T.\"\"\".....,,,,.....,,,,....,...T",
            "T...uuu.....,,,,,,,,,......,,,,,",
            "T....u........................,,",
            "T..T.........*......*..........T",
            "T............................T.T",
            "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT",
        ],
        objects: [
            {"type": "spawn", "x": 5, "y": 1, "name": "from_home"},
            {"type": "spawn", "x": 30, "y": 19, "name": "from_gatt"},
            {"type": "warp", "x": 5, "y": 0, "props": {"map": "hadera_hearth", "spawn": "from_route"}},
            {"type": "warp", "x": 31, "y": 19, "props": {"map": "gatt_gate", "spawn": "from_route"}},
            {"type": "warp", "x": 31, "y": 20, "props": {"map": "gatt_gate", "spawn": "from_route"}},
            {"type": "inspect", "x": 6, "y": 3, "props": {"script": "route1_sign"}},
            {"type": "inspect", "x": 16, "y": 17, "props": {"script": "pond_sign"}},
            {"type": "inspect", "x": 5, "y": 19, "props": {"script": "cucumber_patch"}},
            {"type": "inspect", "x": 4, "y": 19, "props": {"script": "cucumber_patch"}},
            {"type": "inspect", "x": 6, "y": 19, "props": {"script": "cucumber_patch"}},
            {"type": "npc", "x": 14, "y": 17, "props": {"npc": "fisher", "facing": "north"}},
            {"type": "npc", "x": 8, "y": 5, "props": {"npc": "omer", "facing": "west"}},
            {"type": "npc", "x": 18, "y": 4, "props": {"npc": "albert", "facing": "south"}},
            {"type": "npc", "x": 27, "y": 14, "props": {"npc": "anatoli_bro", "facing": "west"}},
            // The Volt Boys block the way out of town: they look down the only column that leads to the exit.
            {"type": "trainer", "x": 29, "y": 15, "props": {"npc": "volt_boys", "battle": "volt_boys_fight", "script": "volt_boys_spotted", "sight": 7, "facing": "south"}},
        ]
    },
    {
        id: 'gatt_gate',
        props: {"name": "gatt_gate", "dialogue": "gatt_gate"},
        rows: [
            "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT",
            "T.H.......RRRRRRRRRR.........T",
            "T.H.RRRRR.RRRRRRRRRR..RRRRRR.T",
            "T.H.RRRRR.WWWWWWWWWW*.RRRRRR.T",
            "T.H.WWWWW.WWWWDWWWWW..WWWWWW.T",
            "T.H.WWDWW...cc#.......WWDWWW.T",
            "T.H...........##.............T",
            "T.H......*..#######*.........T",
            "T.H........#########.........T",
            "T.H.S.....###########..bbFFFFT",
            ",,,,,,,,,,####OO#####,,,,,,,,,",
            ",,,,,,,,,#####OO######..FFFFFT",
            "T.H.......###########........T",
            "T.H*......###########......*.T",
            "T.H........#########.........T",
            "T.H.RRRRRR..#######..........T",
            "T.H.RRRRRR.....#.....RRRRRR..T",
            "T.H.WWWWWW...........RRRRRR..T",
            "T.H.WWWDWW...........WWWWWW..T",
            "T.H........*.........WWDWWW..T",
            "T.H..........................T",
            "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT",
        ],
        objects: [
            {"type": "spawn", "x": 3, "y": 10, "name": "from_route"}, // past the wall, on the road into town
            {"type": "spawn", "x": 28, "y": 10, "name": "from_harbor"},
            {"type": "warp", "x": 0, "y": 10, "props": {"map": "meadow_road", "spawn": "from_gatt"}},
            {"type": "warp", "x": 0, "y": 11, "props": {"map": "meadow_road", "spawn": "from_gatt"}},
            {"type": "warp", "x": 29, "y": 10, "props": {"map": "harbor_road", "spawn": "from_gatt"}},
            {"type": "inspect", "x": 4, "y": 9, "props": {"script": "gate_sign"}},
            {"type": "inspect", "x": 14, "y": 10, "props": {"script": "fountain"}},
            // The first-meeting memory floats over the fountain: Kiryat Gat itself, no bench (Netanel, 2026-12-19).
            {"type": "inspect", "x": 15, "y": 10, "props": {"script": "meeting_bench", "memory": "how_we_met"}},
            {"type": "inspect", "x": 14, "y": 11, "props": {"script": "fountain"}},
            {"type": "inspect", "x": 15, "y": 11, "props": {"script": "fountain"}},
            // It comes up by itself in the square, across the whole way past the fountain. Not right where he walks in:
            // the near miss plays there.
            ...col(17, 1, 20, "how_we_met", recall("meeting_bench", "how_we_met")),
            // Anastasia on an errand (VISITS in nastia.ts): on the way in, before the fountain.
            ...col(6, 10, 11, "near_miss", {"script": "near_miss_1", "once": true, "group": "near_miss", "if": "!near_miss_1,!port_arrived"}),
            ...row(27, 27, 10, "shadow", shadow(1, "clue_gatt,!port_arrived")),
            {"type": "npc", "x": 12, "y": 6, "props": {"npc": "lena", "facing": "south"}},
            {"type": "npc", "x": 16, "y": 6, "props": {"npc": "anatoli", "facing": "south"}},
        ]
    },
    {
        id: 'harbor_road',
        props: {"name": "harbor_road", "dialogue": "harbor_road", "background": "#0c2a4a"},
        rows: [
            "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
            "##CC###CC###CC###CC###CC###CC###CC###CC###",
            "#############xx###K########K###x##########",
            "#####xx######x####K########K##xx##########",
            "######x#############################x#####",
            "##S######LL#############xxxxx#############",
            "==========================================",
            "==========================================",
            "~~~~~~~~~~~~=~~~~~~~~~~~~~=~~~~~~~~~~~~~~~",
            "~~~~~~~~~~~~=~~~~~~~~~~~~~=~~~~~~~~~~~~~~~",
            "~~~~~~~~~~~~=~~~~~~~~~~~~~=~~~~~~~~~~~~~~~",
            "~~~~~~~~~~~~=~~~~~~~~~~~~~=~~~~~~~~~~~~~~~",
            "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~I~~~~",
            "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
            "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
        ],
        objects: [
            {"type": "spawn", "x": 1, "y": 7, "name": "from_gatt"},
            {"type": "spawn", "x": 40, "y": 7, "name": "from_tavern"},
            {"type": "warp", "x": 0, "y": 6, "props": {"map": "gatt_gate", "spawn": "from_harbor"}},
            {"type": "warp", "x": 0, "y": 7, "props": {"map": "gatt_gate", "spawn": "from_harbor"}},
            {"type": "warp", "x": 41, "y": 6, "props": {"map": "port_ashdod_tavern", "spawn": "from_harbor"}},
            {"type": "warp", "x": 41, "y": 7, "props": {"map": "port_ashdod_tavern", "spawn": "from_harbor"}},
            ...col(40, 6, 7, "shadow", shadow(2, "sea_wind_beaten,!port_arrived")),
            {"type": "inspect", "x": 2, "y": 5, "props": {"script": "harbor_sign"}},
            {"type": "inspect", "x": 18, "y": 3, "props": {"script": "crane_look"}},
            {"type": "inspect", "x": 9, "y": 5, "props": {"script": "net_rack"}},
            {"type": "inspect", "x": 10, "y": 5, "props": {"script": "net_rack"}},
            {"type": "foe", "x": 39, "y": 5, "name": "sea_wind", "props": {"monster": "freezing_sea_wind", "battle": "sea_wind_fight", "script": "sea_wind_encounter", "sentry": 5}},
        ]
    },
    {
        id: 'port_ashdod_tavern',
        props: {"name": "port_ashdod_tavern", "dialogue": "tavern", "background": "#0c2a4a"},
        rows: [
            "HHHHHHHHHHHHHHHHHHH~~~~~~~~~~~~~~~~~",
            "#RRRRRRR##RRRRRRRR#~~~~~~~~~~~~~~~~~",
            "#RRRRRRR##RRRRRRRR#~~~~~~~~~~~~~~~~~",
            "#RRRRRRR##RRRRRRRR#~~~~~~~WWWWWWWWW~",
            "#WWWWWWW##WWWWWWWW#~~~~~~~W______jW~",
            "#WWWDWWW##WWWDWWWW#~~~~~~~W_ccccc_W~",
            "#################K#~~~~~~~W_______W~",
            "#################K#~~~~~~~W__t_t__W~",
            "##################S~l=l~l~W_______W~", // the fish seller's corner, off the way
            "###################=======________W~",
            "###################=======________W~",
            "###################~l~l~l~W_______W~",
            "##CC#CC#####CC#####~~~~~~~W__t____W~",
            "##CC#CC#####CC#####~~~~~~~W_______W~",
            "##CC########CC#####~~~~~~~W______tW~",
            "##########K#CC#####~~~~~~~WWWWWWWWW~",
            "##########K########~~~~~~~~~~~~~~~~~",
            "H##################~~~~~~~~~~~~~~~~~",
            "HHHHHHHH##HHHHHHHHH~~~~~~~~~~~~~~~~~",
            "HHHHHHHH##HHHHHHHHH~~~~~~~~~~~~~~~~~",
        ],
        objects: [
            {"type": "spawn", "x": 1, "y": 9, "name": "from_harbor"},
            {"type": "spawn", "x": 8, "y": 17, "name": "from_dunes"},
            {"type": "warp", "x": 0, "y": 8, "props": {"map": "harbor_road", "spawn": "from_tavern"}},
            {"type": "warp", "x": 0, "y": 9, "props": {"map": "harbor_road", "spawn": "from_tavern"}},
            {"type": "warp", "x": 8, "y": 19, "props": {"map": "dusty_dunes", "spawn": "from_port"}},
            {"type": "warp", "x": 9, "y": 19, "props": {"map": "dusty_dunes", "spawn": "from_port"}},
            {"type": "blocker", "x": 8, "y": 18, "props": {"script": "dunes_road_not_yet", "if": "!clue_tavern"}},
            {"type": "blocker", "x": 9, "y": 18, "props": {"script": "dunes_road_not_yet", "if": "!clue_tavern"}},
            {"type": "inspect", "x": 18, "y": 8, "props": {"script": "tavern_sign"}},
            {"type": "inspect", "x": 33, "y": 4, "props": {"script": "jukebox"}},
            // The first-date spot: a table for two at the water's edge (Story 2026-12-18; was inside the tavern).
            {"type": "decor", "x": 18, "y": 12, "props": {"prop": "bar-table-candle", "look": "", "blocks": true}},
            {"type": "inspect", "x": 18, "y": 12, "props": {"script": "corner_table", "memory": "first_date"}},
            {"type": "inspect", "x": 17, "y": 12, "props": {"script": "corner_table"}}, // the near chair: he'd vanish behind it
            {"type": "npc", "x": 29, "y": 10, "props": {"npc": "genia", "facing": "south"}},
            {"type": "npc", "x": 9, "y": 7, "props": {"npc": "katia", "facing": "south"}},
            // Anastasia buys fish on the pier (VISITS in nastia.ts): the whole width of the quay, well before the table.
            ...col(7, 6, 17, "near_miss", {"script": "near_miss_2", "once": true, "group": "near_miss", "if": "!near_miss_2,!port_arrived"}),
            {"type": "npc", "x": 21, "y": 8, "props": {"npc": "fish_seller", "facing": "south"}},
            // The stack of crates they hide behind (drawn by portCrates in nastia.ts); always there.
            ...row(11, 13, 11, "crates", {}).map((o) => ({ ...o, type: 'decor' as const, props: { prop: 'port-crates', blocks: true } })),
            // Across the whole quay just before the pier: everyone passes here, and the scene plays at the table (STAGED in Overworld.ts).
            ...[6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((y) => ({ type: 'trigger' as const, x: 14, y, name: `port_arrival_${y}`, props: { script: 'port_arrival', once: true, group: 'port_arrival' } })),
            // The first date is part of that scene; a save from before it was gets it here.
            ...col(14, 6, 17, "first_date", recall("corner_table", "first_date", "port_arrived")),
            {"type": "inspect", "x": 20, "y": 8, "props": {"script": "port_lantern"}},
            {"type": "inspect", "x": 23, "y": 11, "props": {"script": "port_wind"}},
            {"type": "npc", "x": 33, "y": 12, "props": {"npc": "roei", "facing": "west"}},
        ]
    },
    {
        id: 'dusty_dunes',
        props: {"name": "dusty_dunes", "dialogue": "dusty_dunes", "background": "#3a2a14"},
        rows: [
            "oooooooo::oooooooooooooooooooo",
            "o:::::::::S::::::::::::::::::o",
            "o:::::::::::o::::::::::::::::o",
            "o:::oo:::::::o:::::::o:::::::o",
            "o::::::::::::o::::::::::o::::o",
            "o::::::y::::::::oo:::::::::::o",
            "o:::::::::::::::::::::::::y::o",
            "o::::::::::oo::::::::::::::::o",
            "o::o::::::::::::::::::oo:::::o",
            "o:::o:::::::::::::y::::::::::o",
            "o::::::::y:::::::::::::::oo::o",
            "o::::::::::::::::::::::::::::o",
            "oddddddddddddddddddddddddddddo",
            "oddddddddddddddddddddddddddddo",
            "o::::::::::::::::::::::::::::o",
            "o::::::::::::::::::o:::::::::o",
            "o:::::oo::::::o::::::::::::::o",
            "o:y::::o:::::::o:::::::y:::::o",
            "o:::::::::::y::::::::::::::::o",
            "o::::::::::::::::::::::::::::o",
            "oooooooooooooooooooooo:ooooooo",
            "o::::::::::::::::::::::::::::o",
            "o:::::::::::::RRRRR::::::::::o",
            "o::o::::::::::WWWWW:::::::o::o",
            "o:::::::::o:::WWDWW::::::::::o",
            "o::::y:::::::::y::::::::::::::",
            "o:::::::::::::::::::::::::::::",
            "oooooooooooooooooooooooooooooo",
        ],
        objects: [
            {"type": "spawn", "x": 8, "y": 1, "name": "from_port"},
            {"type": "spawn", "x": 28, "y": 25, "name": "from_oasis"},
            {"type": "warp", "x": 8, "y": 0, "props": {"map": "port_ashdod_tavern", "spawn": "from_dunes"}},
            {"type": "warp", "x": 9, "y": 0, "props": {"map": "port_ashdod_tavern", "spawn": "from_dunes"}},
            {"type": "warp", "x": 29, "y": 25, "props": {"map": "pizza_oasis", "spawn": "from_dunes"}},
            {"type": "warp", "x": 29, "y": 26, "props": {"map": "pizza_oasis", "spawn": "from_dunes"}},
            {"type": "inspect", "x": 10, "y": 1, "props": {"script": "dunes_sign"}},
            {"type": "inspect", "x": 7, "y": 5, "props": {"script": "cactus"}},
            {"type": "inspect", "x": 18, "y": 9, "props": {"script": "cactus"}},
            {"type": "inspect", "x": 12, "y": 18, "props": {"script": "cactus"}},
            {"type": "inspect", "x": 21, "y": 20, "props": {"script": "ruined_gate"}},
            {"type": "inspect", "x": 23, "y": 20, "props": {"script": "ruined_gate"}},
            ...row(22, 22, 21, "shadow", shadow(3, "exam_week_beaten,!clue_tower")),
            ...row(1, 28, 12, "wadi", {"script": "dry_river", "once": true, "group": "wadi"}),
            // The old ruined gate is the campus gate now: a stone sign beside it, Exam Week in it, the phone off the path.
            {"type": "decor", "x": 18, "y": 18, "props": {"prop": "sign-ben-gurion-university", "look": "", "blocks": true}},
            {"type": "inspect", "x": 17, "y": 18, "props": {"script": "bgu_sign"}},
            {"type": "inspect", "x": 18, "y": 18, "props": {"script": "bgu_sign"}},
            {"type": "inspect", "x": 19, "y": 18, "props": {"script": "bgu_sign"}},
            {"type": "decor", "x": 22, "y": 20, "props": {"prop": "arch-gate", "look": "", "blocks": false}},
            {"type": "foe", "x": 22, "y": 18, "name": "exam_week", "props": {"monster": "exam_week", "battle": "exam_week_fight", "script": "exam_week_encounter", "sentry": 5}},
            // The phone lies near the way in from the port, long before Exam Week. It rings as he leaves the entrance.
            {"type": "foe", "x": 11, "y": 6, "name": "night_siren", "props": {"monster": "night_siren", "battle": "night_siren_fight", "script": "midnight_sirens_encounter", "sentry": 2, "still": true}},
            ...ring(8, 1, 5, 30, 28, "alarm", meets("night_siren", "!beat_night_siren_fight,!exam_week_beaten,!clue_tower")),
        ]
    },
    {
        id: 'pizza_oasis',
        props: {"name": "pizza_oasis", "dialogue": "pizza_oasis", "background": "#3a2a14"},
        rows: [
            "oooooooooooooooooooooooooooo#o",
            "o:::::::::::::::::::P::::::##o",
            "o:::::::::P:::::::::::RRRRR##o",
            "o::nnnnnn:::l____x:P::WWWWW##o",
            "o::ccccccS:P:_____::l:WWDWW##o",
            "o::##::::::::_____l##########o",
            "o::##########################o",
            "oP:##x::::::.........::::::##o",
            "o::##::::......~......::::l##o",
            "o:S##l:::...~~~~~~~...:nnn:##o",
            "o::##:P:...~~~~~~~~~...ccc:##o",
            "#####:::..~~~~~~~~~~~..::::##o",
            "#####:::...~~~~~~~~~..P:::l##o",
            "o::##:::P...~~~~~~~...:::::##o",
            "oP:##RRR:......~......:RRR:##o",
            "o::##WWW::::.........::WWW:##o",
            "o:l##WWW:RRR:::.:::RRR:WWWl##o",
            "o::##WWW:WWW:P:::P:WWW:WWW:##o",
            "oP:##WDW:WDW:::l:::WDW:WDW:##o",
            "o::##########################o",
            "o::##########################o",
            "oooooooooooooooooooooooooooooo",
        ],
        objects: [
            {"type": "spawn", "x": 1, "y": 11, "name": "from_dunes"},
            {"type": "spawn", "x": 28, "y": 1, "name": "from_trail"},
            {"type": "warp", "x": 0, "y": 11, "props": {"map": "dusty_dunes", "spawn": "from_oasis"}},
            {"type": "warp", "x": 0, "y": 12, "props": {"map": "dusty_dunes", "spawn": "from_oasis"}},
            {"type": "warp", "x": 28, "y": 0, "props": {"map": "tower_trail", "spawn": "from_oasis"}},
            {"type": "blocker", "x": 28, "y": 0, "props": {"script": "tower_trail_not_yet", "if": "!clue_tower"}},
            {"type": "inspect", "x": 2, "y": 9, "props": {"script": "oasis_sign"}},
            {"type": "inspect", "x": 9, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 4, "y": 4, "props": {"script": "caldo_stall", "memory": "caldo"}},
            {"type": "inspect", "x": 3, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 5, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 6, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 7, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 8, "y": 4, "props": {"script": "caldo_stall"}},
            {"type": "inspect", "x": 15, "y": 8, "props": {"script": "palm_pond"}},
            {"type": "inspect", "x": 15, "y": 14, "props": {"script": "palm_pond"}},
            {"type": "inspect", "x": 10, "y": 11, "props": {"script": "palm_pond"}},
            {"type": "inspect", "x": 20, "y": 11, "props": {"script": "palm_pond"}},
            // The Grand Canyon mall (BUILDINGS in asciiMap.ts; its name is painted on). Gastro's clothing manager waits by the doors.
            {"type": "inspect", "x": 23, "y": 4, "props": {"script": "grand_canyon_sign"}},
            {"type": "inspect", "x": 24, "y": 4, "props": {"script": "grand_canyon_sign"}},
            {"type": "inspect", "x": 25, "y": 4, "props": {"script": "grand_canyon_sign"}},
            {"type": "foe", "x": 25, "y": 5, "name": "gastro", "props": {"monster": "manager_gastro", "battle": "gastro_fight", "script": "gastro_shift", "sentry": 4}},
            // Their first apartment, and the Water Lady's window in the same block (off the main path).
            {"type": "inspect", "x": 5, "y": 16, "props": {"script": "first_apartment", "memory": "our_first_apartment"}},
            {"type": "inspect", "x": 5, "y": 18, "props": {"script": "first_apartment"}},
            ...col(3, 1, 20, "apartment", recall("first_apartment", "our_first_apartment")),
            // Caldo: in front of the stall, or on the way past it.
            ...row(5, 9, 5, "caldo", recall("caldo_stall", "caldo")),
            ...col(10, 1, 20, "caldo", recall("caldo_stall", "caldo")),
            {"type": "foe", "x": 7, "y": 18, "name": "water_lady", "props": {"monster": "water_lady", "battle": "water_lady_fight", "script": "water_lady_porch", "sentry": 2, "window": true, "houseX": 6}},
            // ...and on the main path: after the second note, before Caldo. He's led to the alley under her window (STAGED).
            ...col(9, 1, 20, "water_lady", meets("water_lady", "!beat_water_lady_fight,!clue_tower")),
            // The band's stage: Johnny on drums, Eli on guitar, the amp with the first-show memory.
            {"type": "inspect", "x": 17, "y": 3, "props": {"script": "first_show", "memory": "first_show"}},
            // After Eli: from him to the mall everyone crosses this line.
            ...col(18, 1, 20, "first_show", recall("first_show", "first_show", "clue_tower")),
            // The second note: on every way out of the old street, so between the apartment and Caldo.
            ...row(1, 4, 11, "note_oasis", {"script": "anastasia_note_2", "once": true, "group": "note_oasis", "if": "photo_our_first_apartment"}),
            ...[12, 13, 19, 20].flatMap((y) => row(5, 5, y, "note_oasis", {"script": "anastasia_note_2", "once": true, "group": "note_oasis", "if": "photo_our_first_apartment"})),
            ...row(27, 28, 3, "shadow", shadow(4, "gastro_beaten,clue_tower,!red_dot_beaten")),
            // ...and for who goes round behind the mall.
            ...row(26, 26, 1, "shadow", shadow(4, "gastro_beaten,clue_tower,!red_dot_beaten")),
            // People on their way somewhere.
            {"type": "npc", "x": 12, "y": 19, "props": {"npc": "hiker", "facing": "east", "stroll": "20,19 10,19"}}, // the street by the stage is the trolley's (locals.ts)
            {"type": "npc", "x": 22, "y": 19, "props": {"npc": "elder", "facing": "west", "stroll": "6,20 25,20"}},
            {"type": "npc", "x": 27, "y": 9, "props": {"npc": "gate_guard", "facing": "south", "stroll": "27,18 27,8"}},
            {"type": "npc", "x": 15, "y": 3, "props": {"npc": "yonatan", "facing": "south"}},
            {"type": "npc", "x": 14, "y": 5, "props": {"npc": "eli", "facing": "south"}},
        ]
    },
    {
        id: 'tower_trail',
        props: {"name": "tower_trail", "dialogue": "tower_trail", "background": "#2a1a20"},
        rows: [
            "oooooooooooooooooooooooooooo",
            "oooooooooooooooooooooooooooo",
            "oooooooooooooooooooooooooooo",
            "oooooooooooooooooooooooooooo",
            "o:::::o::::::::::::yo:HHHHHo",
            "o:::o:::#########o::::HH#HHo",
            "o:::::::#:::::::##########:o",
            "o########::::::::::::::::::o",
            "o#:S:y::::::::y::::::o:::::o",
            "o#oooooooooooooooooooooooooo",
            "o#oooooooooooooooooooooooooo",
            "o#oooooooooooooooooooooooooo",
        ],
        objects: [
            {"type": "spawn", "x": 1, "y": 10, "name": "from_oasis"},
            {"type": "spawn", "x": 24, "y": 6, "name": "from_tower"},
            {"type": "warp", "x": 1, "y": 11, "props": {"map": "pizza_oasis", "spawn": "from_trail"}},
            {"type": "warp", "x": 24, "y": 5, "props": {"map": "crow_tower_1", "spawn": "from_trail"}},
            {"type": "inspect", "x": 3, "y": 8, "props": {"script": "trail_sign"}},
            {"type": "trigger", "x": 10, "y": 4, "name": "note_trail_4", "props": {"script": "anastasia_note_3", "once": true, "group": "note_trail"}},
            {"type": "trigger", "x": 10, "y": 5, "name": "note_trail_5", "props": {"script": "anastasia_note_3", "once": true, "group": "note_trail"}},
            {"type": "trigger", "x": 10, "y": 6, "name": "note_trail_6", "props": {"script": "anastasia_note_3", "once": true, "group": "note_trail"}},
            {"type": "trigger", "x": 10, "y": 7, "name": "note_trail_7", "props": {"script": "anastasia_note_3", "once": true, "group": "note_trail"}},
            {"type": "trigger", "x": 10, "y": 8, "name": "note_trail_8", "props": {"script": "anastasia_note_3", "once": true, "group": "note_trail"}},
            {"type": "foe", "x": 18, "y": 6, "name": "red_dot", "props": {"monster": "red_dot", "battle": "red_dot_fight", "script": "red_dot_encounter", "sentry": 4}},
        ]
    },
    {
        id: 'crow_tower_1',
        props: {"name": "crow_tower", "dialogue": "crow_tower", "background": "#140c10"},
        rows: [
            "HHHHHHHHHHHHHHHH",
            "Hmmmmmmmmmmmmm^H",
            "HmmmmmmmmmmmmmmH",
            "HmmhhmmmmmmmmmmH",
            "HmmhmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmhhmmmH",
            "HmmmmmmmmmmhmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmSmmmmmmmmH",
            "HHHHHHH^HHHHHHHH",
        ],
        objects: [
            {"type": "inspect", "x": 3, "y": 3, "props": {"script": "hoard_buttons"}},
            {"type": "inspect", "x": 4, "y": 3, "props": {"script": "hoard_buttons"}},
            {"type": "inspect", "x": 3, "y": 4, "props": {"script": "hoard_lanyard"}},
            {"type": "decor", "x": 3, "y": 4, "props": {"prop": "student-card", "look": "", "blocks": false, "lift": 14}},
            {"type": "inspect", "x": 10, "y": 6, "props": {"script": "hoard_spoons"}},
            {"type": "inspect", "x": 11, "y": 6, "props": {"script": "hoard_spoons"}},
            {"type": "inspect", "x": 11, "y": 7, "props": {"script": "hoard_coin"}},
            {"type": "decor", "x": 11, "y": 7, "props": {"prop": "coin", "look": "", "blocks": false, "lift": 14}},
            {"type": "warp", "x": 7, "y": 11, "props": {"map": "tower_trail", "spawn": "from_tower"}},
            {"type": "warp", "x": 14, "y": 1, "props": {"map": "crow_tower_2", "spawn": "from_below"}},
            {"type": "spawn", "x": 7, "y": 10, "name": "from_trail"},
            {"type": "spawn", "x": 13, "y": 1, "name": "from_above"},
            {"type": "inspect", "x": 6, "y": 10, "props": {"script": "tower_sign"}},
            // Her three notes, pinned to the wall on the way to the stairs.
            {"type": "decor", "x": 11, "y": 0, "props": {"prop": "pinned-notes", "look": "", "blocks": false, "lift": 9}},
            {"type": "inspect", "x": 11, "y": 0, "props": {"script": "tower_wall_notes"}},
            // He notices them by himself on the way: a ring round the stairs, once.
            ...([[10, 1], [10, 2], [10, 3], [10, 4], [11, 4], [12, 4], [13, 4], [14, 4]] as const).map(([x, y]) => ({ type: 'trigger' as const, x, y, name: `wall_notes_${x}_${y}`, props: { script: 'tower_wall_notes', once: true, group: 'wall_notes' } })),
            // One small thing from each stop (the coin and the student card are in the piles above).
            {"type": "decor", "x": 12, "y": 6, "props": {"prop": "hoard-candle-jar", "look": "", "blocks": true}},
            {"type": "inspect", "x": 12, "y": 6, "props": {"script": "hoard_candle"}},
            {"type": "decor", "x": 9, "y": 7, "props": {"prop": "hoard-wooden-spoon", "look": "", "blocks": false}},
            {"type": "decor", "x": 5, "y": 4, "props": {"prop": "hoard-sunglasses", "look": "", "blocks": false}},
        ]
    },
    {
        id: 'crow_tower_2',
        props: {"name": "crow_tower", "dialogue": "crow_tower", "background": "#140c10"},
        rows: [
            "HHHHHHHHHHHHHHHH",
            "H^mmmmmmmmmmmm^H",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmhhmmmmmH",
            "HmmmmmmmhmmmmmmH",
            "HmmmhhmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HHHHHHHHHHHHHHHH",
        ],
        objects: [
            {"type": "inspect", "x": 4, "y": 5, "props": {"script": "hoard_foil"}},
            {"type": "inspect", "x": 5, "y": 5, "props": {"script": "hoard_foil"}},
            {"type": "warp", "x": 14, "y": 1, "props": {"map": "crow_tower_1", "spawn": "from_above"}},
            {"type": "warp", "x": 1, "y": 1, "props": {"map": "crow_tower_3", "spawn": "from_below"}},
            {"type": "decor", "x": 11, "y": 0, "props": {"prop": "hoard-pizza-sign", "look": "", "blocks": false, "lift": 12}},
            {"type": "inspect", "x": 11, "y": 0, "props": {"script": "hoard_pizza_sign"}},
            {"type": "decor", "x": 7, "y": 0, "props": {"prop": "hoard-clipboard", "look": "", "blocks": false, "lift": 12}},
            {"type": "inspect", "x": 7, "y": 0, "props": {"script": "hoard_clipboard"}},
            {"type": "decor", "x": 11, "y": 5, "props": {"prop": "hoard-guitar-pick", "look": "", "blocks": true}},
            {"type": "inspect", "x": 11, "y": 5, "props": {"script": "hoard_pick"}},
            {"type": "spawn", "x": 13, "y": 1, "name": "from_below"},
            {"type": "spawn", "x": 2, "y": 1, "name": "from_above"},
        ]
    },
    {
        id: 'crow_tower_3',
        props: {"name": "crow_tower", "dialogue": "crow_tower", "background": "#140c10", "enter_script": "crow_king_throne", "enter_if": "!crow_king_beaten"},
        rows: [
            "HHHHHHHHHHHHHHHH",
            "H^mmmmmmQmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmMmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmhmmmmmmmmhmmH",
            "HmmmmmmmmmmmmmmH",
            "HmmmmmmmmmmmmmmH",
            "HHHHHHHHHHHHHHHH",
        ],
        objects: [
            {"type": "inspect", "x": 3, "y": 8, "props": {"script": "hoard_tv"}},
            {"type": "inspect", "x": 12, "y": 8, "props": {"script": "hoard_tv"}},
            {"type": "warp", "x": 1, "y": 1, "props": {"map": "crow_tower_2", "spawn": "from_above"}},
            {"type": "inspect", "x": 11, "y": 3, "props": {"script": "crown_mirror"}},
            {"type": "decor", "x": 9, "y": 1, "props": {"prop": "laser-pointer", "look": "", "blocks": true}},
            {"type": "inspect", "x": 9, "y": 1, "props": {"script": "hoard_laser"}},
            {"type": "npc", "x": 8, "y": 2, "props": {"npc": "crow_king", "facing": "south"}},
            {"type": "spawn", "x": 2, "y": 1, "name": "from_below"},
        ]
    },
];

export const WORLD_MAP_IDS = WORLD_MAPS.map((m) => m.id);

export function worldMapJson(id: string): object {
    const map = WORLD_MAPS.find((m) => m.id === id);
    if (!map) throw new Error(`unknown map ${id}`);
    const built = withCars(withDecor(HOUSES_AS_OBJECTS ? { ...map, rows: reshapeHouses(map.rows, BUILDINGS[map.id]) } : map));
    // After the decor, so the cottage looks the same as before.
    return toTiledJson(id === HER_MAP ? { ...built, objects: [...built.objects, ...HER_THINGS] } : built);
}

/**
 * Outdoor houses drawn as Assets' house objects (Netanel via Main, 2026-12-18: option b). false = the houses
 * exactly as the rows above draw them. The rows are left untouched; this reshapes them when the map loads.
 */
export const HOUSES_AS_OBJECTS = true;
const HOUSE_W = 3;
const HOUSE_H = 3;

/**
 * Every outdoor house (a group of W/R/D that has a roof; rooms seen from inside have none) becomes a row of
 * 3×3 houses (roof, wall, wall with the door in the middle) standing on its old bottom edge: one per 3 tiles of
 * width, spread across it. Freed cells take the ground in front of the house. New house cells are a subset of
 * the old ones, so nobody and nothing ends up inside a wall. Doors in these houses are not exits.
 */
export function reshapeHouses(rows: string[], buildings: Building[] = []): string[] {
    const grid = rows.map((r) => [...r]);
    const h = grid.length;
    const w = grid[0].length;
    const isHouse = (c: string) => c === 'W' || c === 'R' || c === 'D';
    const seen = new Set<number>();
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            if (!isHouse(grid[y][x]) || seen.has(y * w + x)) continue;
            const cells: [number, number][] = [];
            const stack: [number, number][] = [[x, y]];
            seen.add(y * w + x);
            while (stack.length) {
                const [cx, cy] = stack.pop()!;
                cells.push([cx, cy]);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = cx + dx;
                    const ny = cy + dy;
                    if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen.has(ny * w + nx) || !isHouse(grid[ny][nx])) continue;
                    seen.add(ny * w + nx);
                    stack.push([nx, ny]);
                }
            }
            if (!cells.some(([cx, cy]) => grid[cy][cx] === 'R')) continue; // an interior: leave it
            const xs = cells.map((c) => c[0]);
            const ys = cells.map((c) => c[1]);
            const x0 = Math.min(...xs);
            const x1 = Math.max(...xs);
            const y1 = Math.max(...ys);
            if (buildings.some((o) => o.x0 === x0 && o.y1 === y1)) continue; // one big building: its rows are its footprint
            const width = x1 - x0 + 1;
            const n = Math.max(1, Math.floor(width / HOUSE_W));
            if (width < HOUSE_W || y1 - Math.min(...ys) + 1 < HOUSE_H) continue; // too small to reshape
            // The ground the house stands on: the most common non-house tile just below it.
            const below = y1 + 1 < h ? grid[y1 + 1].slice(x0, x1 + 1).filter((c) => !isHouse(c)) : [];
            const ground = below.sort((a, b) => below.filter((c) => c === b).length - below.filter((c) => c === a).length)[0] ?? '.';
            for (const [cx, cy] of cells) grid[cy][cx] = ground;
            for (let k = 0; k < n; k++) {
                const left = n === 1 ? x0 + Math.floor((width - HOUSE_W) / 2) : x0 + Math.round((k * (width - HOUSE_W)) / (n - 1));
                for (let dy = 0; dy < HOUSE_H; dy++)
                    for (let dx = 0; dx < HOUSE_W; dx++)
                        grid[y1 - HOUSE_H + 1 + dy][left + dx] = dy === 0 ? 'R' : dy === HOUSE_H - 1 && dx === 1 ? 'D' : 'W';
            }
        }
    return grid.map((r) => r.join(''));
}
