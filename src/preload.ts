import { watch } from 'vue';
import noticesUrl from '../THIRD_PARTY_NOTICES.md?url';
import { keep } from './core/kept';
import { fontFiles } from './draw/fonts';
import { encoderFile } from './draw/encoder';
import { workerFile } from './engine/client';
import { languageFiles } from './i18n';
import { busy } from './store/save';
import { useVideos } from './store/videos';

const { reading } = useVideos();

/** Resolves when nothing is being read or saved and the browser has nothing to do */
async function idle() {
    await new Promise<void>((resolve) => {
        const check = () => !reading.value && !busy.value;
        if (check()) return resolve();
        const stop = watch(check, () => {
            stop();
            resolve();
        });
    });
    // Safari does not have it
    await new Promise((resolve) => (window.requestIdleCallback ?? setTimeout)(resolve));
}

const savesData = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/** Loads what the app would only need later, so that it also works offline, except the large FFmpeg core */
export function startPreload() {
    const left = new Set([
        () => keep(workerFile()),
        () => keep(encoderFile()),
        ...fontFiles(),
        ...languageFiles,
        () => keep(noticesUrl),
    ]);
    const load = async () => {
        for (const file of left) {
            await idle();
            if (!navigator.onLine || savesData()) return;
            // What fails here is loaded when it is needed, or with the next connection
            await file().then(
                () => left.delete(file),
                () => {}
            );
        }
    };
    let last = load();
    window.addEventListener('online', () => (last = last.then(load)));
}
