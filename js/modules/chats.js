/**
 * Список чатов в формате старой версии: userChats/{uid}/{chatId}.
 *   type: 'private' | 'group' | 'notes'
 *   participants: { uid: true }, lastMessage, lastMessageTime, lastMessageSenderId, unreadCount
 * Новые поля (pinned, archived) добавлены рядом и старым приложением не используются.
 */
import { getFirebase, ref, get, update, onValue } from '../core/firebase.js';
import { store } from '../core/store.js';
import { subs } from '../core/subscriptions.js';
import { cacheChats } from '../core/idb.js';
import { showToast } from '../ui/toast.js';
import { formatPresence } from '../core/format.js';

const LOAD_TIMEOUT_MS = 8000;

export function directChatId(a, b) {
  return [a, b].sort().join('_');
}

export function notesChatId(uid) {
  return `notes_${uid}`;
}

export function compareChats(a, b) {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  return (b.lastAt || 0) - (a.lastAt || 0);
}

function mapChat(id, v, me) {
  const participants = v.participants || {};
  const type = v.type || 'private';
  return {
    id,
    type,
    name: v.name || '',
    participants,
    peerUid: type === 'private' ? Object.keys(participants).find((x) => x !== me) || null : null,
    lastText: v.lastMessage || '',
    lastAt: Number(v.lastMessageTime) || 0,
    lastSenderId: v.lastMessageSenderId || '',
    unread: Number(v.unreadCount) || 0,
    pinned: !!v.pinned,
    archived: !!v.archived,
  };
}

export function titleOf(chat, users) {
  if (chat.type === 'notes') return 'Избранное';
  if (chat.type === 'private') return users[chat.peerUid]?.name || chat.peerUid || 'Чат';
  return chat.name || 'Группа';
}

export function presenceText(user) {
  if (!user) return '';
  if (user.status === 'online') return 'в сети';
  return formatPresence(user.lastSeen);
}

export function startChatIndex(uid) {
  const { db } = getFirebase();

  const loadTimer = setTimeout(() => {
    if (store.get().loading) {
      store.set({ loading: false });
      showToast('Нет связи с сервером. Показаны сохранённые чаты.', 'error');
    }
  }, LOAD_TIMEOUT_MS);

  const off = onValue(
    ref(db, `userChats/${uid}`),
    (snap) => {
      clearTimeout(loadTimer);
      if (store.get().user?.uid !== uid) return;
      const raw = snap.val() || {};
      const chats = Object.entries(raw).map(([id, v]) => mapChat(id, v, uid)).sort(compareChats);
      store.set({ chats, loading: false });
      cacheChats(uid, chats);
      syncPeers(chats);
    },
    (err) => {
      clearTimeout(loadTimer);
      console.error('[chats]', err);
      store.set({ loading: false });
      showToast('Не удалось загрузить чаты', 'error');
    }
  );
  subs.set('chatIndex', off);
}

/** Следим за собеседниками: имя, аватар, статус. Из узла берём только безопасные поля. */
function syncPeers(chats) {
  const { db } = getFirebase();
  const wanted = new Set(chats.filter((c) => c.peerUid).map((c) => c.peerUid));

  for (const key of subs.keys()) {
    if (key.startsWith('peer:') && !wanted.has(key.slice(5))) subs.remove(key);
  }
  for (const uid of wanted) {
    const key = `peer:${uid}`;
    if (subs.has(key)) continue;
    const off = onValue(ref(db, `users/${uid}`), (snap) => {
      const v = snap.val() || {};
      const safe = {
        name: v.name || uid,
        avatar: v.avatar || uid.slice(0, 2).toUpperCase(),
        avatarUrl: v.avatarUrl || null,
        bio: v.bio || '',
        status: v.status || 'offline',
        lastSeen: Number(v.lastSeen) || 0,
        blockedUsers: v.blockedUsers || {},
      };
      store.set({
        users: { ...store.get().users, [uid]: safe },
        presence: { ...store.get().presence, [uid]: safe.status === 'online' ? Date.now() : safe.lastSeen },
      });
    });
    subs.set(key, off);
  }
}

/** Личные заметки «Избранное» — точно как в старой версии. */
export async function ensureNotesChat(uid) {
  const { db } = getFirebase();
  const id = notesChatId(uid);
  const existing = await get(ref(db, `userChats/${uid}/${id}`));
  if (existing.exists()) return;
  await update(ref(db), {
    [`userChats/${uid}/${id}`]: {
      id,
      type: 'notes',
      name: '⭐ Избранное',
      lastMessage: '',
      lastMessageTime: Date.now(),
      participants: {},
    },
  });
}

/** Открывает или создаёт личный чат. Пишет и комнату, и индексы обоих участников. */
export async function openDirectChat(peer) {
  const me = store.get().user;
  if (!me) throw new Error('Нужно войти в аккаунт');
  if (peer.uid === me.uid) throw new Error('Нельзя написать самому себе здесь');

  const { db } = getFirebase();
  const id = directChatId(me.uid, peer.uid);
  const existing = await get(ref(db, `userChats/${me.uid}/${id}`));
  if (existing.exists()) return id;

  const now = Date.now();
  const participants = { [me.uid]: true, [peer.uid]: true };
  const entry = { id, type: 'private', participants, lastMessage: '', lastMessageTime: now, unreadCount: 0 };
  await update(ref(db), {
    [`chats/${id}/id`]: id,
    [`chats/${id}/type`]: 'private',
    [`chats/${id}/participants`]: participants,
    [`chats/${id}/lastMessage`]: '',
    [`chats/${id}/lastMessageTime`]: now,
    [`userChats/${me.uid}/${id}`]: entry,
    [`userChats/${peer.uid}/${id}`]: entry,
  });
  return id;
}

/** Флаги в своём индексе. unread → unreadCount, как в старой версии. */
export async function updateChatFlags(chatId, patch) {
  const me = store.get().user;
  if (!me) return;
  const chats = store
    .get()
    .chats.map((c) => (c.id === chatId ? { ...c, ...patch } : c))
    .sort(compareChats);
  store.set({ chats });

  const dbPatch = {};
  for (const [key, value] of Object.entries(patch)) {
    dbPatch[key === 'unread' ? 'unreadCount' : key] = value;
  }
  const { db } = getFirebase();
  await update(ref(db, `userChats/${me.uid}/${chatId}`), dbPatch);
}
