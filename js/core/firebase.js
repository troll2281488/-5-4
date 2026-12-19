/**
 * Подключение Firebase Realtime Database (SDK 9.6.1, версия зафиксирована).
 * Используется та же база и тот же формат данных, что у старой версии Don.
 * Firebase Auth не используется: вход по нику и паролю, как в старом приложении.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.6.1/firebase-app.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/9.6.1/firebase-database.js';

export {
  ref,
  get,
  set,
  update,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  query,
  orderByKey,
  startAt,
  endAt,
  endBefore,
  limitToFirst,
  limitToLast,
  onDisconnect,
  serverTimestamp,
  increment,
  runTransaction,
} from 'https://www.gstatic.com/firebasejs/9.6.1/firebase-database.js';

// Конфиг текущего проекта (клиентский, публичный по определению).
export const firebaseConfig = {
  apiKey: 'AIzaSyA2CuM61jyNiMcXstm_aUsIOwabfiTkKuo',
  authDomain: 'donor-fd6ea.firebaseapp.com',
  databaseURL: 'https://donor-fd6ea-default-rtdb.firebaseio.com',
  projectId: 'donor-fd6ea',
  storageBucket: 'donor-fd6ea.firebasestorage.app',
  messagingSenderId: '825423285184',
  appId: '1:825423285184:web:77f0160f05609e81381625',
};

export function isFirebaseConfigured() {
  return !Object.values(firebaseConfig).some((v) => String(v).includes('REPLACE_ME'));
}

let instances = null;

export function getFirebase() {
  if (!instances) {
    const app = initializeApp(firebaseConfig);
    instances = { app, db: getDatabase(app) };
  }
  return instances;
}
