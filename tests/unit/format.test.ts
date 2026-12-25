import { describe, expect, it } from 'vitest';
import { bytes, clock, durationText } from '../../src/core/format';

describe('clock', () => {
    it('writes HH:MM:SS, rounded down', () => {
        expect(clock(2832)).toBe('00:47:12');
        expect(clock(59.999)).toBe('00:00:59');
        expect(clock(100 * 3600 + 61)).toBe('100:01:01');
        expect(clock(-1)).toBe('00:00:00');
        expect(clock(NaN)).toBe('00:00:00');
    });
});

describe('bytes', () => {
    // ICU separates number and unit with different kinds of spaces
    const text = (n: number, locale: string) => bytes(n, locale).replace(/\s/g, ' ');

    it('uses decimal units and the locale', () => {
        expect(text(2.8e9, 'de')).toBe('2,8 GB');
        expect(text(96e6, 'de')).toBe('96 MB');
        expect(text(5e6, 'en')).toBe('5.0 MB');
        expect(text(410_000, 'en')).toBe('410 kB');
        expect(text(500, 'en')).toBe('0.5 kB');
        expect(text(1.5e12, 'en')).toBe('1,500 GB');
        expect(text(2.8e9, 'fr')).toBe('2,8 Go');
        expect(text(2.8e9, 'ru')).toBe('2,8 ГБ');
    });

    it('rounds up into the next unit', () => {
        expect(text(999_700_000, 'en')).toBe('1.0 GB');
        expect(text(9_960_000, 'en')).toBe('10 MB');
    });
});

it('a duration has hours only from one hour on', () => {
    expect(durationText(2832)).toBe('47:12');
    expect(durationText(10)).toBe('00:10');
    expect(durationText(3599.9)).toBe('59:59');
    expect(durationText(3600)).toBe('01:00:00');
    expect(durationText(100 * 3600 + 61)).toBe('100:01:01');
});
