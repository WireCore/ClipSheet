import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { DEFAULTS } from '../../src/core/settings';

const KEY = 'clipsheet.settings';
let stored: Record<string, string>;
let page: EventTarget;
beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    stored = {};
    page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => stored[key] ?? null,
        setItem: vi.fn((key: string, value: string) => void (stored[key] = value)),
    });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});
async function start() {
    const { keepSettings, useSettings } = await import('../../src/store/settings');
    keepSettings();
    return useSettings();
}

test('brings back the settings and the chosen template', async () => {
    stored[KEY] = JSON.stringify({ settings: { cols: 5, rows: 99 }, template: 'mine' });
    const { settings, presetId } = await start();
    expect(settings).toEqual({ ...DEFAULTS, cols: 5, rows: 8 });
    expect(presetId.value).toBe('mine');
    // Reading alone writes nothing, which could be older than what another tab has written
    await vi.runAllTimersAsync();
    page.dispatchEvent(new Event('pagehide'));
    expect(localStorage.setItem).not.toHaveBeenCalled();
});

test.each(['', '{', 'null', '5', '[]', '{"settings":3,"template":"x"}', '{"template":"x"}'])(
    'damaged data %j leaves the defaults',
    async (value) => {
        stored[KEY] = value;
        const { settings, presetId } = await start();
        expect(settings).toEqual(DEFAULTS);
        expect(presetId.value).toBe('standard');
    }
);

test('bundles changes and writes the last one when the page is left', async () => {
    const { settings, presetId, change } = await start();
    for (let gap = 0; gap < 10; gap++) {
        change({ gap });
        await nextTick();
    }
    change({ fonts: { ...settings.fonts, label: { ...settings.fonts.label, size: 20 } } });
    await vi.runAllTimersAsync();
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stored[KEY]!)).toMatchObject({ settings: { gap: 9, fonts: { label: { size: 20 } } } });
    expect(JSON.parse(stored[KEY]!).template).toBeNull();
    change({ gap: 3 });
    presetId.value = 'mine';
    await nextTick();
    page.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(stored[KEY]!)).toMatchObject({ settings: { gap: 3 }, template: 'mine' });
    await vi.runAllTimersAsync();
    expect(localStorage.setItem).toHaveBeenCalledTimes(2);
});

test('works without storage and with a full one', async () => {
    vi.stubGlobal('localStorage', {
        getItem: () => null,
        setItem: () => {
            throw new DOMException('', 'QuotaExceededError');
        },
    });
    const { settings, change } = await start();
    change({ gap: 3 });
    await vi.runAllTimersAsync();
    expect(settings.gap).toBe(3);
    vi.stubGlobal('localStorage', undefined);
    vi.resetModules();
    expect((await start()).settings).toEqual(DEFAULTS);
});
