"""軽量表示の画像 (src/lite.json) を、今の 3D モデルから作り直す。モデルの形や色を変えたら実行する (Pillow が必要)
  python tools/lite.py   → 表示された URL をブラウザで開いて待つ。撮り終わると src/lite.json ができる。そのあと python build.py"""
import base64, http.server, io, json, re, tempfile, threading
from pathlib import Path
from PIL import Image
R = Path(__file__).parent.parent; OUT = Path(tempfile.mkdtemp()); VIEWS = ['all', 'left', 'right', 'side', 'back']

def page():
    s = (R / 'index.html').read_text(encoding='utf-8')
    def r(a, b):
        nonlocal s
        assert s.count(a) == 1, (s.count(a), a); s = s.replace(a, b)
    r('new T.WebGLRenderer({ canvas, antialias: true });', 'new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); window.R3 = R3; { const o = R3.render.bind(R3); window.RAW = o; R3.render = (s, c) => { window.SC = s; window.CM = c; return o(s, c); }; }')
    r('R3.render(scene, cam); return move;', 'window.INST_ = inst; R3.render(scene, cam); return move;')
    r('let tint = false; const hid = new Set(), looking', """window.$q = $; window.PROG = ''; window.setLite3 = () => { setLite(false); window.v3 = gl3; };
window.BK = { st, FING, stop() { BK.off = true; }, held: h => { held = h; }, free: f => { free = f; }, cur: m => { cur = m; }, inst: () => INST_, opt: k => [...$('o-' + k).options].map(o => o.value), G: () => free ? null : rest(),
  key() { const [f, ...k] = FING[cur].split(' '); return [f, ...k.map(q => q === 'Ab' ? 'Ab:' + st.lever : q === 'E' || q === 'Fs' ? q + ':L' : q === 'F' ? 'F:' + st.eb : q)].join(' '); } };
let tint = false; const hid = new Set(), looking""")
    r('const loop = () => {', 'window.PH = photo; const loop = () => { if (BK.off) return;')
    return s + '<script>' + (R / 'tools/lite.js').read_text(encoding='utf-8') + "\nBAKE(" + json.dumps(VIEWS) + ").then(() => fetch('/done', { method: 'POST', body: '' })).then(() => { document.title = PROG = 'できました'; }, e => { document.title = PROG = 'エラー ' + e.stack; });</script>"

def pack(d):
    def webp(p):
        b = io.BytesIO(); Image.open(p).convert('RGB').save(b, 'webp', quality=90, method=6); return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
    o = {}
    for v in VIEWS:
        q = json.loads((d / f'{v}.json').read_text(encoding='utf-8')); q['map'] = re.sub(r'(.)\1*', lambda m: m[1] + str(len(m[0])), q['map'])
        for p in q['pose'].values():
            if not p['g']: p.pop('g', None)
        o[v] = {**q, 'base': webp(d / f'{v}_base.png'), 'atlas': webp(d / f'{v}_atlas.png')}
    t = json.dumps(o, ensure_ascii=False, separators=(',', ':')); assert '</' not in t
    (R / 'src/lite.json').write_text(t, encoding='utf-8'); print('src/lite.json', len(t))

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, b=b''): self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self.reply(page().encode())
    def do_POST(self):
        n = self.path[1:]; b = self.rfile.read(int(self.headers['Content-Length']))
        if n == 'done': pack(OUT); threading.Thread(target=self.server.shutdown).start()
        elif re.fullmatch(r'[a-z]+(_base|_atlas)?\.(png|json)', n): (OUT / n).write_bytes(b)
        self.reply()

if __name__ == '__main__':
    print('http://127.0.0.1:8766/ を開いてください', flush=True); http.server.ThreadingHTTPServer(('127.0.0.1', 8766), H).serve_forever()
