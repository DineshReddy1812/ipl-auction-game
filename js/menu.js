'use strict';
/* ============================================================
 * App bar, ☰ navigation drawer, overlay pages (sheets), player database,
 * photo import, settings, and full-screen / immersive mode.
 * Loaded after app.js and uses its globals (G, UI, show, setPaused, …).
 * ============================================================ */

/* ---------------- preferences ---------------- */
const PREFS_KEY = 'ipl-auction-prefs';
function loadPrefs() {
  try { Object.assign(UI, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (e) { /* ignore */ }
}
function savePrefs() {
  try {
    const { voice, sound, voiceName, fx, cam, music, musicVol, engine, gVoice, gModel, gPaid, gBuild, wikiPhotos } = UI;
    localStorage.setItem(PREFS_KEY, JSON.stringify({ voice, sound, voiceName, fx, cam, music, musicVol, engine, gVoice, gModel, gPaid, gBuild, wikiPhotos }));
  } catch (e) { /* ignore */ }
}
loadPrefs();
if (UI.fx === undefined) UI.fx = true;
if (UI.engine === undefined) UI.engine = GVoice.apiKey() ? 'gemini' : 'browser';
// build the Gemini voice pack automatically (a few free requests a day) unless the player pressed Stop
if (UI.gBuild === undefined && UI.engine === 'gemini') UI.gBuild = 'all';
function syncToolbar() {
  $('#btn-voice').textContent = UI.voice ? '🔊 Voice on' : '🔈 Voice off';
  $('#btn-voice').classList.toggle('active', UI.voice);
  $('#btn-sound').textContent = UI.sound ? '🔔 Sound on' : '🔕 Sound off';
  $('#btn-fx').textContent = UI.fx ? '✨ Effects on' : '✨ Effects off';
  $('#btn-fx').classList.toggle('active', UI.fx);
  $('#btn-music').textContent = UI.music !== false ? '🎵 Music on' : '🎵 Music off';
  $('#btn-music').classList.toggle('active', UI.music !== false);
  const anyOn = UI.voice || UI.sound || UI.music !== false;
  $('#btn-mute').textContent = anyOn ? '🔊 Sound' : '🔇 Muted';
  $('#btn-mute').classList.toggle('active', anyOn);
}
// one button for voice + sound effects + music (fine control in Settings)
$('#btn-mute').onclick = () => {
  const anyOn = UI.voice || UI.sound || UI.music !== false;
  if (UI.voice === anyOn) $('#btn-voice').click();
  if (UI.sound === anyOn) $('#btn-sound').click();
  if ((UI.music !== false) === anyOn) $('#btn-music').click();
  savePrefs(); syncToolbar();
};
for (const id of ['#btn-voice', '#btn-sound']) $(id).addEventListener('click', () => setTimeout(syncToolbar));
$('#btn-music').onclick = () => { UI.music = UI.music === false; Music.setOn(UI.music); savePrefs(); syncToolbar(); };
syncToolbar();
// keep prefs in sync with the toolbar buttons
for (const id of ['#btn-voice', '#btn-sound']) $(id).addEventListener('click', savePrefs);
$('#btn-fx').addEventListener('click', () => { UI.fx = $('#btn-fx').classList.contains('active'); savePrefs(); });

/* ---------------- drawer ---------------- */
function openDrawer() {
  const t = G && G.teams[G.humanId];
  $('#drawer-team').innerHTML = t
    ? `<span class="paddle" style="background:${t.color};color:${t.ink};width:30px;height:30px">${t.id}</span> ${esc(t.name)}`
    : 'No franchise selected yet';
  const phase = G ? G.phase : 'home';
  const en = { hall: phase === 'auction', results: phase === 'done', mine: !!(G && G.sets.length), all: !!(G && G.sets.length) };
  $$('.nav-item').forEach(b => { if (b.dataset.nav in en) b.disabled = !en[b.dataset.nav]; });
  $('#drawer').classList.add('open');
  $('#drawer-scrim').hidden = false;
}
function closeDrawer() { $('#drawer').classList.remove('open'); $('#drawer-scrim').hidden = true; }
$('#btn-menu').onclick = () => ($('#drawer').classList.contains('open') ? closeDrawer() : openDrawer());
$('#drawer-scrim').onclick = closeDrawer;

/* ---------------- sheets (overlay pages) ---------------- */
let sheetPaused = false;
function openSheet(title, html, mount) {
  if (G && G.phase === 'auction' && !UI.paused) { setPaused(true); sheetPaused = true; }
  $('#sheet-title').textContent = title;
  $('#sheet-body').innerHTML = html;
  $('#sheet-wrap').hidden = false;
  if (mount) mount($('#sheet-body'));
}
function closeSheet() {
  $('#sheet-wrap').hidden = true;
  $('#sheet-body').innerHTML = '';
  if (sheetPaused) { sheetPaused = false; setPaused(false); }
}
$('#sheet-close').onclick = closeSheet;
$('#sheet-wrap').addEventListener('click', e => { if (e.target.id === 'sheet-wrap') closeSheet(); });

/* ---------------- navigation ---------------- */
const NAV = {
  mp() {
    if (!G || G.phase === 'home') { openTeamScreen('online'); return; }
    const lob = MP.isHost() ? MP.lobbyState() : MP.lobby;
    modal({ title: 'Online room', buttons: [{ label: 'Close', value: null, primary: true }],
      html: MP.role ? `<p>Room <b>${esc(MP.code)}</b></p><ul class="mp-list">${(lob.players || []).map(p => `<li><b>${esc(p.name)}</b>${p.host ? ' (host)' : ''} · ${p.team || '—'}</li>`).join('')}</ul>`
        : '<p>Online games are set up on the home screen before the auction starts: one person hosts a room, friends join with the code.</p>' });
  },
  async home() {
    if (G && G.phase === 'auction') {
      const ok = await modal({ title: 'Leave this auction?', html: '<p>The auction in progress will be lost.</p>', buttons: [{ label: 'Stay', value: false }, { label: 'Start a new auction', value: true, primary: true }] });
      if (ok) location.reload();
      return;
    }
    if (G && G.phase === 'done') { location.reload(); return; }
    show('screen-home');
  },
  hall() { show('screen-auction'); },
  results() { show('screen-results'); },
  mine() { sheetMySquad(); },
  all() { sheetAllSquads(); },
  db() { sheetDatabase({}); },
  sold() { sheetDatabase({ status: 'sold' }); },
  unsold() { sheetDatabase({ status: 'unsold' }); },
  photos() { sheetPhotos(); },
  settings() { sheetSettings(); },
  rules() { openRules(); },
  fullscreen() { toggleFullscreen(); },
};
$$('.nav-item').forEach(b => b.onclick = () => { closeDrawer(); NAV[b.dataset.nav](); });

/* ---------------- my squad / all squads ---------------- */
function sheetMySquad() {
  const t = G.teams[G.humanId];
  const roles = ROLE_ORDER.map(r => `<div><small>${ROLE_LABEL[r]}s</small><b>${tRole(t, r)}</b></div>`).join('');
  openSheet(`My squad: ${t.name}`, `
    <div class="kpis">
      <div><small>Purse left</small><b>${fmt(t.purse)}</b></div>
      <div><small>Max bid</small><b>${fmt(Math.max(0, maxSpend(t)))}</b></div>
      <div><small>Squad</small><b>${tCount(t)}/25</b></div>
      <div><small>Overseas</small><b>${tOverseas(t)}/8</b></div>
      <div><small>RTM cards</small><b>${t.rtm.left}</b></div>
      <div><small>Strength</small><b>${teamStrength(t)}</b></div>
    </div>
    <div class="kpis small">${roles}</div>
    ${squadTableRich(t)}`);
}
function squadTableRich(t) {
  if (!t.squad.length) return '<p class="sub">No players yet.</p>';
  const xi = bestXI(t);
  return `<table class="tbl"><thead><tr><th></th><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Price</th><th>How</th></tr></thead><tbody>
    ${t.squad.slice().sort((a, b) => b.p.ovr - a.p.ovr).map(s => `<tr class="clickable" data-pid="${s.p.id}">
      <td><img class="thumb" src="${avatarThumb(s.p)}" alt=""></td>
      <td>${xi.includes(s.p) ? '⭐ ' : ''}${esc(s.p.name)}${s.p.overseas ? ' ✈' : ''}</td><td>${ROLE_LABEL[s.p.role]}</td>
      <td class="num">${s.p.ovr}</td><td class="num">${fmt(s.price)}</td>
      <td>${s.how === 'RET' ? '<span class="badge ret">RETAINED</span>' : s.how === 'RTM' ? '<span class="badge rtm">RTM</span>' : 'Auction'}</td></tr>`).join('')}
  </tbody></table>`;
}
function sheetAllSquads() {
  const teams = Object.values(G.teams);
  openSheet('All squads & purses', `
    <table class="tbl"><thead><tr><th>Team</th><th class="num">Purse</th><th class="num">Squad</th><th class="num">✈</th><th class="num">RTM</th><th class="num">Strength</th></tr></thead><tbody>
    ${teams.map(t => `<tr><td><span class="paddle" style="background:${t.color};color:${t.ink};width:28px;height:28px;margin-right:8px">${t.id}</span>${esc(t.name)}${tagOf(t)}</td>
      <td class="num">${fmt(t.purse)}</td><td class="num">${tCount(t)}</td><td class="num">${tOverseas(t)}</td><td class="num">${t.rtm.left}</td><td class="num">${teamStrength(t)}</td></tr>`).join('')}
    </tbody></table>
    <div class="squad-grid" style="margin-top:14px">${teams.map(t => `<div class="panel"><div class="rs-head" style="${teamStyle(t)};border-radius:8px;margin-bottom:8px"><span>${t.id}${t.human ? ' · YOU' : ''}</span><span>${fmt(t.purse)}</span></div>${squadTableRich(t)}</div>`).join('')}</div>`,
  bindPlayerRows);
}

/* ---------------- player database ---------------- */
let staticPlayers = null;
const dbPlayers = () => (G ? G.players : (staticPlayers = staticPlayers || buildPlayers()));
function playerStatus(p) {
  if (p.retainedBy) return { k: 'retained', t: `Retained · ${p.retainedBy}` };
  if (p.soldTo) return { k: 'sold', t: `${p.soldTo} · ${fmt(p.price)}` };
  if (G && G.lot && G.lot.player === p) return { k: 'live', t: 'Under the hammer' };
  if (p.unsold) return { k: 'unsold', t: 'Unsold' };
  if (!G || !G.sets.length) return { k: 'pool', t: p.retained ? `Official retention · ${p.retained}` : 'In auction list' };
  return { k: 'upcoming', t: 'Upcoming' };
}
function sheetDatabase(preset) {
  const f = Object.assign({ q: '', role: '', origin: '', status: '', limit: 120 }, preset);
  openSheet('Player database: IPL 2025 Mega Auction', `
    <div class="db-filters">
      <input class="sel" id="db-q" placeholder="Search player, country, team…" value="${esc(f.q)}">
      <select class="sel" id="db-role"><option value="">All roles</option>${ROLE_ORDER.map(r => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join('')}</select>
      <select class="sel" id="db-origin"><option value="">Indian &amp; overseas</option><option value="IND">Indian</option><option value="OS">Overseas</option><option value="CAP">Capped</option><option value="UNC">Uncapped</option></select>
      <select class="sel" id="db-status"><option value="">Any status</option><option value="upcoming">Upcoming</option><option value="sold">Sold</option><option value="unsold">Unsold</option><option value="retained">Retained</option></select>
    </div>
    <div class="sub" id="db-count"></div>
    <div id="db-table"></div>`, body => {
    $('#db-role', body).value = f.role; $('#db-status', body).value = f.status; $('#db-origin', body).value = f.origin;
    const render = () => {
      f.q = $('#db-q', body).value.trim().toLowerCase(); f.role = $('#db-role', body).value;
      f.origin = $('#db-origin', body).value; f.status = $('#db-status', body).value;
      let list = dbPlayers().filter(p => {
        if (f.role && p.role !== f.role) return false;
        if (f.origin === 'IND' && p.overseas) return false;
        if (f.origin === 'OS' && !p.overseas) return false;
        if (f.origin === 'CAP' && !p.capped) return false;
        if (f.origin === 'UNC' && p.capped) return false;
        if (f.status) { const k = playerStatus(p).k; if (f.status === 'upcoming' ? !['upcoming', 'pool', 'live'].includes(k) : k !== f.status) return false; }
        if (f.q) { const hay = `${p.name} ${COUNTRIES[p.country] || ''} ${p.prev} ${p.soldTo || ''} ${p.set}`.toLowerCase(); if (!hay.includes(f.q)) return false; }
        return true;
      });
      list = list.sort((a, b) => f.status === 'sold' ? (b.price || 0) - (a.price || 0) : (a.no || 0) - (b.no || 0));
      $('#db-count', body).textContent = `${list.length} player${list.length === 1 ? '' : 's'}`;
      const shown = list.slice(0, f.limit);
      $('#db-table', body).innerHTML = `<table class="tbl db"><thead><tr><th>#</th><th></th><th>Player</th><th>Ctry</th><th>Role</th><th>Set</th><th class="num">Base</th><th class="num">OVR</th><th>Status</th><th>Real 2025</th></tr></thead><tbody>
        ${shown.map(p => { const st = playerStatus(p); return `<tr class="clickable" data-pid="${p.id}">
          <td>${p.no || '–'}</td><td><img class="thumb" loading="lazy" src="${avatarThumb(p)}" alt=""></td>
          <td><b>${esc(p.name)}</b>${p.overseas ? ' ✈' : ''}${p.capped ? '' : ' <small class="muted">U</small>'}</td><td>${p.country}</td><td>${p.role}</td><td>${p.set}</td>
          <td class="num">${p.base ? fmt(p.base) : '–'}</td><td class="num">${p.ovr}</td>
          <td><span class="st st-${st.k}">${esc(st.t)}</span></td><td class="muted">${esc(realText(p))}</td></tr>`; }).join('')}
        </tbody></table>${list.length > shown.length ? `<div class="home-actions"><button class="btn ghost" id="db-more">Show more (${list.length - shown.length} left)</button></div>` : ''}`;
      const more = $('#db-more', body);
      if (more) more.onclick = () => { f.limit += 150; render(); };
      bindPlayerRows(body);
    };
    let t = null;
    $('#db-q', body).oninput = () => { clearTimeout(t); t = setTimeout(() => { f.limit = 120; render(); }, 160); };
    for (const id of ['#db-role', '#db-origin', '#db-status']) $(id, body).onchange = () => { f.limit = 120; render(); };
    render();
    setTimeout(() => $('#db-q', body).focus(), 50);
  });
}
function bindPlayerRows(root) {
  $$('tr[data-pid]', root || $('#sheet-body')).forEach(tr => tr.onclick = () => playerDetail(dbPlayers()[+tr.dataset.pid]));
}
let photoTarget = null;
async function playerDetail(p) {
  const st = playerStatus(p);
  const bar = (l, v) => `<div class="stat"><span>${l}</span><div class="bar"><i style="width:${v}%"></i></div><b>${v}</b></div>`;
  const prev = p.prev ? TEAMS.find(t => t.id === p.prev) : null;
  const act = await modal({
    title: p.name,
    html: `<div class="pd">
      <img class="pd-photo" src="${avatarSrc(p)}" alt="">
      <div>
        <div class="pd-meta">${COUNTRIES[p.country] || p.country} · ${ROLE_LABEL[p.role]}${p.style ? ' · ' + esc(p.style) : ''}</div>
        <div class="pd-tags"><span class="tag ${p.overseas ? 'os' : ''}">${p.overseas ? '✈ OVERSEAS' : 'INDIAN'}</span> <span class="tag ${p.capped ? '' : 'unc'}">${p.capped ? 'CAPPED' : 'UNCAPPED'}</span></div>
        <div class="pc-stats" style="margin:10px 0">${bar('Batting', p.bat)}${bar('Bowling', p.bowl)}${bar('Overall', p.ovr)}</div>
        <div class="pd-rows">
          <div><span>Official list</span><b>${p.no ? `#${p.no} · set ${esc(p.set)}` : 'Retention'}</b></div>
          <div><span>Base price</span><b>${p.base ? fmt(p.base) : '–'}</b></div>
          <div><span>2024 team</span><b>${prev ? esc(prev.name) : '–'}</b></div>
          <div><span>This auction</span><b>${esc(st.t)}</b></div>
          <div><span>Real 2025</span><b>${esc(realText(p) || '–')}</b></div>
        </div>
      </div></div>
      <p class="sub" style="margin-top:10px">${Photos.isRemote(p) ? esc(WikiPhotos.credit(p)) + '. You can replace it with your own below.' : Photos.has(p) ? 'Using your imported photo.' : `No photo. Add one named <code>${slugOf(p.name)}.jpg</code>, or use the button below.`}</p>`,
    buttons: [
      ...(Photos.has(p) ? [{ label: 'Remove photo', value: 'remove' }] : []),
      { label: 'Set photo…', value: 'set' },
      { label: 'Close', value: null, primary: true },
    ],
  });
  if (act === 'set') { photoTarget = p; $('#photo-one').value = ''; $('#photo-one').click(); }
  if (act === 'remove') { await Photos.remove(slugOf(p.name)); refreshAfterPhotos(); }
}
$('#photo-one').onchange = async e => {
  const f = e.target.files[0]; if (!f || !photoTarget) return;
  await Photos.put(slugOf(photoTarget.name), await fileToSquare(f));
  refreshAfterPhotos();
  playerDetail(photoTarget);
};

/* ---------------- photos ---------------- */
function sheetPhotos() {
  const players = dbPlayers();
  const withPhoto = players.filter(p => Photos.has(p));
  openSheet('Player photos', `
    <div class="photo-help">
      <p><b>Why aren't real photos built in?</b> Official player photos are copyrighted (IPL/BCCI, the franchises and photo agencies), so the game can't ship them. You can use your own images here. They're stored only in this browser and never uploaded.</p>
      <ol>
        <li>Save images named after the player, for example <code>rishabh-pant.jpg</code>, <code>jos-buttler.png</code> or <code>Virat Kohli.webp</code>. Spaces, case and dashes don't matter.</li>
        <li>Choose the files, or a whole folder. Each image is cropped to a square portrait automatically.</li>
        <li>You can also open any player in the <b>Player database</b> and choose <b>Set photo…</b>.</li>
      </ol>
    </div>
    <div class="home-actions" style="justify-content:flex-start">
      <button class="btn primary" id="ph-files">Choose photo files…</button>
      <button class="btn ghost" id="ph-folder">Choose a folder…</button>
      <button class="btn ghost" id="ph-names">Copy all 623 expected file names</button>
      ${withPhoto.length ? '<button class="btn ghost" id="ph-clear">Remove all photos</button>' : ''}
    </div>
    <div id="ph-result" class="sub"></div>
    <h4>${withPhoto.length} player${withPhoto.length === 1 ? '' : 's'} with photos</h4>
    <div class="ph-grid">${withPhoto.map(p => `<div class="ph-cell clickable" data-pid="${p.id}"><img src="${avatarThumb(p)}" alt=""><span>${esc(p.name)}</span></div>`).join('') || '<p class="sub">None yet. Every player shows a generated portrait card in team colours.</p>'}</div>`,
  body => {
    $('#ph-files', body).onclick = () => { $('#photo-files').value = ''; $('#photo-files').click(); };
    $('#ph-folder', body).onclick = () => { $('#photo-folder').value = ''; $('#photo-folder').click(); };
    $('#ph-names', body).onclick = async () => {
      const txt = players.map(p => slugOf(p.name) + '.jpg').join('\n');
      try { await navigator.clipboard.writeText(txt); $('#ph-result', body).textContent = 'Copied the file names to the clipboard.'; }
      catch (e) { $('#ph-result', body).innerHTML = `<textarea class="sel" style="width:100%;height:160px">${esc(txt)}</textarea>`; }
    };
    const clr = $('#ph-clear', body);
    if (clr) clr.onclick = async () => { await Photos.clear(); refreshAfterPhotos(); sheetPhotos(); };
    $$('.ph-cell', body).forEach(c => c.onclick = () => playerDetail(dbPlayers()[+c.dataset.pid]));
  });
  $('#ph-names') && ($('#ph-names').textContent = `Copy all ${players.length} expected file names`);
}
async function onPhotoPick(e) {
  const files = [...e.target.files];
  if (!files.length) return;
  const out = $('#ph-result');
  if (out) out.textContent = `Importing ${files.length} file(s)…`;
  const r = await importPhotoFiles(files, dbPlayers());
  refreshAfterPhotos();
  sheetPhotos();
  const res = $('#ph-result');
  if (res) res.innerHTML = `Imported <b>${r.matched.length}</b> photo(s).` + (r.unmatched.length
    ? ` <b>${r.unmatched.length}</b> file(s) didn't match a player name: <span class="muted">${esc(r.unmatched.slice(0, 12).join(', '))}${r.unmatched.length > 12 ? '…' : ''}</span>` : '');
}
$('#photo-files').onchange = onPhotoPick;
$('#photo-folder').onchange = onPhotoPick;
function refreshAfterPhotos() {
  if (G && G.lot) {
    renderLot();
    const p = G.lot.player, a = document.getElementById('tv-photo'), b = document.getElementById('tv-sold-photo');
    if (a) a.src = avatarSrc(p); if (b && b.closest('.show-sold')) b.src = avatarSrc(p);
  }
  if (window.Hall3D && Hall3D.ready) Hall3D.redraw();
}
Photos.onChange(() => { clearTimeout(refreshAfterPhotos.t); refreshAfterPhotos.t = setTimeout(refreshAfterPhotos, 120); });
Photos.init();
WikiPhotos.init();

/* ---------------- settings ---------------- */
function sheetSettings() {
  const voices = window.speechSynthesis ? speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)) : [];
  openSheet('Settings', `
    <div class="settings">
      <label class="set-row"><span><b>Auctioneer voice</b><small>Calls every lot, bid and sale aloud</small></span><input type="checkbox" id="s-voice" ${UI.voice ? 'checked' : ''}></label>
      <label class="set-row"><span><b>Voice engine</b><small>Gemini AI speaks with real emotion: calm intros, brisk bids, tense "last chance", a thrilled "Sold!"</small></span>
        <select class="sel" id="s-engine"><option value="gemini" ${UI.engine === 'gemini' ? 'selected' : ''}>Gemini AI voice (natural, emotional)</option><option value="browser" ${UI.engine !== 'gemini' ? 'selected' : ''}>Browser voice (instant, more robotic)</option></select></label>
      <div class="gv-box" id="gv-box" ${UI.engine === 'gemini' ? '' : 'hidden'}>
        <label class="set-row"><span><b>Gemini API key</b><small id="gv-keynote">${GVoice.apiKey() ? (localStorage.getItem(GVoice.KEY_STORE) ? 'Saved in this browser only.' : 'Loaded from js/secrets.local.js.') : 'Get a free key at aistudio.google.com → Get API key.'}</small></span>
          <span class="gv-key"><input class="sel" type="password" id="gv-key" placeholder="${GVoice.apiKey() ? '•••••••• (key set)' : 'Paste your key'}" autocomplete="off"><button class="btn ghost" id="gv-keysave">Save</button></span></label>
        <label class="set-row"><span><b>AI voice</b><small>Female Gemini voices. Each voice has its own voice pack.</small></span>
          <select class="sel" id="gv-voice">${GVoice.VOICES.map(([n, d]) => `<option value="${n}" ${GVoice.voice() === n ? 'selected' : ''}>${n} (${d})</option>`).join('')}</select></label>
        <label class="set-row"><span><b>AI model</b></span>
          <select class="sel" id="gv-model">${GVoice.MODELS.map(([m, d]) => `<option value="${m}" ${GVoice.model() === m ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="set-row"><span><b>Billing enabled on this key</b><small>Leave this off for a free key. Free keys allow 10 voice requests a day, so the pack builds over a few days, most-used calls first (about 40 lines per request). It continues automatically whenever the game is open.</small></span><input type="checkbox" id="gv-paid" ${UI.gPaid ? 'checked' : ''}></label>
        <div class="set-row"><span><b>Preview this voice</b><small id="gv-prevnote">Generates one line live (about 10 s). Uses 1 of today's free requests.</small></span><button class="btn ghost" id="gv-preview">▶ Preview</button></div>
        <div class="set-row gv-pack"><span><b>Voice pack</b><small>Clips are made once with Gemini, saved in this browser, then play instantly. Lines without clips use the browser voice meanwhile, and missing clips are made in the background.</small>
            <div class="gv-bars"><div><span>Auction calls</span><div class="gv-bar"><i id="gv-bar-core"></i></div><b id="gv-n-core"></b></div>
              <div><span>Player intros</span><div class="gv-bar"><i id="gv-bar-intro"></i></div><b id="gv-n-intro"></b></div></div>
            <small id="gv-status"></small></span>
          <span class="gv-btns"><button class="btn primary" id="gv-build">Build voice pack</button><button class="btn ghost" id="gv-intros">+ Player intros</button><button class="btn ghost" id="gv-stop">Stop</button><button class="btn ghost" id="gv-clear">Delete pack</button></span></div>
      </div>
      <label class="set-row"><span><b>Browser voice</b><small>${voices.length ? 'Indian-English voices sound most authentic. Edge has "Microsoft Neerja/Prabhat Online".' : 'Your browser has no English voices installed.'}</small></span>
        <select class="sel" id="s-vname"><option value="">Automatic (female, Indian English preferred)</option>${voices.map(v => `<option value="${esc(v.name)}" ${UI.voiceName === v.name ? 'selected' : ''}>${esc(v.name)} (${v.lang})</option>`).join('')}</select></label>
      <div class="set-row"><span><b>Test the voice</b><small>A short sample auction with emotions (browser voice)</small></span><button class="btn ghost" id="s-test">▶ Play sample</button></div>
      <label class="set-row"><span><b>Player photos from Wikipedia</b><small>Free-licence photos (Wikimedia Commons), loaded when a player comes up. Needs internet. Your own photos always win.</small></span><input type="checkbox" id="s-wiki" ${UI.wikiPhotos !== false ? 'checked' : ''}></label>
      <label class="set-row"><span><b>Sound effects</b><small>Gavel, bid ticks, SOLD fanfare and crowd applause</small></span><input type="checkbox" id="s-sound" ${UI.sound ? 'checked' : ''}></label>
      <label class="set-row"><span><b>Background music</b><small>Original auction-floor music, generated live. It gets quieter while the auctioneer speaks.</small></span><input type="checkbox" id="s-music" ${UI.music !== false ? 'checked' : ''}></label>
      <label class="set-row"><span><b>Music volume</b></span><input type="range" id="s-mvol" min="0" max="1" step="0.05" value="${UI.musicVol == null ? 0.5 : UI.musicVol}"></label>
      <label class="set-row"><span><b>3D effects</b><small>Bloom lighting and shadows. Turn off on slower PCs.</small></span><input type="checkbox" id="s-fx" ${UI.fx ? 'checked' : ''}></label>
      <label class="set-row"><span><b>Auction speed</b><small>Bidding windows are about 1.7 s at 1×</small></span>
        <select class="sel" id="s-speed">${[1, 2, 4].map(s => `<option value="${s}" ${UI.speed === s ? 'selected' : ''}>${s}×</option>`).join('')}</select></label>
      <div class="set-row"><span><b>Full screen</b><small>Immersive 3D hall with on-screen panels (press F)</small></span><button class="btn ghost" id="s-fs">⛶ Toggle full screen</button></div>
    </div>`, body => {
    $('#s-voice', body).onchange = e => { if (UI.voice !== e.target.checked) $('#btn-voice').click(); };
    $('#s-vname', body).onchange = e => { UI.voiceName = e.target.value; voicePick = null; savePrefs(); };
    $('#s-test', body).onclick = async () => {
      const was = UI.voice; UI.voice = true;
      const demo = [['intro', 'This is Jos Buttler, from England.'], ['open', "And let's open at 2 crore please. Do I have a paddle in the room?"],
        ['first', 'Thank you so much. Gujarat Titans at 2 crore.'], ['bid', '2 20, back to Delhi.'], ['bid', 'What a battle this is! 2 40, Gujarat comes straight back.'],
        ['out', 'Done at 2 crore and 40 lakh. Delhi is out. The bid is with the Gujarat Titans.'], ['last', 'All done? ... Last chance, for anybody else.'],
        ['sold', 'Sold! Jos Buttler to the Gujarat Titans. Congratulations!']];
      const my = speakToken + 1;
      for (const [k, t] of demo) { await speak(t, true, null, k); if (speakToken !== my) break; }
      UI.voice = was;
    };
    mountGeminiSettings(body);
    $('#s-wiki', body).onchange = e => {
      UI.wikiPhotos = e.target.checked; savePrefs();
      if (UI.wikiPhotos) { WikiPhotos.started = false; WikiPhotos.init(); }
      else { for (const s of [...Photos.remote]) { Photos.map.delete(s); Photos.imgs.delete(s); Photos.remote.delete(s); } Photos._emit(); }
    };
    $('#s-sound', body).onchange = e => { if (UI.sound !== e.target.checked) $('#btn-sound').click(); };
    $('#s-music', body).onchange = e => { UI.music = e.target.checked; Music.setOn(UI.music); savePrefs(); syncToolbar(); };
    $('#s-mvol', body).oninput = e => { UI.musicVol = +e.target.value; Music.ensure(); Music.setVol(UI.musicVol); savePrefs(); };
    $('#s-fx', body).onchange = e => {
      UI.fx = e.target.checked; savePrefs(); syncToolbar();
      if (window.Hall3D && Hall3D.ready) Hall3D.setFX(UI.fx);
    };
    $('#s-speed', body).onchange = e => { const b = $(`#speed-group .chip[data-speed="${e.target.value}"]`); if (b) b.click(); };
    $('#s-fs', body).onclick = () => { closeSheet(); toggleFullscreen(); };
  });
}

function mountGeminiSettings(body) {
  const box = $('#gv-box', body);
  const core = GVoice.coreAtoms(), intros = GVoice.introAtoms();
  const update = () => {
    if (!box.isConnected) return;
    const c = GVoice.count(core), i = GVoice.count(intros);
    $('#gv-bar-core', body).style.width = (100 * c / core.length) + '%';
    $('#gv-bar-intro', body).style.width = (100 * i / intros.length) + '%';
    $('#gv-n-core', body).textContent = `${c} / ${core.length}`;
    $('#gv-n-intro', body).textContent = `${i} / ${intros.length}`;
    const st = GVoice.stats, pend = GVoice.pending() + GVoice.workers;
    $('#gv-status', body).textContent = !GVoice.apiKey() ? 'Add your API key first.'
      : st.dailyLimit ? GVoice._dailyMsg() + (GVoice.pending() ? ` ${GVoice.pending()} clips waiting.` : '')
      : pend ? `Generating… ${GVoice.pending()} clips queued${st.waitUntil > Date.now() ? ` (free-tier pause, ${Math.ceil((st.waitUntil - Date.now()) / 1000)} s)` : ''}. You can keep playing.`
      : (c === core.length ? 'Auction calls are ready ✓' : 'Not built yet.') + (st.lastError ? `  Last error: ${st.lastError}` : '');
  };
  update();
  clearInterval(GVoice._tick); GVoice._tick = setInterval(() => { if (!box.isConnected) clearInterval(GVoice._tick); else update(); }, 1000);
  if (!GVoice._settingsHook) { GVoice._settingsHook = true; GVoice.onProgress(() => { const b = $('#gv-box'); if (b && GVoice._update) GVoice._update(); }); }
  GVoice._update = update;
  $('#s-engine', body).onchange = e => { UI.engine = e.target.value; box.hidden = UI.engine !== 'gemini'; savePrefs(); };
  $('#gv-keysave', body).onclick = () => {
    const k = $('#gv-key', body).value.trim(); if (!k) return;
    GVoice.setKey(k); $('#gv-key', body).value = ''; $('#gv-key', body).placeholder = '•••••••• (key set)';
    $('#gv-keynote', body).textContent = 'Saved in this browser only.'; GVoice.stats.lastError = ''; update();
  };
  $('#gv-voice', body).onchange = e => { UI.gVoice = e.target.value; GVoice.mem.clear(); savePrefs(); update(); };
  $('#gv-model', body).onchange = e => { UI.gModel = e.target.value; savePrefs(); };
  $('#gv-paid', body).onchange = e => { UI.gPaid = e.target.checked; savePrefs(); GVoice._pump(); };
  $('#gv-preview', body).onclick = async () => {
    const btn = $('#gv-preview', body), note = $('#gv-prevnote', body);
    if (!GVoice.apiKey()) { note.textContent = 'Add your API key first.'; return; }
    btn.disabled = true; note.textContent = 'Generating…';
    try { await GVoice.preview('sold', 'Last chance at 27 crore... Sold! Rishabh Pant to the Lucknow Super Giants. Congratulations!'); note.textContent = 'Generates one line live (about 10 s). Uses 1 of today\'s free requests.'; }
    catch (e) { note.textContent = /daily limit/.test(e.message) ? GVoice._dailyMsg() : 'Error: ' + e.message; }
    btn.disabled = false;
  };
  $('#gv-build', body).onclick = () => { if (!GVoice.stats.dailyLimit) GVoice.stats.lastError = ''; UI.gBuild = UI.gBuild === 'all' ? 'all' : 'core'; savePrefs(); GVoice.request(core, false); update(); };
  $('#gv-intros', body).onclick = () => { if (!GVoice.stats.dailyLimit) GVoice.stats.lastError = ''; UI.gBuild = 'all'; savePrefs(); GVoice.request(core, false); GVoice.request(intros, false); update(); };
  $('#gv-stop', body).onclick = () => { UI.gBuild = null; savePrefs(); GVoice.stopBuilding(); update(); };
  $('#gv-clear', body).onclick = () => { if (confirm(`Delete all saved clips for the voice "${GVoice.voice()}"?`)) { GVoice.stopBuilding(); GVoice.clearVoice(); update(); } };
}

/* ---------------- full screen / immersive ---------------- */
function setImmersive(on) {
  document.body.classList.toggle('immersive', on);
  $('#btn-fullscreen').classList.toggle('active', on);
}
async function toggleFullscreen() {
  const on = document.body.classList.contains('immersive') || !!document.fullscreenElement;
  if (on) {
    setImmersive(false);
    if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (e) { /* ignore */ } }
  } else {
    setImmersive(true);
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { /* app-level full screen still works */ }
  }
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setImmersive(false); });
$('#btn-fullscreen').onclick = toggleFullscreen;
$('#btn-fs-hall') && ($('#btn-fs-hall').onclick = toggleFullscreen);

