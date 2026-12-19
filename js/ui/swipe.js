/**
 * Свайпы по строкам списка чатов: влево — архив, вправо — закрепить.
 * Смещение задаётся через CSS-переменную --swipe-x, а не через HTML-атрибут style.
 */
const THRESHOLD = 72;
const MAX_OFFSET = 120;

export function bindChatSwipe(container, { onLeft, onRight }) {
  let row = null;
  let startX = 0;
  let startY = 0;
  let offset = 0;
  let dragging = false;
  let suppressClick = false;

  container.addEventListener('pointerdown', (event) => {
    const el = event.target.closest('.chat-row');
    if (!el) return;
    row = el;
    startX = event.clientX;
    startY = event.clientY;
    offset = 0;
    dragging = false;
  });

  container.addEventListener('pointermove', (event) => {
    if (!row) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!dragging) {
      // Горизонтальный жест начинается только если он явно сильнее вертикального (иначе это скролл).
      if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx)) return;
      dragging = true;
      row.classList.add('is-dragging');
    }
    offset = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx));
    row.style.setProperty('--swipe-x', `${offset}px`);
  });

  const finish = () => {
    if (!row) return;
    const el = row;
    const finalOffset = offset;
    const wasDragging = dragging;
    row = null;
    dragging = false;
    el.classList.remove('is-dragging');
    el.style.removeProperty('--swipe-x');
    if (!wasDragging) return;

    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (finalOffset <= -THRESHOLD) onLeft(el.dataset.chatId);
    else if (finalOffset >= THRESHOLD) onRight(el.dataset.chatId);
  };

  container.addEventListener('pointerup', finish);
  container.addEventListener('pointercancel', finish);

  // Клик после свайпа не должен открывать чат.
  container.addEventListener('click', (event) => {
    if (suppressClick) {
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);
}
