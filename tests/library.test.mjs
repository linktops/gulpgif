import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { Library, archiveName, videoURL } from "../extension/library.js";

const url = "https://video.twimg.com/tweet_video/AbC-12_f.mp4";
const poster = "https://pbs.twimg.com/tweet_video_thumb/AbC-12_f.jpg?name=small";
test("normalize posters, prefer CDN variants, preserve post ids as strings", () => {
  const library = new Library();
  library.add({posts:["120"], media:[{poster}]},true);
  const post = "1234567899876543210";
  library.add({posts:[post,"120"],media:[{post,url:url+"?tag=1",id:"42"},{post,url:url+"?tag=2",id:"42"}]});
  assert.equal(library.files.size,1);
  assert.equal(library.posts.size,2);
  assert.equal([...library.files.values()][0].post,post);
  assert.equal([...library.files.values()][0].url,url+"?tag=2");
  library.add({posts:["120"], media:[{post:"120",url}]});
  assert.equal([...library.files.values()][0].post,post);
  assert.deepEqual([...library.files.values()][0].sources,new Set([post,"120"]));
});
test("reject off-site media, non-MP4 files and invalid ids", () => {
  for (const raw of ["http://video.twimg.com/test.mp4","https://video.twimg.com.bad/test.mp4",
    "https://video.twimg.com@test.example/test.mp4","https://video.twimg.com/test.ts",null])
    assert.equal(videoURL(raw),undefined);
  const library = new Library();
  library.add({posts:["../../bad"],media:[{post:"../../foo",url}]});
  assert.equal(library.posts.size,0);
  assert.equal([...library.files.values()][0].post,"");
  assert.equal(archiveName(new Date(2026,1,3,4,5,6)),"X-GIF-20260203-040506.zip");
});
test("associate dates with originating bookmarks and reject sequential ranks", () => {
  const library = new Library();
  const time = Date.UTC(2025, 11, 2, 12);
  const index = BigInt(time) << 20n;
  library.add({
    posts: ["120", "121"],
    order: [{ post: "120", index: String(index) }, { post: "121", index: String(index - 1n) }],
    media: [{ post: "8", bookmark: "120", url, poster }],
  });
  assert.equal(library.dates.size, 0);
  library.add({ posts: ["120"], order: [{ post: "120", index: String(index) }], media: [] });
  assert.equal(library.dates.get("120"), time);
  const file = [...library.files.values()][0];
  assert.deepEqual(file.bookmarks, new Set(["120"]));
  assert.deepEqual(file.sources, new Set(["8"]));
  assert.equal(file.poster, poster);
});
test("observe only bookmark calls, select GIF inside quotes, distinguish termination and limits", async () => {
  let page;
  const reports = [];
  const win = {postMessage: m => reports.push(m.data),fetch: async () => new Response(JSON.stringify(page))};
  const location = new URL("https://x.com/i/bookmarks#gif-export-12345678-1234-1234-1234-123456789012");
  vm.runInNewContext(readFileSync(new URL("../extension/capture.js",import.meta.url),"utf8"),
    {window:win,location,URL,XMLHttpRequest:class {}});
  const read = async (data, op="Bookmarks") => {
    page = data;
    await win.fetch("/i/api/graphql/abc/"+op);
    await new Promise(resolve=>setTimeout(resolve,25));
  };
  const entry = {entryId:"tweet-7",content:{tweet_results:{result:{rest_id:"7",legacy:{full_text:"a"},
    quoted_status_result:{result:{rest_id:"8",legacy:{extended_entities:{media:[
      {type:"video"},{type:"animated_gif",video_info:{variants:[
        {url:"bad.mp4",bitrate:3},{url,bitrate:4}
      ]}}
    ]}}}}}}}};
  const wrap = entries => ({data:{bookmark_timeline_v2:{timeline:{instructions:[{entries}]}}}});
  await read(wrap([entry]),"HomeTimeline");
  assert.equal(reports.length,0);
  await read(wrap([entry,{entryId:"cursor-bottom-x",content:{cursorType:"Bottom",value:"next"}}]));
  assert.equal(reports[0].end,false);
  assert.equal(reports[0].media.length,1);
  assert.equal(reports[0].media[0].post,"8");
  assert.equal(reports[0].media[0].url,url);
  await read(wrap([]));
  assert.equal(reports[1].end,true);
  await read({errors:[{code:88}]});
  assert.equal(reports[2].error,"limit");
  location.pathname = "/i/history";
  const cursor = {entry_id:"cursor-bottom-1",content:{cursor_type:"Bottom",value:"next"}};
  const result = {rest_id:"11",__typename:"Tweet",media_entities2:[
    {type:"AnimatedGif",media_url_https:poster,video_info:{variants:[{url,content_type:"video/mp4"}]}}
  ]};
  await read(wrap([{entry_id:"tweet-11",content:{itemContent:{tweet_results:{result}}}},cursor]),"BookmarkTimeline");
  assert.equal(reports[3].end,false);
  assert.equal(reports[3].media[0].post,"11");
  assert.equal(reports[3].media[0].url,url);
  await read(wrap([cursor]),"BookmarkTimeline");
  assert.equal(reports[4].end,true);
  location.pathname = "/i/history/likes";
  await read(wrap([entry]),"BookmarkTimeline");
  assert.equal(reports.length,5);
});
