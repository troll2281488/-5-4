/**
 * Единый реактивный стейт приложения.
 * Подписчики вызываются синхронно после каждого set().
 */
export function createStore(initial) {
  let state = { ...initial };
  const subscribers = new Set();

  return {
    get() {
      return state;
    },
    set(patch) {
      state = { ...state, ...patch };
      subscribers.forEach((fn) => fn(state));
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
  };
}

export const store = createStore({
  // Интерфейс
  screen: 'chats',          // chats | map | donai | profile
  folder: 'all',            // all | personal | groups | unread | archive
  theme: 'air',
  accent: 'blue',
  wallpaper: 'gradient',
  saver: false,
  infoOpen: false,
  keyboardOpen: false,

  // Авторизация: unknown | signed-out | signed-in
  authStatus: 'unknown',
  authError: '',
  user: null,               // { uid, username, displayName, bio }

  // Чаты
  activeChatId: null,
  chats: [],                // индекс userChats/{uid}, отсортирован
  loading: true,
  presence: {},             // { [uid]: lastSeenMs }
  users: {},                // { [uid]: { name, avatar, avatarUrl, status, lastSeen, blockedUsers } }
  drafts: {},               // { [chatId]: text }

  // Поиск людей
  searchQuery: '',
  searchLoading: false,
  searchResults: null,      // null = поиска нет; [] = ничего не найдено

  // Открытый чат (этап 3)
  thread: {
    chatId: null,
    messages: [],           // отсортированы по ключу (он хронологический)
    reads: {},              // { [uid]: lastReadMs }
    pinned: null,           // { msgId, text, senderName, pinnedBy, ts } — один закреп на чат
    hasMore: true,
    loadingOlder: false,
    reply: null,            // сообщение, на которое отвечаем
    editing: null,          // сообщение, которое редактируем
    selecting: false,
    selected: [],           // id выбранных сообщений
  },
});

/**
 * Защита от гонок: вызывать после каждого await,
 * прежде чем обновлять DOM по chatId.
 */
export function isChatActive(chatId) {
  return store.get().activeChatId === chatId;
}

/** Частичное обновление открытого чата. Без этого каждый модуль копировал бы thread целиком. */
export function patchThread(patch) {
  store.set({ thread: { ...store.get().thread, ...patch } });
}
