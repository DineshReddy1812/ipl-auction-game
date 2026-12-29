'use strict';
/* ============================================================
 * Player photos from Wikipedia (free licences only).
 *
 * For each player the game asks the Wikipedia API for the lead image of
 * the player's article, with pilicense=free so only freely licensed
 * (Wikimedia Commons, e.g. CC BY-SA) photos come back. A page counts only
 * if its description mentions cricket; otherwise "<name> (cricketer)" and
 * then a search are tried. Players are looked up only when they come up
 * (plus the next few in the set), a small batch at a time; the result is
 * cached in localStorage for 30 days. Images are cropped to a square
 * (face-biased) in memory. Rate-limited or offline: retried a minute later.
 *
 * A photo you import yourself always wins. Turn it off in Settings.
 * Needs an internet connection; without one the generated portrait is used.
 * ============================================================ */
const WikiPhotos = {
  KEY: 'ipl-auction-wikiphotos-v1',
  TTL: 30 * 24 * 3600 * 1000,
  API: 'https://en.wikipedia.org/w/api.php',
  db: {},            // slug -> { u: thumbnail url | '', t: time, page: title }
  loading: new Set(),
  queue: [],
  active: 0,
  started: false,

  enabled() { return typeof UI === 'undefined' || UI.wikiPhotos !== false; },
  _save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.db)); } catch (e) { /* storage full or blocked */ } },

  init() {
    if (this.started) return; this.started = true;
    try { this.db = JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch (e) { this.db = {}; }
  },

  /* ---- on-demand lookups: players are looked up when they come up (plus the next few), a small
     batch at a time, so the game makes about one request per lot and never floods Wikipedia ---- */
  pending: new Set(), busy: false, pauseUntil: 0,
  _lookup(name) {
    const e = this.db[slugOf(name)];
    if (e && Date.now() - e.t < this.TTL) return;
    this.pending.add(name);
    if (!this.busy) setTimeout(() => this._drain(), 200);
  },
  async _drain() {
    if (this.busy || !this.pending.size || !this.enabled()) return;
    if (Date.now() < this.pauseUntil) { setTimeout(() => this._drain(), this.pauseUntil - Date.now() + 100); return; }
    this.busy = true;
    const names = [...this.pending].slice(0, 12);
    names.forEach(n => this.pending.delete(n));
    try {
      const now = Date.now();
      let found = await this._query(names);
      if (found === null) throw new Error('rate');
      let rest = names.filter(n => !found[n]);
      if (rest.length) {
        const f2 = await this._query(rest.map(n => n + ' (cricketer)'));
        if (f2 === null) throw new Error('rate');
        for (const n of rest) if (f2[n + ' (cricketer)']) found[n] = f2[n + ' (cricketer)'];
        rest = rest.filter(n => !found[n]);
      }
      // last try, a search, only for players likely to have an article (capped or well paid)
      const known = typeof RAW_PLAYERS !== 'undefined' ? new Map(RAW_PLAYERS.map(p => [p.name, p])) : new Map();
      for (const n of rest) {
        const pl = known.get(n);
        if (!pl || pl.capped || (pl.real && pl.real.price >= 100)) {
          const f3 = await this._search(n);
          if (f3 === null) throw new Error('rate');
          if (f3) found[n] = f3;
        }
      }
      for (const n of names) this.db[slugOf(n)] = found[n] ? { u: found[n].u, page: found[n].page, t: now } : { u: '', t: now };
      this._save();
      for (const n of names) if (found[n] && this.waiting.has(slugOf(n))) { const p = this.waiting.get(slugOf(n)); this.waiting.delete(slugOf(n)); this.want(p); }
    } catch (e) {
      // offline or rate-limited: put the names back and try again in a minute (nothing is cached)
      names.forEach(n => this.pending.add(n));
      this.pauseUntil = Date.now() + 60000;
    }
    this.busy = false;
    if (this.pending.size) setTimeout(() => this._drain(), 1500);
  },
  waiting: new Map(),
  _pagesToMap(j, asked) {
    const out = {};
    if (!j || !j.query || !j.query.pages) return out;
    const alias = {};
    for (const k of ['normalized', 'redirects']) for (const x of (j.query[k] || [])) alias[x.from] = x.to;
    const byTitle = {};
    for (const pg of Object.values(j.query.pages)) byTitle[pg.title] = pg;
    for (const a of asked) {
      let t = a; for (let i = 0; i < 3 && alias[t]; i++) t = alias[t];
      const pg = byTitle[t];
      if (pg && pg.thumbnail && /cricket/i.test(pg.description || '')) out[a] = { u: pg.thumbnail.source, page: pg.title };
    }
    return out;
  },
  async _query(titles) {
    const base = `${this.API}?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=pageimages|description&piprop=thumbnail&pithumbsize=360&pilicense=free&pilimit=50&titles=${encodeURIComponent(titles.join('|'))}`;
    // big batches come back in parts ("continue"): merge them
    const merged = { query: { pages: {}, normalized: [], redirects: [] } };
    let cont = null;
    try {
      for (let i = 0; i < 6; i++) {
        const url = base + (cont ? '&' + Object.entries(cont).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&') : '');
        const r = await fetch(url);
        if (!r.ok) return null;
        const j = await r.json();
        const q = j && j.query; if (!q) break;
        for (const k of ['normalized', 'redirects']) if (q[k]) merged.query[k].push(...q[k]);
        for (const pg of (q.pages || [])) Object.assign(merged.query.pages[pg.title] || (merged.query.pages[pg.title] = {}), pg);
        if (!j.continue) break;
        cont = j.continue;
      }
    } catch (e) { return null; }
    return this._pagesToMap(merged, titles);
  },
  async _search(name) {
    const url = `${this.API}?action=query&format=json&formatversion=2&origin=*&generator=search&gsrsearch=${encodeURIComponent(name + ' cricketer')}&gsrlimit=1&prop=pageimages|description&piprop=thumbnail&pithumbsize=360&pilicense=free`;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const j = await res.json();
      const pg = j && j.query && j.query.pages && j.query.pages[0];
      // the article title must contain the player's surname
      const sur = name.split(' ').pop().toLowerCase();
      if (pg && pg.thumbnail && /cricket/i.test(pg.description || '') && pg.title.toLowerCase().includes(sur)) return { u: pg.thumbnail.source, page: pg.title };
    } catch (e) { return null; }
    return false;
  },

  /** Called when a player is shown without a photo: load theirs if Wikipedia has one. */
  want(p) {
    if (!p || !this.enabled()) return;
    const slug = slugOf(p.name), e = this.db[slug];
    if (Photos.map.has(slug) || this.loading.has(slug)) return;
    if (!e) { this.waiting.set(slug, p); this._lookup(p.name); return; }
    if (!e.u) return;
    this.loading.add(slug);
    this.queue.push({ slug, url: e.u });
    this._pump();
  },
  /** Preload a few players (e.g. the next ones in the set). */
  prefetch(list) { (list || []).slice(0, 6).forEach(p => this.want(p)); },
  _pump() {
    while (this.active < 3 && this.queue.length) {
      const job = this.queue.shift(); this.active++;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const S = 320, c = document.createElement('canvas'); c.width = c.height = S;
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = img.height > img.width ? Math.max(0, (img.height - side) * 0.12) : 0;
          c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, S, S);
          Photos.setRemote(job.slug, c.toDataURL('image/jpeg', 0.86));
        } catch (e) { /* blocked by CORS: keep the portrait */ }
        this.active--; this._pump();
      };
      img.onerror = () => { this.active--; this._pump(); };
      img.src = job.url;
    }
  },
  /** credit line for a player's photo, or '' */
  credit(p) {
    const e = this.db[slugOf(p.name)];
    return e && e.u && Photos.isRemote(p) ? `Photo: Wikipedia / Wikimedia Commons (free licence) — “${e.page}”` : '';
  },
};
