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
const MAX_FILE = 100 * 1024 * 1024;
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

/** A picture that is not there cannot be switched on: another one could be shown instead */
export function complete(template: Template): Template {
    const { settings, image, logo } = template;
    return {
        ...template,
        settings: { ...settings, image: settings.image && !!image, logo: settings.logo && !!logo },
    };
}

/** A template from the storage; null if it is damaged. Its pictures are checked when it is chosen. */
export function parseTemplate(id: string, raw: unknown): Template | null {
    const { name: rawName, settings, image, logo } = Object(raw) as Record<string, unknown>;
    const name = cleanName(rawName);
    if (!name) return null;
    const picture = (value: unknown) => (value instanceof Blob ? value : null);
    return complete({ id, name, settings: parseSettings(settings), image: picture(image), logo: picture(logo) });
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
        const text = atob(value);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        return await importImage(new Blob([bytes], { type: 'image/png' }));
    } catch {
        throw new TemplateError('picture');
    }
}

/** The content of a file for `importTemplate` */
export async function exportTemplate({ name, settings, image, logo }: Template): Promise<string> {
    const content = { app: APP, version: VERSION, name, settings, image: null, logo: null };
    // Known before anything is converted: base64 takes 4 characters for 3 bytes
    const length = (blob: Blob | null) => 4 * Math.ceil((blob?.size ?? 0) / 3);
    const size = new Blob([JSON.stringify(content)]).size + length(image) + length(logo);
    if (size > MAX_FILE) throw new TemplateError('export');
    return JSON.stringify({ ...content, image: await toBase64(image), logo: await toBase64(logo) });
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
    return complete({
        id: newId(),
        name,
        // Nobody would notice that a file from somebody else switches on overwriting
        settings: { ...parseSettings(raw.settings), existing: 'number' },
        image: await fromBase64(raw.image),
        logo: await fromBase64(raw.logo),
    });
}
