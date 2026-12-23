import { videoURL } from "./library.js";

export async function fetchMedia(item, signal) {
  const url = videoURL(item.url);
  if (!url) throw Error("无可用 MP4 地址");
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fetch(url, {
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)])
      });
      if (!result.ok) throw Error("HTTP " + result.status);
      const blob = await result.blob();
      if (!blob.size) throw Error("文件为空");
      return blob;
    } catch (e) {
      signal.throwIfAborted();
      if (attempt === 2 || /^HTTP 4(?!29)/.test(e.message)) throw e;
      await new Promise(resolve => setTimeout(resolve, (attempt+1) * 1500));
    }
  }
}

function listenOnce(target, event, signal, start, label) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cleanup = new AbortController();
    const options = { signal: cleanup.signal };
    const timer = setTimeout(() => done(null, Error(label + "超时")), 30000);
    function done(value, error) {
      clearTimeout(timer);
      cleanup.abort();
      if (error) reject(error);
      else resolve(value);
    }
    target.addEventListener(event, e => done(e.data), options);
    target.addEventListener("error", () => done(null, Error(label + "失败")), options);
    signal.addEventListener("abort", () => done(null, signal.reason), options);
    try { start(); } catch (e) { done(null, e); }
  });
}

export async function stillFrame(item, signal) {
  const blob = await fetchMedia(item, signal);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  const src = URL.createObjectURL(blob);
  try {
    await listenOnce(video, "loadeddata", signal, () => { video.src = src; }, "读取预览");
    const { videoWidth: w, videoHeight: h } = video;
    if (!w || !h) throw Error("没有视频画面");
    const scale = Math.min(1, 360 / Math.max(w, h));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(src);
  }
}

// Seek by media time, independent of display refresh rate or tab visibility.
export async function toGif(blob, signal, progress) {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  const worker = new Worker("encoder.js", { type: "module" });
  const src = URL.createObjectURL(blob);
  try {
    await listenOnce(video, "loadeddata", signal, () => { video.src = src; }, "解码");
    const { videoWidth: w, videoHeight: h, duration } = video;
    if (!w || !h || !Number.isFinite(duration) || duration <= 0 || duration > 120)
      throw Error("尺寸或时长异常");
    const scale = Math.min(1, 640 / Math.max(w, h));
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
    const frames = Math.max(2, Math.round(duration * 12));
    const interval = duration * 100 / frames;
    for (let i = 0; i < frames; i++) {
      if (i) await listenOnce(video, "seeked", signal, () => {
        video.currentTime = duration * i / frames;
      }, "读取画面");
      ctx.drawImage(video, 0, 0, width, height);
      const frame = ctx.getImageData(0, 0, width, height).data;
      const delay = Math.max(2, Math.round((i+1)*interval) - Math.round(i*interval)) * 10;
      const result = await listenOnce(worker, "message", signal, () => {
        worker.postMessage({ frame, width, height, delay, last: i === frames-1 }, [frame.buffer]);
      }, "编码 GIF");
      if (result.error) throw Error(result.error);
      progress((i+1)/frames);
      if (result.bytes) return new Blob([result.bytes], { type: "image/gif" });
    }
    throw Error("未生成 GIF");
  } finally {
    worker.terminate();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(src);
  }
}
