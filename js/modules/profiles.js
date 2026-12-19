/**
 * Поиск пользователей по нику. Ключи в users — это ники, поэтому ищем префиксом по ключу.
 * Выборка ограничена 20 результатами.
 */
import { getFirebase, ref, get, query, orderByKey, startAt, endAt, limitToFirst } from '../core/firebase.js';
import { store } from '../core/store.js';
import { showToast } from '../ui/toast.js';

const DEBOUNCE_MS = 250;
let timer = null;
let seq = 0;

export function runUserSearch(rawTerm) {
  const term = rawTerm.trim();
  clearTimeout(timer);
  store.set({ searchQuery: rawTerm });

  if (term.length < 2) {
    seq++;
    store.set({ searchResults: null, searchLoading: false });
    return;
  }

  store.set({ searchLoading: true });
  const current = ++seq;
  timer = setTimeout(async () => {
    try {
      const results = await searchUsers(term);
      if (current !== seq) return;
      store.set({ searchResults: results, searchLoading: false });
    } catch (err) {
      console.error('[search]', err);
      if (current !== seq) return;
      store.set({ searchResults: [], searchLoading: false });
      showToast('Поиск временно недоступен', 'error');
    }
  }, DEBOUNCE_MS);
}

export async function searchUsers(term) {
  const me = store.get().user;
  const { db } = getFirebase();
  const snap = await get(
    query(ref(db, 'users'), orderByKey(), startAt(term), endAt(term + '\uf8ff'), limitToFirst(20))
  );
  const out = [];
  snap.forEach((child) => {
    if (child.key === me?.uid) return;
    const v = child.val() || {};
    out.push({
      uid: child.key,
      username: child.key,
      displayName: v.name || child.key,
      avatar: v.avatar || child.key.slice(0, 2).toUpperCase(),
      lastSeen: v.lastSeen || 0,
    });
  });
  return out;
}
