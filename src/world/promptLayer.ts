import Phaser from 'phaser';
import { addButtonGlyph } from '../input/glyphs';

/**
 * The A button over what Sir Nati faces (round 3), drawn in the Hud scene so the 2.5D view's blur never touches it.
 * It shows only while the map asks for it every frame; a talk or a fight puts the Hud to sleep, and the prompt with it.
 * (Not a scene of its own: the pause menu opens only while nothing but the map and its Hud is running.)
 */
let box: Phaser.GameObjects.Container | null = null;
let asked = -1;

/** Shows the prompt at a screen position for this frame. */
export function showPrompt(game: Phaser.Game, x: number, y: number): void {
    const hud = game.scene.getScene('Hud');
    if (!hud?.sys.isActive()) return;
    if (!box?.active || box.scene !== hud) {
        // The glyph hides itself for touch, so the outer box is the one we show and hide.
        const made = hud.add.container(0, 0, [addButtonGlyph(hud, 0, 0, 'a', 48)]);
        const hide = () => made.setVisible(game.loop.frame - asked <= 1);
        hud.events.on(Phaser.Scenes.Events.PRE_RENDER, hide);
        made.once(Phaser.GameObjects.Events.DESTROY, () => hud.events.off(Phaser.Scenes.Events.PRE_RENDER, hide));
        box = made;
    }
    asked = game.loop.frame;
    box.setPosition(Math.round(x), Math.round(y)).setVisible(true);
}
