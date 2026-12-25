import { computed, shallowRef } from 'vue';
import { safeName } from '../core/filename';
import { PRESETS } from '../core/presets';
import { parseSettings } from '../core/settings';
import { exportTemplate, freeTitle, importTemplate, newId, parseTemplate, type Template } from '../core/templates';
import { pickTemplate } from '../files/intake';
import { download } from '../files/output';
import { t } from '../i18n';
import { kvAll, kvSet } from './kv';
import { usePictures } from './pictures';
import { useSettings } from './settings';

// An entry of its own for every template, so that no tab writes an old list over what another one has saved
const PREFIX = 'template:';

const { settings, presetId, apply } = useSettings();
const { pictures, use, settled } = usePictures();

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

/** A copy of the current settings with the pictures that they show */
async function snapshot(name: string): Promise<Template> {
    const copy = parseSettings(settings);
    await settled();
    const picture = (key: 'image' | 'logo') => (copy[key] && pictures[key]?.blob) || null;
    return { id: newId(), name, settings: copy, image: picture('image'), logo: picture('logo') };
}

async function save(name: string): Promise<string> {
    const added = await add(await snapshot(name));
    presetId.value = added.id;
    return added.name;
}

function choose(id: string) {
    const template = own.value.find((one) => one.id === id);
    apply(id, template?.settings);
    // Pictures that are switched off stay as they are, like with the built-in templates
    for (const key of ['image', 'logo'] as const) if (template?.settings[key]) use(key, template[key]);
}

async function remove(id: string) {
    await kvSet(PREFIX + id, undefined);
    show(own.value.filter((template) => template.id !== id));
    if (presetId.value === id) presetId.value = null;
}

/** Writes what is chosen, or the current settings if they are the user's own; gives back the name */
async function exportCurrent(): Promise<string> {
    const template = await snapshot(title.value);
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
