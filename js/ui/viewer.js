/**
 * Полноэкранный просмотр фото и видео: листание стрелками и свайпом,
 * двойной тап / двойной клик — увеличение. Щипок (pinch) пока не поддержан.
 */
let items = [];
let index = 0;
let zoomed = false;
let root = null;

function build() {
  root = document.createElement('div');
  root.className = 'viewer';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Просмотр медиа');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'viewer__close btn btn--icon';
  close.setAttribute('aria-label', 'Закрыть');
  close.textContent = '✕';
  close.addEventListener('click', closeViewer);

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'viewer__nav viewer__nav--prev btn btn--icon';
  prev.setAttribute('aria-label', 'Предыдущее');
  prev.textContent = '‹';
  prev.addEventListener('click', () => step(-1));

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'viewer__nav viewer__nav--next btn btn--icon';
  next.setAttribute('aria-label', 'Следующее');
  next.textContent = '›';
  next.addEventListener('click', () => step(1));

  const stage = document.createElement('div');
  stage.className = 'viewer__stage';
  stage.addEventListener('dblclick', toggleZoom);

  const counter = document.createElement('div');
  counter.className = 'viewer__counter';

  root.append(close, prev, stage, next, counter);
  document.body.appendChild(root);

  let startX = 0;
  let startY = 0;
  let tracking = false;
  stage.addEventListener('pointerdown', (e) => { startX = e.clientX; startY = e.clientY; tracking = true; });
  stage.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) && !zoomed) step(dx < 0 ? 1 : -1);
    else if (dy > 120 && Math.abs(dy) > Math.abs(dx)) closeViewer();
  });

  root.addEventListener('click', (e) => {
    if (e.target === root) closeViewer();
  });
  document.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
}

function render() {
  const stage = root.querySelector('.viewer__stage');
  const counter = root.querySelector('.viewer__counter');
  const item = items[index];
  stage.replaceChildren();
  zoomed = false;
  stage.classList.remove('is-zoomed');

  let el;
  if (item.type === 'video') {
    el = document.createElement('video');
    el.controls = true;
    el.playsInline = true;
    el.src = item.url;
  } else {
    el = document.createElement('img');
    el.alt = 'Фото';
    el.src = item.url;
    el.draggable = false;
  }
  el.className = 'viewer__media';
  stage.appendChild(el);

  const many = items.length > 1;
  root.querySelector('.viewer__nav--prev').hidden = !many;
  root.querySelector('.viewer__nav--next').hidden = !many;
  counter.textContent = many ? `${index + 1} / ${items.length}` : '';
}

function step(delta) {
  if (items.length < 2) return;
  index = (index + delta + items.length) % items.length;
  render();
}

function toggleZoom() {
  zoomed = !zoomed;
  root.querySelector('.viewer__stage').classList.toggle('is-zoomed', zoomed);
}

export function openViewer(list, startIndex = 0) {
  if (!root) build();
  items = list;
  index = Math.min(Math.max(0, startIndex), list.length - 1);
  root.hidden = false;
  document.body.classList.add('is-viewing');
  render();
}

export function closeViewer() {
  if (!root || root.hidden) return;
  const video = root.querySelector('video');
  if (video) video.pause();
  root.hidden = true;
  root.querySelector('.viewer__stage').replaceChildren();
  document.body.classList.remove('is-viewing');
}
