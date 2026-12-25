import { importImage } from '../files/image';
import { cut, INVISIBLE } from './filename';
import { parseSettings, type Settings } from './settings';

export interface Template {
    id: string;
    name: string;
    settings: Settings;
    image: Blob | null;
    logo: Blob | null;
}

/** `export`: the file would be too large to be imported again */
export type TemplateErrorCode = 'foreign' | 'version' | 'picture' | 'tooLarge' | 'export';
export class TemplateError extends Error {
    code: TemplateErrorCode;
    constructor(code: TemplateErrorCode) {
        super(code);
        this.code = code;
    }
}

const APP = 'clipsheet';
const VERSION = 1;
const MAX_FILE = 20 * 1024 * 1024;
/** Bytes, with room for a number */
const MAX_NAME = 200;

/** One line without invisible characters; '' if nothing is left or it is no text */
export function cleanName(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const line = raw.replace(/[\s\p{Cc}\p{Cs}]+/gu, ' ').replace(INVISIBLE, '');
    return cut(line.trim(), MAX_NAME).trim();
}

/** The name, with a number if there is such a template */
export function freeTitle(name: string, taken: string[]): string {
    const fold = (text: string) => text.normalize().toLowerCase();
    const used = new Set(taken.map(fold));
    let free = name;
    for (let i = 2; used.has(fold(free)); i++) free = `${cut(name, MAX_NAME - 10)} (${i})`;
    return free;
}

/** Not `crypto.randomUUID`, which only exists on HTTPS pages */
export const newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-');

/** A template from the storage; null if it is damaged. Its pictures are checked when it is chosen. */
export function parseTemplate(id: string, raw: unknown): Template | null {
    const { name: rawName, settings, image, logo } = Object(raw) as Record<string, unknown>;
    const name = cleanName(rawName);
    if (!name) return null;
    const picture = (value: unknown) => (value instanceof Blob ? value : null);
    return { id, name, settings: parseSettings(settings), image: picture(image), logo: picture(logo) };
}

async function toBase64(blob: Blob | null): Promise<string | null> {
    if (!blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    // A call takes only so many arguments
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
}

async function fromBase64(value: unknown): Promise<Blob | null> {
    if (value === null || value === undefined) return null;
    try {
        if (typeof value !== 'string') throw new TypeError();
        const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
        return await importImage(new Blob([bytes], { type: 'image/png' }));
    } catch {
        throw new TemplateError('picture');
    }
}

/** The content of a file for `importTemplate` */
export async function exportTemplate({ name, settings, image, logo }: Template): Promise<string> {
    const pictures = { image: await toBase64(image), logo: await toBase64(logo) };
    const json = JSON.stringify({ app: APP, version: VERSION, name, settings, ...pictures });
    if (new Blob([json]).size > MAX_FILE) throw new TemplateError('export');
    return json;
}

/** Rejects with a TemplateError */
export async function importTemplate(json: Blob): Promise<Template> {
    if (json.size > MAX_FILE) throw new TemplateError('tooLarge');
    let raw: Record<string, unknown>;
    try {
        raw = Object(JSON.parse(await json.text()));
    } catch {
        throw new TemplateError('foreign');
    }
    if (raw.app !== APP) throw new TemplateError('foreign');
    if (raw.version !== VERSION) throw new TemplateError('version');
    const name = cleanName(raw.name);
    if (!name || !raw.settings || typeof raw.settings !== 'object') throw new TemplateError('foreign');
    return {
        id: newId(),
        name,
        settings: parseSettings(raw.settings),
        image: await fromBase64(raw.image),
        logo: await fromBase64(raw.logo),
    };
}
