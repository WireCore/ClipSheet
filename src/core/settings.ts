export type Pos9 = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
export type FontKey = 'mono' | 'grotesk' | 'noto' | 'oswald' | 'serif';
export interface FontStyle {
    family: FontKey;
    size: number;
    weight: 400 | 600 | 700;
    /** null = automatic */
    color: string | null;
    shadow: boolean;
}

/** Pixel values are meant at a width of 820 px and scale with the image */
export interface Settings {
    cols: number;
    rows: number;
    gap: number;
    padding: number;
    skipStart: number;
    skipEnd: number;
    avoidBlank: boolean;
    fixedSize: boolean;
    sizePreset: 'hd' | 'uhd' | 'a4l' | 'a4p' | 'square' | 'own';
    fixedWidth: number;
    fixedHeight: number;
    lockRatio: boolean;
    crop: 'auto' | '16:9' | '4:3' | '1:1' | '9:16';
    width: 1280 | 1920 | 3840;
    header: boolean;
    meta: Record<'name' | 'duration' | 'resolution' | 'codec' | 'size' | 'fps' | 'audio', boolean>;
    stamp: boolean;
    stampPos: Pos9;
    stampOffset: number;
    text: boolean;
    /** null = the word of the language, '' = none */
    textLabel: string | null;
    textValue: string;
    textPlace: 'header' | 'free';
    textPos: Pos9;
    fonts: Record<'label' | 'value' | 'stamp', FontStyle>;
    headerMinHeight: number;
    headerPadding: number;
    headerColor: string;
    headerOpacity: number;
    headerBorder: boolean;
    headerShadow: boolean;
    background: string;
    radius: number;
    image: boolean;
    imageFit: 'cover' | 'contain' | 'repeat';
    imagePos: Pos9;
    imageOpacity: number;
    logo: boolean;
    logoPos: Pos9;
    logoSize: number;
    logoOpacity: number;
    border: boolean;
    borderWidth: number;
    borderColor: string;
    frameBorder: boolean;
    frameBorderWidth: number;
    frameBorderColor: string;
    frameShadow: boolean;
    frameShadowOffset: number;
    frameShadowOpacity: number;
    frameOpacity: number;
    format: 'jpg' | 'png';
    quality: number;
    pattern: string;
    extMode: 'none' | 'video' | 'own';
    extOwn: string;
    existing: 'number' | 'overwrite';
    target: 'download' | 'beside' | 'folder';
    keepTree: boolean;
    singles: boolean;
}

const font = (): FontStyle => ({ family: 'mono', size: 11, weight: 400, color: null, shadow: false });

export const DEFAULTS: Settings = {
    cols: 4,
    rows: 5,
    gap: 6,
    padding: 14,
    skipStart: 0,
    skipEnd: 0,
    avoidBlank: true,
    fixedSize: false,
    sizePreset: 'hd',
    fixedWidth: 1920,
    fixedHeight: 1080,
    lockRatio: true,
    crop: 'auto',
    width: 1920,
    header: true,
    meta: { name: true, duration: true, resolution: true, codec: true, size: true, fps: false, audio: false },
    stamp: true,
    stampPos: 'br',
    stampOffset: 4,
    text: false,
    textLabel: null,
    textValue: '{name}, {date}',
    textPlace: 'header',
    textPos: 'bl',
    fonts: { label: font(), value: font(), stamp: font() },
    headerMinHeight: 0,
    headerPadding: 0,
    headerColor: '#2B2B2D',
    headerOpacity: 0,
    headerBorder: false,
    headerShadow: false,
    background: '#0B0B0B',
    radius: 0,
    image: false,
    imageFit: 'cover',
    imagePos: 'mc',
    imageOpacity: 60,
    logo: false,
    logoPos: 'br',
    logoSize: 18,
    logoOpacity: 90,
    border: false,
    borderWidth: 6,
    borderColor: '#FFB020',
    frameBorder: false,
    frameBorderWidth: 2,
    frameBorderColor: '#FFFFFF',
    frameShadow: false,
    frameShadowOffset: 4,
    frameShadowOpacity: 50,
    frameOpacity: 100,
    format: 'jpg',
    quality: 85,
    pattern: '{name}_{grid}',
    extMode: 'none',
    extOwn: 'preview',
    existing: 'number',
    target: 'download',
    keepTree: true,
    singles: false,
};

