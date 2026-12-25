import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../src/core/presets';
import { DEFAULTS, LIMITS, parseSettings } from '../../src/core/settings';

describe('parseSettings', () => {
    it('drops unknown keys, replaces wrong types and clamps numbers', () => {
        expect(parseSettings({ cols: 99, rows: 'x', evil: 1 })).toEqual({ ...DEFAULTS, cols: 6 });
        expect(parseSettings({ gap: -3, padding: 7.6, frameOpacity: 0, fixedWidth: 1 })).toEqual({
            ...DEFAULTS,
            gap: 0,
            padding: 8,
            frameOpacity: 10,
            fixedWidth: 200,
        });
        expect(parseSettings({ cols: NaN, rows: Infinity, gap: '3', header: 'no', width: 1000 })).toEqual(DEFAULTS);
    });

    it('clamps every number to its limits', () => {
        for (const [key, [min, max]] of Object.entries(LIMITS)) {
            if (key === 'fontSize') continue;
            expect(parseSettings({ [key]: -1e9 })).toHaveProperty(key, min);
            expect(parseSettings({ [key]: 1e9 })).toHaveProperty(key, max);
        }
    });

    it('keeps valid values', () => {
        const valid = {
            ...DEFAULTS,
            cols: 2,
            width: 3840 as const,
            crop: '9:16' as const,
            header: false,
            textValue: 'x',
            meta: { ...DEFAULTS.meta, fps: true },
            fonts: {
                ...DEFAULTS.fonts,
                stamp: { family: 'serif' as const, size: 20, weight: 700 as const, color: '#FFFFFF', shadow: true },
            },
        };
        expect(parseSettings(structuredClone(valid))).toEqual(valid);
    });

    it('checks colours, enums and text length', () => {
        expect(parseSettings({ background: '#abcdef' }).background).toBe('#ABCDEF');
        expect(parseSettings({ background: 'red', borderColor: '#FFF' })).toEqual(DEFAULTS);
        expect(parseSettings({ stampPos: 'xx', format: 'gif' })).toEqual(DEFAULTS);
        expect(parseSettings({ pattern: 'a'.repeat(600) }).pattern).toHaveLength(500);
        expect(parseSettings({ textLabel: 'a'.repeat(600) }).textLabel).toHaveLength(500);
    });

    it('tells an empty text label from the default one', () => {
        expect(DEFAULTS.textLabel).toBeNull();
        expect(parseSettings({ textLabel: '' }).textLabel).toBe('');
        for (const textLabel of [null, undefined, 1, {}]) expect(parseSettings({ textLabel }).textLabel).toBeNull();
    });

    it('survives wrong shapes', () => {
        for (const raw of [null, undefined, 1, 'x', [], { meta: null, fonts: [] }, { fonts: { label: 3 } }])
            expect(parseSettings(raw)).toEqual(DEFAULTS);
        expect(parseSettings({ fonts: { value: { size: 99, color: 5, family: 'comic' } } }).fonts.value).toEqual({
            ...DEFAULTS.fonts.value,
            size: 24,
        });
    });

    it('is not open to prototype pollution and shares nothing with the defaults', () => {
        const raw = JSON.parse('{"__proto__": {"cols": 1}, "meta": {"__proto__": {"name": false}}}');
        const s = parseSettings(raw);
        expect(s).toEqual(DEFAULTS);
        expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
        expect(parseSettings(Object.create({ cols: 1 }))).toEqual(DEFAULTS);
        s.meta.name = false;
        s.fonts.label.size = 20;
        expect(DEFAULTS.meta.name).toBe(true);
        expect(DEFAULTS.fonts.label.size).toBe(11);
    });
});

describe('PRESETS', () => {
    it('are the four of the design, and valid', () => {
        expect(PRESETS.map((p) => p.id)).toEqual(['standard', 'dense', 'images', 'print']);
        for (const { patch } of PRESETS)
            expect(parseSettings({ ...DEFAULTS, ...patch })).toEqual({ ...DEFAULTS, ...patch });
        expect(PRESETS.map((p) => p.patch)).toEqual([
            {},
            { cols: 6, rows: 7, header: false },
            { cols: 3, rows: 3, stamp: false, header: false, format: 'png' },
            { cols: 4, rows: 6, background: '#FFFFFF', format: 'png' },
        ]);
    });
});
