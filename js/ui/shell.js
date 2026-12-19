/**
 * Каркас интерфейса: навигация, папки, список чатов, поиск, профиль, экран входа.
 * Все DOM-узлы создаются через createElement и textContent. innerHTML не используется
 * для данных пользователя, чтобы исключить XSS.
 */
import { store } from '../core/store.js';
import { formatChatTime } from '../core/format.js';
import { titleOf, presenceText } from '../modules/chats.js';
import { renderAuthScreen } from './auth-screen.js';

const FOLDERS = [
  { id: 'all', label: 'Все' },
  { id: 'personal', label: 'Личные' },
  { id: 'groups', label: 'Группы' },
  { id: 'unread', label: 'Непрочитанные' },
  { id: 'archive', label: 'Архив' },
];

const SCREENS = [
  { id: 'chats', label: 'Чаты', icon: '💬' },
  { id: 'map', label: 'Карта', icon: '📍' },
  { id: 'donai', label: 'DonAI', icon: '✦' },
  { id: 'profile', label: 'Профиль', icon: '👤' },
];

const PANEL_TITLES = { chats: 'Чаты', map: 'Карта друзей', donai: 'DonAI', profile: 'Профиль' };

const $ = (id) => document.getElementById(id);

export function renderShell() {
  renderNav();
  renderFolders();
  renderChatList();
  renderPanels();
  renderProfile();
  renderAuthScreen();
}

export function bindShellRenders() {
  let last = null;
  store.subscribe((s) => {
    applyBodyState();
    if (s.screen !== last?.screen || s.activeChatId !== last?.activeChatId) {
      renderNav();
      renderPanels();
    }
    if (s.folder !== last?.folder) syncFolderChips();
    if (
      s.chats !== last?.chats ||
      s.loading !== last?.loading ||
      s.activeChatId !== last?.activeChatId ||
      s.presence !== last?.presence ||
      s.drafts !== last?.drafts ||
      s.searchResults !== last?.searchResults ||
      s.searchLoading !== last?.searchLoading ||
      s.searchQuery !== last?.searchQuery ||
      s.authStatus !== last?.authStatus ||
      s.folder !== last?.folder
    ) {
      renderChatList();
    }
    if (s.user !== last?.user || s.accent !== last?.accent) renderProfile();
    if (s.authStatus !== last?.authStatus || s.authError !== last?.authError) renderAuthScreen();
    last = s;
  });
  applyBodyState();
  renderShell();
}

export function applyBodyState() {
  const s = store.get();
  const body = document.body;
  body.dataset.screen = s.screen;
  body.dataset.theme = s.theme;
  body.dataset.accent = s.accent;
  body.dataset.wallpaper = s.wallpaper;
  body.dataset.saver = s.saver ? 'on' : 'off';
  body.dataset.info = s.infoOpen ? 'open' : 'closed';
  body.dataset.keyboard = s.keyboardOpen ? 'open' : 'closed';
  body.dataset.chat = s.activeChatId && s.screen === 'chats' ? 'open' : 'closed';
  body.dataset.auth = s.authStatus;
}

/* ---------- Навигация ---------- */
function renderNav() {
  const { screen } = store.get();
  for (const container of [$('railNav'), $('bottomNav')]) {
    if (!container || container.childElementCount) continue;
    for (const item of SCREENS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item';
      btn.dataset.action = 'go-screen';
      btn.dataset.screen = item.id;
      btn.setAttribute('aria-label', item.label);
      const icon = document.createElement('span');
      icon.className = 'nav-item__icon';
      icon.textContent = item.icon;
      const label = document.createElement('span');
      label.textContent = item.label;
      btn.append(icon, label);
      container.appendChild(btn);
    }
  }
  document.querySelectorAll('[data-action="go-screen"]').forEach((el) => {
    el.setAttribute('aria-current', el.dataset.screen === screen ? 'page' : 'false');
  });
}

