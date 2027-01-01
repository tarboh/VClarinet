// tools/gen_tables.py が作る。直接書き換えない
#pragma once
namespace vcl {
// 選択肢のあるものは値が番号。vals = 画面とやりとりする文字 (空白区切り)、texts = 表示する文字 (| 区切り)。help = 説明
struct ParamSpec { const char* key; const char16_t* name; double lo, hi, step, def; const char* vals; const char16_t* texts; const char16_t* help; };
inline constexpr ParamSpec PARAMS[] = {
  { "breath", u"息の圧力", 1.5, 6.0, 0.05, 4.0, nullptr, nullptr, u"弱すぎると鳴らず、強いほど明るい" },
  { "stiff", u"リードの硬さ", 0.0, 1.0, 0.01, 0.59, nullptr, nullptr, u"硬いほど強い息が必要（番手は目安）" },
  { "lip", u"噛む強さ", 0.0, 1.0, 0.01, 0.5, nullptr, nullptr, u"リードの開きと共鳴が変わる" },
  { "noise", u"息の雑音", 0.0, 1.0, 0.01, 0.1, nullptr, nullptr, u"" },
  { "vibDepth", u"ビブラートの深さ", 0.0, 1.0, 0.01, 0.03, nullptr, nullptr, u"顎と息を揺らす" },
  { "vibRate", u"ビブラートの速さ", 3.0, 8.0, 0.1, 4.6, nullptr, nullptr, u"" },
  { "attack", u"息の立ち上がり", 0.005, 0.15, 0.001, 0.018, nullptr, nullptr, u"舌でためなかった分の息が強まるまで" },
  { "tong", u"舌でためる息", 0.0, 1.0, 0.01, 1.0, nullptr, nullptr, u"舌先でリードを止め、息をためてから離す。0% は舌を使わず息だけで始める" },
  { "tCut", u"舌で区切る長さ", 0.008, 0.12, 0.001, 0.015, nullptr, nullptr, u"「舌で区切る」で、舌先がリードに触れている時間。その間に指を変える。長いほど、音の間がはっきり空く" },
  { "tSoft", u"舌の柔らかさ", 0.0, 1.0, 0.01, 0.6, nullptr, nullptr, u"「舌で区切る」で、舌先の触れ方と離れ方。高いほど、音がゆるやかに途切れてゆるやかに立ち上がり、響きも残る。大きな跳躍は裏返りを防ぐためにしっかり当てる" },
  { "scoop", u"しゃくりあげ", 0.0, 300.0, 5.0, 0.0, nullptr, nullptr, u"舌で始める音を、口の中の形で下からすくい上げる。Shift を押しながら弾いた音だけにもできる" },
  { "scoopT", u"しゃくりあげの長さ", 0.05, 0.5, 0.01, 0.14, nullptr, nullptr, u"" },
  { "bendD", u"ベンドで下がる幅", 50.0, 300.0, 10.0, 200.0, nullptr, nullptr, u"喉の奥と唇を「フオア」と開く。高い音ほどよく効き、のどの音は半音弱、それより低い音と小指のキィを使う音はほとんど下がらない" },
  { "bendT", u"矢印キーのベンドの速さ", 0.2, 3.0, 0.1, 1.2, nullptr, nullptr, u"離すと 0.4 秒かけて戻る" },
  { "glT", u"グリッサンドの長さ", 0.1, 4.0, 0.05, 0.8, nullptr, nullptr, u"MIDI の CC5 でも動く" },
  { "release", u"音の終わり", 0.02, 0.3, 0.005, 0.05, nullptr, nullptr, u"" },
  { "finger", u"指の速さ", 0.002, 0.04, 0.001, 0.006, nullptr, nullptr, u"速くそろえるほど、スラーが切れずにつながる" },
  { "ccMax", u"CC 最大のときの息", 3.0, 6.0, 0.05, 5.5, nullptr, nullptr, u"CC が 127 のときの圧力。0 なら無音" },
  { "vel", u"鍵盤の強弱の効き", 0.0, 1.0, 0.01, 0.5, nullptr, nullptr, u"" },
  { "corr", u"音程の補正", 0.0, 1.0, 0.01, 0.85, nullptr, nullptr, u"音ごとの狂いを直す、決まった量の調整。0% は計算した管そのものの音程。ベンドには使っていない" },
  { "tone", u"音の明るさ", 1200.0, 9000.0, 100.0, 3000.0, nullptr, nullptr, u"聴く側の高域の通り具合" },
  { "tip", u"先端の開き", 1.0, 1.4, 0.005, 1.09, nullptr, nullptr, u"広いほど強い息を受けとめ、音量の幅が出る" },
  { "len", u"フェイシングの長さ", 16.0, 21.0, 0.1, 17.5, nullptr, nullptr, u"リードがカーブに巻き付く長さ" },
  { "baffle", u"バッフル", -1.0, 1.0, 0.05, 0.0, nullptr, nullptr, u"先端のすぐ奥の天井。高いほど狭い" },
  { "tight", u"リガチャーの締め", 0.0, 1.0, 0.01, 0.6, nullptr, nullptr, u"" },
  { "dist", u"マイクの距離", 0.05, 5.0, 0.05, 3.8, nullptr, nullptr, u"近いと特定の孔の音が目立ち、遠いと部屋の響きが増える" },
  { "room", u"部屋の響き", 0.0, 1.0, 0.01, 0.56, nullptr, nullptr, u"" },
  { "vol", u"音量", 0.0, 1.0, 0.01, 0.7, nullptr, nullptr, u"" },
  { "mic", u"マイクの位置", 0, 2, 1, 0, "key bell ear", u"キィ側の正面|ベルの正面|吹いている本人の耳", u"" },
  { "bore", u"管の内径", 0, 2, 1, 0, "rcp y250 poly", u"現物の実測と推定|YCL-250 実測|段付きボア", u"" },
  { "lig", u"リガチャー", 0, 1, 1, 0, "metal leather", u"金属|革・布", u"" },
  { "tube", u"楽器", 0, 1, 1, 0, "Bb A", u"B♭管クラリネット|A管クラリネット", u"" },
  { "a4", u"基準ピッチ", 0, 3, 1, 2, "440 441 442 443", u"440 Hz|441 Hz|442 Hz|443 Hz", u"" },
  { "help", u"スラーのつなぎ方", 0, 1, 1, 1, "0 1", u"指だけ|口と息で滑らかに", u"" },
  { "glis", u"音のつなぎ方", 0, 3, 1, 0, "0 1 2 3", u"スラー（息だけでつなぐ）|指を滑らせる|舌で区切る（タンギング）|舌で短く切る（スタッカート）", u"鍵盤を重ねて弾いたときの移り方と、離したときの止め方。スタッカートでは、離すと舌で止め、次の音まで息を保つ" },
  { "ctl", u"MIDI の奏法の決め方", 0, 1, 1, 0, "keys wind", u"鍵盤（キースイッチなど）|息だけ（ウィンドシンセ）", u"「息だけ」では息の CC で決まる。流れたまま指を変えるとスラー、急に途切れると舌、ゆっくり消えると息で止まる。キースイッチとペダルは使わない" },
  { "ks", u"キースイッチ", 0, 2, 1, 0, "latch hold off", u"切り替えたまま|押している間だけ|使わない", u"低い鍵盤で吹き方を選ぶ。C1 = スラー、C♯1 = タンギング、D1 = スタッカート（C4 = 60）" },
  { "ped", u"ペダル (CC64)", 0, 3, 1, 0, "off slur tong stac", u"使わない|踏む間スラー|踏む間タンギング|踏む間スタッカート", u"サステインペダルを踏んでいる間だけ、吹き方を変える" },
  { "art", u"吹き方を選ぶ CC", 0, 120, 1, 33, "off 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 98 99 100 101 102 103 104 105 106 107 108 109 110 111 112 113 114 115 116 117 118 119", u"使わない|CC0|CC1|CC2|CC3|CC4|CC5|CC6|CC7|CC8|CC9|CC10|CC11|CC12|CC13|CC14|CC15|CC16|CC17|CC18|CC19|CC20|CC21|CC22|CC23|CC24|CC25|CC26|CC27|CC28|CC29|CC30|CC31|CC32|CC33|CC34|CC35|CC36|CC37|CC38|CC39|CC40|CC41|CC42|CC43|CC44|CC45|CC46|CC47|CC48|CC49|CC50|CC51|CC52|CC53|CC54|CC55|CC56|CC57|CC58|CC59|CC60|CC61|CC62|CC63|CC64|CC65|CC66|CC67|CC68|CC69|CC70|CC71|CC72|CC73|CC74|CC75|CC76|CC77|CC78|CC79|CC80|CC81|CC82|CC83|CC84|CC85|CC86|CC87|CC88|CC89|CC90|CC91|CC92|CC93|CC94|CC95|CC96|CC97|CC98|CC99|CC100|CC101|CC102|CC103|CC104|CC105|CC106|CC107|CC108|CC109|CC110|CC111|CC112|CC113|CC114|CC115|CC116|CC117|CC118|CC119", u"値で吹き方を選ぶ。0〜42 = スラー、43〜84 = タンギング、85〜127 = スタッカート" },
  { "bendBy", u"ピッチベンド", 0, 1, 1, 0, "mouth bite", u"口の中の形|噛む強さ", u"" },
  { "modBy", u"モジュレーションホイール", 0, 1, 1, 0, "bite vib", u"噛む強さ|ビブラートの深さ", u"" },
  { "lever", u"F♯/C♯ の小指", 0, 1, 1, 0, "L R", u"左手レバー|右手キィ", u"" },
  { "eb", u"E♭/B♭ の小指", 0, 1, 1, 0, "R L", u"右手キィ|左手レバー", u"" },
  { "cc", u"息を動かす CC", 0, 121, 1, 0, "auto off 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90 91 92 93 94 95 96 97 98 99 100 101 102 103 104 105 106 107 108 109 110 111 112 113 114 115 116 117 118 119", u"CC2 と CC11|使わない|CC0|CC1|CC2|CC3|CC4|CC5|CC6|CC7|CC8|CC9|CC10|CC11|CC12|CC13|CC14|CC15|CC16|CC17|CC18|CC19|CC20|CC21|CC22|CC23|CC24|CC25|CC26|CC27|CC28|CC29|CC30|CC31|CC32|CC33|CC34|CC35|CC36|CC37|CC38|CC39|CC40|CC41|CC42|CC43|CC44|CC45|CC46|CC47|CC48|CC49|CC50|CC51|CC52|CC53|CC54|CC55|CC56|CC57|CC58|CC59|CC60|CC61|CC62|CC63|CC64|CC65|CC66|CC67|CC68|CC69|CC70|CC71|CC72|CC73|CC74|CC75|CC76|CC77|CC78|CC79|CC80|CC81|CC82|CC83|CC84|CC85|CC86|CC87|CC88|CC89|CC90|CC91|CC92|CC93|CC94|CC95|CC96|CC97|CC98|CC99|CC100|CC101|CC102|CC103|CC104|CC105|CC106|CC107|CC108|CC109|CC110|CC111|CC112|CC113|CC114|CC115|CC116|CC117|CC118|CC119", u"" } };
inline constexpr int NPARAM = 44;
enum Pid { p_breath, p_stiff, p_lip, p_noise, p_vibDepth, p_vibRate, p_attack, p_tong, p_tCut, p_tSoft, p_scoop, p_scoopT, p_bendD, p_bendT, p_glT, p_release, p_finger, p_ccMax, p_vel, p_corr, p_tone, p_tip, p_len, p_baffle, p_tight, p_dist, p_room, p_vol, p_mic, p_bore, p_lig, p_tube, p_a4, p_help, p_glis, p_ctl, p_ks, p_ped, p_art, p_bendBy, p_modBy, p_lever, p_eb, p_cc };
}
