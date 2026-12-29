'use strict';
/* ============================================================
 * Game controller: screens, auction loop, RTM flow, UI rendering.
 * ============================================================ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleepRaw = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const UI = { speed: 1, voice: true, sound: true, paused: false, tab: 'log', format: 'full', retMode: 'official' };
const TIMING = { intro: 2200, bid: 1700, call: 1900, accelBid: 1200, accelCall: 1300, sold: 2300 };
let G = null;
let chosenTeam = null;
let retPicks = [];
let pauseWaiters = [];
let tickCtl = null;
let microCount = 0;

/* ---------------- timing ---------------- */
function scaled(ms) {
  if (!G) return ms;
  if (G.simSet) return 0;
  if (G.lot && G.lot.fast) return Math.min(ms / UI.speed, 90);
  // every human franchise passed: the AI bidding carries on at its normal rhythm, just a little brisker
  if (G.lot && G.lot.brisk) return ms * 0.7 / UI.speed;
  return ms / UI.speed;
}
async function untilUnpaused() { while (UI.paused) await new Promise(r => pauseWaiters.push(r)); }
async function wait(ms) {
  await untilUnpaused();
  const t = scaled(ms);
  if (t <= 0) { if (++microCount % 25 === 0) await sleepRaw(0); return; }
  await sleepRaw(t);
}
/**
 * The bidding window: lasts `ms` AND until the auctioneer has finished speaking.
 * A human bid, "not interested" or sim ends it at once.
 */
function waitTick(ms) {
  const t = scaled(ms);
  if (t <= 0) return (++microCount % 25 === 0) ? sleepRaw(0).then(() => 't') : Promise.resolve('t');
  return new Promise(res => {
    let done = false, timerDone = false, speechDone = false;
    const finish = v => { if (done) return; done = true; tickCtl = null; clearTimeout(h); res(v); };
    const h = setTimeout(() => { timerDone = true; if (speechDone) finish('t'); }, t);
    const speech = (G && G.lastSpeech) || Promise.resolve();
    Promise.race([speech, sleepRaw(9000)]).then(() => { speechDone = true; if (timerDone) finish('t'); });
    tickCtl = v => { if (v !== 't') stopSpeech(); finish(v); };
  });
}
async function speechIdle() {
  if (!G || !G.lastSpeech || G.simSet) return;
  await Promise.race([G.lastSpeech, sleepRaw(9000)]);
}
function setPaused(v) {
  UI.paused = v;
  $('#btn-pause').textContent = v ? '▶ Resume' : '⏸ Pause';
  $('#btn-pause').classList.toggle('active', v);
  if (!v) { const w = pauseWaiters; pauseWaiters = []; w.forEach(f => f()); }
}

