import { durationText } from './format';
import type { Settings } from './settings';

export interface NameParts {
    name: string;
    grid: string;
    date: string;
    duration: string;
}
type Labels = Record<keyof NameParts, string>;

/** What the placeholders stand for; the date is the local day */
export function nameParts(fileName: string, duration: number, { cols, rows }: Settings): NameParts {
    const now = new Date();
    return {
        name: fileName.slice(0, fileName.lastIndexOf('.')),
        grid: `${cols}x${rows}`,
        date: [now.getFullYear(), now.getMonth() + 1, now.getDate()]
            .map((part) => String(part).padStart(2, '0'))
            .join('-'),
        duration: durationText(duration),
    };
}

/** Replaces {name}, {grid}, {date} and {duration} */
export function fill(pattern: string, p: NameParts): string {
    return pattern.replace(/\{(name|grid|date|duration)\}/g, (_, key: keyof NameParts) => p[key]);
}

/** The placeholders of a pattern in the language of the user */
export const showVars = (pattern: string, labels: Labels) =>
    pattern.replace(/\{(name|grid|date|duration)\}/g, (_, key: keyof NameParts) => `{${labels[key]}}`);

/** The reverse of `showVars` */
export const readVars = (text: string, labels: Labels) =>
    text.replace(/\{([^{}]+)\}/g, (match, label: string) => {
        const found = Object.entries(labels).find(([, name]) => name.toLowerCase() === label.toLowerCase());
        return found ? `{${found[0]}}` : match;
    });

/** Format characters such as bidi controls are invisible; the two joiners belong to the text */
export const INVISIBLE = /(?![\u200c\u200d])\p{Cf}/gu;
const FORBIDDEN = /["*/:<>?\\|\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Noncharacter_Code_Point}]/gu;
/** Windows drops them at the end; at the start a dot hides the file elsewhere */
const ENDS = /^[\s.]+|[\s.]+$/g;
/** Devices on Windows, with any extension */
const RESERVED = /^(con|prn|aux|nul|clock\$|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])\s*(\.|$)/i;

/** One part of a path that Windows, macOS and Linux allow; may be empty */
export function safeName(text: string): string {
    const name = text.replace(INVISIBLE, '').replace(FORBIDDEN, '_').replace(ENDS, '');
    return RESERVED.test(name) ? `_${name}` : name;
}

/** The limit is 255 bytes, less the room for "_48", for numbers and for the ".crswap" of Chromium while it writes */
const MAX_BYTES = 230;
const MAX_EXTENSION = 100;
const size = (text: string) => new TextEncoder().encode(text).length;
const graphemes = new Intl.Segmenter();

/** At most `max` bytes, without cutting a character in two */
export function cut(text: string, max: number): string {
    let end = 0;
    let room = max;
    for (const { segment, index } of graphemes.segment(text)) {
        room -= size(segment);
        if (room < 0) break;
        end = index + segment.length;
    }
    return text.slice(0, end);
}

/** Name of the image file for a video */
export function outputName(s: Settings, p: NameParts, videoExt: string): string {
    const own = { none: '', video: videoExt, own: s.extOwn }[s.extMode];
    const extension = [cut(safeName(own), MAX_EXTENSION), s.format].map((part) => part && `.${part}`).join('');
    const text = safeName(fill(s.pattern, { ...p, duration: p.duration.replaceAll(':', '-') }));
    return (safeName(cut(text, MAX_BYTES - size(extension))) || '1') + extension;
}

/** Puts `suffix` before the extension */
export function withSuffix(name: string, suffix: string): string {
    const dot = name.lastIndexOf('.');
    return name.slice(0, dot) + suffix + name.slice(dot);
}

export function freeName(name: string, taken: (n: string) => boolean): string {
    let free = name;
    for (let i = 2; taken(free); i++) free = withSuffix(name, `_${i}`);
    return free;
}
