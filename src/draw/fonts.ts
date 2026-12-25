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

/**
 * Loads the files with the characters of `text`, which is everything that will be drawn except the time stamps. A font
 * that cannot be loaded is replaced by the next one in the list.
 */
export async function loadFonts(s: Settings, text: string): Promise<void> {
    const styles = [...Object.values(s.fonts), nameStyle(s)];
    await Promise.allSettled(styles.map((style) => document.fonts.load(cssFont(style), `${text}0123456789:`)));
}
