'use strict';
/* ============================================================
 * TV-style broadcast graphics over the 3D hall (original design):
 *  - lower third: BASE PRICE | player portrait + name | CURRENT BID,
 *    badges of the two teams in the bidding war, mini stats table
 *  - SOLD band with scrolling "SOLD" and "SOLD TO <TEAM> ₹x"
 *  - "LIVE" bug
 * Also triggers music / crowd sound. Driven by app.js via H3() → TV.event().
 * ============================================================ */
const TV = {
  el: null,
  build(host) {
    if (this.el) return;
    const w = document.createElement('div');
    w.className = 'tv';
    w.innerHTML = `
      <div class="tv-bug"><span class="tv-live">● LIVE</span> MEGA AUCTION 2025</div>
      <div class="tv-lower" id="tv-lower">
        <span class="tv-tb l" id="tv-tb-l"></span>
        <div class="tv-cell"><small>BASE PRICE</small><b id="tv-base">—</b></div>
        <div class="tv-player"><div class="tv-ring"><img id="tv-photo" alt=""></div><div class="tv-name" id="tv-name"></div><div class="tv-role" id="tv-role"></div></div>
        <div class="tv-cell"><small>CURRENT BID</small><b id="tv-bid">—</b></div>
        <span class="tv-tb r" id="tv-tb-r"></span>
        <table class="tv-stats" id="tv-stats"></table>
      </div>
      <div class="tv-sold" id="tv-sold">
        <div class="tv-sold-track"><span>${'SOLD &nbsp;•&nbsp; '.repeat(24)}</span></div>
        <div class="tv-sold-center"><img id="tv-sold-photo" alt=""><div><small id="tv-sold-to"></small><b id="tv-sold-price"></b></div></div>
      </div>`;
    host.appendChild(w);
    this.el = w;
  },
  q: id => document.getElementById(id),
  badge(el, t) {
    if (!t) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = 'visible'; el.textContent = t.id; el.style.background = t.color; el.style.color = t.ink;
  },
  lot(lot) {
    const p = lot.player;
    this.el.classList.add('show-lower'); this.el.classList.remove('show-sold');
    this.q('tv-photo').src = avatarSrc(p);
    this.q('tv-name').textContent = p.name.toUpperCase();
    this.q('tv-role').textContent = `${ROLE_LABEL[p.role]} · ${COUNTRIES[p.country] || p.country}`;
    this.q('tv-base').textContent = fmt(p.base);
    this.q('tv-bid').textContent = '—';
    this.badge(this.q('tv-tb-l'), null); this.badge(this.q('tv-tb-r'), null);
    const prev = p.prev ? G.teams[p.prev] : null;
    this.q('tv-stats').innerHTML = `
      <tr><th>BAT</th><th>BOWL</th><th>OVR</th></tr>
      <tr class="hl"><td>${p.bat}</td><td>${p.bowl}</td><td>${p.ovr}</td></tr>
      <tr><td colspan="3">${p.capped ? 'CAPPED' : 'UNCAPPED'} · 2024: ${prev ? prev.id : '—'} · #${p.no || '–'}</td></tr>`;
  },
  bid(team, amt) {
    const lot = G.lot;
    this.q('tv-bid').textContent = fmt(amt);
    this.q('tv-bid').classList.remove('pop'); void this.q('tv-bid').offsetWidth; this.q('tv-bid').classList.add('pop');
    let other = null;
    if (lot) for (let i = lot.history.length - 2; i >= 0; i--) if (lot.history[i].team !== team.id) { other = G.teams[lot.history[i].team]; break; }
    this.badge(this.q('tv-tb-l'), other); this.badge(this.q('tv-tb-r'), team);
  },
  sold(team, price, how) {
    const p = G.lot ? G.lot.player : null;
    const s = this.q('tv-sold');
    s.style.setProperty('--tc', team.color); s.style.setProperty('--ti', team.ink);
    if (p) this.q('tv-sold-photo').src = avatarSrc(p);
    this.q('tv-sold-to').textContent = `${p ? p.name.toUpperCase() + ' · ' : ''}SOLD TO ${team.id}${how === 'RTM' ? ' (RTM)' : ''}`;
    this.q('tv-sold-price').textContent = fmt(price);
    this.el.classList.remove('unsold'); this.el.classList.add('show-sold');
    clearTimeout(this.t); this.t = setTimeout(() => this.el.classList.remove('show-sold'), 3600);
  },
  unsold() {
    const s = this.q('tv-sold');
    s.style.setProperty('--tc', '#4a5275'); s.style.setProperty('--ti', '#fff');
    const p = G.lot ? G.lot.player : null;
    if (p) this.q('tv-sold-photo').src = avatarSrc(p);
    this.q('tv-sold-to').textContent = p ? p.name.toUpperCase() : '';
    this.q('tv-sold-price').textContent = 'UNSOLD';
    this.el.classList.add('show-sold', 'unsold');
    clearTimeout(this.t); this.t = setTimeout(() => this.el.classList.remove('show-sold'), 2400);
  },
  event(ev, a, b, c) {
    const host = document.getElementById('hall3d');
    if (!this.el && host) this.build(host);
    if (!this.el || !G) return;
    const sim = G.simSet;
    switch (ev) {
      case 'set': this.el.classList.remove('show-lower', 'show-sold'); if (!sim) Music.whoosh(); Music.setMode('calm'); break;
      case 'lot': this.lot(a); Music.setMode('calm', 0); break;
      case 'bid': case 'raise': {
        this.bid(a, b);
        const n = G.lot && G.lot.history ? G.lot.history.length : 1;
        if (!sim) { Music.bidSting(n); Music.setMode('bidding', n / 10); }
        break;
      }
      case 'think': if (!sim) Music.setMode('suspense'); break;
      case 'thinkEnd': case 'call': if (Music.mode === 'suspense') Music.setMode('bidding'); break;
      case 'sold':
        this.sold(a, b, c);
        Music.setMode('calm', 0);
        if (!sim) { Music.celebrate(b >= 1000); Music.applause(Math.min(1, 0.35 + b / 1500)); }
        break;
      case 'unsold': this.unsold(); Music.setMode('calm', 0); if (!sim) Music.unsoldSting(); break;
    }
  },
};