/* ---------------- sound & voice ---------------- */
let actx = null;
function tone(t0, freq, dur, vol, type = 'triangle') {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(actx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function beep(kind) {
  if (!UI.sound || (G && G.simSet)) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const n = actx.currentTime;
    if (kind === 'gavel') { tone(n, 190, 0.18, 0.5); tone(n + 0.22, 170, 0.22, 0.55); }
    else if (kind === 'bid') tone(n, 880, 0.07, 0.08, 'sine');
  } catch (e) { /* audio unavailable */ }
}
let voicePick = null;
const FEMALE_VOICE = /neerja|heera|female|zira|aria|jenny|sonia|libby|natasha|samantha|karen|moira|tessa|veena|ava|emma|michelle/i;
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { voicePick = null; };
const hasGV = () => typeof GVoice !== 'undefined' && GVoice.active();
let speakToken = 0;
function stopBrowserVoice() { speakToken++; if (window.speechSynthesis) speechSynthesis.cancel(); }
function stopSpeech() {
  stopBrowserVoice();
  if (typeof GVoice !== 'undefined') GVoice.stop();
}
/**
 * Speak a line; resolves when the auctioneer has finished (or immediately when muted).
 * With the Gemini voice on and all its clips generated, the clips are played;
 * otherwise the browser voice reads the text.
 */
function speak(text, important, atoms, kind) {
  if (!UI.voice || (G && G.simSet)) return Promise.resolve();
  if (G && G.lot && G.lot.fast && !important) return Promise.resolve();
  if (!important && UI.speed > 2) return Promise.resolve();
  if (atoms && hasGV() && GVoice.ready(atoms)) {
    stopBrowserVoice();
    return GVoice.play(atoms);
  }
  if (!window.speechSynthesis) return Promise.resolve();
  if (typeof GVoice !== 'undefined') GVoice.stop();
  try {
    const voices = speechSynthesis.getVoices();
    voicePick = voicePick || (UI.voiceName && voices.find(v => v.name === UI.voiceName))
      // female auctioneer: Indian-English female voices first (Edge: Neerja, Windows: Heera)
      || voices.find(v => /en[-_]IN/i.test(v.lang) && FEMALE_VOICE.test(v.name) && /natural|online/i.test(v.name))
      || voices.find(v => /en[-_]IN/i.test(v.lang) && FEMALE_VOICE.test(v.name))
      || voices.find(v => /^en/i.test(v.lang) && FEMALE_VOICE.test(v.name) && /natural|online/i.test(v.name))
      || voices.find(v => /^en/i.test(v.lang) && FEMALE_VOICE.test(v.name))
      || voices.find(v => /en[-_]IN/i.test(v.lang) && /natural|online/i.test(v.name))
      || voices.find(v => /en[-_]IN/i.test(v.lang))
      || voices.find(v => /en[-_]GB/i.test(v.lang))
      || voices.find(v => /^en/i.test(v.lang));
    // neural ("Natural"/"Online") voices already have human intonation: speak whole lines, untouched pitch
    const natural = voicePick && /natural|online|neural/i.test(voicePick.name);
    return speakSegments(natural ? naturalSegments(kind, text) : segmentsFor(kind, text));
  } catch (e) { return Promise.resolve(); }
}

/* ---- emotion for the browser voice ----
 * Each call type has a delivery (speed, pitch, pause after). A line is split into
 * sentences so that, e.g., "Last chance…" is slow and tense and "Sold!" is a
 * bright burst on its own. During a bidding war the energy rises with the number
 * of bids and the price. */
const MOOD = {
  calm:   { rate: 1.0,  pitch: 1.02, pause: 120 },
  warm:   { rate: 1.03, pitch: 1.1,  pause: 160 },
  bid:    { rate: 1.16, pitch: 1.1,  pause: 60 },
  excite: { rate: 1.12, pitch: 1.22, pause: 140 },
  tense:  { rate: 0.84, pitch: 0.95, pause: 420 },
  sold:   { rate: 1.06, pitch: 1.32, pause: 300 },
};
const KIND_MOOD = {
  welcome: 'excite', set: 'warm', intro: 'warm', introU: 'warm', open: 'calm', noBid: 'calm', first: 'warm',
  bid: 'bid', round: 'bid', fray: 'excite', late: 'excite', think: 'calm', positive: 'excite', out: 'tense', once: 'calm',
  last: 'tense', sold: 'excite', unsold: 'tense', rtmAsk: 'calm', rtmYes: 'excite', raise: 'excite',
  noRaise: 'calm', accel: 'warm', end: 'excite',
};
/** 0 … 1: how heated the current lot is. */
function lotEnergy() {
  const l = G && G.lot; if (!l) return 0;
  return Math.min(1, (l.history.length / 12) * 0.55 + ((l.bid || 0) / 1800) * 0.6);
}
function segmentsFor(kind, text) {
  const base = KIND_MOOD[kind] || 'calm', e = lotEnergy();
  const sentences = (text.match(/[^.!?…]+[.!?…]*/g) || [text]).map(x => x.trim()).filter(x => /[a-z0-9]/i.test(x));
  const segs = sentences.map((s, i) => {
    let m = base;
    if (kind === 'sold') m = /\bsold!/i.test(s) ? 'sold' : /last chance|selling|sure|all through/i.test(s) ? 'tense' : 'excite';
    else if (kind === 'out') m = i === 0 || /done/i.test(s) ? 'tense' : 'calm';
    else if (kind === 'open' || kind === 'first' || kind === 'once') m = /anybody|anyone|paddle|do i|any other/i.test(s) ? 'calm' : base;
    else if (/^(what a|oh|wow|here we go|the paddles)/i.test(s)) m = 'excite';
    const p = { text: s, ...MOOD[m], mood: m };
    const after = text.slice(text.indexOf(s) + s.length).trimStart();
    if (m === 'tense' && (after.startsWith('...') || after.startsWith('…'))) p.pause += 450; // "…" = dramatic pause
    if (m === 'bid' || m === 'excite') { p.rate += 0.22 * e; p.pitch += 0.12 * e; }
    if (m === 'sold') p.pitch += 0.08 * e;
    if (/!$/.test(s) && m !== 'tense') p.pitch += 0.04;
    return p;
  });
  // join neighbours with the same delivery: fewer utterances = fewer gaps
  const out = [];
  for (const sg of segs) {
    const last = out[out.length - 1];
    if (last && last.mood === sg.mood && last.mood !== 'sold' && last.mood !== 'tense') { last.text += ' ' + sg.text; last.pause = sg.pause; }
    else out.push({ ...sg });
  }
  return out;
}
/** For neural voices: one utterance per line (split only at "…" for a dramatic pause), pitch 1, and
 *  only a gentle speed-up as the bidding heats up — chopping and pitch-shifting makes them sound robotic. */
function naturalSegments(kind, text) {
  const m = KIND_MOOD[kind] || 'calm', e = lotEnergy();
  const rate = { calm: 1.0, warm: 1.02, bid: 1.08, excite: 1.08, tense: 0.92, sold: 1.03 }[m] + ((m === 'bid' || m === 'excite') ? 0.12 * e : 0);
  const parts = text.split(/\s*(?:\.\.\.|…)\s*/).map(x => x.trim()).filter(x => /[a-z0-9]/i.test(x));
  return parts.map((p, i) => ({ text: p + (i < parts.length - 1 ? '…' : ''), rate, pitch: 1, pause: i < parts.length - 1 ? 520 : 90, mood: m }));
}
function speakSegments(segs) {
  const my = ++speakToken;
  speechSynthesis.cancel();
  const fast = UI.speed > 1 ? 1.2 : 1;
  return (async () => {
    for (const sg of segs) {
      if (my !== speakToken) return;
      await new Promise(done => {
        const u = new SpeechSynthesisUtterance(sg.text);
        if (voicePick) { u.voice = voicePick; u.lang = voicePick.lang; }
        u.rate = Math.min(2, sg.rate * fast);
        u.pitch = Math.min(1.6, sg.pitch);
        u.volume = 1;
        const cap = setTimeout(done, 900 + sg.text.length * 90);
        u.onend = u.onerror = () => { clearTimeout(cap); done(); };
        speechSynthesis.speak(u);
      });
      if (my !== speakToken) return;
      await sleepRaw(sg.pause / fast);
    }
  })();
}

/* ---------------- auctioneer script ---------------- */
const pickOne = a => a[Math.floor(Math.random() * a.length)];
const ROLE_SAY = { BAT: 'batter', WK: 'wicket-keeper batter', AR: 'all-rounder', PACE: 'fast bowler', SPIN: 'spinner' };
const NICK = { CSK: 'Super Kings', MI: 'Mumbai Indians', RCB: 'Royal Challengers', KKR: 'Knight Riders', SRH: 'Sunrisers', DC: 'Capitals', PBKS: 'Punjab Kings', RR: 'Royals', GT: 'Titans', LSG: 'Super Giants' };
/** Spoken money, short (mid-bidding): "11 80", "2 crore", "85 lakh". */
function fmtSayShort(l) {
  if (l >= 100) { const cr = Math.floor(l / 100), r = l % 100; return r ? `${cr} ${r}` : `${cr} crore`; }
  return `${l} lakh`;
}
/** Spoken money, long (calls & sale): "11 crore and 80 lakh". */
function fmtSay(l) {
  if (l >= 100) { const cr = Math.floor(l / 100), r = l % 100; return r ? `${cr} crore and ${r} lakh` : `${cr} crore`; }
  return `${l} lakh`;
}
/** Where a franchise table sits from the auctioneer's podium. */
function sideOf(id) {
  const i = TEAMS.findIndex(t => t.id === id), col = i % 5, back = i >= 5;
  if (col === 0) return back ? 'at the back on my right' : 'on my right';
  if (col === 1) return back ? 'at the back, straight ahead' : 'straight ahead';
  if (col === 2) return back ? 'at the back' : 'up front';
  return back ? 'far left of the room' : 'on my left';
}
/* Phrasing modelled on real IPL auction calls: short amounts ("11 80", "5 20"),
 * the team's city or nickname, where the table sits ("up front", "on my left"),
 * thinking pauses, late entries and the slow "all done… last chance… sold" close. */
const NAT_ADJ = { IND: 'Indian', AUS: 'Australian', ENG: 'English', SA: 'South African', NZ: 'New Zealand', WI: 'West Indian', SL: 'Sri Lankan', AFG: 'Afghan', BAN: 'Bangladeshi', ZIM: 'Zimbabwean', IRE: 'Irish', SCO: 'Scottish', USA: 'American' };
const LINES = {
  welcome: ['Good afternoon, ladies and gentlemen, and welcome to the IPL 2025 mega auction. Ten franchises, {count} players. Let us begin.'],
  set: ['We move on to {set}.', 'We continue with {set}.', 'Ladies and gentlemen, {set}.'],
  intro: [
    'This is {name} from {country}.',
    '{name}, the {role} from {country}.',
    '{name} from {country}, the {role}.',
    'Next player up is number {no}. This is {name}, number {no}.',
    'We move on to number {no}. This is {name}, also from {country}.',
  ],
  introU: ['We continue with the uncapped. This is number {no}, {name}.', 'Next player up is number {no}. This is {name}, number {no}.', 'This is {name}, number {no}.'],
  open: [
    "And let's open here at an opening bid of {baseL} please.",
    "And let's open at {baseL} please. At {baseL}, do I have a bid in the room?",
    "And let's open at {baseL} please. {base} for the {natRole}. Do I have a bid in the room?",
    '{base} please, looking for that opening bid at {base}. Do I have a paddle in the room? Do I have a team?',
    "And let's open at {baseL} please, for {name}. At {baseL}, do I see a team coming in at all?",
    "And let's open at {baseL} please. At {baseL}, do we have any interest from any of the teams?",
  ],
  noBid: ['Any team raising a paddle at {base} for {name}?', 'At {baseL}, do we have any interest from any of the teams?', 'Anybody in the room at {base}?', 'At {base}, do I see a bid anywhere?'],
  first: [
    'Thank you so much. {team} at {amtL}. Anybody else coming in ahead of {city}?',
    '{team} comes in at {amtL}. At {amtL} I have with the {nick}, to get us going.',
    'Thank you, {city}. At {amtL}, {team} has bid. Anybody else coming in ahead of {city}?',
    'Thank you. I see a bid there at {amt}, with the {team}.',
    'Thank you so much. At {amtL}, I have a bid {side} now.',
  ],
  bid: [
    '{amt}, {city}.', '{amt} say {nick}.', '{amt}, back to {city}.', '{amt} for the {nick}.', '{amt} with the {nick}.',
    '{amt}, {city} comes straight back.', '{amt} goes back to {city}.', '{amt}, back with {city}.', '{amt}, {city} comes back.',
    '{amt}, thank you sir. {nick} at {amt}.', "{amt}, thank you ma'am. {city} at {amt}.", '{amt}, thank you {city}.',
    "{amt}. I've taken that from {city}.", '{amt} is {side} with the {nick}.', '{amt} is bid with {city}.', '{amt}, {city} stays in.', '{amt}.',
  ],
  round: ['{amtL}, {city} rounds it up.', '{amtL} for the {nick}.', '{amtL} it is, {side} with the {team}.', '{amtL} rounds up the {nick}.'],
  fray: ['{city} comes into the fray at {amtL}!', 'And the {nick} come in at {amt}. Welcome, {nick}.', 'Oh, there we go. {city} comes in, {amt}.', '{amt}. {city} comes in, right ahead of you.'],
  late: ['And oh, there we go! {city} comes in. Welcome, {nick}, at {amt}.', '{amt}! {city} comes in, right at the end.', 'Wait, {city} comes in! {amt} for the {nick}.'],
  noComeback: ["Time's up. {city} decides not to go further.", "No? {city} stays out.", "Time's up. {city} shakes their head. They're out.", '{city} decides against it.'],
  think: ['{city} asks for a moment to think.', '{nick} in discussion.', '{city} is thinking.', '{city} requests a moment.', '{city} takes a minute to think.',
    '{city} needs a second.', 'We have a request to hang on for a moment.', '{city} asked for a brief thinking moment.'],
  positive: ['{amt}, thank you sir. {city} has come back with {amt}.', 'They come back positive. {amt} for the {nick}.', '{amt}, they say yes.', 'That was quick. {amt} for the {nick}.'],
  // first call (no new bid for a moment): ask for the next price, then "going once"
  out: [
    '{out} is out. At {amtL}, with the {nick}. Is anyone coming in at {next}? ... Going once.',
    'Done at {amtL}? {out} is out. Anyone at {next}? ... {amtL}, going once.',
    "It's with the {nick} at {amtL}. Anybody coming in at {next}? ... Going once.",
  ],
  once: [
    'At {amtL} then, with the {team}. Is anyone coming in at {next}? ... Going once.',
    'At {amtL}, {city} has it. Anyone at {next}? ... Going once.',
    '{amtL}, ahead of everybody else, with the {nick}. Any other team at {next}? ... Going once.',
    'Is there anyone coming in at {next}? ... At {amtL}, going once.',
  ],
  // second call
  last: ['Going twice! ... Last chance, anyone at {next}?', 'At {amtL}, going twice. ... Any other team at {next}? Last chance.',
    'Going twice, with the {nick} at {amtL}. ... Anyone at {next}?', 'Going twice! ... Last chance for any other team.'],
  // third call and the hammer
  sold: [
    'Going three times... Sold! {name} to the {team}, at {amtL}. Congratulations.',
    'At {amtL}, going three times... Sold! {name} to the {team}.',
    "Going once, going twice, going three times... Sold! {name} to the {nick} at {amtL}. Congratulations, {city}.",
    'Going three times, and selling to the {team}... Sold! {name} is their newest player, at {amtL}.',
    'All through then... Going three times... Sold! {name} goes to {city} at {amt}.',
    'Going thrice... Sold! Sold for you, {city}. {name} at {amtL}.',
  ],
  unsold: ['No bids at {base}. {name} goes unsold.', 'No team for {name} at {base}. Unsold.'],
  rtmAsk: ['{team}, would you like to use your Right to Match card for {name}?'],
  rtmYes: ['{city} are using the Right to Match card!'],
  raise: ['{city} make a final raise, to {amtL}!'],
  noRaise: ['No raise from {city}. {name} goes back to the {prev}.'],
  war: ['What a battle this is!', 'The paddles keep going up!', 'Quick turnaround there!', 'Here we go again!', 'Neither of them wants to back down!'],
  bigSold: ['What a buy!', 'What a signing, ladies and gentlemen!', 'A massive buy!'],
  accel: ['The main sets are complete. Franchises, please submit your nominations for the accelerated auction.'],
  end: ['That concludes the IPL 2025 mega auction. Thank you, ladies and gentlemen, and congratulations to all ten franchises.'],
};
/** Standard variables for a team. */
const teamVars = t => ({ _t: t, team: t.name, nick: NICK[t.id] || t.name, city: TEAM_CITY[t.id] || t.id, side: sideOf(t.id) });
/** Render a random template twice: a caption (₹ formatting) and a spoken version. */
function announce(kind, vars = {}, important = false) {
  const tpl = pickOne(LINES[kind]);
  const render = spoken => tpl.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    if (typeof v === 'number' && !['n', 'no', 'count'].includes(k)) return spoken ? (/L$/.test(k) ? fmtSay(v) : fmtSayShort(v)) : fmt(v);
    return v == null ? '' : String(v);
  });
  const atoms = hasGV() ? GVoice.pick(kind, vars) : null;
  let cap = render(false), spk = render(true);
  // ad-libs for big moments (browser voice)
  const l = G && G.lot;
  if ((kind === 'bid' || kind === 'round') && l && l.history.length >= 7 && Math.random() < 0.25) { const x = pickOne(LINES.war); cap = x + ' ' + cap; spk = x + ' ' + spk; }
  if (kind === 'sold' && vars.amtL >= 1500) { const x = pickOne(LINES.bigSold); cap += ' ' + x; spk += ' ' + x; }
  return say(cap, spk, important, atoms, kind);
}
function H3(ev, a, b, c) {
  if (typeof MP !== 'undefined' && MP.isHost()) MP.event(ev, a, b, c);
  if (typeof TV !== 'undefined' && G) { try { TV.event(ev, a, b, c); } catch (e) { console.error(e); } }
  if (!window.Hall3D || !Hall3D.ready || !G) return;
  try { Hall3D.event(ev, G, a, b, c); } catch (e) { console.error(e); }
}
function init3D() {
  const ok = window.Hall3D && Hall3D.init($('#hall3d'), G);
  $('#hall3d').classList.toggle('no3d', !ok);
  document.body.classList.toggle('has3d', !!ok);
  if (ok && UI.fx === false) Hall3D.setFX(false);
}
function say(text, spoken, important, atoms, kind) {
  $('#auc-bubble').textContent = text;
  $('#hall-caption').textContent = text;
  const p = speak(spoken || text, important, atoms, kind);
  if (G) G.lastSpeech = p;
  if (typeof MP !== 'undefined') MP.say(text, spoken, important, atoms, kind);
  return p;
}
function setCall(t) { $('#bb-call').textContent = t; if (typeof MP !== 'undefined') MP.fx('call', [t]); }

