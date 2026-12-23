import { Library, archiveName } from "./library.js";
import { exportZip } from "./archive.js";
import { Review } from "./review.js";

const $ = id => document.getElementById(id);
const review = new Review();
let library = new Library(), source, channel, controller, mode, downloadId;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function highlightSection() {
  const preview = !$("review").hidden && scrollY > 0 &&
    ($("review").getBoundingClientRect().top < Math.min(180, innerHeight / 2) ||
      scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
  $("to-review").disabled = $("review").hidden;
  const current = preview ? "to-review" : "to-scan";
  const other = preview ? "to-scan" : "to-review";
  if (!$(current).hasAttribute("aria-current")) {
    $(current).setAttribute("aria-current", "location");
    $(other).removeAttribute("aria-current");
  }
}
$("to-scan").onclick = () => window.scrollTo(0, 0);
$("to-review").onclick = () => $("review").scrollIntoView({ block: "start" });
window.addEventListener("scroll", highlightSection, { passive: true });
window.addEventListener("resize", highlightSection);
const messages = {
  auth: "请在 X 登录后重新扫描。",
  limit: "X 暂时限制了请求频率，请稍后继续。",
  network: "书签加载出错，请检查网络或在书签页重试。",
  format: "无法解析 X 的书签数据，可能是页面结构有变化。",
  timeout: "没有加载到更多书签，无法确认是否到底。可切到自动打开的书签页检查后继续。",
  gone: "无法连接书签页。请检查 X 登录状态和扩展的网站访问权限。",
};
function status(title, text, value = 0, amount = "") {
  $("stage").textContent = title;
  $("detail").textContent = text;
  $("amount").textContent = amount;
  if (value === null) $("progress").removeAttribute("value");
  else $("progress").value = value;
  $("posts").textContent = library.posts.size.toLocaleString();
  $("found").textContent = library.files.size.toLocaleString();
}
function controls(next) {
  mode = next;
  document.documentElement.dataset.mode = mode;
  highlightSection();
  $("run").hidden = ["scan","zip"].includes(mode);
  $("run-label").textContent = mode === "paused" ? "继续扫描" : "重新扫描";
  $("partial").hidden = !["scan","paused","lost"].includes(mode) || !library.files.size;
  $("cancel").hidden = !["scan","zip","paused"].includes(mode);
  $("show").hidden = mode !== "finished";
}
async function closeSource() {
  const id = source;
  source = undefined;
  if (id == null) return;
  // Do not close a tab that has navigated away or been repurposed.
  try {
    const response = await chrome.tabs.sendMessage(id, { channel, check: true });
    if (response?.here) await chrome.tabs.remove(id);
  } catch {}
}
async function scan(resume = false) {
  const token = controller = new AbortController();
  controls("scan");
  try {
    if (!resume) {
      await closeSource();
      if (token.signal.aborted) return;
      review.close();
      library = new Library();
      $("done").textContent = "0";
      channel = "#gif-export-" + crypto.randomUUID();
      controls("scan");
      status("正在打开 X 书签", "使用当前浏览器的登录状态读取。", null);
      const owner = await chrome.tabs.getCurrent();
      const tab = await chrome.tabs.create({ url: "https://x.com/i/bookmarks" + channel,
        active: true, windowId: owner.windowId, openerTabId: owner.id });
      if (token.signal.aborted) { await chrome.tabs.remove(tab.id).catch(() => {}); return; }
      source = tab.id;
    }
    let last = Date.now(), disconnectedAt = 0, retry = resume;
    while (!token.signal.aborted) {
      let packet;
      try { packet = await chrome.tabs.sendMessage(source, { channel, retry,
        count: library.files.size, posts: library.posts.size }); } catch {}
      if (token.signal.aborted) return;
      if (!packet || packet.left) {
        // X may redirect /i/bookmarks to /i/history after an initial handshake.
        if (!disconnectedAt) disconnectedAt = Date.now();
        if (Date.now()-disconnectedAt > 25000 || packet?.left) {
          status("书签页未连接", packet?.left ? "已离开书签标签，扫描已停止。请重新扫描。" : messages.gone);
          controls("lost");
          return;
        }
      } else {
        disconnectedAt = 0;
        retry = false;
        const before = library.posts.size + library.files.size;
        let error;
        for (const page of packet.batch) {
          library.add(page);
          if (Object.hasOwn(messages, page?.error)) error = page.error;
        }
        library.add(packet, true);
        if (library.posts.size + library.files.size > before) last = Date.now();
        if (error || (packet.retry && !library.end)) {
          await returnToPanel();
          status("扫描已暂停", messages[error] || messages.network);
          controls("paused");
          return;
        }
        if (library.end) {
          if (library.files.size) return await showReview();
          await closeSource();
          status("没有找到动图", "已读到书签列表结尾，普通视频和静态图片会自动跳过。", 1);
          controls("empty");
          return;
        }
        if (Date.now() - last > 25000) {
          await returnToPanel();
          status("扫描已暂停", messages.timeout);
          controls("paused");
          return;
        }
        controls("scan");
        status("正在翻阅书签", "扫描完成后可预览并选择要导出的动图。", null,
          library.pages ? "已读取 " + library.pages + " 页" : "");
      }
      await sleep(900);
    }
  } catch (e) {
    if (!token.signal.aborted) { status("扫描中断", e.message); controls("lost"); }
  }
}

async function returnToPanel() {
  try {
    const owner = await chrome.tabs.getCurrent();
    const tab = await chrome.tabs.get(source);
    if (tab.active) await chrome.tabs.update(owner.id, { active: true });
    await chrome.tabs.sendMessage(source, { channel, hide: true });
  } catch {}
}

async function showReview() {
  controller?.abort();
  controls("zip");
  $("cancel").hidden = true;
  await returnToPanel();
  await closeSource();
  review.open(library);
  controls("review");
  status(library.end ? "扫描完成" : "已暂停扫描",
    library.end ? "请勾选要导出的动图，然后选择 ZIP 保存位置。" :
      "以下是本次已找到的动图。请勾选要导出的项目。", 1);
  $("review").scrollIntoView({ block: "start" });
}

async function pack() {
  const files = review.chosen();
  if (!files.length || mode === "zip") return;
  controller?.abort();
  const token = controller = new AbortController();
  const saveAs = document.querySelector('input[name="destination"]:checked').value === "ask";
  review.setBusy(true);
  controls("zip");
  $("done").textContent = "0";
  const filename = archiveName();
  status("准备打包", "请保留此页面。");
  $("stage").scrollIntoView({ block: "center" });
  try {
    const result = await exportZip({
      files, filename, saveAs, complete: library.end, signal: token.signal,
      update(index, done, failed, label, ratio) {
        $("done").textContent = done.toLocaleString();
        const detail = label === "请选择保存位置" ? "在弹出的窗口里选择文件夹和 ZIP 文件名。" :
          failed ? "有 " + failed + " 项未生成 GIF，详情见压缩包内的清单。" :
          "请保持此页面打开。";
        status(label, detail, (index + ratio)/files.length,
          Math.min(index+1, files.length) + " / " + files.length);
      }
    });
    downloadId = result.id;
    const warning = result.failed ? " " + result.failed + " 项未生成 GIF，其中 " +
      result.backups + " 项已保留 MP4。详见导出清单。" : "";
    status("压缩包已保存",
      (result.filename || filename) + warning, 1, (result.size/1048576).toFixed(2) + " MB");
    controls("finished");
  } catch (e) {
    if (token.signal.aborted || e.name === "AbortError") {
      status("已取消导出", "已保留你的选择，可以重新导出。");
    } else status("打包未完成", e.name === "QuotaExceededError" ?
      "本机临时空间不足，请释放磁盘空间后重试。" : e.message);
    controls("review");
  } finally { review.setBusy(false); }
}

$("run").onclick = () => scan(mode === "paused");
$("partial").onclick = showReview;
$("export-selected").onclick = pack;
$("cancel").onclick = async () => {
  controller.abort();
  if (mode === "zip") return;
  controls("zip");
  $("cancel").hidden = true;
  await closeSource();
  status("已停止扫描", "可以重新扫描，或预览已找到的动图。");
  controls("lost");
};
$("show").onclick = () => chrome.downloads.show(downloadId);
