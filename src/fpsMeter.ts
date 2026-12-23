import Phaser from 'phaser';

/**
 * `?fps` in the address: a small frame-rate readout in the corner (works in the built game too, on any device).
 * Shows the average fps over the last second, the average and worst frame time, and the 2.5D quality level.
 */
export function installFpsMeter(game: Phaser.Game): void {
    if (!new URLSearchParams(location.search).has('fps')) return;
    const box = document.createElement('div');
    box.style.cssText =
        'position:fixed;left:6px;top:6px;z-index:9999;padding:4px 8px;font:12px/1.3 monospace;color:#d8ffd0;' +
        'background:rgba(0,0,0,.6);border-radius:4px;pointer-events:none;white-space:pre';
    document.body.appendChild(box);
    let frames: number[] = [];
    let last = performance.now();
    const tick = () => {
        const now = performance.now();
        frames.push(now - last);
        last = now;
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setInterval(() => {
        if (!frames.length) return;
        const total = frames.reduce((a, b) => a + b, 0);
        const worst = Math.max(...frames);
        const level = game.registry.get('depth25d.level');
        const lines = [`${Math.round((frames.length * 1000) / total)} fps`, `${(total / frames.length).toFixed(1)} ms avg, ${worst.toFixed(1)} worst`];
        if (level !== undefined) lines.push(`2.5D quality ${level}`);
        box.textContent = lines.join('\n');
        frames = [];
    }, 1000);
}
