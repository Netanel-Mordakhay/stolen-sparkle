import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { PHOTOS } from '../content/content';
import { t } from '../i18n/i18n';
import { addButtonGlyph } from '../input/glyphs';
import { addLabel } from './Label';

/** A memory shown large: the picture in a print frame with its caption, over everything (talks and the album). */
export function showMemory(scene: Phaser.Scene, id: string): Phaser.GameObjects.Container {
    const layer = scene.add.container(0, 0);
    layer.add(scene.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.7).setOrigin(0));

    // A white print frame, the picture inside, the caption on the frame's wide bottom edge.
    const picW = 880;
    const picH = 560;
    const frame = { w: picW + 48, h: picH + 190 };
    const fx = GAME_WIDTH / 2;
    const fy = GAME_HEIGHT / 2 + 20;
    const top = fy - frame.h / 2;
    layer.add(scene.add.rectangle(fx + 10, fy + 12, frame.w, frame.h, 0x000000, 0.35)); // shadow
    layer.add(scene.add.rectangle(fx, fy, frame.w, frame.h, 0xfbf7ee));
    const picY = top + 24 + picH / 2;
    const key = PHOTOS[id]?.image;
    if (key && scene.textures.exists(key)) {
        const img = scene.add.image(fx, picY, key);
        img.setScale(Math.min(picW / img.width, picH / img.height));
        layer.add(img);
    } else {
        // Placeholder until the real photo arrives: a soft sky and hills, so the layout reads.
        const bottom = picY + picH / 2;
        layer.add(scene.add.rectangle(fx, picY, picW, picH, 0x9cc3e6));
        layer.add(scene.add.circle(fx + 300, picY - 150, 50, 0xffe7a0));
        layer.add(scene.add.ellipse(fx - 180, bottom - 110, 520, 220, 0x6fa86a)); // hills, kept inside the picture
        layer.add(scene.add.ellipse(fx + 200, bottom - 90, 480, 180, 0x5b9657));
        layer.add(scene.add.rectangle(fx, bottom - 50, picW, 100, 0x5b9657));
    }
    const caption = addLabel(scene, fx, top + 24 + picH + 83, t(`photos.${id}`), 'body').setOrigin(0.5).setColor('#3a3226').setShadow(0, 0, '#000', 0).setWordWrapWidth(picW - 40).setAlign('center');
    // As narrow as it goes without another line, so the lines come out even and no word is left alone.
    const lines = caption.getWrappedText().length;
    for (let w = picW - 60; w > 300; w -= 20) {
        caption.setWordWrapWidth(w);
        if (caption.getWrappedText().length <= lines) continue;
        caption.setWordWrapWidth(w + 20);
        break;
    }
    layer.add(caption);
    // The title on a gold ribbon: nobody takes it for just another text box.
    const title = addLabel(scene, fx, top - 44, t('ui.memory_title'), 'menu').setOrigin(0.5).setColor('#3a2410').setFontSize(52).setShadow(0, 0, '#000', 0);
    const ribbon = scene.add.graphics();
    const rw = title.width / 2 + 70;
    ribbon.fillStyle(0xb9822a, 1).fillTriangle(fx - rw - 34, top - 72, fx - rw + 10, top - 72, fx - rw + 10, top - 4).fillTriangle(fx + rw + 34, top - 72, fx + rw - 10, top - 72, fx + rw - 10, top - 4);
    ribbon.fillStyle(0xf2b53c, 1).fillRect(fx - rw, top - 84, rw * 2, 80).fillStyle(0xffe09a, 1).fillRect(fx - rw, top - 84, rw * 2, 6);
    layer.add([ribbon, title]);
    const go = addButtonGlyph(scene, fx, top + frame.h + 46, 'a', 52);
    layer.add(scene.add.container(0, 0, go).setAlpha(0.9));

    layer.setAlpha(0);
    scene.tweens.add({ targets: layer, alpha: 1, duration: 350, ease: 'Cubic.easeOut' });
    return layer;
}
