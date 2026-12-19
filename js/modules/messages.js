/**
 * Сообщения в формате старой версии Don:
 *   messages/{chatId}/{id} = { senderId, senderName, timestamp, text?, stickerId?,
 *                              mediaType: 'photo'|'video'|'audio', mediaUrl, replyTo: {msgId, senderName, text} }
 *   pinned/{chatId} = { msgId, text, senderName, pinnedBy, ts }   — один закреп на чат
 *   readStates/{chatId}/{uid} = timestamp   — новое, старое приложение его не читает
 *   reactions, duration, waveform, forwarded — тоже новое, старое приложение их игнорирует
 *
 * Отправка с оффлайн-очередью: сообщение сразу видно, потом уходит. Повтор идемпотентен,
 * потому что ключ сообщения клиентский и уникальный.
 */
import {
  getFirebase,
  ref,
  get,
  set,
  update,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  query,
  orderByKey,
  endBefore,
  limitToLast,
  increment,
} from '../core/firebase.js';
import { store } from '../core/store.js';
import { subs } from '../core/subscriptions.js';
import { cacheMessages, readCachedMessages, putOutbox, deleteOutbox, listOutbox } from '../core/idb.js';
import { uploadMedia } from '../core/cloudinary.js';
import { previewOf } from '../core/markup.js';
import { showToast } from '../ui/toast.js';

const PAGE = 40;
const CACHE_LIMIT = 100;

let token = 0;
let activeChatId = null;
let serverMessages = new Map();   // id -> сообщение с сервера
const pending = new Map();        // id -> локальное сообщение до подтверждения
const outboxRunning = new Set();
let hiddenIds = new Set();        // «удалить у меня» — хранится на устройстве, как и раньше
let cacheTimer = null;

/* ---------- Идентификаторы ---------- */