/* ---------------- modal (queued) ---------------- */
let modalChain = Promise.resolve();
function openModal({ title, html, buttons, wide }) {
  return new Promise(res => {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    const act = $('#modal-actions');
    act.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.primary ? 'primary' : 'ghost');
      el.textContent = b.label;
      el.onclick = () => {
        const v = typeof b.value === 'function' ? b.value() : b.value;
        $('#modal-wrap').hidden = true;
        res(v);
      };
      act.appendChild(el);
    }
    $('.modal').style.maxWidth = wide ? '960px' : '';
    $('#modal-wrap').hidden = false;
  });
}
function modal(opts) {
  const p = modalChain.then(() => openModal(opts));
  modalChain = p.catch(() => {});
  return p;
}
async function openRules() {
  if (!$('#modal-wrap').hidden) return;
  const was = UI.paused;
  if (G && G.phase === 'auction') setPaused(true);
  await modal({ title: 'Auction rules & regulations', html: $('#rules-tpl').innerHTML, buttons: [{ label: 'Close', value: null, primary: true }] });
  if (G && G.phase === 'auction') setPaused(was);
}

/* ---------------- screens ---------------- */
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  document.body.dataset.screen = id;
  window.scrollTo(0, 0);
}
const teamStyle = t => `--tc:${t.color};--ti:${t.ink}`;
function isDark(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 70;
}

function renderHome() {
  const grid = $('#team-grid');
  grid.innerHTML = '';
  const players = buildPlayers();
  for (const t of TEAMS) {
    const core = players.filter(p => p.retained === t.id).sort((a, b) => b.retPrice - a.retPrice).map(p => p.name).join(', ');
    const b = document.createElement('button');
    b.className = 'team-card';
    b.style.cssText = teamStyle(t);
    b.innerHTML = `<div class="tc-short">${t.id}</div><div class="tc-name">${esc(t.name)}</div><div class="tc-core">${esc(core)}</div>`;
    b.dataset.team = t.id;
    b.onclick = () => {
      if (b.classList.contains('taken')) return;
      if (MP.isGuest()) { MP.send({ t: 'pick', team: t.id }); return; }
      if (MP.isHost() && MP.locked) return;
      chosenTeam = t.id;
      $$('.team-card').forEach(x => x.classList.remove('selected'));
      b.classList.add('selected');
      $('#btn-start').disabled = false;
      $('#btn-start').textContent = `Continue as ${t.id} →`;
      MP.lobbyChanged();
    };
    grid.appendChild(b);
  }
  if (typeof decorateTeamGrid === 'function') decorateTeamGrid();
  if (typeof MP !== 'undefined') MP.render();
}

/* ---------------- retention ---------------- */
function retentionView() {
  const official = officialRetention(G.humanId, G.players);
  const isOfficial = sameSet(retPicks, official);
  const costs = isOfficial ? retPicks.map(p => p.retPrice) : retentionCosts(retPicks);
  return { official, isOfficial, costs, total: retentionDeduction(retPicks, isOfficial) };
}
function renderRetention(err) {
  const human = G.teams[G.humanId];
  const mine = G.players.filter(p => p.prev === G.humanId)
    .sort((a, b) => ((b.retained === G.humanId) - (a.retained === G.humanId)) || (b.ovr - a.ovr));
  const v = retentionView();
  const list = $('#ret-list');
  list.innerHTML = mine.map(p => {
    const i = retPicks.indexOf(p);
    const on = i >= 0;
    const tag = p.retained === G.humanId ? `<span class="badge ret">2025 RETAINED · ${fmt(p.retPrice)}</span>` : '<span class="badge">2024 squad</span>';
    return `<button class="ret-item ${on ? 'on' : ''}" data-id="${p.id}">
      <div class="ovr">${p.ovr}</div>
      <div><div class="nm">${esc(p.name)} ${tag}</div>
      <div class="mt">${ROLE_LABEL[p.role]} · ${p.country}${p.overseas ? ' · Overseas' : ''} · ${p.capped ? 'Capped' : 'Uncapped'}</div></div>
      <div class="slab">${on ? '#' + (i + 1) + ' · ' + fmt(v.costs[i]) : ''}</div></button>`;
  }).join('');
  $$('.ret-item', list).forEach(el => el.onclick = () => {
    const p = G.players[+el.dataset.id];
    const i = retPicks.indexOf(p);
    let e = null;
    if (i >= 0) retPicks.splice(i, 1);
    else {
      retPicks.push(p);
      e = validateRetention(retPicks);
      if (e) retPicks.pop();
    }
    renderRetention(e);
  });
  const capped = retPicks.filter(p => p.capped).length, unc = retPicks.length - capped;
  const left = RULES.MAX_KEEP - retPicks.length;
  $('#ret-summary').innerHTML = `
    <div class="row"><span>${human.name}</span></div>
    <div class="row"><span>Mode</span><b style="font-size:13px">${v.isOfficial ? 'Official 2025 retentions' : 'Custom retentions (slab prices)'}</b></div>
    <div class="row"><span>Retained</span><b>${retPicks.length} / 6</b></div>
    <div class="row"><span>Purse deduction</span><b>${fmt(v.total)}</b></div>
    <div class="row"><span>Auction purse</span><b style="color:var(--gold2)">${fmt(RULES.PURSE - v.total)}</b></div>
    <div class="row"><span>RTM cards</span><b>${left} <small style="color:var(--muted);font-family:var(--body)">(capped ≤${Math.min(5 - capped, left)}, uncapped ≤${Math.min(2 - unc, left)})</small></b></div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}`;
}

function confirmRetention() {
  const human = G.teams[G.humanId];
  applyRetention(human, retPicks.slice(), retentionView().isOfficial);
  for (const t of Object.values(G.teams)) if (t.id !== G.humanId) applyRetention(t, officialRetention(t.id, G.players), true);
  G.format = ($('input[name="fmt"]:checked') || {}).value || 'full';
  const pool = G.players.filter(p => !p.retainedBy);
  G.sets = buildSets(pool);
  G.accelPool = [];
  if (G.format === 'official') {
    const k = acceleratedFrom(G.sets);
    G.accelPool = G.sets.slice(k).flatMap(s => s.players);
    G.sets = G.sets.slice(0, k);
  }
  renderRetSummary();
  show('screen-retsum');
}

