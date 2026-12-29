import { registerPlugin } from '@capacitor/core';
import { isAndroid } from './platform.js';

const AppFiles = isAndroid ? registerPlugin('AppFiles') : null;

// Without the "data:…," in front
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Goes to Android's share sheet; in a browser on the PC it is a download
export async function saveFile(blob, filename) {
  if (AppFiles) return AppFiles.share({ name: filename, type: blob.type.split(';')[0], data: await blobToBase64(blob) });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const MAX_SIDE = 2560;

// Phone photos are far larger than any screen. Throws for a file that is not a picture.
export async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file).catch(() => { throw 'This picture can’t be opened'; });
  if (file.size < 2 * 1024 * 1024 || file.type === 'image/gif') return file;
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return blob && blob.size < file.size ? blob : file;
}
