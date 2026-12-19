/**
 * Безопасный текст сообщений: разметка Markdown-lite собирается из DOM-узлов.
 * innerHTML не используется, поэтому XSS через текст сообщения невозможен.
 *   `код`  *жирный*  _курсив_  https://ссылка  @ник
 */
const TOKEN_RE = /(`[^`\n]{1,200}`)|(\*[^*\n]{1,200}\*)|(_[^_\n]{1,200}_)|(https:\/\/[^\s<>"']{3,500})|(@[a-zA-Z0-9_]{3,20})/g;

export function renderRichText(text, { highlight = '' } = {}) {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const match of String(text).matchAll(TOKEN_RE)) {
    const [raw] = match;
    if (match.index > last) appendText(frag, text.slice(last, match.index), highlight);
    last = match.index + raw.length;

    if (raw.startsWith('`')) {
      const el = document.createElement('code');
      el.textContent = raw.slice(1, -1);
      frag.appendChild(el);
    } else if (raw.startsWith('*')) {
      const el = document.createElement('strong');
      appendText(el, raw.slice(1, -1), highlight);
      frag.appendChild(el);
    } else if (raw.startsWith('_')) {
      const el = document.createElement('em');
      appendText(el, raw.slice(1, -1), highlight);
      frag.appendChild(el);
    } else if (raw.startsWith('https://')) {
      const el = document.createElement('a');
      el.href = raw;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
      el.textContent = raw;
      frag.appendChild(el);
    } else {
      const el = document.createElement('span');
      el.className = 'mention';
      el.textContent = raw;
      frag.appendChild(el);
    }
  }
  if (last < text.length) appendText(frag, text.slice(last), highlight);
  return frag;
}

function appendText(parent, text, highlight) {
  if (!highlight) {
    parent.appendChild(document.createTextNode(text));
    return;
  }
  const lower = text.toLowerCase();
  const needle = highlight.toLowerCase();
  let idx = 0;
  while (idx < text.length) {
    const found = lower.indexOf(needle, idx);
    if (found === -1) {
      parent.appendChild(document.createTextNode(text.slice(idx)));
      break;
    }
    if (found > idx) parent.appendChild(document.createTextNode(text.slice(idx, found)));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(found, found + needle.length);
    parent.appendChild(mark);
    idx = found + needle.length;
  }
}

/** Превью для списка и ответов: без разметки, до 120 символов. */
export function previewOf(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
}
