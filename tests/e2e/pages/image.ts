import { importImage } from '../../../src/files/image';

/** The imported picture with its size, or the code of the error */
async function run(data: number[], type: string) {
    try {
        const blob = await importImage(new File([new Uint8Array(data)], 'picture', { type }));
        const bitmap = await createImageBitmap(blob);
        const { width, height } = bitmap;
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        /** Colors at the middle of the left, top, right and bottom, a tenth away from the edge */
        const colors = [
            [0.1, 0.5],
            [0.5, 0.1],
            [0.9, 0.5],
            [0.5, 0.9],
        ].map(([x, y]) => [...ctx.getImageData(Math.floor(x! * width), Math.floor(y! * height), 1, 1).data]);
        return { type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())], width, height, colors };
    } catch (error) {
        return (error as { code: string }).code;
    }
}

declare global {
    interface Window {
        importImage: typeof run;
    }
}
window.importImage = run;
