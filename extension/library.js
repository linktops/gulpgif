export function videoURL(value) {
  try {
    const url = new URL(value);
    if (url.origin === "https://video.twimg.com" && !url.username && !url.password &&
        /^\/[a-zA-Z0-9_./-]+\.mp4$/i.test(url.pathname)) return url;
  } catch {}
}
function fromPoster(value) {
  try {
    const url = new URL(value);
    const token = /^\/tweet_video_thumb\/([\w-]+)(?:\.\w+)?$/.exec(url.pathname)?.[1];
    if (url.origin === "https://pbs.twimg.com" && token)
      return videoURL("https://video.twimg.com/tweet_video/" + token + ".mp4");
  } catch {}
}
const numeric = id => typeof id === "string" && /^\d{1,24}$/.test(id) ? id : "";
const day = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });

export function bookmarkDay(timestamp) {
  return timestamp ? day.format(timestamp) : "未提供";
}

function posterURL(raw) {
  try {
    const url = new URL(raw);
    if (url.origin === "https://pbs.twimg.com" && !url.username && !url.password &&
        /^\/tweet_video_thumb\/[\w.-]+$/.test(url.pathname)) return url.href;
  } catch {}
}

// BookmarkTimeline uses millisecond timestamps in the high bits of its sort index.
// Reject ranks and values that predate the post or fall outside a plausible date range.
function bookmarkTime(post, index) {
  if (!numeric(post) || !numeric(index)) return;
  const value = Number(BigInt(index) >> 20n);
  const epoch = 1288834974657;
  const published = epoch + Number(BigInt(post) >> 22n);
  if (value >= published && value <= Date.now()) return value;
}

export class Library {
  posts = new Set();
  files = new Map();
  ids = new Map();
  dates = new Map();
  end = false;
  pages = 0;
  add(page, dom = false) {
    if (!Array.isArray(page?.posts) || !Array.isArray(page?.media)) return;
    if (!dom) this.pages++;
    for (const id of page.posts) if (numeric(id)) this.posts.add(id);
    if (!dom && Array.isArray(page.order)) {
      // Some timelines use sequential ranks. A rank run carries no bookmark times.
      const consecutive = page.order.length > 1 && page.order.every((row, i, order) =>
        numeric(row?.index) && (i === 0 || BigInt(order[i-1].index) - BigInt(row.index) === 1n));
      if (!consecutive) {
        for (const row of page.order) {
          const time = bookmarkTime(row?.post, row?.index);
          if (time) this.dates.set(row.post, time);
        }
      }
    }
    for (const m of page.media) {
      const url = videoURL(m?.url) ?? fromPoster(m?.poster);
      const id = numeric(m?.id?.split?.("_").pop());
      const post = numeric(m?.post);
      const bookmark = numeric(m?.bookmark) || post;
      if (!url && !id && !post) continue;
      const key = url?.pathname || this.ids.get(id) || "missing-" + (id || post);
      const previous = this.ids.get(id);
      const prior = previous && previous !== key && previous.startsWith("missing-") ?
        this.files.get(previous) : undefined;
      if (prior) this.files.delete(previous);
      if (id) this.ids.set(id, key);
      const old = this.files.get(key);
      const sources = old?.sources ?? prior?.sources ?? new Set();
      if (post) sources.add(post);
      const bookmarks = old?.bookmarks ?? prior?.bookmarks ?? new Set();
      if (bookmark) bookmarks.add(bookmark);
      this.files.set(key, {
        key, sources, bookmarks, post: old?.post || prior?.post || post, id: old?.id || id,
        poster: old?.poster || prior?.poster || posterURL(m?.poster),
        url: !dom && m.url && url ? url.href : old?.url || url?.href
      });
    }
    if (!dom && page.end === true) this.end = true;
  }
}
export function archiveName(date = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return "X-GIF-" + date.getFullYear() + pad(date.getMonth()+1) + pad(date.getDate()) +
    "-" + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds()) + ".zip";
}
