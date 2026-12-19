/**
 * Точка входа. Этап 2: авторизация, список чатов, папки, поиск людей,
 * свайпы, оффлайн-кэш, черновики.
 */
import { store } from './core/store.js';
import { bindShellRenders } from './ui/shell.js';
import { showToast, installGlobalErrorHandler } from './ui/toast.js';
import { bindChatSwipe } from './ui/swipe.js';
import { bindAuthScreen } from './ui/auth-screen.js';
import { initSession, signOutUser } from './modules/session.js';
import { updateChatFlags, openDirectChat } from './modules/chats.js';
import { runUserSearch } from './modules/profiles.js';
import { openThread, closeThread } from './modules/messages.js';
import { bindChatView } from './ui/chat-view.js';
import { bindComposer } from './ui/composer.js';

const PREFS_KEY = 'dg2_prefs';

/* ---------- Настройки интерфейса (без персональных данных) ---------- */
function loadPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!prefs) return;
    const allowed = {
      theme: ['air', 'midnight'],
      accent: ['blue', 'violet', 'green', 'orange', 'pink'],
      wallpaper: ['gradient', 'plain'],
    };
    const patch = {};
    for (const key of Object.keys(allowed)) {
      if (allowed[key].includes(prefs[key])) patch[key] = prefs[key];
    }
    if (typeof prefs.saver === 'boolean') patch.saver = prefs.saver;
    store.set(patch);
  } catch {
    /* повреждённые настройки игнорируем */
  }
}

function savePrefs() {
  const { theme, accent, wallpaper, saver } = store.get();
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ theme, accent, wallpaper, saver }));
  } catch {
    /* приватный режим */
  }
}

/* ---------- Действия ---------- */
async function openChat(chatId) {
  store.set({ activeChatId: chatId, screen: 'chats' });
  openThread(chatId).catch((err) => {
    console.error('[thread]', err);
    showToast('Не удалось открыть чат', 'error');
  });
  const chat = store.get().chats.find((c) => c.id === chatId);
  if (chat && chat.unread > 0) {
    try {
      await updateChatFlags(chatId, { unread: 0 });
    } catch (err) {
      console.error('[read]', err);
    }
  }
}

async function openUser(uid) {
  const person = (store.get().searchResults || []).find((p) => p.uid === uid);
  if (!person) return;
  try {
    const chatId = await openDirectChat(person);
    store.set({ searchQuery: '', searchResults: null, searchLoading: false });
    const input = document.getElementById('searchInput');
    if (input) input.value = '';
    await openChat(chatId);
  } catch (err) {
    console.error('[open-user]', err);
    showToast('Не удалось открыть чат. Попробуйте ещё раз.', 'error');
  }
}

async function toggleFlag(chatId, flag) {
  const chat = store.get().chats.find((c) => c.id === chatId);
  if (!chat) return;
  const next = !chat[flag];
  try {
    await updateChatFlags(chatId, { [flag]: next });
    const label = flag === 'pinned'
      ? (next ? 'Чат закреплён' : 'Закрепление снято')
      : (next ? 'Чат в архиве' : 'Чат возвращён из архива');
    showToast(label);
  } catch (err) {
    console.error('[flag]', err);
    showToast('Не удалось изменить чат', 'error');
  }
}

async function doLogout() {
  try {
    await signOutUser();
  } catch (err) {
    console.error('[logout]', err);
    showToast('Не удалось выйти. Попробуйте ещё раз.', 'error');
  }
}

const actions = {
  'go-screen'(el) {
    store.set({ screen: el.dataset.screen });
  },
  'set-folder'(el) {
    store.set({ folder: el.dataset.folder });
  },
  'open-chat'(el) {
    openChat(el.dataset.chatId);
  },
  'open-user'(el) {
    openUser(el.dataset.uid);
  },
  'close-chat'() {
    closeThread();
    store.set({ activeChatId: null });
  },
  'toggle-info'() {
    store.set({ infoOpen: !store.get().infoOpen });
  },
  'toggle-theme'() {
    store.set({ theme: store.get().theme === 'air' ? 'midnight' : 'air' });
    savePrefs();
  },
  'set-accent'(el) {
    store.set({ accent: el.dataset.accent });
    savePrefs();
  },
  'toggle-saver'() {
    store.set({ saver: !store.get().saver });
    savePrefs();
  },
  'logout'() {
    doLogout();
  },
};

function bindDelegation() {
  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el) return;
    const handler = actions[el.dataset.action];
    if (handler) handler(el);
  });
}

function bindSearch() {
  const input = document.getElementById('searchInput');
  if (!input) return;
  input.addEventListener('input', (event) => runUserSearch(event.target.value));
}

/* ---------- Виртуальная клавиатура ---------- */
function bindKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb-inset', `${inset}px`);
    store.set({ keyboardOpen: inset > 120 });
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
}

/* ---------- Старт ---------- */
function boot() {
  installGlobalErrorHandler();
  loadPrefs();
  bindDelegation();
  bindShellRenders();
  bindKeyboard();
  bindSearch();
  bindAuthScreen();
  bindChatView();
  bindComposer();

  const list = document.getElementById('chatList');
  if (list) {
    bindChatSwipe(list, {
      onLeft: (id) => toggleFlag(id, 'archived'),
      onRight: (id) => toggleFlag(id, 'pinned'),
    });
  }

  initSession().catch((err) => {
    console.error('[boot]', err);
    store.set({ authStatus: 'signed-out', authError: 'Не удалось подключиться к базе' });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

