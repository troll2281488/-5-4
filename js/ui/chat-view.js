/**
 * Окно чата: лента, группировка пузырей, разделители дат, галочки, реакции,
 * ответы, редактирование, выбор нескольких, поиск, закреплённое, подгрузка истории,
 * отметка прочтения. Жесты: двойной тап — ❤️, долгое нажатие — меню, свайп влево — ответ.
 */
import { store, patchThread } from '../core/store.js';
import { formatClock, formatDateLabel, sameDayTs } from '../core/format.js';
import { STICKERS } from '../core/stickers.js';
import { renderRichText, previewOf } from '../core/markup.js';
import {
  loadOlder,
  toggleReaction,
  togglePinned,
  deleteForMe,
  deleteForAll,
  markThreadRead,
  retryFailed,
  forwardMessages,
} from '../modules/messages.js';
import { updateChatFlags, titleOf, presenceText } from '../modules/chats.js';
import { openViewer } from './viewer.js';
import { createVoicePlayer } from './voice-player.js';
import { openSheet } from './sheets.js';
import { showToast } from './toast.js';

const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
const GROUP_GAP_MS = 5 * 60 * 1000;
const LONG_PRESS_MS = 450;
const DOUBLE_TAP_MS = 300;

const $ = (id) => document.getElementById(id);

const view = {
  lastChatId: null,
  localSearch: '',
  longPressFired: false,
  lastTap: { id: null, t: 0 },
  gesture: null,
  markTimer: null,
  lastStore: null,
};

export function bindChatView() {
  const list = $('threadList');

  list.addEventListener('scroll', () => {
    if (list.scrollTop < 60) loadOlder();
  });

  list.addEventListener('click', onListClick);
  list.addEventListener('pointerdown', onPointerDown);
  list.addEventListener('pointermove', onPointerMove);
  list.addEventListener('pointerup', endGesture);
  list.addEventListener('pointercancel', endGesture);
  list.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.msg');
    if (!el) return;
    e.preventDefault();
    openActions(el.dataset.msgId);
  });

  $('threadSearchBtn').addEventListener('click', () => {
    const bar = $('threadSearchBar');
    bar.hidden = !bar.hidden;
    if (!bar.hidden) $('threadSearchInput').focus();
    else {
      view.localSearch = '';
      $('threadSearchInput').value = '';
      renderList(store.get());
    }
  });
  $('threadSearchInput').addEventListener('input', (e) => {
    view.localSearch = e.target.value.trim();
    renderList(store.get());
  });
  $('threadSearchClose').addEventListener('click', () => {
    $('threadSearchBar').hidden = true;
    view.localSearch = '';
    $('threadSearchInput').value = '';
    renderList(store.get());
  });

  $('pinnedBar').addEventListener('click', () => {
    const id = $('pinnedBar').dataset.pinnedId;
    if (id) scrollToMessage(id);
  });

  $('selectCancel').addEventListener('click', exitSelect);
  $('selectForward').addEventListener('click', () => {
    const s = store.get();
    const msgs = selectedMessages(s);
    if (msgs.length) openForward(msgs, s);
  });
  $('selectDelete').addEventListener('click', () => {
    const s = store.get();
    const ids = [...s.thread.selected];
    if (!ids.length) return;
    openSheet({
      title: `Удалить сообщения: ${ids.length}`,
      actions: [
        { label: 'Удалить у меня', run: () => bulkDeleteForMe(ids) },
        { label: 'Удалить у всех (мои)', danger: true, run: () => bulkDeleteForAll(ids) },
      ],
    });
  });

  store.subscribe(onStore);
}

function onStore(s) {
  const last = view.lastStore;
  view.lastStore = s;
  if (!s.activeChatId || s.screen !== 'chats') return;

  const threadChanged = s.thread !== last?.thread;
  const userChanged = s.user !== last?.user;
  const chatsChanged = s.chats !== last?.chats;
  const presenceChanged = s.presence !== last?.presence;

  if (threadChanged || userChanged || s.activeChatId !== last?.activeChatId || s.screen !== last?.screen) {
    renderList(s);
    scheduleRead(s);
    renderPinned(s);
    renderSelectBar(s);
  }
  if (chatsChanged || presenceChanged || threadChanged) updateSubtitle(s);
}

/* ---------- Лента ---------- */

