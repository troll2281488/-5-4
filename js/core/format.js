/** Форматирование времени и присутствия на русском языке. */
const pad = (n) => String(n).padStart(2, '0');

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

function hm(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Время в списке чатов: HH:MM сегодня, «вчера», далее дата. */
export function formatChatTime(ts, now = Date.now()) {
  if (!ts) return '';
  const d = new Date(ts);
  const n = new Date(now);
  if (sameDay(d, n)) return hm(d);
  const yesterday = new Date(now);
  yesterday.setDate(n.getDate() - 1);
  if (sameDay(d, yesterday)) return 'вчера';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}

/** Присутствие: «был(а) только что», «5 мин назад», «сегодня в 18:30», «вчера в 18:30». */
export function formatPresence(ts, now = Date.now()) {
  if (!ts) return '';
  const diff = now - ts;
  if (diff < 60_000) return 'был(а) только что';
  if (diff < 3_600_000) return `был(а) ${Math.floor(diff / 60_000)} мин назад`;
  const d = new Date(ts);
  const n = new Date(now);
  if (sameDay(d, n)) return `был(а) сегодня в ${hm(d)}`;
  const yesterday = new Date(now);
  yesterday.setDate(n.getDate() - 1);
  if (sameDay(d, yesterday)) return `был(а) вчера в ${hm(d)}`;
  return `был(а) ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}

/** Разделитель дат в ленте: «Сегодня», «Вчера», далее дата. */
export function formatDateLabel(ts, now = Date.now()) {
  if (!ts) return '';
  const d = new Date(ts);
  const n = new Date(now);
  if (sameDay(d, n)) return 'Сегодня';
  const yesterday = new Date(now);
  yesterday.setDate(n.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Вчера';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function formatClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function sameDayTs(a, b) {
  return sameDay(new Date(a), new Date(b));
}
