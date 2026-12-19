/**
 * Тост-уведомления на русском языке. Текст — только через textContent.
 */
const MAX_VISIBLE = 3;

export function showToast(message, type = 'info', duration = 3200) {
  const container = document.getElementById('toasts');
  if (!container) return;

  while (container.children.length >= MAX_VISIBLE) {
    container.firstElementChild.remove();
  }

  const toast = document.createElement('div');
  toast.className = type === 'error' ? 'toast toast--error' : 'toast';
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 220);
  }, duration);
}

/**
 * Глобальный перехватчик ошибок: вместо молчаливых падений — понятное сообщение.
 */
export function installGlobalErrorHandler() {
  const friendly = 'Что-то пошло не так. Попробуйте ещё раз.';
  window.addEventListener('error', (event) => {
    console.error('[DonorGram]', event.error || event.message);
    showToast(friendly, 'error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error('[DonorGram] promise', event.reason);
    showToast(friendly, 'error');
  });
}
