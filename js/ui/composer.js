/**
 * Композер: текст, черновики, ответ, редактирование, вложения (фото, видео, альбом),
 * голосовые с волной, блокировкой (свайп вверх) и отменой (свайп влево).
 */
import { store, patchThread } from '../core/store.js';
import { writeDraft } from '../core/drafts.js';
import { sendMessage, editMessage } from '../modules/messages.js';
import { maxUploadSize } from '../core/cloudinary.js';
import { prepareImage, fileKind } from '../core/media.js';
import { canRecordVoice, startVoiceRecording } from '../modules/voice.js';
import { previewOf } from '../core/markup.js';
import { formatDuration } from '../core/format.js';
import { showToast } from './toast.js';
import { titleOf } from '../modules/chats.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LOCK_DY = -60;
const CANCEL_DX = -90;
const BAR_COUNT = 40;
const MAX_FILES = 10;

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;

const st = {
  files: [],
  rec: null,
  recStarting: false,
  stopRequested: false,
  locked: false,
  cancelPending: false,
  startX: 0,
  startY: 0,
  bars: [],
  lastChatId: null,
  draftTimer: null,
  lastMode: null,
};

export function bindComposer() {
  const input = $('composerInput');
  const send = $('composerSend');
  const file = $('composerFile');

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !isTouch) {
      e.preventDefault();
      send_();
    }
  });

  send.addEventListener('pointerdown', (e) => {
    if (sendMode() === 'mic') {
      send.setPointerCapture?.(e.pointerId);
      startRecord(e);
    }
  });
  send.addEventListener('pointermove', onRecMove);
  send.addEventListener('pointerup', onRecUp);
  send.addEventListener('pointercancel', onRecUp);
  send.addEventListener('click', () => {
    if (sendMode() === 'send') send_();
  });

  $('composerAttach').addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const picked = Array.from(file.files || []);
    file.value = '';
    st.files = [...st.files, ...picked].slice(0, MAX_FILES);
    updateMode();
    renderBars(store.get());
  });

  $('replyCancel').addEventListener('click', () => patchThread({ reply: null }));
  $('editCancel').addEventListener('click', () => {
    patchThread({ editing: null });
    $('composerInput').value = '';
    updateMode();
  });
  $('attachCancel').addEventListener('click', () => {
    st.files = [];
    updateMode();
    renderBars(store.get());
  });
  $('recordCancelBtn').addEventListener('click', cancelRecord);
  $('recordSendBtn').addEventListener('click', () => finishRecord(true));

  store.subscribe(onStore);
  updateMode();
}

function sendMode() {
  const input = $('composerInput');
  const hasContent = input.value.trim().length > 0 || st.files.length > 0 || !!store.get().thread.editing;
  return hasContent ? 'send' : 'mic';
}

function updateMode() {
  const btn = $('composerSend');
  const mode = sendMode();
  btn.dataset.mode = mode;
  btn.textContent = mode === 'send' ? '➤' : '🎤';
  btn.setAttribute('aria-label', mode === 'send' ? 'Отправить' : 'Удерживайте, чтобы записать голосовое');
  st.lastMode = mode;
  autosize();
}

function autosize() {
  const input = $('composerInput');
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
}

function onInput() {
  const s = store.get();
  const chatId = s.thread.chatId;
  updateMode();
  if (!chatId || s.thread.editing) return;
  const text = $('composerInput').value;
  const drafts = { ...s.drafts };
  if (text.trim()) drafts[chatId] = text;
  else delete drafts[chatId];
  store.set({ drafts });
  clearTimeout(st.draftTimer);
  st.draftTimer = setTimeout(() => writeDraft(chatId, text), 300);
}

function onStore(s) {
  const chatId = s.thread.chatId;
  if (chatId !== st.lastChatId) {
    st.lastChatId = chatId;
    st.files = [];
    $('composerInput').value = chatId ? (s.drafts[chatId] || '') : '';
    updateMode();
  }
  if (s.thread.editing && $('composerInput').dataset.editId !== s.thread.editing.id) {
    $('composerInput').dataset.editId = s.thread.editing.id;
    $('composerInput').value = s.thread.editing.text || '';
    $('composerInput').focus();
    updateMode();
  }
  if (!s.thread.editing && $('composerInput').dataset.editId) {
    delete $('composerInput').dataset.editId;
  }
  renderBars(s);
}

