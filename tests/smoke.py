"""Run against synthetic bookmarks only, with an isolated, temporary Edge profile."""
import io, json, os, shutil, subprocess, tempfile, time, threading, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen
import imageio_ffmpeg
import sys
sys.stdout.reconfigure(encoding="utf-8")
import websocket
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
EDGE = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe"
CHECK_SAVE_AS = "--choose-location" in sys.argv

class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/i/bookmarks"):
            mime = "text/html"
            body = b"""<main data-testid="primaryColumn" style="height:2000px">Bookmarks</main>
<script>
const xhr = new XMLHttpRequest();
xhr.open('GET','/i/api/graphql/abc/Bookmarks?page=1');
xhr.send();
window.addEventListener('scroll', () => fetch('/i/api/graphql/abc/Bookmarks?page=2'), { once:true });
</script>"""
        elif self.path.startswith("/i/api/graphql"):
            mime = "application/json"
            entries = []
            if self.path.endswith("1"):
                for i, kind in enumerate(["animated_gif","animated_gif","video","photo","animated_gif","animated_gif"]):
                    url = base + {4: "/bad.mp4", 5: "/omit.mp4"}.get(i,"/test.mp4")
                    media = dict(type=kind, id_str=str(i),video_info=dict(variants=[dict(url=url,content_type="video/mp4")]))
                    result = dict(rest_id=str(i+1),legacy=dict(extended_entities=dict(media=[media])))
                    index = str(int(1764504000000+i*86400000) << 20)
                    entries.append(dict(entryId="tweet-"+str(i+1),sortIndex=index,content=dict(itemContent=dict(tweet_results=dict(result=result)))))
                entries.append(dict(entryId="cursor-bottom-1",content=dict(cursorType="Bottom",value="page2")))
            else:
                entries.append(dict(entryId="cursor-bottom-2",content=dict(cursorType="Bottom",value="0")))
            body = json.dumps(dict(data=dict(bookmark_timeline_v2=dict(timeline=dict(instructions=[dict(entries=entries)]))))).encode()
        elif self.path.endswith(".mp4"):
            mime = "video/mp4"
            body = b"invalid media" if self.path == "/bad.mp4" else video.read_bytes()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

