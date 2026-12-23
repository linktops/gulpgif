import { bookmarkDay } from "./library.js";
import { stillFrame } from "./convert.js";

const PAGE_SIZE = 48;
const get = id => document.getElementById(id);

export class Review {
  items = [];
  selected = new Set();
  page = 0;
  busy = false;
  cards = [];
  urls = [];

  constructor() {
    get("select-all").onchange = () => {
      this.selected = new Set(get("select-all").checked ? this.items.map(item => item.key) : []);
      this.syncSelection();
    };
    get("prev-page").onclick = () => this.showPage(this.page - 1);
    get("next-page").onclick = () => this.showPage(this.page + 1);
  }

  open(library) {
    this.items = [...library.files.values()].map(item => ({
      ...item, bookmarks: [...item.bookmarks].map(id => ({ id, time: library.dates.get(id) })),
    }));
    this.selected = new Set(this.items.map(item => item.key));
    get("review").hidden = false;
    this.showPage(0);
  }

  close() {
    this.clearPreviews();
    get("review").hidden = true;
    get("gallery").replaceChildren();
    this.items = [];
    this.cards = [];
    this.selected.clear();
  }

  setBusy(busy) {
    this.busy = busy;
    this.syncSelection();
  }

  syncSelection() {
    const count = this.selected.size;
    const master = get("select-all");
    master.checked = count === this.items.length && count > 0;
    master.indeterminate = count > 0 && !master.checked;
    master.disabled = this.busy;
    get("destination").disabled = this.busy;
    get("export-selected").disabled = this.busy || count === 0;
    get("export-label").textContent = count ? "导出所选（" + count.toLocaleString() + "）" : "导出所选";
    get("selected-count").textContent = "已选 " + count.toLocaleString() + " / " + this.items.length.toLocaleString();
    for (const [checkbox, key] of this.cards) {
      checkbox.disabled = this.busy;
      checkbox.checked = this.selected.has(key);
    }
  }

  chosen() {
    return this.items.filter(item => this.selected.has(item.key));
  }

  clearPreviews() {
    this.thumbnails?.abort();
    this.observer?.disconnect();
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }

  showPage(page) {
    const changedPage = page !== this.page;
    this.clearPreviews();
    this.thumbnails = new AbortController();
    const signal = this.thumbnails.signal;
    const pending = new Map();
    this.observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || signal.aborted) continue;
        this.observer.unobserve(target);
        pending.get(target)?.();
        pending.delete(target);
      }
    }, { rootMargin: "160px" });

    const gallery = get("gallery");
    const start = page * PAGE_SIZE;
    this.cards = [];
    this.page = page;
    const pages = Math.ceil(this.items.length / PAGE_SIZE);
    gallery.replaceChildren(...this.items.slice(start, start + PAGE_SIZE).map((item, index) =>
      this.card(item, start + index + 1, signal, pending)));
    get("pagination").hidden = pages <= 1;
    get("page-label").textContent = "第 " + (page + 1) + " / " + pages + " 页";
    get("prev-page").disabled = page === 0;
    get("next-page").disabled = page + 1 >= pages;
    this.syncSelection();
    if (changedPage) get("review").scrollIntoView({ block: "start" });
  }

  card(item, number, signal, pending) {
    const card = document.createElement("article");
    card.className = "card";
    const label = document.createElement("label");
    const preview = document.createElement("div");
    preview.className = "still";
    const placeholder = document.createElement("span");
    placeholder.textContent = "正在加载预览";
    const img = document.createElement("img");
    img.alt = "";
    img.hidden = true;
    img.referrerPolicy = "no-referrer";
    const fallback = async () => {
      if (signal.aborted) return;
      try {
        const blob = await stillFrame(item, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
        if (signal.aborted) return;
        const url = URL.createObjectURL(blob);
        this.urls.push(url);
        img.onerror = () => { placeholder.textContent = "预览不可用"; };
        img.src = url;
      } catch {
        if (!signal.aborted) placeholder.textContent = "预览不可用";
      }
    };
    img.onload = () => {
      placeholder.hidden = true;
      img.hidden = false;
    };
    img.onerror = fallback;
    preview.append(placeholder, img);
    pending.set(preview, () => {
      if (item.poster) img.src = item.poster;
      else void fallback();
    });
    this.observer.observe(preview);

    const choice = document.createElement("div");
    choice.className = "choice";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "media";
    checkbox.onchange = () => {
      if (checkbox.checked) this.selected.add(item.key);
      else this.selected.delete(item.key);
      this.syncSelection();
    };
    this.cards.push([checkbox, item.key]);
    choice.append(checkbox, "动图 " + number);
    label.append(preview, choice);

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const dates = [...new Set(item.bookmarks.map(({ time }) => time && bookmarkDay(time)).filter(Boolean))].sort().reverse();
    const date = document.createElement("div");
    date.textContent = dates.length ? "收藏约 " + dates[0] + (dates.length > 1 ? " 等" : "") : "收藏日期未提供";
    if (dates.length) date.title = "按 X 书签排序估算：" + dates.join("、");
    meta.append(date);
    const post = item.bookmarks[0]?.id || item.post;
    if (post) {
      const link = document.createElement("a");
      link.href = "https://x.com/i/status/" + post;
      link.textContent = "查看原帖";
      link.append(document.getElementById("external-icon").content.cloneNode(true));
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      meta.append(link);
    }
    card.append(label, meta);
    return card;
  }
}
