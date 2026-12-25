/** Files of the app by their address, so that they are there without a connection and after a new version is online */
const files = new Map<string, Blob>();

export const kept = (url: string) => files.get(url);

/**
 * Starts a worker from a file of the app. One with a normal URL would ignore the Content-Security-Policy of the page's
 * <meta> tag; one with a blob: URL inherits it.
 */
export function startKept(file: string): Worker {
    const code = kept(file) ?? `import ${JSON.stringify(file)}`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const worker = new Worker(url, { type: 'module' });
    // It has been loaded once the worker says something or failed
    for (const event of ['message', 'error'])
        worker.addEventListener(event, () => URL.revokeObjectURL(url), { once: true });
    return worker;
}

export async function keep(url: string): Promise<Blob> {
    const known = files.get(url);
    if (known) return known;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const file = await response.blob();
    files.set(url, file);
    return file;
}
