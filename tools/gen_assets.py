"""プラグインの画面に使う画像 (native/assets) を、軽量表示の src/lite.json から作る。lite.json を撮り直したら実行する (Pillow が必要)
native/assets/songs.txt は、ブラウザ版の自動演奏の並び (音符と、息・口の動き) を書き出したもの"""
import base64, io, json, re
from pathlib import Path
from PIL import Image
R = Path(__file__).parent.parent; A = R / 'native/assets'; A.mkdir(exist_ok=True); D = json.loads((R / 'src/lite.json').read_text(encoding='utf-8')); o = []
f = lambda q: ' '.join(f'{v:g}' for v in q)
for v, d in D.items():
    for n in ('base', 'atlas'): Image.open(io.BytesIO(base64.b64decode(d[n].split(',')[1]))).convert('RGB').save(A / f'{v}_{n}.jpg', quality=93, subsampling=0, optimize=True)
    m = re.sub(r'(\D)(\d+)', lambda q: q[1] * int(q[2]), d['map']); assert len(m) % d['gw'] == 0
    o += [f"view {v} {f([d[k] for k in ('W', 'H', 'cw', 'ch', 'S', 'gw')])}", 'map ' + m.replace(' ', '.'), 'names ' + ' '.join(d['names']), 'axis ' + f(x for a in d['axis'] for x in a), 'at ' + f(d['at'])]
    o += [f"pose {k}|{f(p['t'])}|{f(p.get('g') or [])}" for k, p in d['pose'].items()]
(A / 'shots.txt').write_text('\n'.join(o) + '\n', encoding='utf-8', newline='\n'); print(sum(p.stat().st_size for p in A.iterdir()))
