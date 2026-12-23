(() => {
  const channel = location.hash;
  if (!/^#gif-export-[a-f0-9-]{36}$/.test(channel)) return;
  const isBookmarks = () => /^\/i\/(?:bookmarks|history)\/?$/.test(location.pathname);
  if (!isBookmarks()) return;
  const pages = [];
  let badge, timer;
  window.addEventListener("message", event => {
    if (event.source === window && event.origin === location.origin &&
        event.data?.channel === channel && pages.length < 50) pages.push(event.data.data);
  });

  // Poll from the extension page so closing it stops all automatic scrolling.
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id || msg.channel !== channel) return;
    const history = location.pathname.startsWith("/i/history");
    const tab = document.querySelector('[role="tab"][aria-selected="true"]');
    if (!isBookmarks() || (history && tab?.matches('a[href*="/likes"]'))) {
      badge?.remove();
      reply({ left: true });
      return;
    }
    if (msg.check) { reply({ here: true }); return; }
    if (msg.hide) { badge?.remove(); reply({}); return; }
    if (document.body) {
      if (!badge) {
        badge = document.createElement("div");
        badge.id = "shizhen-bookmarks-progress";
        badge.setAttribute("role", "status");
        const hint = document.createElement("span");
        hint.textContent = "返回扩展页可停止";
        badge.append(document.createElement("span"), hint);
      }
      if (!badge.isConnected) document.body.append(badge);
      badge.firstElementChild.textContent = "拾帧正在扫描 · " + msg.posts + " 条书签 · " + msg.count + " 个动图";
      clearTimeout(timer);
      timer = setTimeout(() => badge.remove(), 6000);
    }
    // The new History page renders the first batch before making any
    // BookmarkTimeline requests. Only use its selected Bookmarks tab.
    const bookmarkTab = !history || tab?.matches('button[aria-haspopup="menu"]') ||
      /^(书签|書籤|Bookmarks)$/i.test(tab?.textContent.trim() || "");
    const column = bookmarkTab && (document.querySelector('[data-testid="primaryColumn"]') ||
      document.querySelector("main"));
    const articles = column ? column.querySelectorAll("article") : [];
    const posts = [], media = [];
    for (const article of articles) {
      const link = article.querySelector('time')?.closest('a') || article.querySelector('a[href*="/status/"]');
      const post = link?.href?.match(/\/status\/(\d+)/)?.[1];
      if (post) posts.push(post);
      // X's dedicated GIF thumbnails also work when the player uses a blob URL.
      for (const el of article.querySelectorAll("video[poster],img[src]")) {
        const poster = el.poster || el.src;
        if (poster?.includes("/tweet_video_thumb/")) media.push({ post, poster });
      }
    }
    const retry = column && column.querySelector('[data-testid="retry"]');
    const batch = pages.splice(0);
    reply({ batch, posts, media, retry: !!retry && !msg.retry, ready: !!column });
    if (msg.retry && retry) retry.click();
    if (column && (!history || articles.length) && !retry && !batch.some(p => p?.end || p?.error)) {
      const step = Math.max(450, Math.floor(innerHeight * 0.9));
      window.scrollBy({ top: step, behavior: "instant" });
    }
  });
})();