function renderList(s) {
  const list = $('threadList');
  const chatId = s.thread.chatId;
  if (!chatId || !s.user) return;

  const newChat = view.lastChatId !== chatId;
  view.lastChatId = chatId;
  const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const anchor = newChat ? null : captureAnchor(list);

  const me = s.user.uid;
  const chat = s.chats.find((c) => c.id === chatId);
  const peerUid = chat?.peerUid || null;
  const peerName = chat ? titleOf(chat, s.users) : '';
  const peerRead = peerUid ? Number(s.thread.reads?.[peerUid]) || 0 : 0;
  const selected = new Set(s.thread.selected);
  const q = view.localSearch.toLowerCase();

  const visible = s.thread.messages.filter((m) => {
    if (m.hidden?.[me]) return false;
    if (!q) return true;
    return (m.text || '').toLowerCase().includes(q);
  });

  const ctx = { me, peerUid, peerName, peerRead, selected, selecting: s.thread.selecting, highlight: q, thread: s.thread };
  const frag = document.createDocumentFragment();
  visible.forEach((m, i) => {
    const prev = visible[i - 1];
    const next = visible[i + 1];
    if (!prev || !sameDayTs(prev.createdAt || Date.now(), m.createdAt || Date.now())) {
      frag.appendChild(dateSeparator(m.createdAt || Date.now()));
    }
    frag.appendChild(buildMessage(m, prev, next, ctx));
  });

  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    const t = document.createElement('p');
    t.className = 'empty__text';
    t.textContent = q ? 'Ничего не найдено' : (s.thread.loadingOlder ? 'Загрузка…' : 'Напишите первое сообщение');
    empty.appendChild(t);
    frag.appendChild(empty);
  }

  list.replaceChildren(frag);

  if (newChat || wasAtBottom) list.scrollTop = list.scrollHeight;
  else if (anchor) restoreAnchor(list, anchor);
}

function captureAnchor(list) {
  const top = list.scrollTop;
  for (const el of list.querySelectorAll('.msg')) {
    if (el.offsetTop + el.offsetHeight > top) return { id: el.dataset.msgId, delta: el.offsetTop - top };
  }
  return null;
}

function restoreAnchor(list, anchor) {
  const el = list.querySelector(`[data-msg-id="${anchor.id}"]`);
  if (el) list.scrollTop = el.offsetTop - anchor.delta;
}

function dateSeparator(ts) {
  const wrap = document.createElement('div');
  wrap.className = 'date-sep';
  const label = document.createElement('span');
  label.textContent = formatDateLabel(ts);
  wrap.appendChild(label);
  return wrap;
}

function sameGroup(a, b) {
  return !!(a && b && a.senderId === b.senderId
    && sameDayTs(a.createdAt || Date.now(), b.createdAt || Date.now())
    && Math.abs((b.createdAt || Date.now()) - (a.createdAt || Date.now())) < GROUP_GAP_MS);
}

function buildMessage(m, prev, next, ctx) {
  const mine = m.senderId === ctx.me;
  const groupPrev = sameGroup(prev, m);
  const groupNext = sameGroup(m, next);

  const el = document.createElement('div');
  el.className = `msg ${mine ? 'msg--mine' : 'msg--theirs'}`;
  el.dataset.msgId = m.id;
  if (!groupPrev && !groupNext) el.classList.add('is-single');
  else if (!groupPrev) el.classList.add('is-first');
  else if (!groupNext) el.classList.add('is-last');
  else el.classList.add('is-middle');
  if (m.status === 'pending' || m.status === 'uploading') el.classList.add('is-pending');
  if (m.status === 'failed') el.classList.add('is-failed');
  if (ctx.selecting) el.classList.add('is-selecting');
  if (ctx.selected.has(m.id)) el.classList.add('is-selected');

  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (m.forwarded?.name) {
    const fwd = document.createElement('div');
    fwd.className = 'msg__forward';
    fwd.textContent = `Переслано от ${m.forwarded.name}`;
    bubble.appendChild(fwd);
  }

  if (m.replyTo && !m.deletedForAll) {
    bubble.appendChild(quoteElement(m.replyTo, ctx));
  }

  if (m.deletedForAll) {
    const gone = document.createElement('p');
    gone.className = 'msg__deleted';
    gone.textContent = 'Сообщение удалено';
    bubble.appendChild(gone);
  } else {
    if (m.kind === 'sticker') {
      const art = document.createElement('div');
      art.className = 'sticker-art';
      art.textContent = STICKERS[m.stickerId] || '✨';
      bubble.appendChild(art);
    }
    if (m.kind === 'voice' && m.attachments[0]) {
      bubble.appendChild(createVoicePlayer(m.attachments[0], m.duration, m.waveform));
    }
    if (m.kind === 'media' && m.attachments.length) {
      bubble.appendChild(mediaBlock(m));
    }
    if (m.text) {
      const text = document.createElement('div');
      text.className = 'msg__text';
      text.appendChild(renderRichText(m.text, { highlight: ctx.highlight }));
      bubble.appendChild(text);
    }
  }

  const meta = document.createElement('div');
  meta.className = 'msg__meta';
  if (m.edited && !m.deletedForAll) {
    const ed = document.createElement('span');
    ed.className = 'msg__edited';
    ed.textContent = 'изм.';
    meta.appendChild(ed);
  }
  if (!groupNext || mine) {
    const time = document.createElement('span');
    time.className = 'msg__time';
    time.textContent = m.createdAt ? formatClock(m.createdAt) : '';
    meta.appendChild(time);
  }
  if (mine) meta.appendChild(ticks(m, ctx));
  bubble.appendChild(meta);
  el.appendChild(bubble);

  const reactions = reactionsRow(m, ctx.me);
  if (reactions) el.appendChild(reactions);

  return el;
}

