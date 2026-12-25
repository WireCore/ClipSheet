/** HH:MM:SS, rounded down to whole seconds */
export function clock(seconds: number): string {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    return [total / 3600, (total / 60) % 60, total % 60]
        .map((part) => String(Math.floor(part)).padStart(2, '0'))
        .join(':');
}

/** The length of a video; hours only from one hour on */
export const durationText = (seconds: number) => clock(seconds).replace(/^00:/, '');

/** A file size in decimal units, with one decimal below 10 */
export function bytes(n: number, locale: string): string {
    const units = ['kilobyte', 'megabyte', 'gigabyte'];
    let value = n / 1000;
    let unit = 0;
    while (Math.round(value) >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit++;
    }
    const digits = Math.round(value * 10) < 100 ? 1 : 0;
    const format = new Intl.NumberFormat(locale, {
        style: 'unit',
        unit: units[unit],
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
    return format.format(value);
}
