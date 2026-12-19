/**
 * Вход и регистрация как в старой версии: ник + пароль в users/{ник}.
 * Пароль сравнивается на клиенте, потому что так устроена текущая база.
 * Это ограничение известно и принято для личного использования.
 */
import { getFirebase, ref, get, set } from '../core/firebase.js';
import { writeSessionId, clearSessionId } from '../core/session-store.js';
import { startSession, endSession } from './session.js';

// Ник совпадает с ключом в базе, поэтому нельзя . # $ [ ] / и пробелы.
const NICK_RE = /^[\p{L}\p{N}_]{2,20}$/u;

export class AuthError extends Error {}

function db() {
  try {
    return getFirebase().db;
  } catch {
    throw new AuthError('Не удалось подключиться к базе');
  }
}

export async function login({ username, password }) {
  const nick = username.trim();
  if (!nick || !password) throw new AuthError('Введите ник и пароль');
  const snap = await get(ref(db(), `users/${nick}`));
  const user = snap.val();
  if (!user || user.password !== password) throw new AuthError('Неверный ник или пароль');
  if (user.blocked) throw new AuthError('Аккаунт заблокирован');
  writeSessionId(nick);
  await startSession(nick);
}

export async function register({ username, password, displayName }) {
  const nick = username.trim();
  if (!NICK_RE.test(nick)) {
    throw new AuthError('Ник: от 2 до 20 символов, буквы, цифры и _');
  }
  if (password.length < 4) throw new AuthError('Пароль не короче 4 символов');

  const exists = await get(ref(db(), `users/${nick}`));
  if (exists.exists()) throw new AuthError('Этот ник уже занят');

  await set(ref(db(), `users/${nick}`), {
    name: (displayName || nick).slice(0, 64),
    avatar: nick.slice(0, 2).toUpperCase(),
    password,
    createdAt: Date.now(),
    status: 'offline',
    blocked: false,
    bio: '',
  });
  writeSessionId(nick);
  await startSession(nick);
}

export async function logout() {
  await endSession();
  clearSessionId();
}
