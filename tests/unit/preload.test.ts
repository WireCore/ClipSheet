import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ref } from 'vue';

const app = { reading: ref(false), busy: ref(false) };
/** The files that were asked for, and those that cannot be loaded */
let asked: string[];
let broken: Set<string>;
let page: EventTarget;
const file = (name: string) => async () => {
    asked.push(name);
    if (broken.has(name)) throw new Error('offline');
};

beforeEach(() => {
    vi.resetModules();
    asked = [];
    broken = new Set();
    app.reading.value = app.busy.value = false;
    page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('navigator', { onLine: true });
    vi.doMock('../../src/core/kept', () => ({
        keep: (url: string) => file(/worker|encoder/.test(url) ? url : 'notices')(),
    }));
    vi.doMock('../../src/engine/client', () => ({ workerFile: () => 'worker' }));
    vi.doMock('../../src/draw/encoder', () => ({ encoderFile: () => 'encoder' }));
    vi.doMock('../../src/draw/fonts', () => ({ fontFiles: () => [file('font')] }));
    vi.doMock('../../src/i18n', () => ({ languageFiles: [file('de'), file('fr')] }));
    vi.doMock('../../src/store/save', () => ({ busy: app.busy }));
    vi.doMock('../../src/store/videos', () => ({ useVideos: () => ({ reading: app.reading }) }));
});
afterEach(() => vi.unstubAllGlobals());

const start = async () => (await import('../../src/preload')).startPreload();
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const online = () => page.dispatchEvent(new Event('online'));
const ALL = ['worker', 'encoder', 'font', 'de', 'fr', 'notices'];

test('loads one file after the other', async () => {
    let release!: () => void;
    vi.doMock('../../src/draw/fonts', () => ({
        fontFiles: () => [() => file('font')().then(() => new Promise<void>((resolve) => (release = resolve)))],
    }));
    await start();
    await settle();
    expect(asked).toEqual(['worker', 'encoder', 'font']);
    release();
    await settle();
    expect(asked).toEqual(ALL);
    online();
    await settle();
    expect(asked).toEqual(ALL);
});

test.each(['reading', 'busy'] as const)('waits while %s', async (what) => {
    app[what].value = true;
    await start();
    await settle();
    expect(asked).toEqual([]);
    app[what].value = false;
    await settle();
    expect(asked).toEqual(ALL);
});

test('goes on after a failure and tries only that file again', async () => {
    broken.add('font').add('fr');
    await start();
    await settle();
    expect(asked).toEqual(ALL);
    broken.clear();
    online();
    await settle();
    expect(asked.slice(ALL.length)).toEqual(['font', 'fr']);
});

test('asks for nothing without a connection or when data is to be saved', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await start();
    await settle();
    vi.stubGlobal('navigator', { onLine: true, connection: { saveData: true } });
    online();
    await settle();
    expect(asked).toEqual([]);
    vi.stubGlobal('navigator', { onLine: true });
    online();
    await settle();
    expect(asked).toEqual(ALL);
});
