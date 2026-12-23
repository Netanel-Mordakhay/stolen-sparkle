import Phaser from 'phaser';
import { hasFlag } from '../state/gameState';
import { EMOTES } from './lifeArt';
import { reducedMotion } from './feel';
import type { Actor } from './Actor';

/**
 * A small speech bubble over the people worth talking to (Netanel, 2026-12-19): family, friends and people of the story,
 * until he has talked to them. Never over background people. It steps aside for the button when he stands beside them, and
 * for every scene, so it can't cover a "!".
 */
export const TALK_SIGNS = {
    on: true,
    who: new Set(['natasha', 'albert', 'anatoli_bro', 'omer', 'fisher', 'anatoli', 'lena', 'genia', 'katia', 'roei', 'yonatan', 'eli'])
};
/** The "..." bubble of the emote sheet, fully open. */
const FRAME = 2 * 3 + 2;

interface Person {
    id: string;
    actor: Actor;
    def: { talk?: { say: string }[] };
}

export class TalkSigns {
    private readonly signs = new Map<string, Phaser.GameObjects.Image>();

    constructor(private readonly scene: Phaser.Scene) {}

    /** People with a bubble over them now (they show no other small emotes meanwhile). */
    has(id: string): boolean {
        return this.signs.has(id);
    }

    update(people: Person[], player: Actor, quiet: boolean): void {
        if (!TALK_SIGNS.on || !this.scene.textures.exists(EMOTES.key)) return;
        for (const p of people) {
            if (!TALK_SIGNS.who.has(p.id)) continue;
            const due = p.actor.sprite.visible && !p.def.talk?.some((r) => hasFlag(`heard_${r.say}`));
            let sign = this.signs.get(p.id);
            if (!due) {
                sign?.destroy();
                this.signs.delete(p.id);
                continue;
            }
            if (!sign) this.signs.set(p.id, (sign = this.scene.add.image(0, 0, EMOTES.key, FRAME).setOrigin(0.5, 1).setScale(1.25).setDepth(200000).setAlpha(0)));
            const s = p.actor.sprite;
            const bob = reducedMotion() ? 0 : Math.round(Math.sin(this.scene.time.now / 420 + p.actor.tx) * 1.2);
            sign.setPosition(Math.round(s.x + 9), Math.round(s.y - 41 + bob)).setData('groundY', s.y);
            const near = Math.abs(p.actor.tx - player.tx) + Math.abs(p.actor.ty - player.ty) <= 1;
            sign.setAlpha(Phaser.Math.Linear(sign.alpha, quiet || near ? 0 : 1, 0.2));
        }
    }

    destroy(): void {
        this.signs.forEach((s) => s.destroy());
        this.signs.clear();
    }
}
