import { registerLocale, type Translations } from '@wirecore/wirelayer-vue';
import { ref } from 'vue';
import english from './en.json';

export const LANGS = [
    { code: 'de', name: 'Deutsch', dir: 'ltr' },
    { code: 'en', name: 'English', dir: 'ltr' },
    { code: 'ru', name: 'Русский', dir: 'ltr' },
    { code: 'fr', name: 'Français', dir: 'ltr' },
    { code: 'es', name: 'Español', dir: 'ltr' },
    { code: 'it', name: 'Italiano', dir: 'ltr' },
    { code: 'ar', name: 'العربية', dir: 'rtl' },
    { code: 'pt-BR', name: 'Português', dir: 'ltr' },
    { code: 'tr', name: 'Türkçe', dir: 'ltr' },
    { code: 'pl', name: 'Polski', dir: 'ltr' },
    { code: 'zh-CN', name: '简体中文', dir: 'ltr' },
] as const satisfies readonly { code: string; name: string; dir: 'ltr' | 'rtl' }[];

export type Lang = (typeof LANGS)[number]['code'];
type Messages = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;

// English is the fallback and always there; every other file is its own chunk
const files = import.meta.glob<Messages>(['./*.json', '!./en.json'], { import: 'default' });

/** The texts of the WireLayer components */
const components: Record<Exclude<Lang, 'en'>, () => Promise<Translations>> = {
    de: async () => (await import('@wirecore/wirelayer-vue/locales/de')).de,
    ru: async () => (await import('./wirelayer-ru')).ru,
    fr: async () => (await import('@wirecore/wirelayer-vue/locales/fr')).fr,
    es: async () => (await import('@wirecore/wirelayer-vue/locales/es')).es,
    it: async () => (await import('@wirecore/wirelayer-vue/locales/it')).it,
    ar: async () => (await import('@wirecore/wirelayer-vue/locales/ar')).ar,
    'pt-BR': async () => (await import('@wirecore/wirelayer-vue/locales/pt-BR')).ptBR,
    tr: async () => (await import('@wirecore/wirelayer-vue/locales/tr')).tr,
    pl: async () => (await import('@wirecore/wirelayer-vue/locales/pl')).pl,
    'zh-CN': async () => (await import('./wirelayer-zh-CN')).zhCN,
};

/** Loads the files of all languages; the browser keeps them for as long as the page is open */
export const languageFiles: (() => Promise<unknown>)[] = [...Object.values(files), ...Object.values(components)];

const messages: Partial<Record<Lang, Messages>> = { en: english };

/** Also the `locale` of WireLayer's LocaleProvider */
export const lang = ref<Lang>('en');
/** The language that was chosen but could not be loaded */
export const missing = ref<Lang | null>(null);

let requests = 0;

export async function setLang(wanted: Lang): Promise<void> {
    const request = ++requests;
    let next = wanted;
    if (next !== 'en') {
        try {
            const [texts, wirelayer] = await Promise.all([files[`./${next}.json`]!(), components[next]()]);
            messages[next] = texts;
            registerLocale(next, wirelayer);
        } catch {
            next = lang.value;
        }
    }
    if (request !== requests) return;
    missing.value = next === wanted ? null : wanted;
    lang.value = next;
    document.documentElement.lang = next;
    document.documentElement.dir = LANGS.find((l) => l.code === next)!.dir;
}

/** `{name}` is replaced by `params.name`; `params.count` chooses the plural form. `locale`: one that was loaded */
export function t(key: string, params: Record<string, string | number> = {}, locale = lang.value): string {
    let message = messages[locale]?.[key];
    if (message === undefined) {
        locale = 'en';
        message = messages.en![key];
    }
    if (message === undefined) return key;
    const form =
        typeof message === 'string'
            ? message
            : (message[new Intl.PluralRules(locale).select(Number(params.count))] ?? message.other!);
    return form.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
}

export type Translate = typeof t;

export function detectLang(navigatorLanguages: readonly string[]): Lang {
    for (const tag of navigatorLanguages) {
        const base = tag.split('-')[0]!.toLowerCase();
        const found = LANGS.find((l) => l.code.split('-')[0] === base);
        if (found) return found.code;
    }
    return 'en';
}
