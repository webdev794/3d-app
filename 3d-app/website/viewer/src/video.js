// A short, device-local turntable recording of the WebGL canvas. The canvas contains only
// the rendered kit and its chosen background, never the Studio's HTML controls.
const TYPES = [
  ['video/mp4;codecs=avc1.42E01E', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9', 'webm'],
  ['video/webm;codecs=vp8', 'webm'],
  ['video/webm', 'webm'],
];

function formats() {
  if (typeof MediaRecorder === 'undefined') throw new Error('Video recording is unavailable in this browser.');
  const supported = TYPES.filter(([type]) => MediaRecorder.isTypeSupported(type));
  if (!supported.length) throw new Error('This browser cannot make a WebM or MP4 recording.');
  return supported.map(([mimeType, extension]) => ({ mimeType, extension }));
}

async function record(canvas, draw, mimeType, seconds, fps) {
  const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0], chunks = [], pixels = Math.max(1, canvas.width * canvas.height);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.max(5_000_000, Math.min(18_000_000, Math.round(pixels * fps * 0.18))) });
  const done = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    recorder.onerror = () => reject(recorder.error ?? new Error('The video recording failed.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
  });
  const start = performance.now(), length = seconds * 1000;
  recorder.start(250);
  try {
    await new Promise((resolve, reject) => {
      const frame = (now) => {
        try { const progress = Math.min(1, (now - start) / length); draw(progress); track?.requestFrame?.(); if (progress < 1) requestAnimationFrame(frame); else resolve(); }
        catch (error) { reject(error); }
      };
      requestAnimationFrame(frame);
    });
  } finally { if (recorder.state !== 'inactive') recorder.stop(); }
  try { return await done; }
  finally { stream.getTracks().forEach((track) => track.stop()); }
}

export async function recordTurnVideo(canvas, draw, { seconds = 7, fps = 30 } = {}) {
  if (typeof canvas?.captureStream !== 'function') throw new Error('Video recording is unavailable in this browser.');
  let last;
  for (const option of formats()) {
    try {
      const blob = await record(canvas, draw, option.mimeType, seconds, fps);
      // Some Chromium builds claim MP4 support but return an empty file. In that case WebM is the supported result.
      if (blob.size > 1024) return { blob, extension: option.extension };
    } catch (error) { last = error; }
  }
  throw last ?? new Error('The browser could not create a usable video recording.');
}

export function blobDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The recorded video could not be prepared for download.'));
    reader.readAsDataURL(blob);
  });
}
