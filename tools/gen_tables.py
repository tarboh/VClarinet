"""src/engine.js と src/cal.json の表を native/tables.h に、src/page.html の設定の一覧を native/params.h に写す。音のモデルの数値か設定を変えたら実行する"""
import json, re
from pathlib import Path
R = Path(__file__).parent.parent; J = (R / 'src/engine.js').read_text(encoding='utf-8'); cal = json.loads((R / 'src/cal.json').read_text(encoding='utf-8'))
def grab(name, end):
    i = J.index(f'const {name} = ') + len(f'const {name} = '); return J[i:J.index(end, i)]
nums = lambda s: re.findall(r'-?(?:\d+\.?\d*|\.\d+)', s)
fl = lambda q: ', '.join(repr(float(v)) for v in q)
rows = lambda q: ',\n  '.join('{ ' + fl(r) + ' }' for r in q)
holes = re.findall(r'\[([^\[\]]+)\]', grab('HOLES', ';')); holes = [nums(h) for h in holes]; assert len(holes) == 24
rcp = [nums(h) for h in re.findall(r'\[([^\[\]]+)\]', grab('RCP', ';'))]
fing = {int(a): b for a, b in re.findall(r"(\d+):'([^']*)'", grab('FING', '};'))}; assert sorted(fing) == list(range(52, 97))
b = J.index('BEND = {'); bend = {int(a): nums(c) for a, c in re.findall(r'(\d+):\[([^\]]*)\]', J[b:J.index('};', b)])}; assert all(len(v) in (10, 11) for v in bend.values())
path = nums(grab('PATH', ';'))
o = ['// tools/gen_tables.py が作る。直接書き換えない', '#pragma once', 'namespace vcl {',
     'struct HoleSpec { double id, x, b, a, t; };', f'inline constexpr HoleSpec HOLES[24] = {{\n  {rows(holes)} }};',
     f'inline constexpr double RCP[{len(rcp)}][2] = {{\n  {rows(rcp)} }};',
     '// 運指 (記譜 52〜96)', 'inline constexpr const char* FING[45] = { ' + ', '.join(f'"{fing[n]}"' for n in range(52, 97)) + ' };',
     f'inline constexpr int PATH[{len(path)}] = {{ {", ".join(path)} }};',
     '// ベンドで実際に下がる量 (記譜 60〜96。-1 = 終わり)', 'inline constexpr double BEND[37][12] = {\n  ' + rows([(bend.get(n, []) + [-1] * 12)[:12] for n in range(60, 97)]) + ' };',
     '// [内径][記譜 - 52] = { 音程の補正 (セント), 音量の補正 }。内径の順は rcp, y250, poly',
     'inline constexpr double CAL[3][45][2] = {\n ' + ',\n '.join('{ ' + ', '.join(f'{{ {fl(cal[k][str(n)])} }}' for n in range(52, 97)) + ' }' for k in ('rcp', 'y250', 'poly')) + ' };', '}', '']
(R / 'native').mkdir(exist_ok=True); (R / 'native/tables.h').write_text('\n'.join(o), encoding='utf-8'); print('native/tables.h')

# 設定。数値はつまみ、選択肢は下の CH (値の文字は page.html の option と同じ)
H = (R / 'src/page.html').read_text(encoding='utf-8'); sl = H[H.index('const SL = ['):]; sl = sl[:sl.index(']];') + 2]
SL = re.findall(r"^ \['(\w+)','([^']*)',([-.\d]+),([-.\d]+),([.\d]+),([-.\d]+),v=>.*,'([^']*)'(?:,\d)?\]+,?$", sl, re.M); assert len(SL) == sl.count('=>'), (len(SL), sl.count('=>'))
CH = [('mic', 'マイクの位置', 'key bell ear', 'キィ側の正面|ベルの正面|吹いている本人の耳'), ('bore', '管の内径', 'rcp y250 poly', '現物の実測と推定|YCL-250 実測|段付きボア'), ('lig', 'リガチャー', 'metal leather', '金属|革・布'),
      ('a4', '基準ピッチ', '440 441 442 443', '440 Hz|441 Hz|442 Hz|443 Hz'), ('help', 'スラーのつなぎ方', '0 1', '指だけ|口と息で滑らかに'), ('glis', '音のつなぎ方', '0 1', 'ふつうのスラー|指を滑らせる'),
      ('bendBy', 'ピッチベンド', 'mouth bite', '口の中の形|噛む強さ'), ('modBy', 'モジュレーションホイール', 'bite vib', '噛む強さ|ビブラートの深さ'), ('lever', 'F♯/C♯ の小指', 'L R', '左手レバー|右手キィ'), ('eb', 'E♭/B♭ の小指', 'R L', '右手キィ|左手レバー'),
      ('cc', '息を動かす CC', ' '.join(['auto', 'off'] + [str(i) for i in range(120)]), '|'.join(['CC2 と CC11', '使わない'] + [f'CC{i}' for i in range(120)]))]
st = dict(re.findall(r"(\w+):'([^']*)'", H[H.index('const st = {'):].split('}')[0])); ps = []
for k, n, a, b, c, d, h in SL: ps.append(f'{{ "{k}", u"{n}", {float(a)}, {float(b)}, {float(c)}, {float(d)}, nullptr, nullptr, u"{h}" }}')
for k, n, v, t in CH: ps.append(f'{{ "{k}", u"{n}", 0, {v.count(" ")}, 1, {v.split().index(st[k])}, "{v}", u"{t}", u"" }}')
o = ['// tools/gen_tables.py が作る。直接書き換えない', '#pragma once', 'namespace vcl {', '// 選択肢のあるものは値が番号。vals = 画面とやりとりする文字 (空白区切り)、texts = 表示する文字 (| 区切り)。help = 説明',
     'struct ParamSpec { const char* key; const char16_t* name; double lo, hi, step, def; const char* vals; const char16_t* texts; const char16_t* help; };', 'inline constexpr ParamSpec PARAMS[] = {\n  ' + ',\n  '.join(ps) + ' };',
     f'inline constexpr int NPARAM = {len(ps)};', 'enum Pid { ' + ', '.join('p_' + k[0] for k in SL + CH) + ' };', '}', '']
(R / 'native/params.h').write_text('\n'.join(o), encoding='utf-8'); print('native/params.h', len(ps))
