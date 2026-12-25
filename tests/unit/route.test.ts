import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

test('follows the hash; an unknown one is the app', async () => {
    const location = { hash: '#privacy' };
    let changed!: () => void;
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { addEventListener: (_: string, listener: () => void) => (changed = listener) });
    const { route } = await import('../../src/core/route');
    expect(route.value).toBe('privacy');
    for (const [hash, page] of [
        ['#help', 'help'],
        ['#licenses', 'licenses'],
        ['', 'app'],
        ['#imprint', 'app'],
        ['#constructor', 'app'],
    ]) {
        location.hash = hash!;
        changed();
        expect(route.value).toBe(page);
    }
});