function renderRetSummary() {
  $('#retsum-table').innerHTML = Object.values(G.teams).map(t => `
    <div class="rs-card">
      <div class="rs-head" style="${teamStyle(t)}"><span>${t.id}${tagOf(t)}</span><span>${fmt(t.purse)}</span></div>
      <div class="rs-body">${t.squad.length ? t.squad.map(s => `<div class="r"><span>${esc(s.p.name)}${s.p.overseas ? ' ✈' : ''}${s.p.capped ? '' : ' <small style="color:var(--muted)">(U)</small>'}</span><span>${fmt(s.price)}</span></div>`).join('') : '<div class="r"><span style="color:var(--muted)">No retentions</span></div>'}</div>
      <div class="rs-foot"><span>Deducted ${fmt(tSpent(t))}</span><span>RTM cards: ${t.rtm.left}</span></div>
    </div>`).join('');
  const total = G.sets.reduce((a, s) => a + s.players.length, 0) + G.accelPool.length;
  $('#retsum-note').textContent = G.format === 'official'
    ? `Official format: ${G.sets.reduce((a, s) => a + s.players.length, 0)} players in ${G.sets.length} sets, then the accelerated auction (${G.accelPool.length} more players available for nomination).`
    : `Every player goes under the hammer: ${total} players in ${G.sets.length} sets, in official order. Unsold players can come back in the accelerated round.`;
}

/* ---------------- auction loop ---------------- */
const allTeamsFull = () => Object.values(G.teams).every(t => tCount(t) >= RULES.MAX_SQUAD);
const city = t => TEAM_CITY[t.id] || t.id;

async function runAuction() {
  G.phase = 'auction';
  renderAll();
  log('The IPL 2025 mega auction is open.', 'set');
  const count = G.sets.reduce((a, s) => a + s.players.length, 0) + G.accelPool.length;
  announce('welcome', { count }, true);
  await speechIdle(); await wait(700);
  for (G.setIdx = 0; G.setIdx < G.sets.length; G.setIdx++) {
    if (allTeamsFull()) break;
    const set = G.sets[G.setIdx];
    set.pos = 0;
    $('#set-name').textContent = `${set.code} · ${set.name}`;
    log(`— Set ${set.idx}: ${set.code} · ${set.name} (${set.players.length}) —`, 'set');
    H3('set', set);
    announce('set', { set: set.name }, true);
    scheduleRender();
    await speechIdle(); await wait(600);
    for (; set.pos < set.players.length; set.pos++) {
      if (allTeamsFull()) break;
      await runLot(set.players[set.pos], {});
    }
    G.simSet = false;
    updateSimBtn();
  }
  // accelerated rounds: keep going while any franchise is short of the 18-player minimum
  for (let round = 0; round < 6; round++) {
    if (round > 0 && !Object.values(G.teams).some(t => tCount(t) < RULES.MIN_SQUAD)) break;
    const ran = await acceleratedRound(round);
    if (!ran) break;
  }
  completeSquads();
  finish();
}
/** Every franchise must end with at least 18 players. Anyone still short is completed at base price from the
 *  players left (best fit for its needs first), within its purse and overseas limits — the purse safeguard
 *  (always keeping ₹30 L per missing player) guarantees the money is there. */
function completeSquads() {
  const left = G.players.filter(p => !p.soldTo && !p.retainedBy);
  for (const t of Object.values(G.teams)) {
    let added = 0;
    while (tCount(t) < RULES.MIN_SQUAD) {
      const pick = left.filter(p => !p.soldTo && canBid(t, p, p.base) && p.base <= t.purse - Math.max(0, RULES.MIN_SQUAD - tCount(t) - 1) * RULES.MIN_BASE)
        .sort((a, b) => (roleNeed(t, b) - roleNeed(t, a)) || (a.base - b.base) || (b.ovr - a.ovr))[0];
      if (!pick) break;
      t.squad.push({ p: pick, price: pick.base, how: 'AUC' });
      t.purse -= pick.base;
      pick.soldTo = t.id; pick.price = pick.base; pick.unsold = false;
      G.unsold = G.unsold.filter(x => x !== pick);
      G.sold.push({ p: pick, team: t.id, price: pick.base, how: 'AUC' });
      log(`SQUAD COMPLETION: ${pick.name} → ${t.id} at base ${fmt(pick.base)} (minimum 18 players)${t.human ? '  ★' : ''}`, 'sold');
      added++;
    }
    if (added) log(`${t.id} completed its squad to ${tCount(t)} players with ${added} base-price signing(s).`, 'set');
  }
}

async function runLot(p, opts) {
  G.lotNo++;
  if (typeof WikiPhotos !== 'undefined') {
    WikiPhotos.want(p);
    const set = G.sets[G.setIdx];
    if (set && set.players) WikiPhotos.prefetch(set.players.slice(set.pos + 1, set.pos + 4));
  }
  const setCode = (G.sets[G.setIdx] && G.sets[G.setIdx].code) || '';
  const lot = {
    player: p, bid: null, leader: null, bidders: new Set(), history: [],
    hype: setCode.startsWith('M') ? 1.15 : 1, fast: false, open: false, accel: !!opts.accel,
    wants: [], passed: new Set(), moments: new Set(), momentReq: null, moment: null, // human franchises
  };
  G.lot = lot;
  prepareLotValues(lot, G);
  if (!humanTeams().some(h => canBid(h, p, p.base))) lot.fast = true;
  if (!Object.values(G.teams).some(t => canBid(t, p, p.base))) lot.fast = true;

  $('#lot-no').textContent = `Lot ${G.lotNo}${p.no ? ' · Player #' + p.no : ''}`;
  renderLot(); renderBid(); renderControls(); scheduleRender();
  H3('lot', lot);
  setCall('');
  if (typeof GVoice !== 'undefined') GVoice.lookahead();
  announce(!p.capped && Math.random() < 0.6 ? 'introU' : 'intro', { _p: p, no: p.no || G.lotNo, name: p.name, role: ROLE_SAY[p.role], country: COUNTRIES[p.country] || p.country }, true);
  await speechIdle();
  await wait(lot.accel ? 400 : 700);
  lot.open = true;
  renderControls();
  announce('open', { base: p.base, baseL: p.base, name: p.name, natRole: `${NAT_ADJ[p.country] || ''} ${ROLE_SAY[p.role]}`.trim() });

  let idle = 0;
  while (true) {
    await untilUnpaused();
    if (!lot.wants.length && !lot.momentReq) await waitTick(idle === 0 ? (lot.accel ? TIMING.accelBid : TIMING.bid) : (lot.accel ? TIMING.accelCall : TIMING.call));
    // a human franchise asked for a moment: everyone waits for them
    if (lot.momentReq) { const mt = lot.momentReq; lot.momentReq = null; await humanMoment(lot, mt); }
    // human bids (this screen or friends online), first come first served
    if (lot.wants.length) {
      const ids = lot.wants; lot.wants = [];
      const ht = ids.map(id => G.teams[id]).find(t => t && t.human && lot.leader !== t.id && canBid(t, p, bidAfter(lot)));
      if (ht) { placeBid(lot, ht, lot.moment && lot.moment.team === ht.id ? 'positive' : undefined); lot.moment = null; idle = 0; continue; }
    }
    lot.moment = null;
    let ai = pickAIBidder(lot, G, idle);
    // a franchise sometimes asks for a moment to think before raising
    if (ai && !lot.fast && !G.simSet && lot.history.length >= 3 && bidAfter(lot) >= 300 && Math.random() < 0.18) {
      setCall(`${ai.id} thinking…`);
      H3('think', ai);
      announce('think', teamVars(ai));
      await speechIdle(); await wait(2200);
      H3('thinkEnd', ai);
      if (lot.wants.length || lot.momentReq) continue;
      if (lot.leader !== ai.id && canBid(ai, p, bidAfter(lot)) && (lot.val[ai.id] || 0) >= bidAfter(lot) && Math.random() < 0.8) {
        placeBid(lot, ai, 'positive'); idle = 0; continue;
      }
      ai = null;
    }
    if (ai) { placeBid(lot, ai); idle = 0; continue; }
    idle++;
    if (lot.leader == null) {
      if (idle === 1) { setCall('Any bid at base?'); announce('noBid', { base: p.base, baseL: p.base, name: p.name }); H3('call', 'base'); }
      else if (idle >= 2) break;
    } else {
      const lt = G.teams[lot.leader];
      if (idle === 1) {
        setCall('Going once…');
        const outBid = lot.history.slice().reverse().find(h => h.team !== lot.leader);
        lot.called = true;
        const next = nextBidAmount(lot.bid);
        if (outBid) announce('out', { ...teamVars(lt), amt: lot.bid, amtL: lot.bid, next, _o: G.teams[outBid.team], out: TEAM_CITY[outBid.team] || outBid.team });
        else announce('once', { ...teamVars(lt), amtL: lot.bid, next });
        H3('call', 'once');
      } else if (idle === 2) { setCall('Going twice…'); announce('last', { ...teamVars(lt), amtL: lot.bid, next: nextBidAmount(lot.bid) }); H3('call', 'twice'); }
      else break;
    }
  }
  lot.open = false;
  renderControls();
  if (lot.leader == null) await markUnsold(lot);
  else await markSold(lot, await resolveRTM(lot));
  G.lot = null;
}

