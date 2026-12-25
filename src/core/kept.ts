/** Files of the app by their address, so that they are there without a connection and after a new version is online */
const files = new Map<string, Blob>();

export const kept = (url: string) => files.get(url);

export async function keep(url: string): Promise<Blob> {
    const known = files.get(url);
    if (known) return known;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const file = await response.blob();
    files.set(url, file);
    return file;
}
