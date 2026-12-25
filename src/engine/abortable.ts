/** Settles like `promise`, or rejects as soon as `signal` is aborted */
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
        const abort = () => reject(signal!.reason);
        if (signal?.aborted) abort();
        signal?.addEventListener('abort', abort);
        promise.then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort));
    });
}
