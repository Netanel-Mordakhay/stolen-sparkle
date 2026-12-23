/**
 * Phone or tablet: the finger is the main pointer. `?touch` (dev server only) forces it on a computer for testing.
 * Laptops with a touch screen are not phones: nothing in src/mobile/ changes for them.
 */
const forced = import.meta.env.DEV && new URLSearchParams(location.search).has('touch');

export const isPhone: boolean = forced || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

/** iPhone or iPad (an iPad calls itself a Mac). */
export const isApple: boolean = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
