import { reactive, ref, type Ref } from 'vue';
import { PRESETS } from '../core/presets';
import { DEFAULTS, type Settings } from '../core/settings';

const settings = reactive(structuredClone(DEFAULTS));
/** null for settings of the user's own */
const presetId = ref<string | null>('standard');

function change(patch: Partial<Settings>) {
    Object.assign(settings, patch);
    presetId.value = null;
}

function apply(id: string) {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    Object.assign(settings, structuredClone(DEFAULTS), preset.patch);
    presetId.value = id;
}

export function useSettings(): {
    settings: Settings;
    presetId: Ref<string | null>;
    change(patch: Partial<Settings>): void;
    apply(id: string): void;
} {
    return { settings, presetId, change, apply };
}