function placeBid(lot, t, kind) {
  const amt = bidAfter(lot);
  const isNew = !lot.bidders.has(t.id);
  lot.bid = amt; lot.leader = t.id; lot.bidders.add(t.id);
  lot.history.push({ team: t.id, amt });
  setCall('');
  H3('bid', t, amt);
  kind = kind || (lot.history.length === 1 ? 'first'
    : isNew && lot.called ? 'late'
    : isNew && lot.history.length >= 3 ? 'fray'
    : amt % 100 === 0 && amt >= 300 && Math.random() < 0.7 ? 'round' : 'bid');
  lot.called = false;
  announce(kind, { ...teamVars(t), amt, amtL: amt, next: nextBidAmount(amt) });
  beep('bid');
  renderBid(true); renderControls(); scheduleRender();
}

async function resolveRTM(lot) {
  const p = lot.player, winner = G.teams[lot.leader];
  const prev = p.prev ? G.teams[p.prev] : null;
  const def = { team: winner, price: lot.bid, how: 'AUC' };
  if (!prev || prev.id === winner.id || !rtmAvailable(prev, p) || !canBid(prev, p, lot.bid)) return def;

  setCall('Right to Match?');
  announce('rtmAsk', { _t: prev, team: prev.name, name: p.name }, true);
  await speechIdle();
  let use;
  if (prev.human) {
    use = await askHuman(prev, {
      title: 'Right to Match?',
      html: `<p><b>${esc(p.name)}</b> played for you in 2024. The hammer has fallen at <b>${fmt(lot.bid)}</b> to <b>${esc(winner.name)}</b>.</p>
             <p>Use an RTM card? ${winner.id} then get <b>one final raise</b>, and you must match it to take him.</p>
             <p class="sub">RTM cards left: ${prev.rtm.left} (capped ${prev.rtm.capped}, uncapped ${prev.rtm.uncapped}) · Purse ${fmt(prev.purse)}</p>`,
      buttons: [{ label: 'No, let him go', value: false }, { label: 'Use RTM card', value: true, primary: true }],
    }, false);
  } else { await wait(900); use = aiWantsRTM(prev, lot); }
  if (!use) return def;

  setCall('RTM!');
  announce('rtmYes', { _t: prev, city: city(prev) }, true);
  log(`RTM: ${prev.id} use a card on ${p.name} at ${fmt(lot.bid)}`, 'rtm');
  H3('rtm', prev);
  await speechIdle(); await wait(900);

  let price = lot.bid;
  if (winner.human) {
    const opts = raiseOptions(lot.bid, winner, p);
    if (opts.length) {
      price = await askHuman(winner, {
        title: 'Your final raise',
        html: `<p>${esc(prev.name)} have used RTM on <b>${esc(p.name)}</b>.</p>
               <p>You get <b>one final raise</b>. If they don't match it, he's yours at that price. If you don't raise, he goes to ${prev.id} at ${fmt(lot.bid)}.</p>`,
        select: opts.map(o => [o, fmt(o)]),
        buttons: [{ label: `No raise (he goes at ${fmt(lot.bid)})`, value: lot.bid },
                  { label: 'Make final raise', primary: true, value: '__sel' }],
      }, lot.bid);
    }
  } else price = aiFinalRaise(winner, lot);

  let match = true;
  if (price > lot.bid) {
    announce('raise', { _t: winner, city: city(winner), amtL: price }, true);
    log(`RTM: ${winner.id} final raise to ${fmt(price)}`, 'rtm');
    lot.bid = price; lot.history.push({ team: winner.id, amt: price }); renderBid(true);
    H3('raise', winner, price);
    await speechIdle(); await wait(900);
    if (!canBid(prev, p, price)) match = false;
    else if (prev.human) {
      match = await askHuman(prev, {
        title: 'Match the final raise?',
        html: `<p>${esc(winner.name)} raised to <b>${fmt(price)}</b> for <b>${esc(p.name)}</b>.</p><p>Match it to take him with your RTM card?</p><p class="sub">Your purse: ${fmt(prev.purse)}</p>`,
        buttons: [{ label: 'Decline', value: false }, { label: `Match ${fmt(price)}`, value: true, primary: true }],
      }, false);
    } else match = aiMatch(prev, lot, price);
  } else {
    announce('noRaise', { _t: winner, city: city(winner), name: p.name, prev: prev.name });
    await speechIdle(); await wait(500);
  }

  if (match) {
    prev.rtm.left--;
    if (p.capped) prev.rtm.capped--; else prev.rtm.uncapped--;
    prev.rtm.capped = Math.min(prev.rtm.capped, prev.rtm.left);
    prev.rtm.uncapped = Math.min(prev.rtm.uncapped, prev.rtm.left);
    return { team: prev, price, how: 'RTM' };
  }
  log(`RTM: ${prev.id} decline to match ${fmt(price)}`, 'rtm');
  return { team: winner, price, how: 'AUC' };
}

function realText(p) {
  const r = p.real;
  if (!r) return '';
  if (r.how === 'UNSOLD') return 'went unsold';
  if (r.how === 'RET') return `retained by ${r.team} (${fmt(r.price)})`;
  return `${r.team} · ${fmt(r.price)}${r.how === 'RTM' ? ' (RTM)' : ''}`;
}

async function markSold(lot, res) {
  const { team, price, how } = res;
  const p = lot.player;
  team.squad.push({ p, price, how });
  team.purse -= price;
  p.soldTo = team.id; p.price = price; p.unsold = false;
  G.sold.push({ p, team: team.id, price, how });
  lot.leader = team.id; lot.bid = price;
  renderBid();
  setCall('');
  hitGavel(); beep('gavel');
  H3('sold', team, price, how);
  announce('sold', { name: p.name, ...teamVars(team), amt: price, amtL: price }, true);
  showStamp('SOLD', isDark(team.color) ? team.ink : team.color,
    `${team.id}${tagOf(team)} · ${fmt(price)}${how === 'RTM' ? ' · RTM' : ''}`, `Real 2025: ${realText(p)}`);
  log(`SOLD: ${p.name} → ${team.id} for ${fmt(price)}${how === 'RTM' ? ' (RTM)' : ''}${team.human ? '  ★' : ''}   ·  real 2025: ${realText(p)}`, 'sold');
  renderLot();
  scheduleRender();
  await speechIdle();
  await wait(lot.fast ? 300 : 1300);
  hideStamp();
}
async function markUnsold(lot) {
  const p = lot.player;
  p.unsold = true;
  if (!G.unsold.includes(p)) G.unsold.push(p);
  hitGavel(); beep('gavel');
  H3('unsold');
  announce('unsold', { name: p.name, base: p.base }, true);
  showStamp('UNSOLD', '#9aa5c9', `Base ${fmt(p.base)}`, `Real 2025: ${realText(p)}`);
  log(`UNSOLD: ${p.name} (base ${fmt(p.base)})   ·  real 2025: ${realText(p)}`, 'unsold');
  renderLot();
  scheduleRender();
  await speechIdle();
  await wait(lot.fast ? 200 : 700);
  hideStamp();
}

async function acceleratedRound(round) {
  const pool = [...new Set([...(G.accelPool || []), ...G.unsold])].filter(p => !p.soldTo);
  if (!pool.length || allTeamsFull()) return false;
  const human = G.teams[G.humanId];
  const fresh = G.format === 'official' && round === 0;
  G.simSet = false; updateSimBtn();
  $('#set-name').textContent = `Accelerated Auction${round ? ' – Round ' + (round + 1) : ''}`;
  announce('accel', {}, true);
  await speechIdle();

  const noms = new Set();
  for (const t of Object.values(G.teams)) {
    if (t.id === G.humanId) continue;
    const short = tCount(t) < RULES.MIN_SQUAD;
    const n = short ? Math.max(4, RULES.MIN_SQUAD - tCount(t) + 2) : (fresh ? Math.max(0, Math.min(10, RULES.MAX_SQUAD - tCount(t))) : 3);
    // each franchise names its own picks (skipping ones already named), so short squads get enough lots
    pool.filter(p => !noms.has(p) && canBid(t, p, p.base) && (short || roleNeed(t, p) > 0.9))
      .sort((a, b) => b.ovr - a.ovr).slice(0, n).forEach(p => noms.add(p));
  }
  if (tCount(human) < RULES.MAX_SQUAD) {
    const sorted = pool.slice().sort((a, b) => b.ovr - a.ovr);
    const picks = await modal({
      title: `Accelerated auction — your nominations${round ? ' (round ' + (round + 1) + ')' : ''}`,
      wide: true,
      html: `<p>Tick the players you want put under the hammer. Greyed names have already been nominated by the AI franchises.</p>
             <div class="pick-list">${sorted.map(p => `<label><input type="checkbox" value="${p.id}" ${noms.has(p) ? 'checked disabled' : ''}>
               <span>${esc(p.name)} <span style="color:var(--muted)">· ${p.role} · ${p.ovr} · ${fmt(p.base)}${p.overseas ? ' · ✈' : ''}</span></span></label>`).join('')}</div>`,
      buttons: [{ label: 'Start accelerated round', primary: true, value: () => $$('#modal-body input:checked:not(:disabled)').map(i => +i.value) }],
    });
    picks.forEach(id => noms.add(G.players[id]));
  }
  if (fresh) G.accelPool = [];
  const list = [...noms].sort((a, b) => (a.no || 0) - (b.no || 0));
  if (!list.length) return false;
  const set = { code: 'ACC', idx: G.sets.length + 1, name: `Accelerated Auction${round ? ' – Round ' + (round + 1) : ''}`, players: list, pos: 0 };
  G.sets.push(set);
  G.setIdx = G.sets.length - 1;
  log(`— ${set.name} (${list.length} players) —`, 'set');
  H3('set', set);
  for (; set.pos < list.length; set.pos++) {
    if (allTeamsFull()) break;
    const p = list[set.pos];
    G.unsold = G.unsold.filter(x => x !== p);
    await runLot(p, { accel: true });
  }
  // anything in the fresh pool that was never nominated counts as unsold
  if (fresh) for (const p of pool) if (!p.soldTo && !G.unsold.includes(p) && !list.includes(p)) G.unsold.push(p);
  G.simSet = false; updateSimBtn();
  return true;
}

