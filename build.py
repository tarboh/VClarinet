"""src/ の部品を 1 枚の index.html にまとめる"""
from pathlib import Path
r = Path(__file__).parent
rd = lambda p: (r / p).read_text(encoding='utf-8')
h = rd('src/page.html').replace('/*ENGINE*/', rd('src/engine.js')).replace('/*VIEW3D*/', rd('src/view3d.js')).replace('/*CAL*/', rd('src/cal.json').strip()).replace('/*TUNE*/', rd('src/tune.json').strip()).replace('/*CAP*/', rd('src/tune2.json').strip()).replace('/*BEE*/', rd('src/tune3.json').strip()).replace('/*POL*/', rd('src/tune4.json').strip()).replace('/*CSA*/', rd('src/tune5.json').strip()).replace('/*LITE*/', rd('src/lite.json').strip())
(r / 'index.html').write_text(h, encoding='utf-8')
print(len(h))
