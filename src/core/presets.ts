import type { Settings } from './settings';

/** Applying a preset means DEFAULTS plus its patch. The names are translated where they are shown. */
export const PRESETS: { id: 'standard' | 'dense' | 'images' | 'print'; patch: Partial<Settings> }[] = [
    { id: 'standard', patch: {} },
    { id: 'dense', patch: { cols: 6, rows: 7, header: false } },
    { id: 'images', patch: { cols: 3, rows: 3, stamp: false, header: false, format: 'png' } },
    { id: 'print', patch: { cols: 4, rows: 6, background: '#FFFFFF', format: 'png' } },
];
