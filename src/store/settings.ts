import { reactive, ref, watch, type Ref } from 'vue';
import { PRESETS } from '../core/presets';
import { DEFAULTS, parseSettings, type Settings } from '../core/settings';
import { localGet, localSet } from './kv';

const settings = reactive(structuredClone(DEFAULTS));
/** The chosen template, built in or own; null for settings of the user's own */
const presetId = ref<string | null>('standard');

function change(patch: Partial<Settings>) {
    Object.assign(settings, patch);
    presetId.value = null;
}

/** `own`: the settings of a template that is not built in */
function apply(id: string, own?: Settings) {
    const preset = PRESETS.find((p) => p.id === id);
    if (!own && !preset) return;
    Object.assign(settings, structuredClone(own ?? { ...DEFAULTS, ...preset!.patch }));
    presetId.value = id;
}

export function useSettings(): {
    settings: Settings;
    presetId: Ref<string | null>;
    change(patch: Partial<Settings>): void;
    apply(id: string, own?: Settings): void;
} {
    return { settings, presetId, change, apply };
}

/** Time in which changes are bundled, for example while a slider moves */
const DELAY = 300;

/** Brings back what was stored, at once, and stores every change from now on */
export function keepSettings() {
    try {
        const stored = JSON.parse(localGet('settings')!);
        if (stored?.settings && typeof stored.settings === 'object') {
            Object.assign(settings, parseSettings(stored.settings));
            presetId.value = typeof stored.template === 'string' ? stored.template : null;
        }
    } catch {
        // Damaged: the defaults stay
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    // Only what was changed here, because another tab may have written something newer
    const write = () => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        localSet('settings', JSON.stringify({ settings, template: presetId.value }));
    };
    watch(
        [settings, presetId],
        () => {
            clearTimeout(timer);
            timer = setTimeout(write, DELAY);
        },
        { deep: true }
    );
    window.addEventListener('pagehide', write);
    // Phones close a page in the background without any further event
    document.addEventListener('visibilitychange', write);
}