/* ---------- Папки ---------- */
function renderFolders() {
  const host = $('folders');
  if (!host || host.childElementCount) return;
  for (const folder of FOLDERS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.action = 'set-folder';
    chip.dataset.folder = folder.id;
    chip.textContent = folder.label;
    host.appendChild(chip);
  }
  syncFolderChips();
}

function syncFolderChips() {
  const { folder } = store.get();
  document.querySelectorAll('[data-action="set-folder"]').forEach((chip) => {
    chip.setAttribute('aria-selected', String(chip.dataset.folder === folder));
  });
}

/* ---------- Список чатов ---------- */
function renderChatList() {
  const list = $('chatList');
  if (!list) return;
  const s = store.get();
  list.replaceChildren();

  if (s.authStatus !== 'signed-in') return; // экран входа перекрывает всё приложение

  if (s.searchQuery.trim().length >= 2) {
    renderSearchResults(list, s);
    return;
  }

  if (s.loading) {
    list.appendChild(skeletonRows(6));
    return;
  }

  if (s.chats.length === 0) {
    list.appendChild(emptyState('💬', 'Чатов пока нет', 'Найдите собеседника по нику в поиске выше.'));
    return;
  }

  const items = visibleChats(s);
  if (items.length === 0) {
    list.appendChild(emptyState(folderIcon(s.folder), 'Здесь пусто', folderHint(s.folder)));
    return;
  }

  for (const chat of items) list.appendChild(chatRow(chat, s));
}

function visibleChats(s) {
  return s.chats.filter((c) => {
    switch (s.folder) {
      case 'archive': return !!c.archived;
      case 'personal': return !c.archived && c.type !== 'group';
      case 'groups': return !c.archived && c.type === 'group';
      case 'unread': return !c.archived && c.unread > 0;
      default: return !c.archived;
    }
  });
}

function chatRow(chat, s) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chat-row';
  btn.dataset.action = 'open-chat';
  btn.dataset.chatId = chat.id;
  btn.setAttribute('aria-current', String(chat.id === s.activeChatId));

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = initialOf(titleOf(chat, s.users));

  const body = document.createElement('div');
  body.className = 'chat-row__body';

  const top = document.createElement('div');
  top.className = 'chat-row__top';
  const name = document.createElement('span');
  name.className = 'chat-row__name';
  name.textContent = titleOf(chat, s.users);
  const time = document.createElement('span');
  time.className = 'chat-row__time';
  time.textContent = formatChatTime(chat.lastAt);
  if (chat.pinned) {
    const pin = document.createElement('span');
    pin.className = 'chat-row__pin';
    pin.setAttribute('aria-label', 'Закреплён');
    pin.textContent = '📌';
    top.append(pin);
  }
  top.append(name, time);

  const bottom = document.createElement('div');
  bottom.className = 'chat-row__bottom';
  const preview = document.createElement('span');
  preview.className = 'chat-row__preview';
  const draft = s.drafts[chat.id];
  if (draft) {
    const label = document.createElement('span');
    label.className = 'chat-row__draft';
    label.textContent = 'Черновик: ';
    preview.append(label, document.createTextNode(draft.trim()));
  } else {
    preview.textContent = chat.lastText || presenceLine(chat, s) || '';
  }
  bottom.append(preview);
  if (chat.unread > 0) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = chat.unread > 99 ? '99+' : String(chat.unread);
    bottom.append(badge);
  }

  body.append(top, bottom);
  btn.append(avatar, body);
  li.appendChild(btn);
  return li;
}

function presenceLine(chat, s) {
  if (!chat.peerUid) return '';
  return presenceText(s.users[chat.peerUid]);
}