function quoteElement(replyTo, ctx) {
  const q = document.createElement('div');
  q.className = 'quote';
  q.dataset.quoteId = replyTo.id;
  const who = document.createElement('span');
  who.className = 'quote__who';
  who.textContent = replyTo.senderName || ctx.peerName || 'Собеседник';
  const text = document.createElement('span');
  text.className = 'quote__text';
  text.textContent = replyTo.preview || '';
  q.append(who, text);
  return q;
}

function mediaBlock(m) {
  const items = m.attachments.map((a) => ({ type: a.type === 'video' ? 'video' : 'image', url: a.url }));
  const wrap = document.createElement('div');
  wrap.className = 'media-grid';
  wrap.dataset.count = String(items.length);

  m.attachments.forEach((a, index) => {
    if (a.type === 'video') {
      const v = document.createElement('video');
      v.className = 'media-item media-item--video';
      v.src = a.url;
      v.controls = true;
      v.playsInline = true;
      v.preload = 'metadata';
      wrap.appendChild(v);
    } else {
      const img = document.createElement('img');
      img.className = 'media-item';
      img.src = a.url;
      img.alt = 'Фото';
      img.loading = 'lazy';
      img.draggable = false;
      if (a.width && a.height) {
        img.width = a.width;
        img.height = a.height;
      }
      img.addEventListener('click', (e) => {
        if (store.get().thread.selecting) return;
        e.stopPropagation();
        openViewer(items, index);
      });
      wrap.appendChild(img);
    }
  });
  return wrap;
}

function ticks(m, ctx) {
  const span = document.createElement('span');
  span.className = 'msg__ticks';

  if (m.status === 'failed') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'msg__retry';
    btn.dataset.retryId = m.id;
    btn.textContent = '⚠ не отправлено · повторить';
    return btn;
  }
  if (m.status === 'uploading') {
    span.textContent = `⬆ ${Math.round((m.progress || 0) * 100)}%`;
    span.classList.add('is-pending');
    return span;
  }
  if (m.status === 'pending') {
    span.textContent = '🕐';
    span.classList.add('is-pending');
    span.setAttribute('aria-label', 'Отправляется');
    return span;
  }
  const read = ctx.peerUid && ctx.peerRead >= (m.createdAt || 0) && m.createdAt > 0;
  span.textContent = read ? '✓✓' : '✓';
  span.classList.toggle('is-read', !!read);
  span.setAttribute('aria-label', read ? 'Прочитано' : 'Отправлено');
  return span;
}

function reactionsRow(m, me) {
  const entries = Object.entries(m.reactions || {}).filter(([, users]) => users && Object.keys(users).length);
  if (!entries.length) return null;
  const row = document.createElement('div');
  row.className = 'reactions';
  for (const [emoji, users] of entries) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reaction';
    btn.dataset.react = emoji;
    if (users[me]) btn.classList.add('is-mine');
    const count = Object.keys(users).length;
    btn.textContent = count > 1 ? `${emoji} ${count}` : emoji;
    row.appendChild(btn);
  }
  return row;
}

/* ---------- Закреплённое и подзаголовок ---------- */

