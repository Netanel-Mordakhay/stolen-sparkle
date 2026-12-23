import Phaser from 'phaser';
import { hasFlag } from '../state/gameState';
import { pixelArt } from './nastia';

/**
 * Linux and his water bowl: the first fight, at home (docs/notes/plan-battle-look.md). The trigger is in worldMaps.ts, on
 * the only way to the cottage door; the party is placed by STAGED in Overworld.ts. Afterwards the floor stays wet, for
 * Anastasia too: the won fight's own flag says so, nothing else is saved.
 */
export const WATER_BOWL = { script: 'water_bowl', battle: 'water_bowl_fight', map: 'hadera_hearth', puddle: 'puddle', bowl: 'cat-bowl', empty: 'cat-bowl-low' };
export const floorIsWet = () => hasFlag(`beat_${WATER_BOWL.battle}`);

/** The bowl itself, on the floor at (4, 5). `art` as for the puddle. */
export function addBowl(scene: Phaser.Scene, art: string): Phaser.GameObjects.Image {
    const key = scene.textures.exists(art)
        ? art
        : pixelArt(scene, 'bowl-drawn', ['..dddddddddd..', '.dwwllwwwwwwd.', 'dcwwwwwwwwwwcd', 'dccccccccccccd', '.dbbbbbbbbbbd.', '.dbbbbbbbbbbd.', '..dddddddddd..'], { d: '#3a2a3c', w: '#6fb4dc', l: '#e4f6ff', c: '#e8e2d4', b: '#c2b8a6' });
    const ground = 5 * 32 + 22;
    return scene.add.image(4.5 * 32, ground, key).setOrigin(0.5, 1).setDepth(ground).setData('groundY', ground);
}

/** The puddle round the bowl, flat on the floor. `art`: Assets' picture; until it is there, a plain drawn one. */
export function addPuddle(scene: Phaser.Scene, art: string): Phaser.GameObjects.Image {
    const key = scene.textures.exists(art)
        ? art
        : pixelArt(
              scene,
              'puddle-drawn',
              [
                  '..........wwwwwwwwwwww..................',
                  '.....wwwwwbbbbbbbbbbbbwwwwwwww..........',
                  '...wwbbbbbbbbllllbbbbbbbbbbbbbwwww......',
                  '..wbbbbbllbbbbbbbbbbbbbbbbbbbbbbbbww....',
                  '.wbbbbbbbbbbbbbbbbbbbbbbbbllllbbbbbbw...',
                  'wbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbw..',
                  'wbbbbllllbbbbbbbbbbbbbbbbbbbbbbbbbbbbbw.',
                  '.wbbbbbbbbbbbbbbbllllllbbbbbbbbbbbbbbbw.',
                  '..wwbbbbbbbbbbbbbbbbbbbbbbbbbbllbbbbww..',
                  '....wwwbbbbbbbbbbbbbbbbbbbbbbbbbwww.....',
                  '.......wwwwbbbbbbbwwwwwbbbbwwwww........',
                  '...........wwwwwww.....wwww.............'
              ],
              { w: 'rgba(205,232,245,0.75)', b: 'rgba(96,160,205,0.6)', l: 'rgba(235,248,255,0.85)' }
          );
    return scene.add.image(4.9 * 32, 5.6 * 32, key).setDepth(1); // part of the ground in the 2.5D view
}
