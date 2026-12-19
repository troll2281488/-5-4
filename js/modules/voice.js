/**
 * Голосовые: запись через MediaRecorder, уровень сигнала через AnalyserNode,
 * волна нормируется до 48 столбиков. Если браузер не умеет запись, функция сообщает об этом.
 */
const WAVE_BARS = 48;
const SAMPLE_MS = 80;

export function canRecordVoice() {
  return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

function pickMime() {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  if (!window.MediaRecorder?.isTypeSupported) return '';
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

/**
 * Возвращает управляющий объект: stop() → { blob, duration, waveform, mime }, cancel(), levels().
 * onLevel(seconds, level) вызывается каждые SAMPLE_MS для анимации.
 */
export async function startVoiceRecording({ onLevel } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = pickMime();
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const levels = [];

  const startedAt = Date.now();
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) {
      const x = (v - 128) / 128;
      sum += x * x;
    }
    const level = Math.sqrt(sum / buf.length);
    levels.push(level);
    onLevel?.((Date.now() - startedAt) / 1000, level);
  }, SAMPLE_MS);

  const cleanup = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };

  recorder.start(250);

  return {
    stop() {
      return new Promise((resolve) => {
        recorder.onstop = () => {
          cleanup();
          const type = recorder.mimeType || mime || 'audio/webm';
          resolve({
            blob: new Blob(chunks, { type }),
            duration: (Date.now() - startedAt) / 1000,
            waveform: downsample(levels, WAVE_BARS),
            mime: type,
          });
        };
        recorder.stop();
      });
    },
    cancel() {
      recorder.onstop = () => cleanup();
      if (recorder.state !== 'inactive') recorder.stop();
      else cleanup();
    },
    levels: () => levels.slice(),
  };
}

export function downsample(levels, bars) {
  if (!levels.length) return new Array(bars).fill(0.05);
  const out = [];
  const step = levels.length / bars;
  let max = 0;
  for (let i = 0; i < bars; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    let n = 0;
    for (let j = from; j < to && j < levels.length; j++) {
      sum += levels[j];
      n++;
    }
    const avg = n ? sum / n : 0;
    out.push(avg);
    if (avg > max) max = avg;
  }
  return out.map((v) => Math.round(Math.max(0.06, max ? v / max : 0.06) * 100) / 100);
}

export function extensionFor(mime) {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  return 'webm';
}
