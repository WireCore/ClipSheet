/** Black, white, single-coloured or almost so. `rgba` is a small version of the picture, e.g. 32 x 18. */
export function isBlank(rgba: Uint8ClampedArray): boolean {
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < rgba.length; i += 4) {
        const brightness = 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
        sum += brightness;
        squares += brightness * brightness;
    }
    const pixels = rgba.length / 4;
    const mean = sum / pixels;
    const deviation = Math.sqrt(Math.max(0, squares / pixels - mean * mean));
    return deviation < 5 || (mean < 16 && deviation < 8);
}
