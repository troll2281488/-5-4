/**
 * Загрузка медиа в Cloudinary через unsigned upload preset.
 * В клиенте только cloudName и имя preset — секретов нет.
 * В preset включить: авто-сжатие, лимиты размера, разрешённые форматы.
 */
export const CLOUDINARY = {
  cloudName: 'REPLACE_ME',
  uploadPreset: 'REPLACE_ME',
};

export const LIMITS = {
  image: 10 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
};

/**
 * Без Cloudinary файлы хранятся в самом сообщении как data URL (base64) —
 * так же, как работает старая версия. Лимит ниже, потому что файл целиком живёт в базе.
 */
export const INLINE_LIMIT = 3 * 1024 * 1024;

export function maxUploadSize(resourceType) {
  if (isCloudinaryConfigured()) return LIMITS[resourceType === 'video' ? 'video' : 'image'];
  return INLINE_LIMIT;
}

/** Единая точка загрузки: Cloudinary, если настроен, иначе inline. */
export async function uploadMedia(blob, opts = {}) {
  if (isCloudinaryConfigured()) return uploadToCloudinary(blob, opts);
  if (blob.size > INLINE_LIMIT) {
    throw new Error('Файл больше 3 МБ. Чтобы отправлять крупнее, укажите Cloudinary.');
  }
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(blob);
  });
  return { url, width: 0, height: 0, duration: opts.duration || 0 };
}

export function isCloudinaryConfigured() {
  return !String(CLOUDINARY.cloudName).includes('REPLACE_ME')
    && !String(CLOUDINARY.uploadPreset).includes('REPLACE_ME');
}

/**
 * resourceType: 'image' | 'video'. Аудио Cloudinary принимает как 'video'.
 * Возвращает { url, width, height, duration }.
 */
export function uploadToCloudinary(blob, { resourceType = 'image', filename = 'file', onProgress } = {}) {
  return new Promise((resolve, reject) => {
    if (!isCloudinaryConfigured()) {
      reject(new Error('Cloudinary не настроен: укажите cloudName и uploadPreset в js/core/cloudinary.js'));
      return;
    }
    const limit = LIMITS[resourceType === 'video' ? 'video' : 'image'];
    if (blob.size > limit) {
      reject(new Error('Файл слишком большой'));
      return;
    }

    const form = new FormData();
    form.append('file', blob, filename);
    form.append('upload_preset', CLOUDINARY.uploadPreset);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${CLOUDINARY.cloudName}/${resourceType}/upload`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ниже */ }
      if (xhr.status >= 200 && xhr.status < 300 && data?.secure_url) {
        resolve({
          url: data.secure_url,
          width: data.width || 0,
          height: data.height || 0,
          duration: data.duration || 0,
        });
      } else {
        reject(new Error('Не удалось загрузить файл'));
      }
    };
    xhr.onerror = () => reject(new Error('Нет сети. Файл отправится позже.'));
    xhr.send(form);
  });
}
