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
  recorder.start(250);
  try {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl'), px = new Uint8Array(4);
    // (Each picture waits until the graphics card has finished it, so the timing below is the device's real speed.)
    const shot = (progress) => { draw(progress); try { gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } catch { /* timing only */ } track?.requestFrame?.(); };
    // (Warm-up: the front shown for a moment while the device's drawing speed is measured; the first draw is left out.)
    let cost = 0;
    for (let i = 0; i < 4; i++) { const t = performance.now(); shot(0); if (i) cost += (performance.now() - t) / 3; await pause(16); }
    // Fewer pictures a second on a slow device, so the video keeps its set length; every angle of the turn is still drawn.
    const rate = Math.max(5, Math.min(fps, Math.floor(1000 / (cost * 1.4 + 4))));
    const frames = Math.max(2, Math.round(seconds * rate)), step = 1000 / rate, t0 = performance.now();
    for (let i = 1; i <= frames; i++) {
      shot(i / frames);
      const wait = t0 + i * step - performance.now();
      await pause(Math.max(0, wait)); // (never the paint timer: a hidden or busy page slows that to once a second)
    }
    // (The end of the turn held a moment, longer on a slow device, while the last pictures are encoded.)
    const hold = Math.max(1000, Math.min(4000, (performance.now() - t0 - seconds * 1000) * 0.5 + 1000));
    const until = performance.now() + hold; // (by the clock: on a slow device one held picture can take longer than 100 ms)
    while (performance.now() < until) { await pause(100); shot(1); }
    await Promise.race([new Promise((resolve) => { recorder.addEventListener('dataavailable', () => resolve(), { once: true }); recorder.requestData(); }), pause(2000)]);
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