function renderPinned(s) {
  const bar = $('pinnedBar');
  const pin = s.thread.pinned;
  if (!pin?.msgId) {
    bar.hidden = true;
    delete bar.dataset.pinnedId;
    return;
  }
  bar.hidden = false;
  bar.dataset.pinnedId = pin.msgId;
  $('pinnedText').textContent = pin.text || 'Сообщение';
}

function labelOf(m) {
  if (m.kind === 'voice') return '🎤 Голосовое';
  if (m.kind === 'media') return m.text ? previewOf(m.text) : '📷 Медиа';
  return previewOf(m.text);
}

function updateSubtitle(s) {
  const sub = $('chatSubtitle');
  if (!sub) return;
  const chat = s.chats.find((c) => c.id === s.activeChatId);
  let text = '';
  if (chat?.type === 'notes') text = 'Только для вас';
  else if (chat?.peerUid) text = presenceText(s.users[chat.peerUid]);
  sub.textContent = text;
  sub.hidden = !text;
}

function renderSelectBar(s) {
  const on = s.thread.selecting;
  $('selectBar').hidden = !on;
  $('threadList').classList.toggle('is-selecting', on);
  $('selectCount').textContent = `Выбрано: ${s.thread.selected.length}`;
}

/* ---------- Прочтение ---------- */

function scheduleRead(s) {
  const chatId = s.thread.chatId;
  if (!chatId || document.hidden) return;
  const peerMsgs = s.thread.messages.filter((m) => m.senderId !== s.user.uid && m.status === 'sent');
  if (!peerMsgs.length) return;
  clearTimeout(view.markTimer);
  view.markTimer = setTimeout(() => {
    markThreadRead(chatId).catch(() => {});
    const chat = store.get().chats.find((c) => c.id === chatId);
    if (chat?.unread > 0) updateChatFlags(chatId, { unread: 0 }).catch(() => {});
  }, 400);
}

/* ---------- Жесты и клики ---------- */

function onListClick(e) {
  if (view.longPressFired) {
    view.longPressFired = false;
    return;
  }
  const s = store.get();
  const chatId = s.thread.chatId;

  const retry = e.target.closest('[data-retry-id]');
  if (retry) {
    retryFailed(retry.dataset.retryId).catch(() => {});
    return;
  }
  const quote = e.target.closest('[data-quote-id]');
  if (quote) {
    scrollToMessage(quote.dataset.quoteId);
    return;
  }
  const react = e.target.closest('[data-react]');
  if (react) {
    const msgEl = react.closest('.msg');
    toggleReaction(chatId, msgEl.dataset.msgId, react.dataset.react).catch(toastError);
    return;
  }

  const msgEl = e.target.closest('.msg');
  if (!msgEl) return;
  const id = msgEl.dataset.msgId;

  if (s.thread.selecting) {
    toggleSelect(id);
    return;
  }

  const now = Date.now();
  if (view.lastTap.id === id && now - view.lastTap.t < DOUBLE_TAP_MS) {
    view.lastTap = { id: null, t: 0 };
    toggleReaction(chatId, id, '❤️').catch(toastError);
  } else {
    view.lastTap = { id, t: now };
  }
}

function onPointerDown(e) {
  const el = e.target.closest('.msg');
  if (!el || e.button > 0) return;
  view.longPressFired = false;
  const id = el.dataset.msgId;
  view.gesture = {
    id,
    x: e.clientX,
    y: e.clientY,
    replied: false,
    timer: setTimeout(() => {
      view.longPressFired = true;
      view.gesture = null;
      openActions(id);
    }, LONG_PRESS_MS),
  };
}

function onPointerMove(e) {
  const g = view.gesture;
  if (!g) return;
  const dx = e.clientX - g.x;
  const dy = e.clientY - g.y;
  if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(g.timer);
  if (dx < -60 && Math.abs(dy) < 30 && !g.replied && !store.get().thread.selecting) {
    g.replied = true;
    clearTimeout(g.timer);
    const msg = store.get().thread.messages.find((m) => m.id === g.id);
    if (msg && !msg.deletedForAll) {
      patchThread({ reply: msg, editing: null });
      $('composerInput').focus();
    }
  }
}

function endGesture() {
  if (view.gesture) clearTimeout(view.gesture.timer);
  view.gesture = null;
}

/* ---------- Действия над сообщением ---------- */