/* ---------------- keyboard ---------------- */
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  if (e.key === 'Escape') {
    if (!$('#sheet-wrap').hidden) closeSheet();
    else if ($('#drawer').classList.contains('open')) closeDrawer();
  }
  if ((e.key === 'f' || e.key === 'F') && $('#modal-wrap').hidden) toggleFullscreen();
  if ((e.key === 'm' || e.key === 'M') && $('#modal-wrap').hidden) ($('#drawer').classList.contains('open') ? closeDrawer() : openDrawer());
});

/* ---------------- app bar status ---------------- */
function updateAppbar() {
  const el = $('#appbar-status');
  if (!G || !G.teams[G.humanId] || G.phase === 'home') { el.innerHTML = ''; return; }
  const t = G.teams[G.humanId];
  el.innerHTML = `<span class="paddle" style="background:${t.color};color:${t.ink};width:26px;height:26px;font-size:9px">${t.id}</span>
    <span><b>${fmt(t.purse)}</b> purse</span><span><b>${tCount(t)}</b>/25</span><span>✈ <b>${tOverseas(t)}</b>/8</span>
    ${G.phase === 'auction' && G.lot ? `<span class="muted">Lot ${G.lotNo}</span>` : ''}`;
}
setInterval(updateAppbar, 700);
