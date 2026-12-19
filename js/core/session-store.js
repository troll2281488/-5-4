/**
 * Сессия на устройстве — только ник. Пароль не сохраняется (в отличие от старой версии,
 * которая кладёт пароль в localStorage).
 */
const KEY = 'dg2_session';

export function readSessionId() {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

export function writeSessionId(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* приватный режим: придётся войти снова */
  }
}

export function clearSessionId() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