function openActions(id) {
  const s = store.get();
  const chatId = s.thread.chatId;
  const m = s.thread.messages.find((x) => x.id === id);
  if (!m || !chatId) return;
  const mine = m.senderId === s.user.uid;
  const deleted = m.deletedForAll;
  const pinned = s.thread.pinned?.msgId === m.id;

  const actions = [];
  if (!deleted) actions.push({ label: 'Ответить', run: () => { patchThread({ reply: m, editing: null }); $('composerInput').focus(); } });
  if (!deleted && m.text) actions.push({ label: 'Копировать', run: () => copyText(m.text) });
  if (mine && !deleted && m.kind === 'text') {
    actions.push({ label: 'Редактировать', run: () => patchThread({ editing: { id: m.id, text: m.text }, reply: null }) });
  }
  if (!deleted) actions.push({ label: 'Переслать', run: () => openForward([m], s) });
  if (!deleted) actions.push({ label: pinned ? 'Открепить' : 'Закрепить', run: () => togglePinned(chatId, m).catch(toastError) });
  if (!deleted) actions.push({ label: 'Выбрать', run: () => startSelect(m.id) });
  if (m.status === 'failed') actions.push({ label: 'Отправить ещё раз', run: () => retryFailed(m.id).catch(() => {}) });
  actions.push({ label: 'Удалить у меня', danger: true, run: () => deleteForMe(chatId, m.id).catch(toastError) });
  if (mine && !deleted && m.status === 'sent') {
    actions.push({ label: 'Удалить у всех', danger: true, run: () => deleteForAll(chatId, m.id).catch(toastError) });
  }

  const reactions = deleted || m.status !== 'sent' ? null : REACTIONS.map((emoji) => ({
    emoji,
    run: () => toggleReaction(chatId, m.id, emoji).catch(toastError),
  }));

  openSheet({
    title: m.text ? previewOf(m.text).slice(0, 48) : labelOf(m),
    reactions,
    actions,
  });
}

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast('Скопировано'),
      () => showToast('Не удалось скопировать', 'error')
    );
  } else {
    showToast('Копирование недоступно в этом браузере', 'error');
  }
}

function openForward(messages, s) {
  const me = s.user.uid;
  const first = messages[0];
  const chat = s.chats.find((c) => c.id === s.thread.chatId);
  const fromName = first.senderId === me ? (s.user.displayName || s.user.username) : (chat ? titleOf(chat, s.users) : 'Собеседник');
  const targets = s.chats.filter((c) => !c.archived);
  if (!targets.length) {
    showToast('Нет чатов для пересылки', 'error');
    return;
  }
  openSheet({
    title: 'Переслать в чат',
    actions: targets.map((c) => ({
      label: titleOf(c, s.users),
      run: () => {
        forwardMessages(c.id, messages, fromName)
          .then(() => {
            showToast('Переслано');
            exitSelect();
          })
          .catch(toastError);
      },
    })),
  });
}

/* ---------- Выбор нескольких ---------- */

function startSelect(id) {
  patchThread({ selecting: true, selected: [id] });
}

function toggleSelect(id) {
  const current = store.get().thread.selected;
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  if (!next.length) exitSelect();
  else patchThread({ selected: next });
}

function exitSelect() {
  patchThread({ selecting: false, selected: [] });
}

function selectedMessages(s) {
  const ids = new Set(s.thread.selected);
  return s.thread.messages.filter((m) => ids.has(m.id) && !m.deletedForAll);
}

async function bulkDeleteForMe(ids) {
  const chatId = store.get().thread.chatId;
  for (const id of ids) await deleteForMe(chatId, id).catch(() => {});
  exitSelect();
}

async function bulkDeleteForAll(ids) {
  const s = store.get();
  const chatId = s.thread.chatId;
  const mine = ids.filter((id) => s.thread.messages.find((m) => m.id === id)?.senderId === s.user.uid);
  for (const id of mine) await deleteForAll(chatId, id).catch(() => {});
  if (mine.length !== ids.length) showToast('Чужие сообщения удалить у всех нельзя', 'error');
  exitSelect();
}

/* ---------- Навигация внутри ленты ---------- */

function scrollToMessage(id) {
  const list = $('threadList');
  const el = list.querySelector(`[data-msg-id="${id}"]`);
  if (!el) {
    showToast('Сообщение не загружено: прокрутите историю выше');
    return;
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('is-highlight');
  setTimeout(() => el.classList.remove('is-highlight'), 1300);
}

function toastError(err) {
  console.error('[chat]', err);
  showToast(err?.message || 'Что-то пошло не так', 'error');
}