function renderBars(s) {
  const t = s.thread;
  toggle($('replyBar'), !!t.reply);
  if (t.reply) {
    $('replyLabel').textContent = `Ответ: ${senderLabel(t.reply, s)}`;
    $('replyText').textContent = labelFor(t.reply);
  }
  toggle($('editBar'), !!t.editing);
  toggle($('attachBar'), st.files.length > 0);
  if (st.files.length) {
    const photos = st.files.filter((f) => fileKind(f) === 'image').length;
    const videos = st.files.filter((f) => fileKind(f) === 'video').length;
    $('attachText').textContent = [photos && `фото: ${photos}`, videos && `видео: ${videos}`]
      .filter(Boolean).join(', ') || 'файлы';
  }
}

function toggle(el, show) {
  el.hidden = !show;
}

function senderLabel(m, s) {
  if (m.senderId === s.user?.uid) return 'Вы';
  const chat = s.chats.find((c) => c.id === s.thread.chatId);
  return chat ? titleOf(chat, s.users) : 'Собеседник';
}

function labelFor(m) {
  if (m.deletedForAll) return 'Сообщение удалено';
  if (m.kind === 'voice') return '🎤 Голосовое';
  if (m.kind === 'media') return m.text ? previewOf(m.text) : '📷 Медиа';
  return previewOf(m.text);
}

/** Формат ответа как в старой версии: { msgId, senderName, text }. */
export function replyPayload(m) {
  if (!m) return undefined;
  return {
    msgId: m.id,
    senderName: m.senderName || senderLabel(m, store.get()),
    text: previewOf(labelFor(m)).slice(0, 100),
  };
}

/* ---------- Отправка ---------- */

function send_() {
  send().catch((err) => {
    console.error('[send]', err);
    showToast(err.message || 'Не удалось отправить', 'error');
  });
}

async function send() {
  const s = store.get();
  const chatId = s.thread.chatId;
  if (!chatId || !s.user || st.rec) return;
  const input = $('composerInput');
  const text = input.value.trim();
  const thread = s.thread;

  if (thread.editing) {
    if (!text) return;
    const id = thread.editing.id;
    input.value = '';
    patchThread({ editing: null });
    updateMode();
    await editMessage(chatId, id, text);
    return;
  }

  if (st.files.length) {
    const blobs = await prepareFiles(st.files);
    st.files = [];
    if (!blobs.length) {
      updateMode();
      renderBars(store.get());
      return;
    }
    const reply = replyPayload(thread.reply);
    input.value = '';
    patchThread({ reply: null });
    updateMode();
    renderBars(store.get());
    // Старый формат хранит один файл на сообщение, поэтому альбом — это несколько сообщений.
    for (let i = 0; i < blobs.length; i++) {
      await sendMessage(chatId, { text: i === 0 ? text || undefined : undefined, replyTo: i === 0 ? reply : undefined }, [blobs[i]]);
    }
    return;
  }

  if (!text) return;
  const reply = replyPayload(thread.reply);
  input.value = '';
  patchThread({ reply: null });
  updateMode();
  writeDraft(chatId, '');
  store.set({ drafts: withoutKey(store.get().drafts, chatId) });
  await sendMessage(chatId, { kind: 'text', text: text.slice(0, 4000), replyTo: reply });
}

