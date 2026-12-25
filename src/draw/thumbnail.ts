/** Twice the size at which the video list shows it */
export const THUMBNAIL = { width: 112, height: 64 };

/** The picture of a video in the list, as a data: URL, which needs no closing */
export function thumbnail(bitmap: ImageBitmap): string {
    const { width, height } = THUMBNAIL;
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const zoom = Math.max(width / bitmap.width, height / bitmap.height);
    const [w, h] = [bitmap.width * zoom, bitmap.height * zoom];
    canvas.getContext('2d')!.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
    return canvas.toDataURL('image/jpeg', 0.8);
}
