/**
 * Canvas size. The canvas is full HD so painted art (the title screen) stays sharp;
 * pixel-art scenes draw a 640×360 logical view and zoom their camera by PIXEL_ZOOM.
 */
export const GAME_WIDTH = 1920;
export const GAME_HEIGHT = 1080;
export const PIXEL_ZOOM = 3;
export const VIEW_WIDTH = GAME_WIDTH / PIXEL_ZOOM; // 640
export const VIEW_HEIGHT = GAME_HEIGHT / PIXEL_ZOOM; // 360

/** Prefix for everything the game stores in localStorage. */
export const STORAGE_PREFIX = 'stolen-sparkle.';
