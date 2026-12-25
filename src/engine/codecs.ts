// Display names for the codec names of FFmpeg and Mediabunny; everything else is shown in capitals
const names: Record<string, string> = {
    h264: 'H.264',
    avc: 'H.264',
    hevc: 'H.265',
    h263: 'H.263',
    mpeg1video: 'MPEG-1',
    mpeg2video: 'MPEG-2',
    mpeg4: 'MPEG-4',
    msmpeg4v1: 'MS MPEG-4',
    msmpeg4v2: 'MS MPEG-4',
    msmpeg4v3: 'MS MPEG-4',
    vc1: 'VC-1',
    vp6f: 'VP6',
    mjpeg: 'Motion JPEG',
    dvvideo: 'DV',
    cinepak: 'Cinepak',
    indeo3: 'Indeo 3',
    indeo5: 'Indeo 5',
    svq3: 'Sorenson 3',
    rawvideo: 'RAW',
    prores: 'ProRes',
    opus: 'Opus',
    vorbis: 'Vorbis',
    ac3: 'AC-3',
    eac3: 'E-AC-3',
    truehd: 'TrueHD',
    wmav1: 'WMA',
    wmav2: 'WMA',
    wmapro: 'WMA Pro',
    ulaw: 'PCM',
    alaw: 'PCM',
};

/** "?" for everything that is no name, such as the numbers by which some containers identify a codec */
export function codecName(codec: unknown): string {
    if (typeof codec !== 'string') return '?';
    return /^pcm[-_]/.test(codec) ? 'PCM' : (names[codec] ?? codec.toUpperCase());
}
