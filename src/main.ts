import Phaser from 'phaser';
import { installKeyboard, setInputMode } from './input/Controls';
import { installGamepad } from './input/Gamepad';
import { installMinimap } from './hud/minimap';
import { goHome, installWayOut } from './epilogue/gate';
import { installPause } from './scenes/Pause';
import { keepAwake } from './state/wakeLock';
import { GAME_HEIGHT, GAME_WIDTH } from './config';
import { installFpsMeter } from './fpsMeter';
import Boot from './scenes/Boot';
import Battle from './scenes/Battle';
import Dialogue from './scenes/Dialogue';
import Hud from './scenes/Hud';
import Overworld from './scenes/Overworld';
import Preload from './scenes/Preload';
import Title from './scenes/Title';
import Cinematic from './scenes/Cinematic';
import BattleTheatre from './scenes/BattleTheatre';
import BattleBook from './scenes/BattleBook';
import BattleDiorama from './scenes/BattleDiorama';
import BattleParty from './scenes/BattleParty';
import { isPhone } from './mobile/device';
import { countGraphicsMemory } from './mobile/devMemory';
import { freeCameraEffects, makeRenderTargetsLazy, rememberAttributes } from './mobile/memory';
import { fixAudioSupport, freeStoppedSounds, preferMp3 } from './mobile/safariSound';
import { installHold, keepSession } from './mobile/session';
import { followTurns, patchSideways } from './mobile/sideways';
import { tidyInTheDark } from './mobile/tidy';
import { patchTouch, quietBrowser } from './mobile/touch';

window.addEventListener('load', () => {
    installKeyboard();
    // Dev only: `?testloop` keeps the game running in a hidden tab (for automated checks in the preview pane).
    const testLoop = import.meta.env.DEV && new URLSearchParams(location.search).has('testloop');
    if (testLoop) countGraphicsMemory();
    freeCameraEffects();
    rememberAttributes();
    preferMp3();
    freeStoppedSounds();
    if (isPhone && !(import.meta.env.DEV && location.search.includes('fullbuffers'))) makeRenderTargetsLazy();
    // Phones only (src/mobile/): always sideways, finger-friendly taps. They change Phaser, so they come before the game.
    if (isPhone) {
        patchSideways();
        patchTouch();
        quietBrowser();
        tidyInTheDark();
        setInputMode('touch'); // prompts, until a key or a controller is used
    }
    const game = new Phaser.Game({
        type: Phaser.AUTO,
        width: GAME_WIDTH,
        height: GAME_HEIGHT,
        parent: 'game-container',
        backgroundColor: '#000000',
        // Painted art and text stay smooth; pixel-art textures switch to nearest filtering per texture (see Preload).
        antialias: true,
        scale: {
            mode: Phaser.Scale.FIT,
            autoCenter: Phaser.Scale.CENTER_BOTH,
            // Phones: the whole page goes fullscreen, so the turned game keeps its turn and its borders.
            ...(isPhone ? { fullscreenTarget: document.documentElement } : {})
        },
        input: isPhone ? { activePointers: 4, windowEvents: false, touch: { target: document.body } } : { activePointers: 3 },
        banner: false,
        callbacks: { preBoot: fixAudioSupport },
        // `&raf` keeps the browser's real frame timing (for measuring in a visible pane).
        fps: testLoop && !new URLSearchParams(location.search).has('raf') ? { forceSetTimeOut: true, target: 60 } : undefined,
        scene: [Boot, Preload, Title, Cinematic, Overworld, Dialogue, Battle, BattleTheatre, BattleBook, BattleDiorama, BattleParty, Hud]
    });
    installFpsMeter(game);
    installGamepad(game); // round 2 item 8 (Code-2): pads feed the same input layer
    installMinimap(game); // round 2 item 9 (Code-2): corner minimap + full map on X / M
    installPause(game); // Esc / P / Start / touch button
    installWayOut(game);
    if (isPhone) {
        followTurns(game);
        keepSession(game);
        installHold(() => goHome(game));
    }
    window.addEventListener('pointerdown', keepAwake, { once: true });
    window.addEventListener('keydown', keepAwake, { once: true });
    if (testLoop) {
        game.events.off(Phaser.Core.Events.HIDDEN);
        game.events.off(Phaser.Core.Events.BLUR);
        (window as unknown as { __game: Phaser.Game }).__game = game; // for inspecting from the preview's console
    }
});
