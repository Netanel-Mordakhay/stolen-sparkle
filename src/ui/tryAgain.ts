import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { t } from '../i18n/i18n';
import { onInput } from '../input/Controls';
import { addLabel } from './Label';

/** A quiet dark page for when something didn't load: resolves when any button (or a tap) asks for another go. */
const KEY = 'TryAgain';

class TryAgainScene extends Phaser.Scene {
    constructor() {
        super(KEY);
    }

    create(data: { again: () => void }): void {
        this.scene.bringToTop();
        this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x0c0e1c).setOrigin(0);
        addLabel(this, GAME_WIDTH / 2, GAME_HEIGHT / 2, t('ui.try_again'), 'dialogue').setOrigin(0.5).setAlign('center').setWordWrapWidth(1300);
        let asked = false;
        const again = () => {
            if (asked) return;
            asked = true;
            this.scene.stop();
            data.again();
        };
        // Not the press that was still held when the page came up.
        this.time.delayedCall(400, () => {
            onInput(this, (action) => action && again());
            this.input.on(Phaser.Input.Events.POINTER_UP, again);
        });
    }
}

export function tryAgain(game: Phaser.Game): Promise<void> {
    if (!game.scene.getScene(KEY)) game.scene.add(KEY, TryAgainScene, false);
    return new Promise((again) => {
        game.scene.start(KEY, { again });
        game.scene.bringToTop(KEY);
    });
}
