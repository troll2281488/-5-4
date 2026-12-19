/**
 * Жизненный цикл сессии: профиль, присутствие, список чатов, сообщения.
 */
import { getFirebase, ref, get, set, onValue, onDisconnect, serverTimestamp } from '../core/firebase.js';
import { store } from '../core/store.js';
import { subs } from '../core/subscriptions.js';
import { readSessionId, clearSessionId } from '../core/session-store.js';
import { readCachedChats, clearCache } from '../core/idb.js';
import { readAllDrafts, removeAllDrafts } from '../core/drafts.js';
import { startChatIndex, ensureNotesChat } from './chats.js';
import { initMessages, disposeMessages } from './messages.js';

/** Вызывается при запуске: если сессия сохранена, входим без пароля. */
export async function initSession() {
  const id = readSessionId();
  if (!id) {
    store.set({ authStatus: 'signed-out' });
    return;
  }
  try {
    await startSession(id);
  } catch (err) {
    console.error('[session]', err);
    clearSessionId();
    store.set({ authStatus: 'signed-out', authError: 'Не удалось открыть сессию. Войдите снова.' });
  }
}

export async function startSession(id) {
  const { db } = getFirebase();
  const snap = await get(ref(db, `users/${id}`));
  const v = snap.val();
  if (!v || v.blocked) {
    clearSessionId();
    store.set({ authStatus: 'signed-out', authError: v ? 'Аккаунт заблокирован' : 'Аккаунт не найден' });
    return;
  }

  store.set({
    user: profileOf(id, v),
    authStatus: 'signed-in',
    authError: '',
    drafts: readAllDrafts(),
  });

  // Профиль следит за изменениями (аватар, имя, блокировки). Пароль в store не попадает.
  subs.set('self', onValue(ref(db, `users/${id}`), (s) => {
    const cur = s.val();
    if (!cur || store.get().user?.uid !== id) return;
    store.set({ user: profileOf(id, cur) });
  }));

  // Оффлайн-кэш: показываем сразу, живые данные придут следом.
  const cached = await readCachedChats(id);
  if (store.get().user?.uid !== id) return;
  if (cached.length) store.set({ chats: cached, loading: false });

  startPresence(id);
  startChatIndex(id);
  ensureNotesChat(id).catch((err) => console.warn('[notes]', err));
  initMessages();
}

function profileOf(id, v) {
  return {
    uid: id,
    username: id,
    displayName: v.name || id,
    bio: v.bio || '',
    avatar: v.avatar || id.slice(0, 2).toUpperCase(),
    avatarUrl: v.avatarUrl || null,
    blockedUsers: v.blockedUsers || {},
  };
}

/** Присутствие как в старой версии: users/{id}/status = online/offline, плюс lastSeen. */
function startPresence(id) {
  const { db } = getFirebase();
  const statusRef = ref(db, `users/${id}/status`);
  const lastSeenRef = ref(db, `users/${id}/lastSeen`);
  const off = onValue(ref(db, '.info/connected'), (snap) => {
    if (snap.val() !== true) return;
    onDisconnect(statusRef).set('offline').catch(() => {});
    onDisconnect(lastSeenRef).set(serverTimestamp()).catch(() => {});
    set(statusRef, 'online').catch(() => {});
  });
  subs.set('selfPresence', off);
}

export async function signOutUser() {
  const id = store.get().user?.uid;
  if (id) {
    const { db } = getFirebase();
    await set(ref(db, `users/${id}/status`), 'offline').catch(() => {});
    await set(ref(db, `users/${id}/lastSeen`), Date.now()).catch(() => {});
  }
  await endSession();
  clearSessionId();
  store.set({
    user: null,
    authStatus: 'signed-out',
    chats: [],
    presence: {},
    users: {},
    drafts: {},
    activeChatId: null,
    searchQuery: '',
    searchResults: null,
  });
}

export async function endSession() {
  disposeMessages();
  subs.clear();
  removeAllDrafts();
  await clearCache();
}
