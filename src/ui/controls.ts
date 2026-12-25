import { LIMITS, type Settings } from '../core/settings';
import { t } from '../i18n';
import { useSettings } from '../store/settings';

const { settings, change } = useSettings();

export const px = (value: number) => t('unit.px', { value });
export const percent = (value: number) => t('unit.percent', { value });

/** Props of a slider for one of the numbers in the settings */
export const slider = (key: Exclude<keyof typeof LIMITS, 'fontSize'>) => ({
    modelValue: [settings[key]],
    min: LIMITS[key][0],
    max: LIMITS[key][1],
    classes: { label: 'text-sm', value: 'text-[13px]' },
    'onUpdate:modelValue': ([value]: number[]) => change({ [key]: value } as Partial<Settings>),
});
