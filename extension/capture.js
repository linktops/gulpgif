// Only observe bookmark responses in the dedicated tab. Never read or replay headers.
(() => {
  const channel = location.hash;
  if (!/^#gif-export-[a-f0-9-]{36}$/.test(channel)) return;
  const isBookmarks = () => /^\/i\/(?:bookmarks|history)\/?$/.test(location.pathname);
  if (!isBookmarks()) return;

  function report(data) {
    if (isBookmarks())
      window.postMessage({ channel, data }, location.origin);
  }
  function relevant(raw) {
    try {
      const url = new URL(raw, location.href);
      return ["x.com", "api.x.com"].includes(url.hostname) &&
        /\/graphql\/[^/]+\/(?:Bookmarks|Bookmarks?Timeline)\/?$/i.test(url.pathname);
    } catch { return false; }
  }

  function parse(body, status) {
    if (status === 429) return report({ error: "limit" });
    if (status === 401 || status === 403) return report({ error: "auth" });
    if (status !== 200 || !body) return report({ error: "network" });
    if (body.errors?.some(e => e.code === 88)) return report({ error: "limit" });
    const data = body.data;
    const timeline = data?.bookmark_timeline_v2 ?? data?.bookmark_timeline ?? data?.bookmarks;
    const instructions = (timeline?.timeline ?? timeline)?.instructions;
    if (!Array.isArray(instructions)) return report({ error: "format" });
    const posts = new Set(), media = [], order = [];
    let bottom, terminated = false, entries = 0;
    function inspect(item, parent, bookmark) {
      if (!item || typeof item !== "object") return;
      if (item.tweet_results?.result) {
        const result = item.tweet_results.result.tweet ?? item.tweet_results.result;
        const id = result.rest_id ?? result.legacy?.id_str;
        if (id) posts.add(id);
      }
      if (item.legacy?.full_text != null || item.__typename === "Tweet" ||
          item.legacy?.extended_entities) parent = item.rest_id ?? item.legacy?.id_str ?? parent;
      if (String(item.type).toLowerCase() === "animated_gif" ||
          item.media_url_https?.includes("/tweet_video_thumb/")) {
        const variants = (item.video_info?.variants ?? item.variants ?? [])
          .filter(v => v.content_type === "video/mp4" || /\.mp4(\?|$)/i.test(v.url))
          .sort((a,b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
        media.push({ id: item.id_str || item.media_key, post: parent, bookmark,
          url: variants[0]?.url, poster: item.media_url_https });
        return;
      }
      if ((item.cursorType ?? item.cursor_type) === "Bottom") bottom = item.value;
      for (const child of Object.values(item)) inspect(child, parent, bookmark);
    }
    for (const inst of instructions) {
      if ((inst.type ?? inst.__typename) === "TimelineTerminateTimeline" && inst.direction === "Bottom") terminated = true;
      for (const entry of inst.entries ?? (inst.entry ? [inst.entry] : [])) {
        const key = entry.entryId ?? entry.entry_id ?? "";
        const id = /^tweet-(\d+)$/.exec(key)?.[1];
        if (id) {
          posts.add(id);
          const index = entry.sort_index ?? entry.sortIndex;
          if (typeof index === "string" && /^\d{1,24}$/.test(index)) order.push({ post: id, index });
        }
        if (/^promoted-/.test(key)) continue;
        if (!/^cursor-/.test(key) && !entry.content?.cursor_type && !entry.content?.cursorType) entries++;
        inspect(entry.content, id, id);
      }
    }
    const hasList = instructions.some(inst => Array.isArray(inst.entries));
    const end = terminated || (!body.errors?.length &&
      (bottom === "" || bottom === "0" || (hasList && bottom == null) ||
        (entries === 0 && posts.size === 0 && (hasList || bottom != null))));
    report({ posts: [...posts], media, order, end, cursor: bottom, error: body.errors?.length ? "network" : "" });
  }

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    const result = originalOpen.call(this, method, url, ...args);
    if (relevant(url)) this.addEventListener("loadend", () => {
      try {
        const json = this.status === 200 ?
          (this.responseType === "json" ? this.response : JSON.parse(this.responseText)) : null;
        parse(json, this.status);
      } catch { report({ error: "format" }); }
    }, { once: true });
    return result;
  };
  const originalFetch = window.fetch;
  window.fetch = function(input, ...args) {
    const request = originalFetch.call(this, input, ...args);
    if (relevant(input?.url ?? input)) {
      request.then(async res => {
        try { parse(res.ok ? await res.clone().json() : null, res.status); }
        catch { report({ error: "format" }); }
      }, () => report({ error: "network" }));
    }
    return request;
  };
})();