function finish() {
  G.phase = 'done';
  announce('end', {}, true);
  renderResults();
  show('screen-results');
  if (typeof MP !== 'undefined') MP.end();
}

/* ---------------- rendering: auction ---------------- */
function initials(name) {
  const parts = name.replace(/[^A-Za-z' -]/g, '').split(/[\s-]+/).filter(Boolean);
  return ((parts[0] || '')[0] + ((parts.length > 1 ? parts[parts.length - 1] : parts[0] || ' ')[0] || '')).toUpperCase();
}
function renderLot() {
  const lot = G.lot; if (!lot) return;
  const p = lot.player;
  $('#pc-avatar').innerHTML = `<img src="${avatarSrc(p)}" alt="">${Photos.has(p) ? '' : '<span class="pc-ph-hint">no photo</span>'}`;
  const tags = [
    `<span class="tag ${p.overseas ? 'os' : ''}">${p.overseas ? '✈ OVERSEAS' : 'INDIAN'}</span>`,
    `<span class="tag ${p.capped ? '' : 'unc'}">${p.capped ? 'CAPPED' : 'UNCAPPED'}</span>`,
  ];
  if (lot.hype > 1) tags.unshift('<span class="tag mq">★ MARQUEE</span>');
  $('#pc-tags').innerHTML = tags.join('');
  $('#pc-name').textContent = p.name;
  $('#pc-meta').textContent = `${COUNTRIES[p.country] || p.country} · ${ROLE_LABEL[p.role]}${p.style ? ' · ' + p.style : ''}`;
  const bar = (label, v) => `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${v}%"></i></div><b>${v}</b></div>`;
  $('#pc-stats').innerHTML = bar('Batting', p.bat) + bar('Bowling', p.bowl) + bar('Overall', p.ovr);
  $('#pc-base').textContent = fmt(p.base);
  const prev = p.prev ? G.teams[p.prev] : null;
  const done = p.soldTo || p.unsold;
  $('#pc-prev').innerHTML = (prev
    ? `2024 team: <b style="color:var(--text)">${esc(prev.name)}</b>${rtmAvailable(prev, p) ? ` · <span style="color:#9fd0ff">RTM possible (${prev.rtm.left} card${prev.rtm.left === 1 ? '' : 's'})</span>` : ''}`
    : '2024 team: not with any franchise')
    + `<br>${p.no ? `Official list: player #${p.no} · set ${esc(p.set)}` : 'Released from 2025 retentions'}`
    + (done ? `<br><span style="color:var(--gold2)">Real 2025 auction: ${esc(realText(p))}</span>` : '');
}
function renderBid(bump) {
  if (typeof MP !== 'undefined') MP.dirty();
  const lot = G.lot;
  const amtEl = $('#bb-amount');
  if (!lot) { amtEl.textContent = '—'; return; }
  $('.bb-label').textContent = lot.bid == null ? 'Base price' : 'Current bid';
  amtEl.textContent = fmt(lot.bid == null ? lot.player.base : lot.bid);
  if (bump) { amtEl.classList.remove('bump'); void amtEl.offsetWidth; amtEl.classList.add('bump'); }
  const pad = $('#bb-paddle');
  if (lot.leader) {
    const t = G.teams[lot.leader];
    pad.style.background = t.color; pad.style.color = t.ink; pad.textContent = t.id;
    pad.classList.remove('up'); void pad.offsetWidth; pad.classList.add('up');
    $('#bb-leader-name').textContent = t.name + tagOf(t);
  } else {
    pad.style.background = '#333'; pad.textContent = '';
    $('#bb-leader-name').textContent = 'No bids yet';
  }
}
function renderControls() {
  renderControlsInner();
  const a = $('#btn-bid'), b = $('#btn-bid-3d');
  b.disabled = a.disabled; b.textContent = a.textContent;
  const m = $('#btn-moment'), m3 = $('#btn-moment-3d');
  if (m && m3) { m3.disabled = m.disabled; m3.classList.toggle('active', m.classList.contains('active')); }
}
function renderControlsInner() {
  const btn = $('#btn-bid'), pass = $('#btn-pass'), reason = $('#block-reason');
  const human = G.teams[G.humanId];
  const lot = G.lot;
  $('#my-strip').innerHTML = `
    <div><small>Purse</small><b>${fmt(human.purse)}</b></div>
    <div><small>Max bid</small><b>${fmt(Math.max(0, maxSpend(human)))}</b></div>
    <div><small>Squad</small><b>${tCount(human)}/25</b></div>
    <div><small>Overseas</small><b>${tOverseas(human)}/8</b></div>`;
  const mb = $('#btn-moment');
  if (mb) {
    const used = lot && lot.moments && lot.moments.has(human.id);
    mb.disabled = !lot || !lot.open || G.simSet || used || !!lot.moment || lot.leader === human.id || !canBid(human, lot.player, bidAfter(lot));
    mb.textContent = lot && lot.moment ? (lot.moment.team === human.id ? `⏱ Bid in ${Math.max(0, Math.ceil((lot.moment.until - Date.now()) / 1000))}s or you're out` : `⏱ ${lot.moment.team} moment…`) : used ? '⏱ Moment used' : '⏱ Need a moment';
    mb.classList.toggle('active', !!(lot && lot.moment && lot.moment.team === human.id));
  }
  if (!lot || !lot.open || G.simSet) {
    btn.disabled = true; pass.disabled = true; btn.textContent = 'BID';
    reason.textContent = G.simSet ? 'Simulating the rest of this set…' : '';
    return;
  }
  const amt = bidAfter(lot);
  const passedMe = lot.passed && lot.passed.has(human.id);
  if (passedMe) {
    btn.disabled = true; btn.textContent = 'PASSED';
    reason.textContent = "You're out of this player. Bidding carries on between the other franchises.";
  } else if (lot.leader === human.id) {
    btn.disabled = true;
    btn.textContent = `YOU LEAD · ${fmt(lot.bid)}`;
    reason.textContent = 'You hold the highest bid.';
  } else {
    const why = bidBlockReason(human, lot.player, amt);
    btn.disabled = !!why;
    btn.textContent = `BID ${fmt(amt)}`;
    reason.textContent = why || (lot.fast ? 'Fast-forwarding…' : 'Tip: press Space to bid');
  }
  pass.disabled = lot.fast || passedMe || lot.leader === human.id;
  pass.textContent = passedMe ? 'Not interested ✓' : 'Not interested';
  if (mb && passedMe) mb.disabled = true;
}
function renderTeams() {
  const lot = G.lot;
  $('#teams-list').innerHTML = Object.values(G.teams).map(t => {
    const lead = lot && lot.leader === t.id;
    const out = lot && !canBid(t, lot.player, bidAfter(lot));
    return `<div class="trow ${lead ? 'lead' : ''} ${t.id === G.humanId ? 'me' : t.human ? 'friend' : ''} ${out ? 'out' : ''}" style="${teamStyle(t)}">
      <div class="tbadge">${t.id}</div>
      <div><div class="tpurse">${fmt(t.purse)}</div><div class="tmeta">${labelOf(t)}max bid ${fmt(Math.max(0, maxSpend(t)))}</div></div>
      <div class="tright"><b>${tCount(t)}</b>/25 · ✈ <b>${tOverseas(t)}</b>/8<br>RTM <b>${t.rtm.left}</b></div>
    </div>`;
  }).join('');
}

function squadTable(t, xi) {
  if (!t.squad.length) return '<p style="color:var(--muted)">No players yet.</p>';
  const rows = t.squad.slice().sort((a, b) => b.p.ovr - a.p.ovr).map(s => `
    <tr><td>${xi && xi.includes(s.p) ? '⭐ ' : ''}${esc(s.p.name)}${s.p.overseas ? ' ✈' : ''}${s.how === 'RET' ? '<span class="badge ret">RET</span>' : s.how === 'RTM' ? '<span class="badge rtm">RTM</span>' : ''}</td>
    <td>${s.p.role}</td><td class="num">${s.p.ovr}</td><td class="num">${fmt(s.price)}</td></tr>`).join('');
  return `<table class="tbl"><thead><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Price</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function renderTab() {
  if (!G) return;
  const body = $('#tab-body');
  const human = G.teams[G.humanId];
  switch (UI.tab) {
    case 'log':
      body.innerHTML = G.log.map(l => `<div class="log-line ${l.cls}"><time>Lot ${l.t}</time><span>${esc(l.text)}</span></div>`).join('') || '<p style="color:var(--muted)">Nothing yet.</p>';
      break;
    case 'mine': {
      const roles = ROLE_ORDER.map(r => `${ROLE_LABEL[r]}s: <b>${tRole(human, r)}</b>`).join(' · ');
      body.innerHTML = `<p class="sub" style="margin-top:0">${roles}</p>` + squadTable(human);
      break;
    }
    case 'upcoming': {
      const set = G.sets[G.setIdx];
      const up = set ? set.players.slice((set.pos || 0) + 1) : [];
      const nextSet = G.sets[G.setIdx + 1];
      body.innerHTML = (up.length ? `<table class="tbl"><thead><tr><th>Player</th><th>Role</th><th>Country</th><th class="num">OVR</th><th class="num">Base</th></tr></thead><tbody>${up.map(p => `<tr><td>${esc(p.name)}</td><td>${p.role}</td><td>${p.country}</td><td class="num">${p.ovr}</td><td class="num">${fmt(p.base)}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">This is the last player in the set.</p>')
        + (nextSet ? `<p class="sub">Next set: <b>${esc(nextSet.name)}</b></p>` : '');
      break;
    }
    case 'sold':
      body.innerHTML = G.sold.length ? `<table class="tbl"><thead><tr><th>Player</th><th>Team</th><th>Role</th><th class="num">Price</th></tr></thead><tbody>${G.sold.slice().reverse().map(s => `<tr><td>${esc(s.p.name)}${s.how === 'RTM' ? '<span class="badge rtm">RTM</span>' : ''}</td><td>${s.team}</td><td>${s.p.role}</td><td class="num">${fmt(s.price)}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No sales yet.</p>';
      break;
    case 'unsold':
      body.innerHTML = G.unsold.length ? `<table class="tbl"><thead><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Base</th></tr></thead><tbody>${G.unsold.map(p => `<tr><td>${esc(p.name)}</td><td>${p.role}</td><td class="num">${p.ovr}</td><td class="num">${fmt(p.base)}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No unsold players yet.</p>';
      break;
    case 'all':
      body.innerHTML = `<div class="squad-grid">${Object.values(G.teams).map(t => `<div><div class="rs-head" style="${teamStyle(t)};border-radius:8px"><span>${t.id}</span><span>${fmt(t.purse)}</span></div>${squadTable(t)}</div>`).join('')}</div>`;
      break;
  }
}
let rafPending = false;
function scheduleRender() {
  if (typeof MP !== 'undefined') MP.dirty();
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; renderTeams(); renderTab(); renderControls(); H3('purses'); });
}
function renderAll() { renderTeams(); renderTab(); renderControls(); }
function log(text, cls = '') {
  G.log.unshift({ t: G.lotNo, text, cls });
  if (G.log.length > 500) G.log.pop();
  scheduleRender();
}
function showStamp(text, color, sub, sub2) {
  if (G.simSet) return;
  if (typeof MP !== 'undefined') MP.fx('stamp', [text, color, sub, sub2]);
  const s = $('#stamp');
  s.innerHTML = `<div class="st" style="color:${color}">${text}</div><div class="st-sub">${esc(sub)}</div>${sub2 ? `<div class="st-sub" style="font-size:14px;color:var(--muted);margin-top:6px">${esc(sub2)}</div>` : ''}`;
  s.classList.add('show');
}
function hideStamp() { $('#stamp').classList.remove('show'); if (typeof MP !== 'undefined') MP.fx('unstamp'); }
function hitGavel() {
  if (G.simSet) return;
  if (typeof MP !== 'undefined') MP.fx('gavel');
  const g = $('#gavel');
  g.classList.remove('hit'); void g.getBoundingClientRect(); g.classList.add('hit');
}
function updateSimBtn() {
  const b = $('#btn-simset');
  b.classList.toggle('active', !!(G && G.simSet));
  b.textContent = G && G.simSet ? '⏭ Simulating…' : '⏭ Sim rest of set';
}

/* ---------------- results ---------------- */
function renderResults() {
  const ranked = Object.values(G.teams).map(t => ({ t, s: teamStrength(t), xi: bestXI(t) })).sort((a, b) => b.s - a.s);
  const rows = ranked.map((r, i) => {
    const t = r.t, short = tCount(t) < RULES.MIN_SQUAD;
    return `<tr class="${t.id === G.humanId ? 'me' : t.human ? 'friend' : ''}"><td>#${i + 1}</td>
      <td class="team"><span class="paddle" style="background:${t.color};color:${t.ink};width:28px;height:28px;margin-right:8px">${t.id}</span>${esc(t.name)}${tagOf(t)}</td>
      <td class="num"><b>${r.s}</b></td><td class="num">${tCount(t)}</td><td class="num">${tOverseas(t)}</td>
      <td class="num">${fmt(tSpent(t))}</td><td class="num">${fmt(t.purse)}</td>
      <td>${short ? '<span class="flag-bad">Below 18-player minimum</span>' : 'Valid squad'}</td></tr>`;
  }).join('');
  const top = G.sold.slice().sort((a, b) => b.price - a.price).slice(0, 10);
  // your squad vs. the real 2025 squad of your franchise
  const me = G.teams[G.humanId];
  const realSquad = G.players.filter(p => p.real && p.real.team === me.id).sort((a, b) => b.real.price - a.real.price);
  const realTeam = { squad: realSquad.map(p => ({ p })) };
  const realStr = teamStrength(realTeam);
  const realSpent = realSquad.reduce((a, p) => a + p.real.price, 0);
  const cmp = `
    <h3 style="margin-top:20px">You vs the real ${esc(me.name)} (2025)</h3>
    <div class="squad-grid">
      <div class="panel"><div class="rs-head" style="${teamStyle(me)};border-radius:8px;margin-bottom:8px"><span>YOUR SQUAD · ${tCount(me)}</span><span>Strength ${teamStrength(me)}</span></div>${squadTable(me, bestXI(me))}</div>
      <div class="panel"><div class="rs-head" style="background:#2a3355;color:#fff;border-radius:8px;margin-bottom:8px"><span>REAL 2025 · ${realSquad.length} · ${fmt(realSpent)}</span><span>Strength ${realStr}</span></div>
        <table class="tbl"><thead><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Price</th></tr></thead><tbody>
        ${realSquad.map(p => `<tr><td>${esc(p.name)}${p.overseas ? ' ✈' : ''}${p.real.how === 'RET' ? '<span class="badge ret">RET</span>' : p.real.how === 'RTM' ? '<span class="badge rtm">RTM</span>' : ''}${me.squad.some(s => s.p === p) ? ' <span class="badge" style="background:#1f6b45">also yours</span>' : ''}</td><td>${p.role}</td><td class="num">${p.ovr}</td><td class="num">${fmt(p.real.price)}</td></tr>`).join('')}
        </tbody></table></div>
    </div>`;
  $('#results-body').innerHTML = `
    <div class="panel"><table class="tbl rank-table"><thead><tr><th>Rank</th><th>Franchise</th><th class="num">Strength</th><th class="num">Squad</th><th class="num">✈</th><th class="num">Spent</th><th class="num">Purse left</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${cmp}
    <h3 style="margin-top:20px">Top 10 buys</h3>
    <div class="panel"><table class="tbl"><thead><tr><th>Player</th><th>Team</th><th class="num">Price</th></tr></thead><tbody>${top.map(s => `<tr><td>${esc(s.p.name)}${s.how === 'RTM' ? '<span class="badge rtm">RTM</span>' : ''}</td><td>${s.team}</td><td class="num">${fmt(s.price)}</td></tr>`).join('')}</tbody></table></div>
    <h3 style="margin-top:20px">Squads <span style="font-size:13px;color:var(--muted);font-family:var(--body)">⭐ = best XI</span></h3>
    <div class="squad-grid">${ranked.map(r => `<div class="panel"><div class="rs-head" style="${teamStyle(r.t)};border-radius:8px;margin-bottom:8px"><span>${r.t.id}${tagOf(r.t)}</span><span>${r.s}</span></div>${squadTable(r.t, r.xi)}</div>`).join('')}</div>`;
}
function mySquadText() {
  const t = G.teams[G.humanId];
  const lines = t.squad.slice().sort((a, b) => b.p.ovr - a.p.ovr)
    .map(s => `${s.p.name}${s.p.overseas ? ' (OS)' : ''} – ${ROLE_LABEL[s.p.role]} – ${fmt(s.price)}${s.how !== 'AUC' ? ' [' + s.how + ']' : ''}`);
  return `${t.name} – Mega Auction squad (${tCount(t)} players, ${fmt(t.purse)} left)\n` + lines.join('\n');
}

/* ---------------- wiring ---------------- */
/* ---- human franchises: bids, passes and "need a moment" ----
 * requestX(teamId) run on the auction host (single player, or the multiplayer host);
 * the buttons below call them directly, or send the request to the host when online as a guest. */
const humanTeams = () => Object.values(G.teams).filter(t => t.human);
const MOMENT_MS = 15000;
function requestBid(id) {
  const lot = G && G.lot, t = G && G.teams[id];
  if (!lot || !lot.open || G.simSet || !t || !t.human) return;
  if (lot.leader === id || lot.passed.has(id) || !canBid(t, lot.player, bidAfter(lot))) return;   // "Not interested" is final for this player
  if (!lot.wants.includes(id)) lot.wants.push(id);
  if (tickCtl) tickCtl('h');
}
function requestPass(id) {
  const lot = G && G.lot;
  if (!lot || !lot.open || lot.leader === id) return;    // you can't walk away from your own highest bid
  lot.passed.add(id);
  lot.wants = lot.wants.filter(w => w !== id);
  // no fast-forward (that made the AI price shoot up in a blink); just a brisker pace once every human is out
  if (humanTeams().every(h => lot.passed.has(h.id) || !canBid(h, lot.player, bidAfter(lot)))) lot.brisk = true;
  renderControls(); if (typeof MP !== 'undefined') MP.dirty();
}
/** A human franchise asks for a moment to think (once per player). */
function requestMoment(id) {
  const lot = G && G.lot, t = G && G.teams[id];
  if (!lot || !lot.open || G.simSet || !t || !t.human) return;
  if (lot.moments.has(id) || lot.passed.has(id) || lot.moment || lot.momentReq || lot.leader === id || !canBid(t, lot.player, bidAfter(lot))) return;
  lot.moments.add(id); lot.fast = false;
  lot.momentReq = t;
  if (tickCtl) tickCtl('m');
}
async function humanMoment(lot, t) {
  lot.moment = { team: t.id, until: Date.now() + MOMENT_MS };
  H3('think', t);
  announce('think', teamVars(t), true);
  log(`${t.id} asked for a moment to think.`, 'set');
  scheduleRender();
  while (Date.now() < lot.moment.until) {
    if (lot.wants.length || lot.passed.has(t.id) || !lot.open || G.simSet) break;
    if (UI.paused) { const s = Date.now(); await untilUnpaused(); lot.moment.until += Date.now() - s; }
    setCall(`${t.id} thinking… ${Math.ceil((lot.moment.until - Date.now()) / 1000)}s`);
    renderControls();
    await sleepRaw(250);
  }
  setCall('');
  H3('thinkEnd', t);
  // rule: a team that asks for a moment must bid before it runs out; if time is up without a bid, it is out of this player
  const expired = Date.now() >= lot.moment.until;
  if (expired && lot.open && !G.simSet && !lot.wants.includes(t.id) && !lot.passed.has(t.id)) {
    requestPass(t.id);
    announce('noComeback', teamVars(t));
    log(`${t.id} took a moment but didn't bid in time: out of this player.`, 'set');
  }
  if (!lot.wants.length) lot.moment = null;
  scheduleRender();
}
function humanBid() {
  const lot = G && G.lot;
  if (!lot || !lot.open || G.simSet) return;
  const human = G.teams[G.humanId];
  if (lot.leader === human.id || (lot.passed && lot.passed.has(human.id)) || !canBid(human, lot.player, bidAfter(lot))) return;
  if (MP.isGuest()) { MP.send({ t: 'bid' }); $('#btn-bid').classList.add('sent'); setTimeout(() => $('#btn-bid').classList.remove('sent'), 400); return; }
  requestBid(human.id);
}
function humanPass() {
  const lot = G && G.lot;
  if (!lot || !lot.open || lot.leader === G.humanId) return;
  if (MP.isGuest()) { MP.send({ t: 'pass' }); lot.passed.add(G.humanId); renderControls(); return; }
  requestPass(G.humanId);
}
function humanMomentAsk() {
  if (!G || !G.lot) return;
  if (MP.isGuest()) { MP.send({ t: 'moment' }); return; }
  requestMoment(G.humanId);
}
/** Ask a human franchise a question: a modal here, or on a friend's screen when online. */
function askHuman(t, spec, def) {
  if (t.id !== G.humanId) return MP.ask(t.id, spec, def);
  const sel = spec.select ? `<p><select class="sel" id="raise-sel">${spec.select.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></p>` : '';
  return modal({ title: spec.title, html: spec.html + sel, buttons: spec.buttons.map(b => ({ label: b.label, primary: b.primary, value: b.value === '__sel' ? () => +$('#raise-sel').value : b.value })) });
}
/** " (YOU)" for this screen's franchise, " (Rahul)" for a friend's. */
const tagOf = t => !G ? '' : t.id === G.humanId ? ' (YOU)' : t.human && G.names && G.names[t.id] ? ` (${G.names[t.id]})` : '';
const labelOf = t => !G ? '' : t.id === G.humanId ? 'YOU · ' : t.human && G.names && G.names[t.id] ? `${esc(G.names[t.id])} · ` : '';

document.addEventListener('click', e => {
  const a = e.target.closest('[data-action="rules"]');
  if (a) openRules();
});
/* ---- home: solo vs online ---- */
function openTeamScreen(mode) {
  UI.mode = mode;
  if (mode === 'solo' && MP.role) MP.leave(true);
  chosenTeam = null;
  $('#btn-start').disabled = true;
  $('#btn-start').textContent = 'Continue →';
  $('#team-eyebrow').textContent = mode === 'solo' ? 'Solo · you vs 9 AI franchises' : 'Online · play with friends';
  $('#team-title').textContent = mode === 'solo' ? 'Choose your franchise' : 'Online room';
  renderHome();
  show('screen-team');
}
$('#mode-solo').onclick = () => openTeamScreen('solo');
$('#mode-online').onclick = () => openTeamScreen('online');
$('#btn-back-home').onclick = () => { if (MP.role) MP.leave(true); UI.mode = null; show('screen-home'); };
$('#home-settings').onclick = () => NAV.settings();
$('#btn-start').onclick = () => {
  G = createState(chosenTeam);
  if (MP.isHost()) { MP.lock(); MP.applyHumans(G); }
  retPicks = officialRetention(G.humanId, G.players);
  renderRetention();
  show('screen-retain');
};
$('#btn-ret-clear').onclick = () => { retPicks = []; renderRetention(); };
$('#btn-ret-official').onclick = () => { retPicks = officialRetention(G.humanId, G.players); renderRetention(); };
$('#btn-ret-confirm').onclick = confirmRetention;
$('#btn-enter').onclick = () => {
  show('screen-auction'); init3D();
  Music.on = UI.music !== false; Music.vol = UI.musicVol == null ? 0.5 : UI.musicVol;
  if (Music.on) Music.start(); else Music.ensure();
  if (MP.isHost()) MP.start();
  runAuction();
};
$('#btn-bid').onclick = humanBid;
$('#btn-bid-3d').onclick = humanBid;
$$('#cam-modes .chip[data-cam]').forEach(b => b.onclick = () => {
  const all = $$('#cam-modes .chip[data-cam]');
  const target = b.classList.contains('active') ? all[(all.indexOf(b) + 1) % all.length] : b;
  all.forEach(x => x.classList.toggle('active', x === target));
  if (window.Hall3D && Hall3D.ready) Hall3D.setMode(target.dataset.cam);
});
$('#btn-fx').onclick = () => {
  if (!window.Hall3D || !Hall3D.ready) return;
  const on = Hall3D.setFX(!$('#btn-fx').classList.contains('active'));
  $('#btn-fx').classList.toggle('active', on);
  $('#btn-fx').textContent = on ? '✨ Effects on' : '✨ Effects off';
};
$('#btn-pass').onclick = humanPass;
$('#btn-moment').onclick = humanMomentAsk;
$('#btn-moment-3d').onclick = humanMomentAsk;
$('#btn-pause').onclick = () => setPaused(!UI.paused);
$$('#speed-group .chip').forEach(b => b.onclick = () => {
  UI.speed = +b.dataset.speed;
  $$('#speed-group .chip').forEach(x => x.classList.toggle('active', x === b));
  $('#btn-speed').textContent = `⏩ ${UI.speed}×`;
  $('#btn-speed').classList.toggle('active', UI.speed > 1);
});
$('#btn-speed').onclick = () => {
  const order = [1, 2, 4], n = order[(order.indexOf(UI.speed) + 1) % order.length];
  $(`#speed-group .chip[data-speed="${n}"]`).click();
};
$('#btn-voice').onclick = () => {
  UI.voice = !UI.voice;
  $('#btn-voice').textContent = UI.voice ? '🔊 Voice on' : '🔈 Voice off';
  $('#btn-voice').classList.toggle('active', UI.voice);
  if (!UI.voice) stopSpeech();
};
$('#btn-sound').onclick = () => {
  UI.sound = !UI.sound;
  $('#btn-sound').textContent = UI.sound ? '🔔 Sound on' : '🔕 Sound off';
};
$('#btn-simset').onclick = () => {
  if (!G || G.phase !== 'auction') return;
  G.simSet = !G.simSet;
  if (G.simSet) stopSpeech();
  if (tickCtl) tickCtl('s');
  updateSimBtn(); renderControls();
};
$$('#tabs .tab').forEach(b => b.onclick = () => {
  UI.tab = b.dataset.tab;
  $$('#tabs .tab').forEach(x => x.classList.toggle('active', x === b));
  renderTab();
});
$('#btn-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(mySquadText()); $('#btn-copy').textContent = 'Copied ✓'; }
  catch (e) { await modal({ title: 'Your squad', html: `<pre style="white-space:pre-wrap">${esc(mySquadText())}</pre>`, buttons: [{ label: 'Close', value: null, primary: true }] }); }
};
$('#btn-restart').onclick = () => location.reload();
document.addEventListener('keydown', e => {
  if ((e.code !== 'Space' && e.code !== 'KeyT') || !$('#modal-wrap').hidden || !$('#sheet-wrap').hidden) return;
  if (!$('#screen-auction').classList.contains('active')) return;
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  e.preventDefault();
  if (e.code === 'KeyT') humanMomentAsk(); else humanBid();
});

renderHome();
