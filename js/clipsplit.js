'use strict';
/* ============================================================
 * Split one recorded batch ("item 1 … item 2 … item 3") into N clips
 * at the pauses between items. Accepted only when exactly N-1 pauses
 * clearly stand out and every clip has a plausible length for its
 * text; otherwise returns null and the caller retries. Pure function.
 * ============================================================ */
/** loose: if the pauses are ambiguous, still cut at the N-1 longest ones (result.clear = false; verify the clips). */
function splitBatch(pcm, rate, texts, loose) {
  const N = texts.length;
  const win = Math.round(rate * 0.01); // 10 ms frames
  const frames = Math.floor(pcm.length / win);
  const rms = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * win; i < (f + 1) * win; i++) s += pcm[i] * pcm[i];
    rms[f] = Math.sqrt(s / win); if (rms[f] > peak) peak = rms[f];
  }
  if (!peak) return null;
  const thr = peak * 0.035;
  // speech start / end
  let first = 0, last = frames - 1;
  while (first < frames && rms[first] < thr) first++;
  while (last > first && rms[last] < thr) last--;
  if (last <= first) return null;
  // silent gaps (≥ 120 ms) inside the speech
  const gaps = [];
  for (let f = first; f <= last; f++) {
    if (rms[f] >= thr) continue;
    let e = f; while (e <= last && rms[e] < thr) e++;
    if (e - f >= 12) gaps.push({ a: f, b: e, len: e - f, mid: (f + e) >> 1 });
    f = e;
  }
  if (N === 1) { const r = [pcm.subarray(Math.max(0, first - 4) * win, Math.min(frames, last + 7) * win)]; r.clear = true; return r; }
  if (gaps.length < N - 1) return null;
  // expected share of the speech for each item ∝ syllable-ish length
  const w = texts.map(t => 4 + t.replace(/[^a-z0-9]/gi, '').length);
  const W = w.reduce((a, b) => a + b, 0), span = last - first;
  const toClips = (cuts, check = true) => {
    const segs = []; let start = first;
    for (let i = 0; i < N; i++) {
      const end = i < N - 1 ? cuts[i].a : last + 1;
      segs.push([start, end]); if (i < N - 1) start = cuts[i].b;
    }
    if (check) for (let i = 0; i < N; i++) {
      const got = (segs[i][1] - segs[i][0]) / span, want = w[i] / W;
      if (got < want * 0.25 || got > want * 3 + 0.05) return null;
    }
    return segs.map(([a, b]) => pcm.subarray(Math.max(0, a - 4) * win, Math.min(frames, b + 6) * win));
  };
  // 1) clear case: the N-1 longest pauses stand out from the rest
  const byLen = gaps.slice().sort((x, y) => y.len - x.len);
  const nth = byLen[N - 2].len, next = byLen[N - 1] ? byLen[N - 1].len : 0;
  if (nth >= 25 && next < nth * 0.7) {
    const r = toClips(byLen.slice(0, N - 1).sort((x, y) => x.a - y.a));
    if (r) { r.clear = true; return r; }
  }
  if (loose) { const r = toClips(byLen.slice(0, N - 1).sort((x, y) => x.a - y.a), false); r.clear = false; return r; }
  return null; // ambiguous: the caller retries the batch
}
if (typeof module !== 'undefined') module.exports = { splitBatch };
