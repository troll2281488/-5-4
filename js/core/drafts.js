/**
 * Черновики по чатам. Хранятся в localStorage: это только текст набранного,
 * без паролей и токенов. При выходе из аккаунта все черновики удаляются,
 * потому что устройство может быть общим.
 */
const PREFIX = 'dg2_draft:';

export function readAllDrafts() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) {
        const value = localStorage.getItem(key);
        if (value && value.trim()) out[key.slice(PREFIX.length)] = value;
      }
    }
  } catch {
    /* приватный режим */
  }
  return out;
}

export function writeDraft(chatId, text) {
  try {
    if (text && text.trim()) localStorage.setItem(PREFIX + chatId, text);
    else localStorage.removeItem(PREFIX + chatId);
  } catch {
    /* хранилище недоступно: черновик не сохранится, это не ошибка */
  }
}

export function removeAllDrafts() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}
