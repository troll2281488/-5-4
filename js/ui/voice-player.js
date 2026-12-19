/**
 * Голосовое сообщение: play/pause, волна (SVG), перемотка кликом по волне, скорость 1× / 1.5× / 2×.
 * Волна рисуется через атрибуты SVG, а не через style, поэтому CSP и правила проекта не нарушаются.
 */
import { formatDuration } from '../core/format.js';

const SPEEDS = [1, 1.5, 2];
const W = 240;
const H = 32;
let current = null; // единственный играющий плеер

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createVoicePlayer(att, fallbackDuration = 0, waveform = []) {
  const bars = waveform.length ? waveform : new Array(48).fill(0.3);
  const duration = att.duration || fallbackDuration || 0;

  const wrap = document.createElement('div');
  wrap.className = 'voice';

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'voice__play';
  play.setAttribute('aria-label', 'Воспроизвести');
  play.textContent = '▶';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'voice__wave');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'slider');
  svg.setAttribute('aria-label', 'Перемотка');

  const barW = W / bars.length;
  const rects = bars.map((v, i) => {
    const h = Math.max(3, v * H);
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(i * barW + barW * 0.2));
    rect.setAttribute('y', String((H - h) / 2));
    rect.setAttribute('width', String(barW * 0.6));
    rect.setAttribute('height', String(h));
    rect.setAttribute('rx', '1.5');
    rect.setAttribute('class', 'voice__bar');
    svg.appendChild(rect);
    return rect;
  });

  const meta = document.createElement('div');
  meta.className = 'voice__meta';
  const time = document.createElement('span');
  time.className = 'voice__time';
  time.textContent = formatDuration(duration);
  const speed = document.createElement('button');
  speed.type = 'button';
  speed.className = 'voice__speed';
  speed.textContent = '1×';
  meta.append(time, speed);

  wrap.append(play, svg, meta);

  let audio = null;
  let speedIdx = 0;

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio(att.url);
    audio.preload = 'metadata';
    audio.addEventListener('timeupdate', () => {
      const total = audio.duration && isFinite(audio.duration) ? audio.duration : duration;
      const ratio = total ? audio.currentTime / total : 0;
      const playedCount = Math.floor(ratio * rects.length);
      rects.forEach((r, i) => r.classList.toggle('is-played', i < playedCount));
      time.textContent = formatDuration(Math.max(0, total - audio.currentTime));
    });
    audio.addEventListener('ended', () => {
      play.textContent = '▶';
      play.setAttribute('aria-label', 'Воспроизвести');
      rects.forEach((r) => r.classList.remove('is-played'));
      time.textContent = formatDuration(duration);
      if (current === audio) current = null;
    });
    audio.addEventListener('error', () => {
      play.textContent = '!';
      time.textContent = 'Ошибка';
    });
    return audio;
  }

  play.addEventListener('click', () => {
    const a = ensureAudio();
    if (a.paused) {
      if (current && current !== a) current.pause();
      current = a;
      a.playbackRate = SPEEDS[speedIdx];
      a.play().catch(() => {});
      play.textContent = '❚❚';
      play.setAttribute('aria-label', 'Пауза');
    } else {
      a.pause();
      play.textContent = '▶';
      play.setAttribute('aria-label', 'Воспроизвести');
    }
  });

  svg.addEventListener('click', (event) => {
    const a = ensureAudio();
    const rect = svg.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const total = a.duration && isFinite(a.duration) ? a.duration : duration;
    if (total) a.currentTime = ratio * total;
  });

  speed.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    speed.textContent = `${SPEEDS[speedIdx]}×`;
    if (audio) audio.playbackRate = SPEEDS[speedIdx];
  });

  return wrap;
}

export function stopAllVoice() {
  if (current) current.pause();
  current = null;
}