/** [min, max] of every number; `fontSize` is the size in `fonts` */
export const LIMITS = {
    cols: [1, 6],
    rows: [1, 8],
    gap: [0, 16],
    padding: [0, 60],
    skipStart: [0, 300],
    skipEnd: [0, 300],
    fixedWidth: [200, 16384],
    fixedHeight: [200, 16384],
    stampOffset: [0, 16],
    fontSize: [8, 24],
    headerMinHeight: [0, 120],
    headerPadding: [0, 24],
    headerOpacity: [0, 100],
    radius: [0, 24],
    imageOpacity: [0, 100],
    logoSize: [5, 50],
    logoOpacity: [0, 100],
    borderWidth: [1, 20],
    frameBorderWidth: [1, 8],
    frameShadowOffset: [0, 16],
    frameShadowOpacity: [0, 100],
    frameOpacity: [10, 100],
    quality: [30, 100],
} as const;

/** Width and height of the size presets */
export const SIZES: Record<Exclude<Settings['sizePreset'], 'own'>, [number, number]> = {
    hd: [1920, 1080],
    uhd: [3840, 2160],
    a4l: [3508, 2480],
    a4p: [2480, 3508],
    square: [2000, 2000],
};

export const POSITIONS: Pos9[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const FAMILIES: FontKey[] = ['mono', 'grotesk', 'noto', 'oswald', 'serif'];
const WEIGHTS: FontStyle['weight'][] = [400, 600, 700];
const CHOICES: { [K in keyof Settings]?: readonly Settings[K][] } = {
    sizePreset: ['hd', 'uhd', 'a4l', 'a4p', 'square', 'own'],
    crop: ['auto', '16:9', '4:3', '1:1', '9:16'],
    width: [1280, 1920, 3840],
    stampPos: POSITIONS,
    textPlace: ['header', 'free'],
    textPos: POSITIONS,
    imageFit: ['cover', 'contain', 'repeat'],
    imagePos: POSITIONS,
    logoPos: POSITIONS,
    format: ['jpg', 'png'],
    extMode: ['none', 'video', 'own'],
    existing: ['number', 'overwrite'],
    target: ['download', 'beside', 'folder'],
};
const COLORS = ['headerColor', 'background', 'borderColor', 'frameBorderColor'];
const TEXT_LENGTH = 500;

/** Own properties only, so that nothing comes from a prototype */
function get(source: unknown, key: string): unknown {
    if (typeof source !== 'object' || source === null || !Object.hasOwn(source, key)) return undefined;
    return (source as Record<string, unknown>)[key];
}

const oneOf = <T>(value: unknown, choices: readonly T[], fallback: T): T =>
    choices.includes(value as T) ? (value as T) : fallback;

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

const num = (value: unknown, [min, max]: readonly [number, number], fallback: number): number =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value as number))) : fallback;

function color<T extends string | null>(value: unknown, fallback: T): string | T {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : fallback;
}

function parseFont(raw: unknown, fallback: FontStyle): FontStyle {
    return {
        family: oneOf(get(raw, 'family'), FAMILIES, fallback.family),
        size: num(get(raw, 'size'), LIMITS.fontSize, fallback.size),
        weight: oneOf(get(raw, 'weight'), WEIGHTS, fallback.weight),
        color: color(get(raw, 'color'), fallback.color),
        shadow: flag(get(raw, 'shadow'), fallback.shadow),
    };
}

/** Settings from storage or an imported template: anything invalid becomes the default */
export function parseSettings(raw: unknown): Settings {
    const meta = get(raw, 'meta');
    const fonts = get(raw, 'fonts');
    const entries = Object.entries(DEFAULTS).map(([key, fallback]) => {
        const value = get(raw, key);
        if (key === 'meta')
            return [
                key,
                Object.fromEntries(
                    Object.entries(DEFAULTS.meta).map(([k, on]) => [k, flag(get(meta, k), on)])
                ) as Settings['meta'],
            ];
        if (key === 'fonts')
            return [
                key,
                Object.fromEntries(
                    Object.entries(DEFAULTS.fonts).map(([k, style]) => [k, parseFont(get(fonts, k), style)])
                ),
            ];
        const choices: readonly unknown[] | undefined = CHOICES[key as keyof Settings];
        if (choices) return [key, oneOf(value, choices, fallback)];
        if (key in LIMITS) return [key, num(value, LIMITS[key as keyof typeof LIMITS], fallback as number)];
        if (COLORS.includes(key)) return [key, color(value, fallback as string)];
        if (typeof fallback === 'boolean') return [key, flag(value, fallback)];
        // What is left are the text fields
        return [key, typeof value === 'string' ? value.slice(0, TEXT_LENGTH) : fallback];
    });
    return Object.fromEntries(entries) as Settings;
}
