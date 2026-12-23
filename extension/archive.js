import { fetchMedia, toGif } from "./convert.js";
import { bookmarkDay } from "./library.js";

const { ZipWriter, BlobReader, TextReader } = globalThis.zip;

async function download(file, filename, saveAs, signal) {
  const url = URL.createObjectURL(file);
  try {
    signal.throwIfAborted();
    const id = await chrome.downloads.download({ url, filename, saveAs, conflictAction: "uniquify" });
    for (;;) {
      if (signal.aborted) {
        await chrome.downloads.cancel(id).catch(() => {});
        signal.throwIfAborted();
      }
      const [item] = await chrome.downloads.search({ id });
      if (item?.state === "complete") return item;
      if (item?.error === "USER_CANCELED") throw new DOMException("已取消保存", "AbortError");
      if (!item || item.state === "interrupted") throw Error("下载中断，请检查磁盘空间和浏览器下载记录");
      await new Promise(resolve => setTimeout(resolve, 600));
    }
  } finally { URL.revokeObjectURL(url); }
}

export async function exportZip({ files, filename, saveAs = false, complete, signal, update }) {
  // At most one archive writer per extension profile. A new run truncates any
  // leftover temporary file from an unexpectedly closed tab.
  return navigator.locks.request("export", { ifAvailable: true }, async lock => {
    if (!lock) throw Error("已有其他窗口正在打包");
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle("pending.zip", { create: true });
    const output = await handle.createWritable();
    let closed = false;
    try {
      const writer = new ZipWriter(output, { level: 0, useWebWorkers: false });
      const lines = ["拾帧 · X 收藏动图", complete ? "已读到书签列表结尾" : "仅包含本次已读取的书签",
        "仅包含已勾选的动图。收藏日期按 X 提供的书签排序估算，以本机时区显示。",
        "", "文件名 / 来源帖子 / 书签及收藏日期 / 处理结果"];
      let done = 0, failed = 0, backups = 0;
      for (const [i, item] of files.entries()) {
        signal.throwIfAborted();
        const base = String(i+1).padStart(4, "0") + "_" + (item.post || item.id || "X");
        const source = item.post ? [...(item.sources || [item.post])].map(id =>
          "https://x.com/i/status/" + id).join("  ") : "无帖子链接";
        const bookmarks = item.bookmarks?.map(({ id, time }) =>
          "https://x.com/i/status/" + id + "（" + (time ? "约 " : "") + bookmarkDay(time) + "）").join("  ");
        let blob, gif, error;
        update(i, done, failed, "正在下载动图", 0);
        try {
          blob = await fetchMedia(item, signal);
          gif = await toGif(blob, signal, ratio => update(i, done, failed, "正在转换 GIF", ratio));
        } catch (e) {
          signal.throwIfAborted();
          error = e.message;
        }
        const path = gif ? base + ".gif" : "MP4/" + base + ".mp4";
        if (gif || blob) await writer.add(path, new BlobReader(gif || blob), { signal });
        if (gif) done++;
        else {
          failed++;
          if (blob) backups++;
        }
        lines.push([gif || blob ? path : base, source, bookmarks || "未提供",
          gif ? "成功" : (blob ? "保留 MP4，" : "") + error].join("  "));
      }
      update(files.length, done, failed, "正在保存 ZIP", 0);
      if (!done && !backups) throw Error("未能下载动图，请检查 video.twimg.com 的连接后重试。");
      await writer.add("导出清单.txt", new TextReader("\uFEFF" + lines.join("\r\n")));
      await writer.close();
      closed = true;
      const file = await handle.getFile();
      if (saveAs) update(files.length, done, failed, "请选择保存位置", 0);
      const item = await download(file, filename, saveAs, signal);
      return { id: item.id, filename: item.filename, done, failed, backups, size: file.size };
    } finally {
      if (!closed) await output.abort().catch(() => {});
      await dir.removeEntry("pending.zip").catch(() => {});
    }
  });
}
