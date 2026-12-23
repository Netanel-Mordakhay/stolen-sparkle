import Phaser from 'phaser';
import { initI18n } from '../i18n/i18n';
import { getSettings } from '../state/settings';
import { loadUiFont } from '../ui/fonts';
import { loadLoadingArt } from '../ui/loadingCats';

/** Loads the language and the UI font before anything draws text. */
export default class Boot extends Phaser.Scene {
    constructor() {
        super('Boot');
    }

    /** The loading screen's own small sprites (src/ui/loadingCats.ts). */
    preload(): void {
        loadLoadingArt(this);
    }

    create(): void {
        Promise.all([initI18n(getSettings().language), loadUiFont()]).then(() => this.scene.start('Preload'));
    }
}
