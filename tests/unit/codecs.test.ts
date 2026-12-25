import { expect, test } from 'vitest';
import { codecName } from '../../src/engine/codecs';

test.each([
    ['h264', 'H.264'],
    ['avc', 'H.264'],
    ['pcm_s16le', 'PCM'],
    ['pcm-s16', 'PCM'],
    ['wmv2', 'WMV2'],
    // Identifiers of the container, for codecs that Mediabunny does not know
    ['alac', 'ALAC'],
    [129, '?'],
    [null, '?'],
])('%s is shown as %s', (codec, name) => {
    expect(codecName(codec)).toBe(name);
});
