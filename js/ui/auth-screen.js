/**
 * Экран входа и регистрации. Ошибки показываются текстом, без alert().
 */
import { store } from '../core/store.js';
import { register, login, AuthError } from '../modules/auth.js';

let mode = 'login';

export function bindAuthScreen() {
  const form = document.getElementById('authForm');
  if (!form) return;

  document.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.authMode));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    const displayName = String(fd.get('displayName') || '').trim();
    const submit = form.querySelector('button[type="submit"]');

    submit.disabled = true;
    store.set({ authError: '' });
    try {
      if (mode === 'register') await register({ username, password, displayName });
      else await login({ username, password });
      // Дальше сработает onAuthStateChanged в session.js.
    } catch (err) {
      console.error('[auth]', err);
      store.set({
        authError: err instanceof AuthError ? err.message : 'Не удалось войти. Попробуйте ещё раз.',
      });
    } finally {
      submit.disabled = false;
    }
  });

  setMode('login');
}

function setMode(next) {
  mode = next;
  const isRegister = next === 'register';
  document.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.authMode === next));
  });
  const nameField = document.getElementById('displayNameField');
  if (nameField) nameField.hidden = !isRegister;
  const password = document.getElementById('authPassword');
  if (password) password.autocomplete = isRegister ? 'new-password' : 'current-password';
  const submit = document.querySelector('#authForm button[type="submit"]');
  if (submit) submit.textContent = isRegister ? 'Создать аккаунт' : 'Войти';
  store.set({ authError: '' });
}

export function renderAuthScreen() {
  const s = store.get();
  const screen = document.getElementById('authScreen');
  if (!screen) return;
  screen.hidden = s.authStatus !== 'signed-out';
  const error = document.getElementById('authError');
  if (error) error.textContent = s.authError || '';
}
