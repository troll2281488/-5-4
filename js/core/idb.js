/**
 * IndexedDB, версия схемы 2.
 *   chats     — оффлайн-кэш списка чатов (этап 2)
 *   messages  — кэш последних сообщений по чатам (этап 3)
 *   outbox    — очередь исходящих сообщений с файлами (этап 3)
 * Все функции безопасно no-op, если IndexedDB недоступна.
 */
const DB_NAME = 'donorgram2';
const DB_VERSION = 2;
let dbPromise = null;

function openDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB недоступна'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('chats')) {
          db.createObjectStore('chats', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('messages')) {
          const store = db.createObjectStore('messages', { keyPath: 'key' });
          store.createIndex('chatId', 'chatId');
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

function tx(storeName, mode, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const result = work(t.objectStore(storeName));
        t.oncomplete = () => resolve(result && result.value !== undefined ? result.value : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

function getAllRequest(storeName, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const req = db.transaction(storeName).objectStore(storeName).getAll();
        req.onsuccess = () => resolve(work(req.result || []));
        req.onerror = () => reject(req.error);
      })
  );
}

/* ---------- Чаты ---------- */

export async function cacheChats(uid, chats) {
  try {
    await tx('chats', 'readwrite', (store) => {
      store.clear();
      for (const chat of chats) store.put({ key: `${uid}:${chat.id}`, uid, ...chat });
    });
  } catch (err) {
    console.warn('[idb] cacheChats', err);
  }
}

export async function readCachedChats(uid) {
  try {
    return await getAllRequest('chats', (rows) =>
      rows.filter((r) => r.uid === uid).map(({ key, uid: _u, ...chat }) => chat)
    );
  } catch {
    return [];
  }
}

/* ---------- Сообщения (кэш) ---------- */

export async function cacheMessages(chatId, messages) {
  try {
    await openDb();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('messages', 'readwrite');
      const store = t.objectStore('messages');
      const index = store.index('chatId');
      const clearReq = index.getAllKeys(chatId);
      clearReq.onsuccess = () => clearReq.result.forEach((key) => store.delete(key));
      for (const msg of messages) {
        store.put({ key: `${chatId}:${msg.id}`, chatId, msg: stripLocal(msg) });
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  } catch (err) {
    console.warn('[idb] cacheMessages', err);
  }
}

export async function readCachedMessages(chatId) {
  try {
    return await openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const req = db.transaction('messages').objectStore('messages').index('chatId').getAll(chatId);
          req.onsuccess = () => resolve((req.result || []).map((r) => r.msg).sort((a, b) => (a.id < b.id ? -1 : 1)));
          req.onerror = () => reject(req.error);
        })
    );
  } catch {
    return [];
  }
}

function stripLocal(msg) {
  const { status, ...rest } = msg;
  return rest;
}

/* ---------- Очередь исходящих ---------- */

export async function putOutbox(item) {
  try {
    await tx('outbox', 'readwrite', (store) => {
      store.put(item);
    });
  } catch (err) {
    console.warn('[idb] putOutbox', err);
  }
}

export async function deleteOutbox(id) {
  try {
    await tx('outbox', 'readwrite', (store) => {
      store.delete(id);
    });
  } catch (err) {
    console.warn('[idb] deleteOutbox', err);
  }
}

export async function listOutbox(uid) {
  try {
    return await getAllRequest('outbox', (rows) =>
      rows.filter((r) => r.uid === uid).sort((a, b) => (a.id < b.id ? -1 : 1))
    );
  } catch {
    return [];
  }
}

/* ---------- Полная очистка при выходе ---------- */

export async function clearCache() {
  try {
    await openDb();
    for (const name of ['chats', 'messages', 'outbox']) {
      await tx(name, 'readwrite', (store) => {
        store.clear();
      });
    }
  } catch {
    /* ignore */
  }
}