def wait_for(get, seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        val = get()
        if val: return val
        time.sleep(.25)
    raise RuntimeError("timeout")

def run():
    portfile = profile/"DevToolsActivePort"
    wait_for(portfile.exists)
    port = portfile.read_text().splitlines()[0]
    def tabs():
        return json.load(urlopen(f"http://127.0.0.1:{port}/json/list"))
    def get_page():
        return next((t for t in tabs() if t["url"].endswith("/export.html")), None)
    try: page = wait_for(get_page)
    except Exception:
        print([t["url"] for t in tabs()])
        raise
    sock = websocket.create_connection(page["webSocketDebuggerUrl"],suppress_origin=True,timeout=10)
    def call(method, **params):
        sock.send(json.dumps(dict(id=1,method=method,params=params)))
        while True:
            msg = json.loads(sock.recv())
            if msg.get("id") == 1: return msg["result"]
            if msg.get("method") == "Runtime.exceptionThrown": print(msg)
    def evaluate(expr):
        return call("Runtime.evaluate",expression=expr,returnByValue=True)["result"].get("value")
    call("Runtime.enable")
    wait_for(lambda: evaluate("document.readyState === 'complete'"))
    evaluate("document.querySelector('#run').click()")
    wait_for(lambda: evaluate("!document.querySelector('#review').hidden"))
    assert evaluate("document.querySelectorAll('input[name=media]:checked').length") == 3
    wait_for(lambda: evaluate("document.querySelector('.card img').naturalWidth > 0"))
    assert "收藏约" in evaluate("document.querySelector('.card-meta').textContent")
    assert evaluate("document.getElementById('done').textContent") == "0"
    evaluate("document.querySelector('#select-all').click()")
    assert evaluate("document.querySelector('#export-selected').disabled")
    evaluate("[...document.querySelectorAll('input[name=media]')].slice(0,2).forEach(box=>box.click())")
    assert evaluate("document.querySelector('#select-all').indeterminate")
    assert evaluate("document.querySelector('input[name=destination]:checked').value") == "ask"
    if CHECK_SAVE_AS:
        # Record the request to open the native dialog. The headless profile
        # saves directly so the test can verify the archive without OS input.
        evaluate("""(() => {
          const download = chrome.downloads.download.bind(chrome.downloads);
          chrome.downloads.download = options => {
            window.requestedSaveAs = options.saveAs;
            return download({ ...options, saveAs: false });
          };
        })()""")
    else:
        evaluate("document.querySelector('input[name=destination][value=default]').click()")
    evaluate("document.querySelector('#export-selected').click()")
    prev = ""
    for _ in range(90):
        text = evaluate("document.body.innerText")
        if text != prev: print(text,flush=True)
        prev = text
        if "压缩包已保存" in text: break
        if any(s in text for s in ["已暂停","未完成","未连接","扫描中断"]): raise RuntimeError(text)
        time.sleep(.5)
    assert evaluate("document.getElementById('posts').textContent") == "6"
    assert evaluate("document.getElementById('found').textContent") == "3"
    assert evaluate("document.getElementById('done').textContent") == "1"
    if CHECK_SAVE_AS:
        assert evaluate("window.requestedSaveAs") is True
    reported = call("Runtime.evaluate", expression="chrome.downloads.search({state:'complete'}).then(items=>items[0]?.filename)",awaitPromise=True,returnByValue=True)["result"].get("value")
    print("Download path:",reported)
    path = Path(reported)
    assert path.is_file() and path.name.startswith("X-GIF-") and path.parent == tmp
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        print(archive.namelist())
        assert len(archive.namelist()) == 3
        gif = Image.open(io.BytesIO(archive.read("0001_1.gif")))
        assert gif.n_frames == 12 and gif.info["loop"] == 0 and gif.size == (320,180)
        first = gif.convert("RGB").tobytes()
        gif.seek(8)
        assert gif.convert("RGB").tobytes() != first
        assert archive.read("MP4/0002_5.mp4") == b"invalid media"
        manifest = archive.read("导出清单.txt").decode("utf-8-sig")
        assert "https://x.com/i/status/1" in manifest and "约 2025-" in manifest
        assert "https://x.com/i/status/6" not in manifest
    print("PASS")
    sock.send(json.dumps(dict(id=2,method="Browser.close")))

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    tmp = Path(folder)
    video = tmp/"input.mp4"
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-loglevel","error","-f","lavfi","-i",
                    "testsrc2=s=320x180:r=24:d=1","-c:v","libx264","-pix_fmt","yuv420p",str(video)],check=True)
    server = ThreadingHTTPServer(("127.0.0.1",0), Fixture)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base = "http://127.0.0.1:"+str(server.server_port)
    ext = tmp/"ext"
    shutil.copytree(ROOT/"extension", ext)
    for name in ["app.js","library.js","manifest.json","capture.js"]:
        path = ext/name
        text = path.read_text("utf8").replace("https://x.com/i/bookmarks",base+"/i/bookmarks")
        text = text.replace("https://video.twimg.com",base).replace('["x.com", "api.x.com"]','["127.0.0.1"]')
        path.write_text(text,"utf8")
    with (ext/"background.js").open("a") as out:
        out.write('\nchrome.runtime.onInstalled.addListener(() => chrome.tabs.create({url: "export.html"}));')
    profile = tmp/"profile"
    (profile/"Default").mkdir(parents=True)
    (profile/"Default"/"Preferences").write_text(json.dumps({"download":{"default_directory":str(tmp),"prompt_for_download":False}}))
    proc = subprocess.Popen([str(EDGE),"--headless=new","--no-first-run","--no-default-browser-check",
        "--user-data-dir="+str(profile),"--remote-debugging-port=0","--disable-background-networking",
        "--disable-extensions-except="+str(ext),"--load-extension="+str(ext),"about:blank"],
        creationflags=subprocess.CREATE_NO_WINDOW,stderr=subprocess.DEVNULL)
    try: run()
    finally:
        server.shutdown()
        try: proc.wait(timeout=3)
        except subprocess.TimeoutExpired: proc.terminate(); proc.wait()
