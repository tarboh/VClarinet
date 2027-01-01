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
     '// [内径][記譜 - 52] = { 音程の補正 (セント), 音量の補正 }。内径の順は rcp, y250, poly、続けて同じ順で A管',
     'inline constexpr double CAL[6][45][2] = {\n ' + ',\n '.join('{ ' + ', '.join(f'{{ {fl(cal[k][str(n)])} }}' for n in range(52, 97)) + ' }' for k in ('rcp', 'y250', 'poly', 'rcpA', 'y250A', 'polyA')) + ' };', '}', '']
(R / 'native').mkdir(exist_ok=True); (R / 'native/tables.h').write_text('\n'.join(o), encoding='utf-8'); print('native/tables.h')

# 設定。数値はつまみ、選択肢は下の CH (値の文字は page.html の option と同じ)
H = (R / 'src/page.html').read_text(encoding='utf-8'); sl = H[H.index('const SL = ['):]; sl = sl[:sl.index(']];') + 2]
SL = re.findall(r"^ \['(\w+)','([^']*)',([-.\d]+),([-.\d]+),([.\d]+),([-.\d]+),v=>.*,'([^']*)'(?:,\d)?\]+,?$", sl, re.M); assert len(SL) == sl.count('=>'), (len(SL), sl.count('=>'))
CH = [('mic', 'マイクの位置', 'key bell ear', 'キィ側の正面|ベルの正面|吹いている本人の耳'), ('bore', '管の内径', 'rcp y250 poly', '現物の実測と推定|YCL-250 実測|段付きボア'), ('lig', 'リガチャー', 'metal leather', '金属|革・布'),
      ('tube', '楽器', 'Bb A', 'B♭管クラリネット|A管クラリネット'), ('a4', '基準ピッチ', '440 441 442 443', '440 Hz|441 Hz|442 Hz|443 Hz'), ('help', 'スラーのつなぎ方', '0 1', '指だけ|口と息で滑らかに'), ('glis', '音のつなぎ方', '0 1 2 3 4', 'スラー（息だけでつなぐ）|指を滑らせる|舌で区切る（タンギング）|舌で短く切る（スタッカート）|タとカを交互に（ダブルタンギング）', '鍵盤を重ねて弾いたときの移り方と、離したときの止め方。スタッカートでは、離すと舌で止め、次の音まで息を保つ。ダブルタンギングは、間が 0.4 秒あくと「タ」から始まる'),
      ('ctl', 'MIDI の奏法の決め方', 'keys wind', '鍵盤（キースイッチなど）|息だけ（ウィンドシンセ）', '「息だけ」では息の CC で決まる。流れたまま指を変えるとスラー、急に途切れると舌、ゆっくり消えると息で止まる。キースイッチとペダルは使わない'),
      ('ks', 'キースイッチ', 'latch hold off', '切り替えたまま|押している間だけ|使わない', '低い鍵盤で吹き方を選ぶ。C1 = スラー、C♯1 = タンギング、D1 = スタッカート、D♯1 = ダブルタンギング（C4 = 60）'),
      ('ped', 'ペダル (CC64)', 'off slur tong stac dbl', '使わない|踏む間スラー|踏む間タンギング|踏む間スタッカート|踏む間ダブルタンギング', 'サステインペダルを踏んでいる間だけ、吹き方を変える'),
      ('art', '吹き方を選ぶ CC', ' '.join(['off'] + [str(i) for i in range(120)]), '|'.join(['使わない'] + [f'CC{i}' for i in range(120)]), '値で吹き方を選ぶ。0〜42 = スラー、43〜84 = タンギング、85〜106 = ダブルタンギング、107〜127 = スタッカート'),
      ('bendBy', 'ピッチベンド', 'mouth bite', '口の中の形|噛む強さ'), ('modBy', 'モジュレーションホイール', 'bite vib', '噛む強さ|ビブラートの深さ'), ('lever', 'F♯/C♯ の小指', 'L R', '左手レバー|右手キィ'), ('eb', 'E♭/B♭ の小指', 'R L', '右手キィ|左手レバー'),
      ('cc', '息を動かす CC', ' '.join(['auto', 'off'] + [str(i) for i in range(120)]), '|'.join(['CC2 と CC11', '使わない'] + [f'CC{i}' for i in range(120)]))]
st = dict(re.findall(r"(\w+):'([^']*)'", H[H.index('const st = {'):].split('}')[0])); ps = []
for k, n, a, b, c, d, h in SL: ps.append(f'{{ "{k}", u"{n}", {float(a)}, {float(b)}, {float(c)}, {float(d)}, nullptr, nullptr, u"{h}" }}')
for k, n, v, t, *h in CH: ps.append(f'{{ "{k}", u"{n}", 0, {v.count(" ")}, 1, {v.split().index(st[k])}, "{v}", u"{t}", u"{h[0] if h else str()}" }}')
o = ['// tools/gen_tables.py が作る。直接書き換えない', '#pragma once', 'namespace vcl {', '// 選択肢のあるものは値が番号。vals = 画面とやりとりする文字 (空白区切り)、texts = 表示する文字 (| 区切り)。help = 説明',
     'struct ParamSpec { const char* key; const char16_t* name; double lo, hi, step, def; const char* vals; const char16_t* texts; const char16_t* help; };', 'inline constexpr ParamSpec PARAMS[] = {\n  ' + ',\n  '.join(ps) + ' };',
     f'inline constexpr int NPARAM = {len(ps)};', 'enum Pid { ' + ', '.join('p_' + k[0] for k in SL + CH) + ' };', '}', '']
(R / 'native/params.h').write_text('\n'.join(o), encoding='utf-8'); print('native/params.h', len(ps))
