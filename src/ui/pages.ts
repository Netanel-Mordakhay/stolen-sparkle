import type Phaser from 'phaser';

/**
 * Splits a line that is too long for its text box into pages. Each page ends at the last sentence end that fits; a
 * sentence too long for one page breaks at a comma or dash, else between words. No page is left with one or two words.
 * `label` must already have the box's font size and wrap width; `max` = wrapped lines that fit (linesThatFit).
 * Used by the dialogue box; the Epilogue can use it the same way.
 */
export function pagesOf(label: Phaser.GameObjects.Text, text: string, max: number): string[] {
    return splitPages(text, (s) => label.getWrappedText(s).length <= max);
}

const FEWEST = 3;
// A full stop counts as a sentence end only when something like a new sentence follows ("uh… are you" goes on).
const SENTENCE = /[.!?…]+["'”’)\]]*$/;
const CLAUSE = /[,;:–—]["'”’)\]]*$/;

export function splitPages(text: string, fits: (s: string) => boolean): string[] {
    const words = text.trim().split(/\s+/);
    const pages: string[] = [];
    let at = 0;
    while (at < words.length) {
        const join = (end: number) => words.slice(at, end).join(' ');
        if (fits(join(words.length))) {
            pages.push(join(words.length));
            break;
        }
        let most = at + 1;
        while (most < words.length && fits(join(most + 1))) most++;
        // Where it may break: never leaving a scrap here or on the next page.
        const ends = Array.from({ length: most - at }, (_, i) => most - i).filter((e) => e - at >= FEWEST && words.length - e >= FEWEST);
        const sentence = ends.find((e) => SENTENCE.test(words[e - 1]) && !/^\p{Ll}/u.test(words[e]));
        // A comma only if the page is then at least half full.
        const clause = ends.find((e) => CLAUSE.test(words[e - 1]) && e - at >= (most - at) / 2);
        const end = sentence ?? clause ?? ends[0] ?? most;
        pages.push(join(end));
        at = end;
    }
    return pages;
}
