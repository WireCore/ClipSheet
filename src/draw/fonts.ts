// All subsets are bundled, but the browser only downloads the ones it needs
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/noto-sans-arabic/wght.css';
import '@fontsource-variable/noto-sans/wght.css';
import '@fontsource-variable/oswald/wght.css';
import '@fontsource-variable/schibsted-grotesk/wght.css';
import '@fontsource-variable/source-serif-4/wght.css';
import { ref } from 'vue';
import type { FontKey, FontStyle, Settings } from '../core/settings';
import { abortable } from '../engine/abortable';
import { ReadError } from '../engine/types';

const FAMILIES: Record<FontKey, string> = {
    mono: 'JetBrains Mono Variable',
    grotesk: 'Schibsted Grotesk Variable',
    noto: 'Noto Sans Variable',
    oswald: 'Oswald Variable',
    serif: 'Source Serif 4 Variable',
};

/** The value of `ctx.font` */
export const cssFont = ({ family, size, weight }: FontStyle) =>
    `${weight} ${size}px '${FAMILIES[family]}', 'Noto Sans Variable', 'Noto Sans Arabic Variable', system-ui`;

/** The file name is a heading: larger and bolder than the other values, and never monospaced */
export function nameStyle(s: Settings): FontStyle {
    const { value } = s.fonts;
    return { ...value, family: value.family === 'mono' ? 'grotesk' : value.family, size: value.size + 4, weight: 600 };
}

interface FontFile {
    url: string;
    family: string;
    look: FontFaceDescriptors;
    font: FontFace;
    /** While it is being fetched */
    request?: Promise<void>;
}
const files: FontFile[] = [];
/** Counts the files that were fetched here; a sheet that lacks a font can be drawn again */
export const arrived = ref(0);

/** The font rules of a style sheet; none if it is from elsewhere, for example of a browser extension, and unreadable */
function fontRules(sheet: CSSStyleSheet): CSSFontFaceRule[] {
    try {
        return [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule);
    } catch {
        return [];
    }
}

/** The address of the file in the `src` of a rule, or null if it is not one of the app */
function ownFile(src: string, base: string): string | null {
    try {
        const { href, origin } = new URL(/url\("?([^")]+)/.exec(src)![1]!, base);
        return origin === location.origin ? href : null;
    } catch {
        return null;
    }
}

/**
 * Turns the rules for the font files of the app into fonts of our own, which the browser still loads when it needs them.
 * A font of a rule could not be replaced after a failure, and Chromium forgets all of them when a rule changes.
 */
export function ownFonts() {
    const known = new Set<string>();
    for (const sheet of document.styleSheets)
        for (const rule of fontRules(sheet)) {
            const value = (name: string) => rule.style.getPropertyValue(name);
            const url = ownFile(value('src'), sheet.href ?? document.baseURI);
            if (!url) continue;
            sheet.deleteRule([...sheet.cssRules].indexOf(rule));
            // Some are there twice
            if (known.has(url)) continue;
            known.add(url);
            const family = value('font-family').replace(/["']/g, '');
            const look = {
                style: value('font-style'),
                weight: value('font-weight'),
                unicodeRange: value('unicode-range'),
                display: value('font-display') as FontDisplay,
            };
            const font = new FontFace(family, `url(${JSON.stringify(url)})`, look);
            document.fonts.add(font);
            files.push({ url, family, look, font });
        }
}

/** The browser never loads a font again that failed once, so a new one takes its place */
function fetchFont(file: FontFile): Promise<void> {
    const load = async () => {
        const response = await fetch(file.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const font = await new FontFace(file.family, await response.arrayBuffer(), file.look).load();
        document.fonts.add(font);
        document.fonts.delete(file.font);
        file.font = font;
        arrived.value++;
    };
    return (file.request ??= load().finally(() => (file.request = undefined)));
}

/** Loads every font file that is not there yet */
export const fontFiles = () =>
    files.map((file) => async () => {
        if (file.font.status !== 'loaded') await fetchFont(file);
    });

/** Loads the files of a font with the characters of `text`, also those that failed before */
async function load(style: FontStyle, text: string): Promise<void> {
    const wanted = () => document.fonts.load(cssFont(style), `${text}0123456789:`);
    try {
        await wanted();
    } catch {
        await Promise.allSettled(files.filter(({ font }) => font.status === 'error').map(fetchFont));
        await wanted();
    }
}

const stylesOf = (s: Settings) => [...Object.values(s.fonts), nameStyle(s)];

/** How long a preview waits */
const PATIENCE = 3000;
/** Fonts that took longer; nothing waits for them again until they are there */
const slow = new Set<FontKey>();

type Complete = boolean | null;

/**
 * Loads the files with the characters of `text`, which is everything that will be drawn except the time stamps, for a
 * preview. The next font in the list stands in for one that failed or is not there in time. Gives back whether all are
 * there, or null while some are still open; then `onLate` is called with the same whenever one of them arrives or fails.
 */
export async function loadFonts(s: Settings, text: string, onLate?: (complete: Complete) => void): Promise<Complete> {
    let waiting = true;
    let failed = false;
    const open = new Set(stylesOf(s));
    const complete = () => (failed ? false : open.size ? null : true);
    const start = async (style: FontStyle) => {
        const there = await load(style, text).then(
            () => true,
            () => false
        );
        open.delete(style);
        slow.delete(style.family);
        failed ||= !there;
        if (!waiting) onLate?.(complete());
    };
    const needed = [...open].flatMap((style) => {
        const known = slow.has(style.family);
        const loading = start(style);
        return known ? [] : [loading];
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
            for (const { family } of open) slow.add(family);
            resolve();
        }, PATIENCE);
    });
    await Promise.race([Promise.all(needed), timeout]);
    clearTimeout(timer);
    waiting = false;
    return complete();
}

/** The same for an image to be saved, which never gets another font: rejects if one is missing or takes too long */
export async function requireFonts(s: Settings, text: string, signal: AbortSignal): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), 10_000);
    });
    const all = Promise.all(stylesOf(s).map((style) => load(style, text)));
    try {
        await abortable(Promise.race([all, timeout]), signal);
    } catch (error) {
        signal.throwIfAborted();
        throw new ReadError('module', String(error));
    } finally {
        clearTimeout(timer);
    }
}
