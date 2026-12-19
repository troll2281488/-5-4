/**
 * Нижние шторки: действия над сообщением, быстрые реакции, выбор чата для пересылки.
 * Закрываются по клику на фон и по Escape.
 */
let current = null;

export function openSheet({ title = '', reactions = null, actions = [] }) {
  closeSheet();

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.addEventListener('click', closeSheet);

  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', title || 'Действия');

  sheet.append(grabber());

  if (reactions) {
    const bar = document.createElement('div');
    bar.className = 'sheet__reactions';
    for (const { emoji, run } of reactions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sheet__emoji';
      btn.setAttribute('aria-label', `Реакция ${emoji}`);
      btn.textContent = emoji;
      btn.addEventListener('click', () => {
        closeSheet();
        run();
      });
      bar.appendChild(btn);
    }
    sheet.appendChild(bar);
  }

  if (title) {
    const h = document.createElement('p');
    h.className = 'sheet__title';
    h.textContent = title;
    sheet.appendChild(h);
  }

  const list = document.createElement('div');
  list.className = 'sheet__list';
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = action.danger ? 'sheet__item sheet__item--danger' : 'sheet__item';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      closeSheet();
      action.run();
    });
    list.appendChild(btn);
  }
  sheet.appendChild(list);

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'sheet__item sheet__item--cancel';
  cancel.textContent = 'Отмена';
  cancel.addEventListener('click', closeSheet);
  sheet.appendChild(cancel);

  document.body.append(backdrop, sheet);
  document.body.classList.add('is-sheet-open');
  current = { backdrop, sheet };
  requestAnimationFrame(() => sheet.classList.add('is-open'));
  cancel.focus({ preventScroll: true });
}

function grabber() {
  const g = document.createElement('div');
  g.className = 'sheet__grabber';
  g.setAttribute('aria-hidden', 'true');
  return g;
}

export function closeSheet() {
  if (!current) return;
  current.backdrop.remove();
  current.sheet.remove();
  current = null;
  document.body.classList.remove('is-sheet-open');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
});
