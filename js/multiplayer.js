'use strict';
/* ============================================================
 * Online multiplayer (up to 10 human franchises, AI runs the rest).
 *
 * The host's browser runs the whole auction exactly as in single
 * player. Friends' browsers are mirrors: the host sends them a state
 * snapshot plus every event (auctioneer lines, 3D/TV cues, calls,
 * SOLD stamps), and they send back their actions: bid, pass,
 * "need a moment", and answers to RTM / final-raise questions.
 *
 * Browsers connect peer-to-peer (WebRTC) through PeerJS's free public
 * broker; the room code is the host's peer id. No server of our own.
 * ============================================================ */
const MP = {
  role: null,            // null | 'host' | 'guest'
  peer: null, code: '', name: '',
  guests: new Map(),     // host: peerId -> { conn, name, team }
  conn: null,            // guest: connection to the host
  myTeam: null, lobby: { players: [], taken: {} }, locked: false,
  asks: new Map(), askSeq: 0, dirtyT: null, lastLotPid: -1,
  PREFIX: 'ipl-auction-25-',

  isHost() { return this.role === 'host'; },
  isGuest() { return this.role === 'guest'; },
  available() { return typeof Peer !== 'undefined'; },

  /* ---------------- connecting ---------------- */
  newCode() { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)]; return s; },
  host() {
    if (!this.available()) return this.status('The online connection library could not load. Check your internet connection and reload.', true);
    this.leave(true);
    this.role = 'host'; this.code = this.newCode(); this.locked = false;
    this.status('Creating room…');
    const peer = new Peer(this.PREFIX + this.code, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => { this.status(''); this.render(); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') { this.host(); return; }
      this.status('Connection problem: ' + (e.type || e.message), true);
    });
    peer.on('connection', conn => this._onGuest(conn));
    this.render();
  },
  join(code) {
    if (!this.available()) return this.status('The online connection library could not load. Check your internet connection and reload.', true);
    code = (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) return this.status('Room codes have 6 letters/numbers.', true);
    this.leave(true);
    this.role = 'guest'; this.code = code;
    this.status('Connecting to room ' + code + '…');
    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      const conn = peer.connect(this.PREFIX + code, { reliable: true, metadata: { name: this.name } });
      this.conn = conn;
      conn.on('open', () => { this.status(''); conn.send({ t: 'hello', name: this.name }); this.render(); });
      conn.on('data', m => this._onHostMsg(m));
      conn.on('close', () => this._lostHost());
      conn.on('error', () => this._lostHost());
      setTimeout(() => { if (this.isGuest() && !conn.open) { this.status('Could not reach room ' + code + '. Check the code and that the host has the room open.', true); } }, 12000);
    });
    peer.on('error', e => this.status(e.type === 'peer-unavailable' ? `Room ${code} was not found. Check the code with the host.` : 'Connection problem: ' + (e.type || e.message), true));
    this.render();
  },
  leave(quiet) {
    try { if (this.peer) this.peer.destroy(); } catch (e) { /* ignore */ }
    this.peer = null; this.conn = null; this.guests.clear(); this.role = null; this.myTeam = null; this.locked = false;
    document.body.classList.remove('mp-guest');
    if (!quiet) { this.status(''); chosenTeam = null; renderHome(); }
  },
  _lostHost() {
    if (!this.isGuest()) return;
    const inGame = G && G.phase === 'auction';
    this.leave(true); this.render(); renderHome();
    if (inGame) modal({ title: 'Disconnected', html: '<p>The connection to the host was lost. The auction continues on the host\'s screen.</p>', buttons: [{ label: 'OK', value: null, primary: true }] });
    else this.status('Disconnected from the room.', true);
  },

  /* ---------------- host: guests ---------------- */
  _onGuest(conn) {
    conn.on('open', () => {
      if (this.locked) { conn.send({ t: 'full', why: 'The auction has already started.' }); setTimeout(() => conn.close(), 500); return; }
      if (this.guests.size >= 9) { conn.send({ t: 'full', why: 'The room is full.' }); setTimeout(() => conn.close(), 500); return; }
      this.guests.set(conn.peer, { conn, name: (conn.metadata && conn.metadata.name) || 'Friend', team: null });
      this.lobbyChanged();
    });
    conn.on('data', m => this._onGuestMsg(conn, m));
    conn.on('close', () => this._guestLeft(conn));
    conn.on('error', () => this._guestLeft(conn));
  },
  _guestLeft(conn) {
    const g = this.guests.get(conn.peer); if (!g) return;
    this.guests.delete(conn.peer);
    if (G && g.team && G.teams[g.team] && this.locked) {
      G.teams[g.team].human = false; // the AI takes over this franchise
      if (G.names) delete G.names[g.team];
      if (G.phase === 'auction') log(`${g.name} (${g.team}) left. The AI now bids for ${g.team}.`, 'set');
      for (const [id, a] of this.asks) if (a.team === g.team) { a.done(a.def); this.asks.delete(id); }
      this.dirty();
    }
    this.lobbyChanged();
  },
  _onGuestMsg(conn, m) {
    const g = this.guests.get(conn.peer); if (!g || !m) return;
    switch (m.t) {
      case 'hello': g.name = String(m.name || 'Friend').slice(0, 20); this.lobbyChanged(); break;
      case 'pick':
        if (this.locked || !TEAMS.some(t => t.id === m.team)) return;
        if (m.team && (m.team === chosenTeam || [...this.guests.values()].some(x => x !== g && x.team === m.team))) return this.lobbyChanged();
        g.team = m.team || null; this.lobbyChanged(); break;
      case 'bid': if (g.team) requestBid(g.team); break;
      case 'pass': if (g.team) requestPass(g.team); break;
      case 'moment': if (g.team) requestMoment(g.team); break;
      case 'answer': { const a = this.asks.get(m.id); if (a && a.team === g.team) { this.asks.delete(m.id); a.done(m.value); } break; }
    }
  },
  /** Lobby info: who is in the room and which franchises are taken. */
  lobbyState() {
    const players = [{ name: this.name || 'Host', team: chosenTeam || null, host: true }, ...[...this.guests.values()].map(g => ({ name: g.name, team: g.team }))];
    const taken = {}; players.forEach(p => { if (p.team) taken[p.team] = p.name; });
    return { players, taken, code: this.code };
  },
  lobbyChanged() {
    if (!this.isHost()) return;
    this.lobby = this.lobbyState();
    for (const g of this.guests.values()) if (g.conn.open) { try { g.conn.send({ t: 'lobby', lobby: this.lobby, you: g.team }); } catch (e) { /* ignore */ } }
    this.render(); decorateTeamGrid();
  },
  broadcast(m) {
    if (!this.isHost()) return;
    for (const g of this.guests.values()) if (g.conn.open) { try { g.conn.send(m); } catch (e) { /* ignore */ } }
  },
  /** Host pressed "Go to retentions": lock the room, give every guest a franchise. */
  lock() {
    if (!this.isHost()) return;
    this.locked = true;
    const free = TEAMS.map(t => t.id).filter(id => id !== chosenTeam && ![...this.guests.values()].some(g => g.team === id));
    for (const g of this.guests.values()) if (!g.team) g.team = free.shift();
    this.lobbyChanged();
  },
  /** Mark the guests' franchises as human in a new game state. */
  applyHumans(state) {
    state.names = {};
    state.names[state.humanId] = this.name || 'Host';
    for (const g of this.guests.values()) if (g.team && state.teams[g.team]) { state.teams[g.team].human = true; state.names[g.team] = g.name; }
  },
  start() {
    if (!this.isHost()) return;
    for (const g of this.guests.values()) if (g.conn.open) g.conn.send({ t: 'start', team: g.team, snap: this.snapshot() });
  },

  /* ---------------- host: mirroring ---------------- */
  snapshot() {
    const lot = G.lot;
    return {
      phase: G.phase, lotNo: G.lotNo, setIdx: G.setIdx, simSet: !!G.simSet, format: G.format, names: G.names || {},
      setName: $('#set-name').textContent, lotLabel: $('#lot-no').textContent, call: $('#bb-call').textContent,
      teams: Object.fromEntries(Object.values(G.teams).map(t => [t.id, { purse: t.purse, rtm: t.rtm, human: !!t.human, squad: t.squad.map(s => [s.p.id, s.price, s.how]) }])),
      sold: G.sold.map(s => [s.p.id, s.team, s.price, s.how]),
      unsold: G.unsold.map(p => p.id),
      sets: G.sets.map(s => ({ code: s.code, idx: s.idx, name: s.name, pos: s.pos || 0, players: s.players.map(p => p.id) })),
      log: G.log.slice(0, 80),
      lot: lot && {
        pid: lot.player.id, bid: lot.bid, leader: lot.leader, history: lot.history, bidders: [...lot.bidders],
        open: lot.open, fast: lot.fast, hype: lot.hype, accel: lot.accel,
        passed: [...(lot.passed || [])], moments: [...(lot.moments || [])], moment: lot.moment ? { team: lot.moment.team, left: Math.max(0, lot.moment.until - Date.now()) } : null,
      },
    };
  },
  dirty() {
    if (!this.isHost() || !this.locked || !G) return;
    if (this.dirtyT) return;
    this.dirtyT = setTimeout(() => { this.dirtyT = null; this.broadcast({ t: 'snap', snap: this.snapshot() }); }, 120);
  },
  _enc(x) {
    if (x && typeof x === 'object') {
      if (G.lot && x === G.lot) return { $: 'lot' };
      if (x.id && G.teams[x.id] === x) return { $: 't', id: x.id };
      if (x.players && x.code) return { $: 'set', idx: G.sets.indexOf(x) };
    }
    return x;
  },
  _dec(x) {
    if (x && typeof x === 'object' && x.$) {
      if (x.$ === 'lot') return G.lot;
      if (x.$ === 't') return G.teams[x.id];
      if (x.$ === 'set') return G.sets[x.idx];
    }
    return x;
  },
  /** Host: forward a 3D/TV cue (with a fresh snapshot so guests have the same state). */
  event(ev, a, b, c) {
    if (!this.isHost() || !this.locked || !this.guests.size || ev === 'purses') return;
    this.broadcast({ t: 'h3', ev, args: [a, b, c].map(x => this._enc(x)), snap: this.snapshot() });
  },
  say(text, spoken, important, atoms, kind) {
    if (!this.isHost() || !this.locked || !this.guests.size) return;
    this.broadcast({ t: 'say', text, spoken, important, atoms, kind, snap: this.snapshot() });
  },
  fx(kind, args) { if (this.isHost() && this.locked && this.guests.size) this.broadcast({ t: 'fx', kind, args }); },
  end() { if (this.isHost() && this.locked) this.broadcast({ t: 'end', snap: this.snapshot() }); },
  /** Ask a remote human franchise a question; resolves with their answer, or `def` after 30 s. */
  ask(teamId, spec, def) {
    const g = [...this.guests.values()].find(x => x.team === teamId && x.conn.open);
    if (!g) return Promise.resolve(def);
    const id = ++this.askSeq;
    return new Promise(res => {
      const done = v => { clearTimeout(timer); this.asks.delete(id); res(v); };
      const timer = setTimeout(() => { g.conn.send({ t: 'askCancel', id }); done(def); }, 30000);
      this.asks.set(id, { team: teamId, done, def });
      setCall(`Waiting for ${teamId}…`);
      g.conn.send({ t: 'ask', id, spec });
    });
  },

  /* ---------------- guest ---------------- */
  _onHostMsg(m) {
    if (!m) return;
    switch (m.t) {
      case 'lobby': this.lobby = m.lobby; this.myTeam = m.you || null; this.render(); decorateTeamGrid(); break;
      case 'full': this.status(m.why, true); this.leave(true); this.render(); break;
      case 'start': {
        this.myTeam = m.team;
        G = createState(m.team);
        this.apply(m.snap);
        document.body.classList.add('mp-guest');
        show('screen-auction'); init3D();
        Music.on = UI.music !== false; Music.vol = UI.musicVol == null ? 0.5 : UI.musicVol;
        if (Music.on) Music.start(); else Music.ensure();
        renderAll(); renderLot(); renderBid();
        break;
      }
      case 'snap': if (G) this.apply(m.snap); break;
      case 'h3': if (G) {
        this.apply(m.snap);
        const args = m.args.map(x => this._dec(x));
        if (m.ev === 'bid') beep('bid');
        H3(m.ev, ...args);
      } break;
      case 'say': if (G) { this.apply(m.snap); say(m.text, m.spoken, m.important, m.atoms, m.kind); } break;
      case 'fx': if (!G) break;
        if (m.kind === 'stamp') showStamp(...m.args);
        else if (m.kind === 'unstamp') hideStamp();
        else if (m.kind === 'gavel') { hitGavel(); beep('gavel'); }
        else if (m.kind === 'call') setCall(m.args[0]);
        break;
      case 'ask': this._answer(m); break;
      case 'askCancel': if (this._askOpen === m.id) { const b = $('#modal-actions button'); if (b) b.click(); } break;
      case 'end': if (G) { this.apply(m.snap); G.phase = 'done'; renderResults(); show('screen-results'); } break;
    }
  },
  async _answer(m) {
    const s = m.spec;
    const html = s.html + (s.select ? `<p><select class="sel" id="mp-sel">${s.select.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></p>` : '');
    this._askOpen = m.id;
    const v = await modal({ title: s.title, html, buttons: s.buttons.map(b => ({ label: b.label, primary: b.primary, value: b.value === '__sel' ? () => +$('#mp-sel').value : b.value })) });
    if (this._askOpen === m.id) this._askOpen = null;
    if (this.conn && this.conn.open) this.conn.send({ t: 'answer', id: m.id, value: v });
  },
  send(m) { if (this.conn && this.conn.open) this.conn.send(m); },
  /** Guest: rebuild the mirror state from a host snapshot and redraw. */
  apply(s) {
    G.humanId = this.myTeam;
    Object.assign(G, { phase: s.phase, lotNo: s.lotNo, setIdx: s.setIdx, simSet: s.simSet, format: s.format, names: s.names, accelPool: [] });
    for (const p of G.players) { p.soldTo = undefined; p.price = undefined; p.unsold = false; }
    for (const [id, t] of Object.entries(s.teams)) {
      const gt = G.teams[id];
      gt.purse = t.purse; gt.rtm = t.rtm; gt.human = t.human;
      gt.squad = t.squad.map(([pid, price, how]) => ({ p: G.players[pid], price, how }));
    }
    G.sold = s.sold.map(([pid, team, price, how]) => { const p = G.players[pid]; p.soldTo = team; p.price = price; return { p, team, price, how }; });
    G.unsold = s.unsold.map(pid => { const p = G.players[pid]; p.unsold = true; return p; });
    G.sets = s.sets.map(x => ({ code: x.code, idx: x.idx, name: x.name, pos: x.pos, players: x.players.map(id => G.players[id]) }));
    G.log = s.log;
    const l = s.lot;
    G.lot = l ? {
      player: G.players[l.pid], bid: l.bid, leader: l.leader, history: l.history, bidders: new Set(l.bidders),
      open: l.open, fast: l.fast, hype: l.hype, accel: l.accel, passed: new Set(l.passed), moments: new Set(l.moments),
      moment: l.moment ? { team: l.moment.team, until: Date.now() + l.moment.left } : null, wants: [],
    } : null;
    $('#set-name').textContent = s.setName; $('#lot-no').textContent = s.lotLabel; $('#bb-call').textContent = s.call;
    updateSimBtn();
    if (G.lot && G.lot.player.id !== this.lastLotPid) { this.lastLotPid = G.lot.player.id; renderLot(); }
    else if (G.lot) renderLot();
    renderBid(); renderTeams(); renderTab(); renderControls();
    if (window.Hall3D && Hall3D.ready) { try { Hall3D.event('purses', G); } catch (e) { /* ignore */ } }
  },

  /* ---------------- lobby panel (home screen) ---------------- */
  status(msg, err) { this._status = msg; this._statusErr = !!err; this.render(); },
  render() {
    const el = $('#mp-panel'); if (!el) return;
    const st = this._status ? `<p class="mp-status ${this._statusErr ? 'err' : ''}">${esc(this._status)}</p>` : '';
    const online = UI.mode === 'online';
    el.hidden = !online;
    // solo: team grid + Continue. Online: connect first; then the grid; only the host continues.
    $('#team-grid').hidden = online && !(this.role && (this.isHost() ? this.peer && this.peer.open : this.conn && this.conn.open));
    $('#btn-start').hidden = online && !this.isHost();
    if (!online) return;
    if (this.isHost()) $('#team-title').textContent = 'Your room';
    else if (this.isGuest()) $('#team-title').textContent = 'Room ' + this.code;
    else $('#team-title').textContent = 'Online room';
    if (!this.role) {
      el.innerHTML = `
        <p class="sub" style="margin-top:0">Up to 10 friends, each on their own device. The AI runs the other franchises.</p>
        <div class="mp-row"><label>Your name <input class="sel" id="mp-name" maxlength="20" value="${esc(this.name)}" placeholder="e.g. Rahul"></label></div>
        <div class="mp-row">
          <button class="btn primary" id="mp-host">Host a room</button>
          <span class="mp-or">or</span>
          <input class="sel mp-code" id="mp-code" maxlength="6" placeholder="ROOM CODE">
          <button class="btn ghost" id="mp-join">Join</button>
        </div>${st}`;
      const nm = () => { this.name = $('#mp-name').value.trim() || 'Player'; try { localStorage.setItem('ipl-auction-mpname', this.name); } catch (e) { /* ignore */ } };
      $('#mp-host').onclick = () => { nm(); this.host(); };
      $('#mp-join').onclick = () => { nm(); this.join($('#mp-code').value); };
      $('#mp-code').onkeydown = e => { if (e.key === 'Enter') $('#mp-join').click(); };
      return;
    }
    const lob = this.isHost() ? this.lobbyState() : this.lobby;
    const list = (lob.players || []).map(p => {
      const t = p.team && TEAMS.find(x => x.id === p.team);
      return `<li>${t ? `<span class="paddle" style="background:${t.color};color:${t.ink};width:26px;height:26px">${t.id}</span>` : '<span class="paddle mp-none">?</span>'}<b>${esc(p.name)}</b>${p.host ? ' <small>(host)</small>' : ''}${t ? ` · ${esc(t.name)}` : ' · <i>choosing a team…</i>'}</li>`;
    }).join('');
    if (this.isHost()) {
      const ready = this.peer && this.peer.open;
      el.innerHTML = `
        <div class="mp-code-big">${ready ? this.code : '······'}<button class="btn ghost" id="mp-copy" ${ready ? '' : 'disabled'}>Copy code</button></div>
        <p class="sub">Share this code. Friends choose <b>Play online → Join</b>. Pick your franchise below, then press <b>Continue</b> when everyone is in.</p>
        <ul class="mp-list">${list}</ul>
        <div class="mp-row"><button class="btn ghost" id="mp-leave">Close room</button></div>${st}`;
      $('#mp-copy').onclick = async () => { try { await navigator.clipboard.writeText(this.code); $('#mp-copy').textContent = 'Copied ✓'; } catch (e) { /* ignore */ } };
    } else {
      el.innerHTML = `
        <p class="sub" style="margin-top:0">${this.conn && this.conn.open ? (this.myTeam ? `You're <b>${this.myTeam}</b>. Waiting for the host to start…` : '<b>Pick your franchise below.</b> Greyed-out teams are taken.') : 'Connecting…'}</p>
        <ul class="mp-list">${list}</ul>
        <div class="mp-row"><button class="btn ghost" id="mp-leave">Leave room</button></div>${st}`;
    }
    $('#mp-leave').onclick = () => this.leave();
  },
};
try { MP.name = localStorage.getItem('ipl-auction-mpname') || ''; } catch (e) { /* ignore */ }
MP.render(); decorateTeamGrid();

/** Grey out franchises taken by other players on the home screen. */
function decorateTeamGrid() {
  const taken = MP.role ? (MP.isHost() ? MP.lobbyState().taken : MP.lobby.taken || {}) : {};
  $$('#team-grid .team-card').forEach(card => {
    const id = card.dataset.team;
    const by = taken[id];
    const mine = MP.isGuest() ? MP.myTeam === id : chosenTeam === id;
    card.classList.toggle('taken', !!by && !mine);
    card.classList.toggle('selected', mine);
    let tag = card.querySelector('.tc-taken');
    if (by) { if (!tag) { tag = document.createElement('div'); tag.className = 'tc-taken'; card.appendChild(tag); } tag.textContent = mine ? 'YOU' : by; }
    else if (tag) tag.remove();
  });
}
