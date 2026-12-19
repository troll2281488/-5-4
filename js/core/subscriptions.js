/**
 * Менеджер подписок Firebase. Каждая подписка регистрируется по ключу,
 * повторная регистрация заменяет старую (с off()). clear() снимает всё
 * при смене чата, выходе из аккаунта или закрытии карты.
 */
const active = new Map();

export const subs = {
  set(key, unsubscribe) {
    this.remove(key);
    active.set(key, unsubscribe);
  },
  has(key) {
    return active.has(key);
  },
  keys() {
    return [...active.keys()];
  },
  remove(key) {
    const off = active.get(key);
    if (off) {
      try { off(); } catch (err) { console.warn('[subs] off failed', key, err); }
      active.delete(key);
    }
  },
  clear() {
    for (const key of [...active.keys()]) this.remove(key);
  },
};