function withoutKey(obj, key) {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

async function prepareFiles(files) {
  const out = [];
  for (const file of files) {
    const kind = fileKind(file);
    if (kind === 'image') {
      const prepared = await prepareImage(file);
      if (prepared.blob.size > maxUploadSize('image')) {
        showToast(`Фото «${file.name}» слишком большое`, 'error');
        continue;
      }
      out.push({ blob: prepared.blob, type: 'image', resourceType: 'image', duration: 0 });
    } else if (kind === 'video') {
      if (file.size > maxUploadSize('video')) {
        showToast(`Видео «${file.name}» слишком большое для этого хранилища`, 'error');
        continue;
      }
      out.push({ blob: file, type: 'video', resourceType: 'video', duration: 0 });
    } else {
      showToast(`Формат «${file.name}» не поддерживается`, 'error');
    }
  }
  return out;
}

/* ---------- Голосовое ---------- */

async function startRecord(e) {
  const s = store.get();
  if (!s.thread.chatId) return;
  if (!canRecordVoice()) {
    showToast('Запись голоса не поддерживается в этом браузере', 'error');
    return;
  }
  st.stopRequested = false;
  st.locked = false;
  st.cancelPending = false;
  st.startX = e.clientX;
  st.startY = e.clientY;
  st.recStarting = true;
  try {
    st.rec = await startVoiceRecording({ onLevel });
  } catch (err) {
    st.recStarting = false;
    showToast('Нет доступа к микрофону', 'error');
    return;
  }
  st.recStarting = false;
  showRecordBar(true);
  resetBars();
  if (st.stopRequested) {
    if (st.locked) return;
    finishRecord(!st.cancelPending);
  }
}

function onRecMove(e) {
  if (!st.rec && !st.recStarting) return;
  const dx = e.clientX - st.startX;
  const dy = e.clientY - st.startY;
  if (!st.locked && dy <= LOCK_DY) {
    st.locked = true;
    $('recordHint').textContent = 'Запись закреплена';
    $('recordSendBtn').hidden = false;
  }
  if (!st.locked) {
    st.cancelPending = dx <= CANCEL_DX;
    $('recordHint').textContent = st.cancelPending ? 'Отпустите, чтобы отменить' : '← отмена · ↑ закрепить';
  }
}

function onRecUp() {
  if (st.recStarting) {
    st.stopRequested = true;
    return;
  }
  if (!st.rec || st.locked) return;
  finishRecord(!st.cancelPending);
}

async function finishRecord(shouldSend) {
  const rec = st.rec;
  st.rec = null;
  st.locked = false;
  st.cancelPending = false;
  showRecordBar(false);
  if (!rec) return;
  const res = await rec.stop();
  if (!shouldSend || res.duration < 1 || !res.blob.size) {
    if (shouldSend && res.duration < 1) showToast('Слишком короткое голосовое');
    return;
  }
  const s = store.get();
  const chatId = s.thread.chatId;
  if (!chatId) return;
  const reply = replyPayload(s.thread.reply);
  patchThread({ reply: null });
  renderBars(store.get());
  await sendMessage(
    chatId,
    { kind: 'voice', duration: Math.round(res.duration), waveform: res.waveform, replyTo: reply },
    [{ blob: res.blob, type: 'audio', resourceType: 'video', duration: res.duration }]
  );
}

function cancelRecord() {
  if (st.rec) st.rec.cancel();
  st.rec = null;
  st.locked = false;
  showRecordBar(false);
}

function showRecordBar(show) {
  toggle($('recordBar'), show);
  $('recordSendBtn').hidden = !(show && st.locked);
  if (show) $('recordHint').textContent = '← отмена · ↑ закрепить';
}

function resetBars() {
  st.bars = [];
  const svg = $('recordWave');
  svg.replaceChildren();
  for (let i = 0; i < BAR_COUNT; i++) {
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('class', 'record-bar__bar');
    r.setAttribute('rx', '1.5');
    r.setAttribute('width', String(100 / BAR_COUNT * 0.6));
    r.setAttribute('x', String(i * (100 / BAR_COUNT) + 100 / BAR_COUNT * 0.2));
    r.setAttribute('y', '20');
    r.setAttribute('height', '2');
    svg.appendChild(r);
  }
  svg.setAttribute('viewBox', '0 0 100 40');
  svg.setAttribute('preserveAspectRatio', 'none');
}

function onLevel(seconds, level) {
  st.bars.push(level);
  if (st.bars.length > BAR_COUNT) st.bars.shift();
  const rects = $('recordWave').querySelectorAll('rect');
  const offset = BAR_COUNT - st.bars.length;
  rects.forEach((r, i) => {
    const v = i >= offset ? st.bars[i - offset] : 0;
    const h = Math.max(2, Math.min(40, v * 220));
    r.setAttribute('height', String(h));
    r.setAttribute('y', String((40 - h) / 2));
  });
  $('recordTime').textContent = formatDuration(seconds);
}

