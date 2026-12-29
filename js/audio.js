'use strict';
/* ============================================================
 * Original music + crowd sound, synthesised live with Web Audio.
 * No recorded/copyrighted audio is used.
 *  - Music bed: slow cinematic "tension" loop (A minor pads, pulse, ticks),
 *    ducked automatically while the auctioneer speaks.
 *  - Modes: 'calm' between lots, 'bidding' (drums + bass drive while bids
 *    come in), 'suspense' (drone, heartbeat, clock) during "Need a moment".
 *  - Stingers: bid hit, SOLD celebration, UNSOLD let-down, set-change whoosh.
 *  - Crowd: applause / cheer bursts scaled by the price.
 * ============================================================ */
const Music = {
  ctx: null, master: null, musicBus: null, sfxBus: null, noiseBuf: null,
  on: true, vol: 0.5, playing: false, timer: null, step: 0, nextTime: 0, mode: 'calm', heat: 0, drone: null,

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return true; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(this.ctx.destination);
      const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
      comp.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.on ? this.vol * 0.32 : 0; this.musicBus.connect(comp);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.85; this.sfxBus.connect(comp);
      // 2 s of noise for claps / cymbals / whooshes
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch (e) { return false; }
  },
  setOn(on) { this.on = on; if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? this.vol * 0.32 : 0, this.ctx.currentTime, 0.3); if (on) this.start(); },
  setVol(v) { this.vol = v; if (this.musicBus && this.on) this.musicBus.gain.setTargetAtTime(v * 0.32, this.ctx.currentTime, 0.2); },

  /* ---------- music bed ---------- */
  // i – VI – III – VII in A minor, one chord per bar (4 beats @ 96 bpm)
  CHORDS: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
  BPM: 96,
  start() {
    if (!this.ensure() || this.playing) return;
    this.playing = true; this.step = 0; this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this._schedule(), 60);
  },
  stop() { this.playing = false; clearInterval(this.timer); },
  _schedule() {
    const c = this.ctx, beat = 60 / this.BPM;
    // duck under the auctioneer's voice
    const talking = (window.speechSynthesis && speechSynthesis.speaking) || (typeof GVoice !== 'undefined' && GVoice.speaking);
    if (this.on) this.musicBus.gain.setTargetAtTime((talking ? (this.mode === 'suspense' ? 0.7 : 0.45) : 1) * this.vol * 0.32, c.currentTime, 0.25);
    while (this.nextTime < c.currentTime + 0.3) {
      const s = this.step, t = this.nextTime;
      const chord = this.CHORDS[Math.floor(s / 16) % 4];
      if (this.mode === 'suspense') {
        // heartbeat (lub-dub once a bar), a clock tick every beat, a high tremolo now and then
        if (s % 16 === 0) { this._thump(t, 1); this._thump(t + 0.22, 0.6); }
        if (s % 4 === 0) this._clock(t, s % 8 === 0);
        if (s % 32 === 24) this._shimmer(t, beat * 2);
      } else {
        if (s % 16 === 0) this._pad(chord, t, beat * 4);
        if (s % 4 === 0) this._pulse(t, chord[0] - 24);
        if (s % 8 === 4) this._pulse(t, chord[0] - 24, 0.5);
        if (s % 2 === 1) this._tick(t, s % 4 === 3 ? 0.05 : 0.025);
        if (s % 16 === 10 || s % 16 === 14) this._pluck(chord[(s >> 2) % 3] + 12, t);
        if (this.mode === 'bidding') {
          // driving layer: kick on the beat, 16th hats, bass ostinato; louder as the bidding heats up
          const h = 0.5 + this.heat * 0.5;
          if (s % 4 === 0) this._kick(t, 0.55 * h);
          if (s % 4 === 2) this._tick(t, 0.03 * h);
          this._tick(t, 0.012 * h);
          if (s % 2 === 0) this._bass(t, chord[0] - 24 + (s % 8 === 6 ? 7 : 0), 0.18 * h);
          if (s % 16 === 8 && this.heat > 0.4) this._snare(t, 0.12 * h);
        }
      }
      this.step++; this.nextTime += beat / 4;
    }
  },
  _hz: m => 440 * Math.pow(2, (m - 69) / 12),
  _pad(chord, t, dur) {
    const c = this.ctx;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 0.6;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.8); g.gain.setValueAtTime(0.16, t + dur - 0.6); g.gain.linearRampToValueAtTime(0, t + dur + 0.4);
    f.connect(g); g.connect(this.musicBus);
    for (const m of chord) for (const det of [-7, 7]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._hz(m); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.5);
    }
  },
  _pulse(t, m, vol = 1) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(this._hz(m) * 2, t); o.frequency.exponentialRampToValueAtTime(this._hz(m), t + 0.12);
    g.gain.setValueAtTime(0.5 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.4);
  },
  _tick(t, vol) {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(f); f.connect(g); g.connect(this.musicBus); n.start(t, Math.random()); n.stop(t + 0.06);
  },
  _pluck(m, t) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = this._hz(m);
    g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.7);
  },

  _kick(t, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.32);
  },
  _snare(t, vol) {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    n.connect(f); f.connect(g); g.connect(this.musicBus); n.start(t, Math.random()); n.stop(t + 0.18);
  },
  _bass(t, m, vol) {
    const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = this._hz(m);
    f.type = 'lowpass'; f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(160, t + 0.15);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(f); f.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.22);
  },
  _thump(t, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(0.9 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.3);
  },
  _clock(t, tick) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.value = tick ? 2100 : 1600;
    g.gain.setValueAtTime(0.035, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.04);
  },
  _shimmer(t, dur) {
    const c = this.ctx, g = c.createGain(), trem = c.createOscillator(), tg = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
    trem.frequency.value = 9; tg.gain.value = 0.03; trem.connect(tg); tg.connect(g.gain);
    g.connect(this.musicBus);
    for (const m of [81, 82]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = this._hz(m); o.connect(g); o.start(t); o.stop(t + dur + 0.05); }
    trem.start(t); trem.stop(t + dur + 0.05);
  },
  _droneOn() {
    if (this.drone) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 3;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.18; lg.gain.value = 160; lfo.connect(lg); lg.connect(f.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 1.2);
    f.connect(g); g.connect(this.musicBus);
    const oscs = [45, 45.12, 52].map(m => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._hz(m); o.connect(f); o.start(t); return o; });
    lfo.start(t);
    this.drone = { g, oscs: [...oscs, lfo] };
  },
  _droneOff() {
    const d = this.drone; if (!d) return; this.drone = null;
    const t = this.ctx.currentTime;
    d.g.gain.cancelScheduledValues(t); d.g.gain.setValueAtTime(d.g.gain.value, t); d.g.gain.linearRampToValueAtTime(0, t + 0.6);
    d.oscs.forEach(o => o.stop(t + 0.7));
  },
  /** 'calm' | 'bidding' | 'suspense' */
  setMode(mode, heat) {
    if (heat != null) this.heat = Math.max(0, Math.min(1, heat));
    if (mode === this.mode || !this.ensure()) return;
    this.mode = mode;
    if (mode === 'suspense') this._droneOn(); else this._droneOff();
  },

  /* ---------- stingers & crowd ---------- */
  /** a short rising hit for each bid; climbs with the number of bids in the lot */
  bidSting(n = 1) {
    if (!this._sfxOK() || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.01, m = 64 + Math.min(12, n);
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(this._hz(m - 5), t); o.frequency.exponentialRampToValueAtTime(this._hz(m), t + 0.08);
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(3500, t + 0.06); f.frequency.exponentialRampToValueAtTime(800, t + 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(f); f.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.4);
    const k = c.createOscillator(), kg = c.createGain();
    k.frequency.setValueAtTime(160, t); k.frequency.exponentialRampToValueAtTime(50, t + 0.12);
    kg.gain.setValueAtTime(0.35, t); kg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    k.connect(kg); kg.connect(this.sfxBus); k.start(t); k.stop(t + 0.22);
  },
  /** celebration after SOLD: fanfare, then a bright rising arpeggio and drum roll */
  celebrate(big) {
    if (!this._sfxOK() || !this.ensure()) return;
    this.soldFanfare(big);
    const c = this.ctx, t0 = c.currentTime + (big ? 0.75 : 0.3);
    const arp = big ? [72, 76, 79, 84, 88, 91, 96] : [72, 76, 79, 84];
    arp.forEach((m, i) => {
      const t = t0 + i * 0.07, o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = this._hz(m);
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.27);
    });
    for (let i = 0; i < (big ? 14 : 7); i++) {
      const t = t0 + i * 0.05, n = c.createBufferSource(); n.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2000;
      const g = c.createGain(); g.gain.setValueAtTime(0.03 + i * 0.006, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      n.connect(f); f.connect(g); g.connect(this.sfxBus); n.start(t, Math.random()); n.stop(t + 0.06);
    }
  },
  /** a let-down for UNSOLD: three falling muted-brass notes */
  unsoldSting() {
    if (!this._sfxOK() || !this.ensure()) return;
    const c = this.ctx, t0 = c.currentTime + 0.05;
    [[55, 0, 0.32], [54, 0.34, 0.32], [53, 0.68, 0.32], [52, 1.02, 1.1]].forEach(([m, dt, dur]) => {
      const t = t0 + dt, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.value = this._hz(m); o2.frequency.value = this._hz(m - 12);
      if (dur > 0.5) { const v = c.createOscillator(), vg = c.createGain(); v.frequency.value = 5.5; vg.gain.value = 6; v.connect(vg); vg.connect(o.detune); vg.connect(o2.detune); v.start(t); v.stop(t + dur); o.frequency.linearRampToValueAtTime(this._hz(m) * 0.94, t + dur); }
      f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1100, t + 0.08); f.frequency.linearRampToValueAtTime(420, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.04); g.gain.setValueAtTime(0.16, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfxBus);
      o.start(t); o2.start(t); o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
    });
  },
  _sfxOK() { return typeof UI === 'undefined' || UI.sound !== false; },
  soldFanfare(big) {
    if (!this._sfxOK() || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.02;
    const notes = big ? [[60, 64, 67, 72], [62, 65, 69, 74], [64, 67, 72, 76]] : [[60, 64, 67, 72]];
    notes.forEach((ch, i) => {
      const st = t + i * 0.22, dur = i === notes.length - 1 ? 1.4 : 0.2;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(600, st); f.frequency.exponentialRampToValueAtTime(3200, st + 0.15);
      const g = c.createGain(); g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.2, st + 0.03); g.gain.exponentialRampToValueAtTime(0.001, st + dur);
      f.connect(g); g.connect(this.sfxBus);
      for (const m of ch) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._hz(m); o.connect(f); o.start(st); o.stop(st + dur + 0.05); }
    });
    this._cymbal(t + (notes.length - 1) * 0.22, big ? 0.35 : 0.22);
  },
  _cymbal(t, vol) {
    const c = this.ctx, n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5000;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    n.connect(f); f.connect(g); g.connect(this.sfxBus); n.start(t); n.stop(t + 1.7);
  },
  applause(intensity = 1) {
    if (!this._sfxOK() || !this.ensure()) return;
    const c = this.ctx, t0 = c.currentTime + 0.05, dur = 1.8 + intensity * 1.6;
    const claps = Math.round(60 + intensity * 160);
    for (let i = 0; i < claps; i++) {
      const t = t0 + Math.pow(Math.random(), 1.4) * dur;
      const n = c.createBufferSource(); n.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1800; f.Q.value = 1.2;
      const g = c.createGain(); const v = (0.05 + Math.random() * 0.06) * (1 - (t - t0) / dur * 0.7);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04 + Math.random() * 0.04);
      n.connect(f); f.connect(g); g.connect(this.sfxBus); n.start(t, Math.random() * 1.8); n.stop(t + 0.1);
    }
    if (intensity > 0.6) { // crowd "woo" swell
      const n = c.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.8;
      const g = c.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.09 * intensity, t0 + 0.4); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      n.connect(f); f.connect(g); g.connect(this.sfxBus); n.start(t0); n.stop(t0 + dur + 0.1);
    }
  },
  whoosh() {
    if (!this._sfxOK() || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + 0.02, n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(4000, t + 0.6);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.3); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    n.connect(f); f.connect(g); g.connect(this.sfxBus); n.start(t); n.stop(t + 0.85);
  },
};