export function makeMessageId() {
  const time = String(Date.now()).padStart(13, '0');
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${time}${rand}`;
}

function isCurrent(t, chatId) {
  return t === token && activeChatId === chatId && store.get().thread.chatId === chatId;
}

/* ---------- Преобразование из базы ---------- */

function arrayify(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((x) => x != null);
  return Object.keys(value).sort((a, b) => Number(a) - Number(b)).map((k) => value[k]);
}

/** Читает и старые сообщения, и новые: одно представление для интерфейса. */
export function normalize(id, v = {}) {
  const mediaType = v.mediaType || null;
  const kind = v.stickerId ? 'sticker' : mediaType === 'audio' ? 'voice' : mediaType ? 'media' : 'text';
  const attachments = v.mediaUrl
    ? [{
        type: mediaType === 'photo' ? 'image' : mediaType === 'audio' ? 'audio' : 'video',
        url: v.mediaUrl,
        width: v.width || 0,
        height: v.height || 0,
        duration: v.duration || 0,
      }]
    : [];
  return {
    id,
    senderId: v.senderId || '',
    senderName: v.senderName || '',
    createdAt: Number(v.timestamp) || 0,
    kind,
    text: v.text || '',
    stickerId: v.stickerId || null,
    attachments,
    duration: v.duration || 0,
    waveform: arrayify(v.waveform),
    replyTo: v.replyTo
      ? { id: v.replyTo.msgId, msgId: v.replyTo.msgId, senderName: v.replyTo.senderName || '', preview: v.replyTo.text || '' }
      : null,
    forwarded: v.forwarded || null,
    edited: !!v.edited,
    deletedForAll: false,
    reactions: v.reactions || {},
    status: 'sent',
  };
}

/* ---------- Лента ---------- */

function emptyThread(chatId) {
  return {
    chatId,
    messages: [],
    reads: {},
    pinned: null,
    hasMore: true,
    loadingOlder: false,
    reply: null,
    editing: null,
    selecting: false,
    selected: [],
    search: '',
    highlightId: null,
  };
}

function loadHidden(chatId) {
  try {
    return new Set(JSON.parse(localStorage.getItem(`dg2_hidden:${chatId}`) || '[]'));
  } catch {
    return new Set();
  }
}

function saveHidden(chatId) {
  try {
    localStorage.setItem(`dg2_hidden:${chatId}`, JSON.stringify([...hiddenIds]));
  } catch {
    /* ignore */
  }
}

export function closeThread() {
  token++;
  activeChatId = null;
  serverMessages = new Map();
  hiddenIds = new Set();
  for (const key of subs.keys()) {
    if (key.startsWith('thread:')) subs.remove(key);
  }
  store.set({ thread: emptyThread(null) });
}

export async function openThread(chatId) {
  closeThread();
  const t = ++token;
  activeChatId = chatId;
  hiddenIds = loadHidden(chatId);
  store.set({ thread: emptyThread(chatId) });

  const cached = await readCachedMessages(chatId);
  if (t !== token) return;
  for (const msg of cached) serverMessages.set(msg.id, normalize(msg.id, msg));
  if (cached.length) flush(t, chatId);

  const { db } = getFirebase();
  const q = query(ref(db, `messages/${chatId}`), orderByKey(), limitToLast(PAGE));
  const offs = [
    onChildAdded(q, (snap) => {
      if (!isCurrent(t, chatId)) return;
      serverMessages.set(snap.key, normalize(snap.key, snap.val()));
      flush(t, chatId);
    }),
    onChildChanged(q, (snap) => {
      if (!isCurrent(t, chatId)) return;
      serverMessages.set(snap.key, normalize(snap.key, snap.val()));
      flush(t, chatId);
    }),
    onChildRemoved(q, (snap) => {
      if (!isCurrent(t, chatId)) return;
      serverMessages.delete(snap.key);
      flush(t, chatId);
    }),
  ];
  subs.set('thread:messages', () => offs.forEach((off) => off()));

  subs.set('thread:reads', onValue(ref(db, `readStates/${chatId}`), (snap) => {
    if (!isCurrent(t, chatId)) return;
    store.set({ thread: { ...store.get().thread, reads: snap.val() || {} } });
  }));

  subs.set('thread:pinned', onValue(ref(db, `pinned/${chatId}`), (snap) => {
    if (!isCurrent(t, chatId)) return;
    store.set({ thread: { ...store.get().thread, pinned: snap.val() || null } });
  }));
}

function flush(t, chatId) {
  if (t !== token) return;
  const server = [...serverMessages.values()].filter((m) => !hiddenIds.has(m.id));
  const local = [...pending.values()].filter((m) => m.chatId === chatId && !serverMessages.has(m.id) && !hiddenIds.has(m.id));
  const messages = [...server, ...local].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  store.set({ thread: { ...store.get().thread, messages } });
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => cacheMessages(chatId, [...serverMessages.values()].slice(-CACHE_LIMIT)), 500);
}

export async function loadOlder() {
  const thread = store.get().thread;
  if (!thread.chatId || thread.loadingOlder || !thread.hasMore) return;
  const oldest = [...serverMessages.keys()].sort()[0];
  if (!oldest) return;

  const t = token;
  const chatId = thread.chatId;
  store.set({ thread: { ...thread, loadingOlder: true } });
  try {
    const { db } = getFirebase();
    const snap = await get(query(ref(db, `messages/${chatId}`), orderByKey(), endBefore(oldest), limitToLast(PAGE)));
    if (!isCurrent(t, chatId)) return;
    snap.forEach((child) => {
      serverMessages.set(child.key, normalize(child.key, child.val()));
    });
    store.set({ thread: { ...store.get().thread, loadingOlder: false, hasMore: snap.size >= PAGE } });
    flush(t, chatId);
  } catch (err) {
    console.error('[older]', err);
    if (isCurrent(t, chatId)) store.set({ thread: { ...store.get().thread, loadingOlder: false } });
    showToast('Не удалось загрузить старые сообщения', 'error');
  }
}

/* ---------- Отправка ---------- */

function isBlockedChat(chatId) {
  const s = store.get();
  const chat = s.chats.find((c) => c.id === chatId);
  if (!chat || chat.type !== 'private' || !chat.peerUid) return false;
  const peer = s.users[chat.peerUid];
  return !!(s.user?.blockedUsers?.[chat.peerUid] || peer?.blockedUsers?.[s.user.uid]);
}

function attachmentType(blobType) {
  return blobType === 'image' ? 'photo' : blobType === 'audio' ? 'audio' : 'video';
}

/** Формат записи, который понимает старое приложение. */
function buildPayload(me, fields, attachment) {
  const payload = {
    senderId: me.uid,
    senderName: me.displayName || me.uid,
    timestamp: Date.now(),
  };
  if (fields.text) payload.text = fields.text;
  if (fields.stickerId) payload.stickerId = fields.stickerId;
  if (attachment) {
    payload.mediaType = attachment.type === 'image' ? 'photo' : attachment.type === 'audio' ? 'audio' : 'video';
    if (attachment.url) payload.mediaUrl = attachment.url;
  }
  if (fields.duration) payload.duration = fields.duration;
  if (fields.waveform?.length) payload.waveform = fields.waveform;
  if (fields.replyTo) payload.replyTo = fields.replyTo;
  if (fields.forwarded) payload.forwarded = fields.forwarded;
  return payload;
}

/**
 * Единая точка отправки. fields: { text, stickerId, duration, waveform, replyTo, forwarded, attachments }.
 * blobs: [{ blob, type: 'image'|'video'|'audio', resourceType, duration }] — файлы, которые надо загрузить.
 */
export async function sendMessage(chatId, fields, blobs = null) {
  const me = store.get().user;
  if (!me) throw new Error('Нужно войти в аккаунт');
  if (isBlockedChat(chatId)) throw new Error('Сообщение нельзя отправить: один из вас заблокировал другого');

  const id = makeMessageId();
  const preview = blobs?.[0] ? { type: blobs[0].type, url: null } : fields.attachments?.[0] || null;
  const localPayload = buildPayload(me, fields, preview);
  const local = normalize(id, localPayload);
  local.chatId = chatId;
  local.status = 'pending';
  pending.set(id, local);
  if (activeChatId === chatId) flush(token, chatId);

  const item = {
    id,
    chatId,
    uid: me.uid,
    fields: stripEmpty(fields),
    attachments: fields.attachments ? [...fields.attachments] : [],
    blobs: blobs ? blobs.map((b) => ({ blob: b.blob, type: b.type, resourceType: b.resourceType, duration: b.duration || 0 })) : null,
    createdAt: Date.now(),
  };
  await putOutbox(item);
  processOutbox(item).catch(() => {});
  return id;
}

function stripEmpty(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

async function processOutbox(item) {
  if (outboxRunning.has(item.id)) return;
  outboxRunning.add(item.id);
  const { db } = getFirebase();
  try {
    if (item.blobs) {
      for (let i = item.attachments.length; i < item.blobs.length; i++) {
        const b = item.blobs[i];
        setLocalStatus(item.id, 'uploading');
        const up = await uploadMedia(b.blob, {
          resourceType: b.resourceType,
          filename: `${item.id}-${i}`,
          duration: b.duration,
          onProgress: (p) => setLocalProgress(item.id, p),
        });
        item.attachments.push({
          type: b.type,
          url: up.url,
          width: up.width,
          height: up.height,
          duration: up.duration || b.duration || 0,
        });
        await putOutbox(item);
      }
      item.blobs = null;
      await putOutbox(item);
    }

    const msgRef = ref(db, `messages/${item.chatId}/${item.id}`);
    const exists = await get(msgRef);
    if (!exists.exists()) {
      const me = { uid: item.uid, displayName: store.get().user?.uid === item.uid ? store.get().user.displayName : item.uid };
      await set(msgRef, buildPayload(me, item.fields, item.attachments[0] || null));
    }

    await deleteOutbox(item.id);
    pending.delete(item.id);
    await touchIndexes(item.chatId, previewFor(item.fields, item.attachments), Date.now())
      .catch((err) => console.warn('[index]', err));
    if (activeChatId === item.chatId) flush(token, item.chatId);
  } catch (err) {
    console.error('[outbox]', err);
    setLocalStatus(item.id, 'failed');
  } finally {
    outboxRunning.delete(item.id);
  }
}

function setLocalStatus(id, status) {
  const msg = pending.get(id);
  if (!msg) return;
  msg.status = status;
  if (activeChatId === msg.chatId) flush(token, msg.chatId);
}

function setLocalProgress(id, progress) {
  const msg = pending.get(id);
  if (!msg) return;
  msg.progress = progress;
  if (activeChatId === msg.chatId) flush(token, msg.chatId);
}

export async function retryFailed(messageId) {
  const me = store.get().user;
  const items = await listOutbox(me?.uid);
  const item = items.find((i) => i.id === messageId);
  if (!item) return;
  const msg = pending.get(messageId);
  if (msg) msg.status = 'pending';
  processOutbox(item).catch(() => {});
}

/** Повторная отправка очереди: после перезапуска или когда появилась сеть. */
export async function flushOutbox() {
  const me = store.get().user;
  if (!me) return;
  const items = await listOutbox(me.uid);
  for (const item of items) {
    if (!pending.has(item.id)) {
      const local = normalize(item.id, buildPayload(me, item.fields, item.attachments[0] || null));
      local.chatId = item.chatId;
      local.status = 'pending';
      pending.set(item.id, local);
    }
    processOutbox(item).catch(() => {});
  }
}

export function previewFor(fields, attachments = []) {
  if (fields.stickerId) return '✨ Стикер';
  const a = attachments[0];
  if (a?.type === 'audio') return '🎤';
  if (a?.type === 'video') return fields.text ? previewOf(`🎥 ${fields.text}`) : '🎥';
  if (a?.type === 'image') return fields.text ? previewOf(`📷 ${fields.text}`) : '📷';
  return previewOf(fields.text) || '📎';
}

/** Индексы в формате старой версии: у себя и у собеседника, непрочитанное — инкремент. */
async function touchIndexes(chatId, preview, ts) {
  const me = store.get().user;
  const chat = store.get().chats.find((c) => c.id === chatId);
  const { db } = getFirebase();
  const updates = {};
  const members = chat?.type === 'notes' ? [me.uid] : chat?.participants ? Object.keys(chat.participants) : [me.uid];

  if (chat?.type !== 'notes') {
    updates[`chats/${chatId}/lastMessage`] = preview;
    updates[`chats/${chatId}/lastMessageTime`] = ts;
    updates[`chats/${chatId}/lastMessageSenderId`] = me.uid;
  }
  for (const uid of members) {
    updates[`userChats/${uid}/${chatId}/lastMessage`] = preview;
    updates[`userChats/${uid}/${chatId}/lastMessageTime`] = ts;
    updates[`userChats/${uid}/${chatId}/lastMessageSenderId`] = me.uid;
    if (uid !== me.uid) updates[`userChats/${uid}/${chatId}/unreadCount`] = increment(1);
  }
  await update(ref(db), updates);
}

/* ---------- Редактирование и удаление ---------- */

export async function editMessage(chatId, id, text) {
  const clean = text.trim();
  if (!clean) throw new Error('Пустое сообщение');
  const { db } = getFirebase();
  await update(ref(db, `messages/${chatId}/${id}`), { text: clean.slice(0, 4000), edited: true });
}

export function deleteForMe(chatId, id) {
  hiddenIds.add(id);
  saveHidden(chatId);
  if (activeChatId === chatId) flush(token, chatId);
  return Promise.resolve();
}

/** «Удалить у всех» — как в старой версии: узел сообщения удаляется. */
export async function deleteForAll(chatId, id) {
  const { db } = getFirebase();
  await set(ref(db, `messages/${chatId}/${id}`), null);
}

/* ---------- Реакции (новое поле, старое приложение его игнорирует) ---------- */

export async function toggleReaction(chatId, id, emoji) {
  const me = store.get().user;
  const msg = store.get().thread.messages.find((m) => m.id === id);
  const mine = !!msg?.reactions?.[emoji]?.[me.uid];
  const { db } = getFirebase();
  await set(ref(db, `messages/${chatId}/${id}/reactions/${emoji}/${me.uid}`), mine ? null : true);
}

/* ---------- Закрепление: один закреп на чат, как в старой версии ---------- */

export async function togglePinned(chatId, m) {
  const me = store.get().user;
  const current = store.get().thread.pinned;
  const { db } = getFirebase();
  if (current?.msgId === m.id) {
    await set(ref(db, `pinned/${chatId}`), null);
    return;
  }
  await set(ref(db, `pinned/${chatId}`), {
    msgId: m.id,
    text: previewFor({ text: m.text }, m.attachments),
    senderName: m.senderName || m.senderId,
    pinnedBy: me.displayName || me.uid,
    ts: Date.now(),
  });
}

/* ---------- Прочтение (новое поле) ---------- */

export async function markThreadRead(chatId) {
  const me = store.get().user;
  if (!me || store.get().thread.chatId !== chatId) return;
  const sent = store.get().thread.messages.filter((m) => m.status === 'sent' && m.createdAt);
  if (!sent.length) return;
  const newest = Math.max(...sent.map((m) => m.createdAt));
  const current = Number(store.get().thread.reads?.[me.uid]) || 0;
  if (newest <= current) return;
  const { db } = getFirebase();
  await set(ref(db, `readStates/${chatId}/${me.uid}`), newest).catch(() => {});
}

/* ---------- Пересылка ---------- */

export async function forwardMessages(targetChatId, messages, fromName) {
  for (const m of messages) {
    if (m.kind === 'sticker') {
      await sendMessage(targetChatId, { stickerId: m.stickerId, forwarded: { name: fromName || 'Пользователь' } });
      continue;
    }
    await sendMessage(targetChatId, {
      text: m.text || undefined,
      attachments: m.attachments?.length ? m.attachments : undefined,
      duration: m.duration || undefined,
      waveform: m.waveform?.length ? m.waveform : undefined,
      forwarded: { name: fromName || 'Пользователь' },
    });
  }
}

/* ---------- Жизненный цикл ---------- */

let onlineHandler = null;

export function initMessages() {
  const { db } = getFirebase();
  subs.set('messages:connected', onValue(ref(db, '.info/connected'), (snap) => {
    if (snap.val() === true) flushOutbox();
  }));
  onlineHandler = () => flushOutbox();
  window.addEventListener('online', onlineHandler);
  flushOutbox();
}

export function disposeMessages() {
  closeThread();
  subs.remove('messages:connected');
  pending.clear();
  serverMessages = new Map();
  if (onlineHandler) window.removeEventListener('online', onlineHandler);
  onlineHandler = null;
}
