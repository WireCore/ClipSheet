// All subsets are bundled, but the browser only downloads the ones it needs
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/noto-sans-arabic/wght.css';
import '@fontsource-variable/noto-sans/wght.css';
import '@fontsource-variable/oswald/wght.css';
import '@fontsource-variable/schibsted-grotesk/wght.css';
import '@fontsource-variable/source-serif-4/wght.css';
import type { FontKey, FontStyle, Settings } from '../core/settings';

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

/** Loads the font files that are not there yet. A rule is replaced, because its font is never loaded again if it failed. */
export function fontFiles(): (() => Promise<void>)[] {
    const rules = [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((rule) => rule instanceof CSSFontFaceRule);
    // The fonts of the rules, in the same order
    const fonts = [...document.fonts];
    return rules.map((rule, i) => async () => {
        if (fonts[i]!.status === 'loaded') return;
        const sheet = rule.parentStyleSheet!;
        const value = (name: string) => rule.style.getPropertyValue(name);
        const url = /url\("?([^")]+)/.exec(value('src'))![1]!;
        const response = await fetch(new URL(url, sheet.href!));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const font = new FontFace(value('font-family').replace(/["']/g, ''), await response.arrayBuffer(), {
            style: value('font-style'),
            weight: value('font-weight'),
            unicodeRange: value('unicode-range'),
        });
        document.fonts.add(await font.load());
        sheet.deleteRule([...sheet.cssRules].indexOf(rule));
    });
}

const PATIENCE = 3000;
/** Fonts that took longer; nothing waits for them again until they are there */
const slow = new Set<FontKey>();

/**
 * Loads the files with the characters of `text`, which is everything that will be drawn except the time stamps. A font
 * that cannot be loaded, or not in time, is replaced by the next one in the list. `onLate` is called when such a font
 * arrives after all.
 */
export async function loadFonts(s: Settings, text: string, onLate = () => {}): Promise<void> {
    let waiting = true;
    const open = new Set([...Object.values(s.fonts), nameStyle(s)]);
    const load = async (style: FontStyle) => {
        await document.fonts.load(cssFont(style), `${text}0123456789:`).catch(() => {});
        open.delete(style);
        slow.delete(style.family);
        if (!waiting) onLate();
    };
    const needed = [...open].flatMap((style) => {
        const known = slow.has(style.family);
        const loading = load(style);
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
}
