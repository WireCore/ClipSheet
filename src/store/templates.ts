import { computed, shallowRef } from 'vue';
import { safeName } from '../core/filename';
import { PRESETS } from '../core/presets';
import { parseSettings, type Settings } from '../core/settings';
import {
    complete,
    exportTemplate,
    freeTitle,
    importTemplate,
    newId,
    parseTemplate,
    type Template,
} from '../core/templates';
import { pickTemplate } from '../files/intake';
import { download } from '../files/output';
import { t } from '../i18n';
import { kvAll, kvSet } from './kv';
import { usePictures } from './pictures';
import { useSettings } from './settings';

// An entry of its own for every template, so that no tab writes an old list over what another one has saved
const PREFIX = 'template:';

const { settings, presetId, apply } = useSettings();
const { pictures, use, taken } = usePictures();

/** The templates of the user by name */
const own = shallowRef<Template[]>([]);
const collator = new Intl.Collator(undefined, { numeric: true });
const show = (list: Template[]) => (own.value = list.sort((a, b) => collator.compare(a.name, b.name)));

const presetName = (id: string) => t(`template.${id}`);
/** Name of the chosen template */
const title = computed(() => {
    const id = presetId.value;
    if (PRESETS.some((preset) => preset.id === id)) return presetName(id!);
    return own.value.find((template) => template.id === id)?.name ?? t('editor.custom');
});

/** Reads the list again, because another tab may have changed it; without storage it stays as it is */
async function load() {
    try {
        show((await kvAll(PREFIX)).flatMap(([id, raw]) => parseTemplate(id, raw) ?? []));
    } catch {
        // Saving will say so
    }
}

/** Gives back the template with the name it got; rejects if it could not be stored */
async function add(template: Template): Promise<Template> {
    await load();
    const taken = [...PRESETS.map(({ id }) => presetName(id)), ...own.value.map(({ name }) => name)];
    const added = { ...template, name: freeTitle(template.name, taken) };
    const { id, ...content } = added;
    await kvSet(PREFIX + id, content);
    show([...own.value, added]);
    return added;
}

const templateOf = (name: string, settings: Settings, pictures: Pick<Template, 'image' | 'logo'>): Template =>
    complete({ id: newId(), name, settings, ...pictures });

/** The current settings with the pictures that belong to them, whatever changes while those are being read */
async function snapshot(name: string): Promise<Template> {
    const copy = parseSettings(settings);
    const { image = null, logo = null } = await taken();
    return templateOf(name, copy, { image, logo });
}

let saving = false;

async function save(name: string): Promise<string> {
    saving = true;
    try {
        const copy = await snapshot(name);
        const before = presetId.value;
        const added = await add(copy);
        // The dialog can be closed by now, and the settings changed
        const shown = (key: 'image' | 'logo') => (settings[key] && pictures[key]?.blob) || null;
        const now = templateOf(name, parseSettings(settings), { image: shown('image'), logo: shown('logo') });
        const same =
            now.image === copy.image &&
            now.logo === copy.logo &&
            JSON.stringify(now.settings) === JSON.stringify(copy.settings);
        if (same && presetId.value === before) presetId.value = added.id;
        return added.name;
    } finally {
        saving = false;
    }
}

/** Does nothing during `save`, which would otherwise store something else than the user saw */
function choose(id: string) {
    if (saving) return;
    const template = own.value.find((one) => one.id === id);
    apply(id, template?.settings);
    // Pictures that are switched off stay as they are, like with the built-in templates
    for (const key of ['image', 'logo'] as const) {
        const picture = template?.settings[key] && template[key];
        if (picture) use(key, picture);
    }
}

async function remove(id: string) {
    await kvSet(PREFIX + id, undefined);
    show(own.value.filter((template) => template.id !== id));
    if (presetId.value === id) presetId.value = null;
}

/** Writes what is chosen, or the current settings if they are the user's own; gives back the name */
async function exportCurrent(): Promise<string> {
    const template = own.value.find((one) => one.id === presetId.value) ?? (await snapshot(title.value));
    const json = await exportTemplate(template);
    void download(`${safeName(`clipsheet-${template.name}`)}.json`, new Blob([json], { type: 'application/json' }));
    return template.name;
}

/** Gives back the name, or nothing if the user cancels */
async function importFile(): Promise<string | undefined> {
    const file = await pickTemplate();
    return file && (await add(await importTemplate(file))).name;
}

export function useTemplates() {
    return { own, title, load, save, choose, remove, exportCurrent, importFile };
}
