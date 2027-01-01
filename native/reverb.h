// 部屋の響き。1.6 秒の雑音が減っていく応答を畳み込む (ブラウザ版の ConvolverNode と同じ形と大きさ)
// 応答の最初の 12 ms は無音なので、その間に計算をまとめて済ませられ、音の遅れは増えない
#pragma once
#include <cmath>
#include <complex>
#include <cstdint>
#include <vector>

namespace vcl {
class Reverb {
  using C = std::complex<float>;
  size_t B = 512, M = 1024, K = 0, pos = 0, head = 0; std::vector<float> in; std::vector<C> H, X, tw, acc, out;
  void fft(C* a) const {
    for (size_t i = 1, j = 0; i < M; i++) { size_t bit = M >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) std::swap(a[i], a[j]); }
    for (size_t len = 2; len <= M; len <<= 1) { const size_t h = len / 2, st = M / len; for (size_t i = 0; i < M; i += len) for (size_t k = 0; k < h; k++) {
      const C w = tw[k * st], u = a[i + k], q = a[i + k + h]; const C v(q.real() * w.real() - q.imag() * w.imag(), q.real() * w.imag() + q.imag() * w.real()); a[i + k] = u + v; a[i + k + h] = u - v; } }
  }
  void run() {
    C* x = &X[head * M]; for (size_t i = 0; i < M; i++) x[i] = in[i]; fft(x);
    float* a = reinterpret_cast<float*>(acc.data()); for (size_t i = 0; i < 2 * M; i++) a[i] = 0;
    for (size_t k = 0; k < K; k++) { const float* h = reinterpret_cast<const float*>(&H[k * M]); const float* y = reinterpret_cast<const float*>(&X[(head + K - k) % K * M]);
      for (size_t i = 0; i < 2 * M; i += 2) { a[i] += h[i] * y[i] - h[i + 1] * y[i + 1]; a[i + 1] += h[i] * y[i + 1] + h[i + 1] * y[i]; } }
    for (auto& v : acc) v = std::conj(v); // 逆変換: 共役をとって変換し、もう一度共役をとる
    fft(acc.data()); const float g = 1.f / M; for (size_t i = 0; i < B; i++) out[i] = C(acc[B + i].real() * g, -acc[B + i].imag() * g);
    for (size_t i = 0; i < B; i++) in[i] = in[B + i]; head = (head + 1) % K;
  }
public:
  void prepare(double fs) {
    B = 512; while (B * 2 <= size_t(fs * .012)) B *= 2; M = 2 * B; const size_t n = size_t(fs * 1.6); K = (n - B + B - 1) / B;
    tw.resize(M / 2); for (size_t k = 0; k < M / 2; k++) tw[k] = C(std::polar(1., -2 * 3.14159265358979323846 * k / M));
    H.assign(K * M, C()); X.assign(K * M, C()); acc.assign(M, C()); out.assign(B, C()); in.assign(M, 0); double pw = 0; std::vector<float> ir[2];
    for (int c = 0; c < 2; c++) { ir[c].resize(n); uint32_t s = 2463534242u + 77777u * c; double l = 0; for (size_t i = 0; i < n; i++) { s ^= s << 13; s ^= s >> 17; s ^= s << 5; const double t = i / fs; l += (.5 - .3 * t) * (s / 2147483648. - 1 - l); const double d = t < .012 ? 0 : l * std::exp(-t * 4.6); ir[c][i] = float(d); pw += d * d; } }
    const float g = float(.00125 / std::sqrt(pw / (2. * n)) * 44100 / fs); // ブラウザが応答の大きさをそろえるときの式
    for (size_t k = 0; k < K; k++) { for (size_t i = 0; i < B; i++) { const size_t j = (k + 1) * B + i; if (j < n) H[k * M + i] = C(ir[0][j] * g, ir[1][j] * g); } fft(&H[k * M]); }
    pos = head = 0;
  }
  void clear() { std::fill(X.begin(), X.end(), C()); std::fill(out.begin(), out.end(), C()); std::fill(in.begin(), in.end(), 0.f); pos = 0; }
  void process(float x, float& l, float& r) { l = out[pos].real(); r = out[pos].imag(); in[B + pos] = x; if (++pos == B) { pos = 0; run(); } }
};
} // namespace vcl