function renderSearchResults(list, s) {
  if (s.searchLoading) {
    list.appendChild(skeletonRows(3));
    return;
  }
  const results = s.searchResults || [];
  if (results.length === 0) {
    list.appendChild(emptyState('🔍', 'Никого не нашли', 'Проверьте написание ника.'));
    return;
  }
  const label = document.createElement('li');
  label.className = 'section-label';
  label.textContent = 'Люди';
  list.appendChild(label);

  for (const person of results) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-row';
    btn.dataset.action = 'open-user';
    btn.dataset.uid = person.uid;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = initialOf(person.displayName);

    const body = document.createElement('div');
    body.className = 'chat-row__body';
    const top = document.createElement('div');
    top.className = 'chat-row__top';
    const name = document.createElement('span');
    name.className = 'chat-row__name';
    name.textContent = person.displayName;
    top.append(name);
    const bottom = document.createElement('div');
    bottom.className = 'chat-row__bottom';
    const handle = document.createElement('span');
    handle.className = 'chat-row__preview';
    handle.textContent = `@${person.username}`;
    bottom.append(handle);
    body.append(top, bottom);

    btn.append(avatar, body);
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function skeletonRows(count) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const row = document.createElement('li');
    row.className = 'skeleton-row';
    const av = document.createElement('div');
    av.className = 'skeleton avatar';
    const lines = document.createElement('div');
    lines.className = 'skeleton-row__lines';
    const a = document.createElement('div');
    a.className = 'skeleton skeleton-row__line skeleton-row__line--long';
    const b = document.createElement('div');
    b.className = 'skeleton skeleton-row__line skeleton-row__line--short';
    lines.append(a, b);
    row.append(av, lines);
    frag.appendChild(row);
  }
  const wrap = document.createElement('li');
  wrap.className = 'skeleton-group';
  wrap.appendChild(frag);
  return wrap;
}

function emptyState(icon, title, text) {
  const wrap = document.createElement('li');
  wrap.className = 'empty empty--item';
  const i = document.createElement('div');
  i.className = 'empty__icon';
  i.textContent = icon;
  const t = document.createElement('p');
  t.className = 'empty__title';
  t.textContent = title;
  const p = document.createElement('p');
  p.className = 'empty__text';
  p.textContent = text;
  wrap.append(i, t, p);
  return wrap;
}

function folderIcon(id) {
  return { personal: '👤', groups: '👥', unread: '✅', archive: '🗂️' }[id] || '💬';
}

function folderHint(id) {
  return {
    personal: 'Личные чаты появятся здесь.',
    groups: 'Группы подключим на следующем этапе.',
    unread: 'Непрочитанных сообщений нет.',
    archive: 'Свайпните чат влево, чтобы убрать его в архив.',
  }[id] || 'Ничего не найдено.';
}

function initialOf(text) {
  return (text || '?').trim().slice(0, 1).toUpperCase() || '?';
}

/* ---------- Панели ---------- */
function renderPanels() {
  const { screen, activeChatId, chats } = store.get();
  document.querySelectorAll('.panel').forEach((panel) => {
    const isActive = panel.dataset.panel === screen;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  });

  const title = $('stageTitle');
  const chat = chats.find((c) => c.id === activeChatId);
  if (title) {
    title.textContent = screen === 'chats' && chat ? titleOf(chat, store.get().users) : PANEL_TITLES[screen];
  }
  const placeholder = $('chatPlaceholder');
  if (placeholder) {
    placeholder.textContent = chat
      ? 'Переписка появится на следующем этапе: сообщения, ответы и голосовые.'
      : 'Выберите чат';
  }
  const back = $('backBtn');
  if (back) back.hidden = !(screen === 'chats' && activeChatId);
}

function renderProfile() {
  const user = store.get().user;
  const name = $('profileName');
  const handle = $('profileUsername');
  const bio = $('profileBio');
  const avatar = $('profileAvatar');
  if (!name) return;
  name.textContent = user?.displayName || '—';
  handle.textContent = user ? `@${user.username}` : '';
  bio.textContent = user?.bio || '';
  avatar.textContent = initialOf(user?.displayName || user?.username);

  const accent = store.get().accent;
  document.querySelectorAll('[data-action="set-accent"]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.accent === accent));
  });
}
