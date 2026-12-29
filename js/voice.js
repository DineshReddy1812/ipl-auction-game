'use strict';
/* ============================================================
 * Gemini AI auctioneer voice.
 *
 * Every call is assembled from short reusable clips ("atoms"):
 *   amounts ("2 40."), team phrases ("Back to Delhi."), fixed calls
 *   ("Last chance for anybody else."), player intros, set names.
 * Each atom has an emotion style (calm / bid / tense / excite / sold)
 * that is sent to Gemini's text-to-speech model as a plain-English
 * direction. Clips are generated in batches (one request speaks
 * several lines; clipsplit.js cuts it at the pauses), stored in
 * IndexedDB and played back instantly with Web Audio.
 *
 * If a clip is missing, the line falls back to the browser voice and
 * the missing clips are generated in the background for next time.
 * ============================================================ */
const GVoice = {
  VOICES: [ // Gemini prebuilt voices with a female timbre
    ['Kore', 'firm'], ['Zephyr', 'bright'], ['Pulcherrima', 'forward'], ['Aoede', 'breezy'], ['Leda', 'youthful'],
    ['Autonoe', 'bright'], ['Callirrhoe', 'easy-going'], ['Despina', 'smooth'], ['Erinome', 'clear'],
    ['Laomedeia', 'upbeat'], ['Achernar', 'soft'], ['Gacrux', 'mature'], ['Vindemiatrix', 'gentle'], ['Sulafat', 'warm'],
  ],
  MODELS: [['gemini-2.5-flash-preview-tts', 'Gemini 2.5 Flash TTS (faster)'], ['gemini-2.5-pro-preview-tts', 'Gemini 2.5 Pro TTS (richer, slower)']],
  PERSONA: 'like a female cricket auctioneer with an Indian English accent',
  STYLE: {
    calm: 'in a clear, warm and confident voice',
    bid: 'briskly and with rising energy',
    tense: 'slowly, with suspense and drama',
    excite: 'with big excitement and energy',
    sold: 'thrilled and celebratory, as if closing a big sale',
  },
  KEY_STORE: 'ipl-auction-gemini-key',

  db: null, have: new Set(), mem: new Map(), speaking: false, cur: null,
  queue: { hi: [], lo: [] }, queued: new Set(), workers: 0,
  stats: { done: 0, failed: 0, lastError: '', waitUntil: 0, dailyLimit: false, dailyUntil: 0, requests: 0 }, listeners: [],
  nextSlot: 0, tries: new Map(),
  get paid() { return !!UI.gPaid; },
  // Free-tier keys allow about 3 speech requests a minute: one worker, requests spaced ~21 s apart.
  // Keys with billing enabled ("paid") run 3 requests in parallel with no spacing.
  get MAX_WORKERS() { return UI.gPaid ? 3 : 2; },
  get SPACING() { return UI.gPaid ? 0 : 21000; },

  /* ---------- settings ---------- */
  apiKey() {
    try { const k = localStorage.getItem(this.KEY_STORE); if (k) return k; } catch (e) { /* ignore */ }
    return window.GEMINI_API_KEY || '';
  },
  setKey(k) { try { if (k) localStorage.setItem(this.KEY_STORE, k.trim()); else localStorage.removeItem(this.KEY_STORE); } catch (e) { /* ignore */ } },
  voice() { return UI.gVoice || 'Kore'; },
  model() { return UI.gModel || this.MODELS[0][0]; },
  active() { return UI.engine === 'gemini' && !!this.apiKey(); },
  onProgress(f) { this.listeners.push(f); },
  _emit() { for (const f of this.listeners) try { f(this.stats); } catch (e) { /* ignore */ } },

  /* ---------- storage ---------- */
  init() {
    if (this.db || !window.indexedDB) return Promise.resolve();
    return new Promise(res => {
      const rq = indexedDB.open('ipl-auction-voice', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('clips');
      rq.onerror = () => res();
      rq.onsuccess = () => {
        this.db = rq.result;
        const k = this.db.transaction('clips').objectStore('clips').getAllKeys();
        k.onsuccess = () => { k.result.forEach(x => this.have.add(x)); this._emit(); res(); };
        k.onerror = () => res();
      };
    });
  },
  id(a) { return `${this.voice()}|${a[0]}|${a[1]}`; },
  has(a) { return this.have.has(this.id(a)); },
  _put(id, i16, rate) {
    this.have.add(id);
    if (!this.db) return;
    try { this.db.transaction('clips', 'readwrite').objectStore('clips').put({ pcm: i16.buffer, rate }, id); } catch (e) { /* ignore */ }
  },
  _get(id) {
    return new Promise(res => {
      if (!this.db) return res(null);
      const r = this.db.transaction('clips').objectStore('clips').get(id);
      r.onsuccess = () => res(r.result || null); r.onerror = () => res(null);
    });
  },
  clearVoice(voice) {
    const pre = (voice || this.voice()) + '|';
    const ids = [...this.have].filter(k => k.startsWith(pre));
    ids.forEach(k => { this.have.delete(k); this.mem.delete(k); });
    if (this.db) { const st = this.db.transaction('clips', 'readwrite').objectStore('clips'); ids.forEach(k => st.delete(k)); }
    this._emit();
  },

  /* ---------- the script, as atoms ---------- */
  amtText(l) {
    if (l < 100) return `${l} lakh`;
    const cr = Math.floor(l / 100), r = l % 100;
    if (!r) return `${cr} crore`;
    return r < 10 ? `${cr} crore ${r} lakh` : `${cr} ${r}`;
  },
  amtLong(l) {
    if (l < 100) return `${l} lakh`;
    const cr = Math.floor(l / 100), r = l % 100;
    return r ? `${cr} crore ${r} lakh` : `${cr} crore`;
  },
  A: {
    amt: l => ['bid', GVoice.amtText(l) + '.'],
    open: l => ['calm', `Let's open at ${GVoice.amtLong(l)} please.`],
    intro: p => ['calm', (p.capped || !p.no || p.country !== 'IND')
      ? `This is ${p.name}, from ${COUNTRIES[p.country] || p.country}.`
      : `This is ${p.name}, number ${p.no}.`],
    set: name => ['calm', `We move on to ${name}.`],
  },
  F: {
    welcome: ['excite', 'Good afternoon, ladies and gentlemen, and welcome to the IPL mega auction! Ten franchises, one dream. Let us begin!'],
    paddle: ['calm', 'Do I have a paddle in the room?'],
    bidroom: ['calm', 'Do I have a bid in the room?'],
    anyteam: ['calm', 'Do I see a team coming in at all?'],
    nobid1: ['calm', 'Any team raising a paddle?'],
    nobid2: ['calm', 'Do we have any interest from any of the teams?'],
    anyone: ['calm', 'Anybody else coming in?'],
    anyother: ['calm', 'Any other team coming in?'],
    doneat: ['tense', 'Done at'],
    last1: ['tense', 'All done. Last chance for anybody else.'],
    last2: ['tense', 'Last chance to raise the paddle, for any other team.'],
    last3: ['tense', 'All done. Last chance, if anybody else wants to come in.'],
    positive: ['excite', 'They come back positive!'],
    sayyes: ['excite', 'They say yes!'],
    quick: ['excite', 'That was quick!'],
    hangon: ['calm', 'We have a request to hang on for a moment.'],
    thanksomuch: ['calm', 'Thank you so much.'],
    thanksmaam: ['bid', "Thank you, ma'am."],
    anyteam2: ['calm', 'Do I have a team?'],
    last4: ['tense', 'All done then. Last chance for any other team.'],
    complete: ['tense', "If everyone's completely sure..."],
    thanks: ['bid', 'Thank you, sir.'],
    selling: ['tense', 'All through, and selling then.'],
    sold: ['sold', 'Sold!'],
    anyoneat: ['calm', 'Is anyone coming in at'],
    going1: ['tense', 'Going once.'],
    going2: ['tense', 'Going twice!'],
    going3: ['tense', 'Going three times...'],
    lastany: ['tense', 'Last chance, for any other team.'],
    sold2: ['sold', 'And... sold!'],
    whatabuy: ['sold', 'What a buy!'],
    unsold: ['calm', 'No bids. He goes unsold.'],
    unsold2: ['calm', 'No team for him. Unsold.'],
    goesback: ['calm', 'He goes back to his old franchise.'],
    accel: ['calm', 'The main sets are complete. Franchises, please submit your nominations for the accelerated auction.'],
    end: ['excite', 'That concludes the mega auction! Thank you, ladies and gentlemen, and congratulations to all ten franchises!'],
  },
  T(kind, t) {
    const city = TEAM_CITY[t.id] || t.id, nick = NICK[t.id] || t.name, name = t.name;
    switch (kind) {
      case 'back': return ['bid', `Back to ${city}.`];
      case 'with': return ['bid', `With the ${nick}.`];
      case 'fray': return ['excite', `${city} comes into the fray!`];
      case 'first': return ['calm', `Thank you so much. The ${name}, at`];
      case 'think': return ['calm', `${city} asks for a moment to think.`];
      case 'out': return ['tense', `${city} is out.`];
      case 'on': return ['tense', `The bid is with the ${name}.`];
      case 'soldto': return ['sold', `To the ${name}. Congratulations!`];
      case 'rtm': return ['calm', `${name}, would you like to use your Right to Match card?`];
      case 'rtmyes': return ['excite', `${city} are using the Right to Match card!`];
      case 'raise': return ['excite', `${city} make a final raise!`];
      case 'noraise': return ['calm', `No raise from ${city}.`];
      case 'comesback': return ['bid', `${city} comes straight back.`];
      case 'goesback': return ['bid', `Goes back to ${city}.`];
      case 'late': return ['excite', `And oh, there we go! ${city} comes in!`];
      case 'needsec': return ['calm', `${city} needs a second.`];
      case 'soldfor': return ['sold', `Sold for you, ${city}!`];
    }
  },
  FILLER: ['calm', 'Thank you, ladies and gentlemen.'],
  TEAM_KINDS: ['back', 'with', 'fray', 'first', 'think', 'out', 'on', 'soldto', 'rtm', 'rtmyes', 'raise', 'noraise', 'comesback', 'goesback', 'late', 'needsec', 'soldfor'],

  /** All the ways to say one call, each a list of atoms. */
  variants(kind, v) {
    const F = this.F, A = this.A, T = (k, t) => this.T(k, t);
    const t = v._t, amt = v.amt != null ? v.amt : v.amtL;
    switch (kind) {
      case 'welcome': return [[F.welcome]];
      case 'set': return [[A.set(v.set)]];
      case 'intro': case 'introU': return v._p ? [[A.intro(v._p)]] : null;
      case 'open': return [[A.open(v.base), F.paddle], [A.open(v.base), F.bidroom], [A.open(v.base), F.anyteam], [A.open(v.base), F.paddle, F.anyteam2], [A.open(v.base), F.nobid2]];
      case 'noBid': return [[F.nobid1], [F.nobid2]];
      case 'first': return t && [[T('first', t), A.amt(amt)], [F.thanksomuch, T('first', t), A.amt(amt)]];
      case 'bid': case 'round': return t && [[A.amt(amt), T('back', t)], [A.amt(amt), T('with', t)], [A.amt(amt)], [A.amt(amt), F.thanks], [A.amt(amt), T('comesback', t)], [A.amt(amt), T('goesback', t)], [A.amt(amt), F.thanksmaam]];
      case 'fray': return t && [[T('fray', t), A.amt(amt)]];
      case 'late': return t && [[T('late', t), A.amt(amt)]];
      case 'think': return t && [[T('think', t)], [T('needsec', t)], [F.hangon]];
      case 'positive': return t && [[F.positive, A.amt(amt), T('with', t)], [F.sayyes, A.amt(amt)], [F.quick, A.amt(amt), T('with', t)]];
      case 'out': return t && v._o && v.next && [[T('out', v._o), A.amt(amt), T('on', t), F.anyoneat, A.amt(v.next), F.going1]];
      case 'once': return t && v.next && [[A.amt(amt), T('with', t), F.anyoneat, A.amt(v.next), F.going1]];
      case 'last': return [[F.going2, F.lastany], ...(v.next ? [[F.going2, F.anyoneat, A.amt(v.next)]] : [])];
      case 'sold': {
        if (!t) return null;
        const big = amt >= 1500 ? [F.whatabuy] : [];
        return [[F.going3, F.sold, T('soldto', t), ...big], [F.going3, F.sold2, T('soldto', t), ...big], [F.going3, F.sold, T('soldfor', t), ...big]];
      }
      case 'unsold': return [[F.unsold], [F.unsold2]];
      case 'rtmAsk': return t && [[T('rtm', t)]];
      case 'rtmYes': return t && [[T('rtmyes', t)]];
      case 'raise': return t && [[T('raise', t), A.amt(amt)]];
      case 'noRaise': return t && [[T('noraise', t), F.goesback]];
      case 'accel': return [[F.accel]];
      case 'end': return [[F.end]];
    }
    return null;
  },
  /** Pick a variant: a random fully-generated one if any, else a random one (queued for generation). */
  pick(kind, v) {
    const vs = this.variants(kind, v);
    if (!vs || !vs.length) return null;
    const ready = vs.filter(x => x.every(a => this.has(a)));
    if (ready.length) return ready[Math.floor(Math.random() * ready.length)];
    const any = vs[Math.floor(Math.random() * vs.length)];
    this.request(any, true);
    return any;
  },
  ready(atoms) { return !!atoms && atoms.every(a => this.has(a)); },

  /** Everything the auction can say, except player intros. */
  coreAtoms() {
    const out = [...Object.values(this.F)];
    for (const t of TEAMS) for (const k of this.TEAM_KINDS) out.push(this.T(k, t));
    const bases = [...new Set(RAW_PLAYERS.map(p => p.base))];
    const amts = new Set();
    for (const b of bases) { for (let l = b; l <= 3000; l = nextBidAmount(l)) amts.add(l); out.push(this.A.open(b)); }
    const sorted = [...amts].sort((a, b) => a - b);
    sorted.filter(l => l <= 1000).forEach(l => out.push(this.A.amt(l)));
    const sets = new Set(RAW_PLAYERS.filter(p => p.set && p.set !== 'RET').map(p => setLabel(p.set)));
    sets.forEach(s => out.push(this.A.set(s)));
    sorted.filter(l => l > 1000).forEach(l => out.push(this.A.amt(l)));
    return this._uniq(out);
  },
  introAtoms() { return this._uniq(RAW_PLAYERS.map(p => this.A.intro(p))); },
  _uniq(list) { const m = new Map(); list.forEach(a => m.set(this.id(a), a)); return [...m.values()]; },
  count(list) { return list.filter(a => this.has(a)).length; },

  /* ---------- generation ---------- */
  request(atoms, hi) {
    if (!this.apiKey()) return;
    for (const a of atoms) {
      const id = this.id(a);
      if (this.have.has(id) || this.queued.has(id)) continue;
      this.queued.add(id);
      (hi && this.paid ? this.queue.hi : this.queue.lo).push(a);
    }
    this._pump();
  },
  stopBuilding() { for (const a of this.queue.lo) this.queued.delete(this.id(a)); this.queue.lo = []; this._emit(); },
  /** Wait for the next request slot (rate limit). */
  async _slot() {
    for (;;) {
      const now = Date.now(), at = Math.max(this.nextSlot, this.stats.waitUntil);
      if (at <= now) { this.nextSlot = now + this.SPACING; return; }
      await new Promise(r => setTimeout(r, Math.min(at - now, 5000)));
    }
  },
  pending() { return this.queue.hi.length + this.queue.lo.length; },
  _pump() {
    if (this.stats.dailyLimit && Date.now() > this.stats.dailyUntil) { this.stats.dailyLimit = false; this.stats.lastError = ''; }
    while (this.workers < this.MAX_WORKERS && this.pending() && !this.stats.dailyLimit) {
      const first = (this.queue.hi[0] || this.queue.lo[0]);
      const style = first[0], long = first[1].length > 45;
      // free tier (10 requests a day): make every request count with big batches
      const size = this.paid ? (long ? 4 : style === 'bid' ? 20 : 12) : (long ? 8 : style === 'bid' ? 40 : 25);
      const batch = [];
      for (const q of [this.queue.hi, this.queue.lo]) {
        for (let i = 0; i < q.length && batch.length < size; i++) {
          if (q[i][0] === style && (q[i][1].length > 45) === long) { batch.push(q[i]); q.splice(i, 1); i--; }
        }
      }
      if (batch.length === 1) batch.push(this.FILLER); // a lone short line can come back silent
      this.workers++;
      this._gen(batch).catch(e => { this.stats.lastError = e.message; return batch; }).then(again => {
        batch.forEach(a => this.queued.delete(this.id(a)));
        this.workers--;
        const retry = (again || []).filter(a => a !== this.FILLER);
        if (retry.length) this.request(retry, false);
        this._emit(); this._pump();
      });
    }
    this._emit();
  },
  /** Ask for everything again after a restart, if the player started a build earlier. */
  resume() {
    try { const d = +localStorage.getItem('ipl-auction-gemini-daily') || 0; if (d > Date.now()) { this.stats.dailyLimit = true; this.stats.dailyUntil = d; this.stats.lastError = this._dailyMsg(); } } catch (e) { /* ignore */ }
    if (!this.apiKey() || UI.engine !== 'gemini' || !UI.gBuild) return;
    this.request(this.coreAtoms(), false);
    if (UI.gBuild === 'all') this.request(this.introAtoms(), false);
    // check again later in case the daily limit resets while the game stays open
    clearInterval(this._resumeT); this._resumeT = setInterval(() => this._pump(), 60000);
  },
  _dailyMsg() {
    const h = Math.max(0, (this.stats.dailyUntil - Date.now()) / 3600000);
    return `Free-tier limit for today is used up (10 requests a day). Building continues automatically in about ${h < 1 ? Math.ceil(h * 60) + ' min' : Math.round(h) + ' h'}.`;
  },
  prompt(style, texts) {
    const how = `${this.STYLE[style]}, ${this.PERSONA}`;
    if (texts.length === 1) return `Say ${how}: ${texts[0]}`;
    return `Say each of these lines ${how}, with a short pause after each line:\n\n${texts.join('\n\n')}`;
  },
  async _call(text, tries = 4) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model()}:generateContent`;
    const body = JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice() } } } },
    });
    for (let n = 0, q = 0; ; n++) {
      if (this.stats.dailyLimit) throw new Error('daily free-tier limit reached');
      await this._slot();
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 120000);
      let r, j;
      try {
        r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey() }, body });
        j = await r.json();
      } catch (e) { r = { status: 0 }; j = { error: { message: e.name === 'AbortError' ? 'timed out' : e.message } }; }
      clearTimeout(to);
      if (r.ok) {
        this.stats.requests++;
        const part = j.candidates && j.candidates[0].content && j.candidates[0].content.parts.find(p => p.inlineData);
        if (part) return this._decode(part.inlineData);
        if (n < 1) continue; // "no audio" happens now and then on very short text
        throw new Error('no audio returned');
      }
      const msg = (j && j.error && j.error.message) || ('HTTP ' + r.status);
      if ([400, 401, 403, 404].includes(r.status)) throw new Error(msg);
      if (r.status === 429) {
        if (/per ?day|PerDay|daily/i.test(msg)) {
          const m = msg.match(/retry in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i);
          const ms = m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000 : 6 * 3600000;
          this.stats.dailyLimit = true; this.stats.dailyUntil = Date.now() + ms + 60000;
          try { localStorage.setItem('ipl-auction-gemini-daily', String(this.stats.dailyUntil)); } catch (e) { /* ignore */ }
          this.stats.lastError = this._dailyMsg(); this._emit(); throw new Error('daily limit');
        }
        const sec = +((msg.match(/retry in ([\d.]+)s/i) || [])[1] || 30); // per-minute limit
        this.stats.waitUntil = Date.now() + sec * 1000 + 1500; this._emit();
        if (++q <= 8) { n--; continue; } // quota waits don't count as failed attempts
      }
      if (n >= tries) throw new Error(msg);
      if (r.status !== 429) await new Promise(s => setTimeout(s, 3000 * (n + 1)));
    }
  },
  _decode({ mimeType, data }) {
    const bin = atob(data), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    let rate = +((mimeType.match(/rate=(\d+)/) || [])[1] || 24000), off = 0, len = u8.length;
    if (/wav/i.test(mimeType)) { // find the fmt and data chunks
      const dv = new DataView(u8.buffer);
      for (let p = 12; p + 8 <= u8.length;) {
        const tag = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]), sz = dv.getUint32(p + 4, true);
        if (tag === 'fmt ') rate = dv.getUint32(p + 12, true);
        if (tag === 'data') { off = p + 8; len = Math.min(sz, u8.length - off); break; }
        p += 8 + sz;
      }
    }
    const i16 = new Int16Array(u8.buffer.slice(off, off + (len & ~1)));
    return { i16, rate };
  },
  /** Generate one batch. Returns the atoms that should be tried again. */
  async _gen(batch) {
    const texts = batch.map(a => a[1]);
    let audio;
    try { audio = await this._call(this.prompt(batch[0][0], texts)); }
    catch (e) {
      if (!/daily limit/.test(e.message)) this.stats.lastError = e.message;
      this._emit();
      return /daily limit/.test(e.message) ? batch : this._retryable(batch);
    }
    const f32 = Float32Array.from(audio.i16, v => v / 32768);
    const clips = splitBatch(f32, audio.rate, texts, true);
    if (!clips) return this._retryable(batch);
    // check every clip with a transcription (separate, larger free quota); fall back to the pause test
    let ok = await this._verify(clips, texts, audio.rate);
    if (!ok) ok = clips.map(() => !!clips.clear);
    const again = [];
    clips.forEach((c, i) => {
      const a = batch[i];
      if (a === this.FILLER) return;
      if (!ok[i]) { again.push(a); return; }
      const i16 = Int16Array.from(c, v => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
      this._put(this.id(a), i16, audio.rate);
      this.stats.done++;
    });
    this._emit();
    return this._retryable(again);
  },
  _retryable(list) {
    return list.filter(a => {
      if (a === this.FILLER) return false;
      const id = this.id(a), n = (this.tries.get(id) || 0) + 1;
      this.tries.set(id, n);
      if (n > 3) { this.stats.failed++; return false; }
      return true;
    });
  },
  /** Transcribe the clips (joined with silence) and compare with the intended text. */
  async _verify(clips, texts, rate) {
    const gap = new Int16Array(Math.round(rate * 0.7));
    const parts = []; let len = 0;
    for (const c of clips) { const x = Int16Array.from(c, v => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))); parts.push(x, gap); len += x.length + gap.length; }
    const all = new Int16Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const wav = this._wav(all, rate);
    const prompt = `This recording has ${clips.length} short clips separated by silence. Transcribe each clip on its own line as "<number>. <words>", exactly as spoken. Write numbers as digits the way they are said, for example "2 40", "85 lakh", "11 crore".`;
    for (const m of ['gemini-3-flash-preview', 'gemini-flash-latest', 'gemini-2.5-flash']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey() },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: 'audio/wav', data: wav } }] }] }),
        });
        if (!r.ok) continue;
        const j = await r.json();
        const txt = j.candidates[0].content.parts.map(p => p.text || '').join('\n');
        const heard = {};
        for (const line of txt.split('\n')) { const mm = line.match(/^\s*\**(\d+)\**[.)]\s*(.*)$/); if (mm) heard[+mm[1]] = mm[2]; }
        return texts.map((t, i) => this._similar(t, heard[i + 1] || '') >= 0.75);
      } catch (e) { /* try the next model */ }
    }
    return null;
  },
  _norm: t => t.toLowerCase().replace(/[^a-z0-9]/g, ''),
  _similar(a, b) {
    a = this._norm(a); b = this._norm(b);
    if (!a || !b) return 0;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
  },
  _wav(i16, rate) {
    const b = new Uint8Array(44 + i16.length * 2), dv = new DataView(b.buffer);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) b[o + i] = str.charCodeAt(i); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + i16.length * 2, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, i16.length * 2, true);
    new Uint8Array(b.buffer, 44).set(new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength));
    let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(bin);
  },
  /** One-off line spoken in a single take (settings preview). */
  async preview(style, text) {
    const a = await this._call(this.prompt(style, [text]));
    const ctx = this._ctx(); if (!ctx) return;
    const buf = ctx.createBuffer(1, a.i16.length, a.rate);
    buf.getChannelData(0).set(Float32Array.from(a.i16, v => v / 32768));
    return this._playBuffers([buf]);
  },

  /* ---------- playback ---------- */
  _ctx() {
    if (typeof Music !== 'undefined' && Music.ensure()) return Music.ctx;
    try { this._own = this._own || new (window.AudioContext || window.webkitAudioContext)(); return this._own; } catch (e) { return null; }
  },
  async _buffer(a) {
    const id = this.id(a);
    if (this.mem.has(id)) return this.mem.get(id);
    const rec = await this._get(id);
    const ctx = this._ctx();
    if (!rec || !ctx) return null;
    const i16 = new Int16Array(rec.pcm);
    const buf = ctx.createBuffer(1, i16.length, rec.rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < i16.length; i++) ch[i] = i16[i] / 32768;
    this.mem.set(id, buf);
    return buf;
  },
  /** Play atoms back to back; resolves when finished or stopped. */
  async play(atoms) {
    this.stop();
    const token = {}; this.cur = token;
    const bufs = await Promise.all(atoms.map(a => this._buffer(a)));
    if (this.cur !== token) return;
    if (bufs.some(b => !b)) return;
    return this._playBuffers(bufs, token);
  },
  _playBuffers(bufs, token = {}) {
    const ctx = this._ctx(); if (!ctx) return Promise.resolve();
    this.cur = token;
    const rate = typeof UI !== 'undefined' && UI.speed > 1 ? 1.12 : 1;
    const out = ctx.createGain(); out.gain.value = 1.15;
    out.connect(typeof Music !== 'undefined' && Music.master ? Music.master : ctx.destination);
    let t = ctx.currentTime + 0.03;
    const srcs = bufs.map(b => {
      const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.connect(out);
      s.start(t); t += b.duration / rate + 0.07;
      return s;
    });
    this.speaking = true;
    return new Promise(res => {
      const done = () => { if (token.done) return; token.done = true; clearTimeout(token.h); if (this.cur === token) this.speaking = false; res(); };
      token.stop = () => { srcs.forEach(s => { try { s.stop(); } catch (e) { /* ignore */ } }); done(); };
      token.h = setTimeout(done, (t - ctx.currentTime) * 1000 + 150);
    });
  },
  stop() { const c = this.cur; this.cur = null; this.speaking = false; if (c && c.stop) c.stop(); },

  /** Generate the next few players' intros/openings ahead of time. */
  lookahead() {
    if (!this.active() || !this.paid || !G || !G.sets) return;
    const set = G.sets[G.setIdx]; if (!set) return;
    const next = set.players.slice(set.pos + 1, set.pos + 7);
    const nextSet = G.sets[G.setIdx + 1];
    const atoms = next.flatMap(p => [this.A.intro(p), this.A.open(p.base)]);
    if (nextSet) atoms.push(this.A.set(nextSet.name), ...nextSet.players.slice(0, 3).map(p => this.A.intro(p)));
    this.request(atoms, true);
  },
};
GVoice.init().then(() => { if (document.readyState === 'complete') GVoice.resume(); else window.addEventListener('load', () => GVoice.resume()); });
