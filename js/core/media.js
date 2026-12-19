/**
 * Подготовка изображений перед отправкой: сжатие до 1600px по длинной стороне, JPEG 0.82.
 * GIF и уже маленькие файлы не трогаем, чтобы не испортить анимацию.
 */
const MAX_SIDE = 1600;
const QUALITY = 0.82;
const SKIP_UNDER = 300 * 1024;

export async function prepareImage(file) {
  if (file.type === 'image/gif' || file.size < SKIP_UNDER) {
    const dims = await readDimensions(file).catch(() => ({ width: 0, height: 0 }));
    return { blob: file, width: dims.width, height: dims.height, type: 'image' };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', QUALITY)
    );
    return { blob, width, height, type: 'image' };
  } catch {
    return { blob: file, width: 0, height: 0, type: 'image' };
  }
}

function readDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('not an image'));
    };
    img.src = url;
  });
}

export function fileKind(file) {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}
