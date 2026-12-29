'use strict';
/* ============================================================
 * Player portraits.
 *  - Photos: the player imports their own image files (Menu → Player photos).
 *    Files are matched to players by file name (e.g. "rishabh-pant.jpg"),
 *    cropped to a square, and stored in this browser (IndexedDB).
 *    No photos ship with the game – they are copyrighted.
 *  - Otherwise: a generated portrait card – a silhouette in the colours of the
 *    player's 2024 franchise (or national colours), with initials and country.
 * ============================================================ */

const slugOf = name => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const looseKey = s => slugOf(s).replace(/-/g, '');

const NATION_COL = {
  IND: ['#1c5fd1', '#ff9933'], AUS: ['#f4c21b', '#0b6b3a'], ENG: ['#1d3c8f', '#d5203b'], SA: ['#0b7a3e', '#f6c324'],
  NZ: ['#121212', '#c9c9c9'], WI: ['#7b1e2b', '#f2b134'], SL: ['#1a3f91', '#f4c21b'], AFG: ['#1a58b8', '#d32f2f'],
  BAN: ['#0b6b3a', '#d32f2f'], ZIM: ['#d32f2f', '#f4c21b'], IRE: ['#0b7a3e', '#ffffff'], SCO: ['#1d3c8f', '#ffffff'], USA: ['#1d3c8f', '#d32f2f'],
};

const Photos = {
  map: new Map(),       // slug -> dataURL
  remote: new Set(),    // slugs whose photo came from Wikipedia (not stored)
  imgs: new Map(),      // slug -> HTMLImageElement (decoded)
  db: null,
  listeners: [],
  async init() {
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('ipl-auction-game', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('photos');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const all = await this._tx('readonly', s => new Promise(res => {
        const out = []; const c = s.openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } else res(out); };
        c.onerror = () => res(out);
      }));
      for (const [k, v] of all) this._set(k, v);
      this._emit();
    } catch (e) { /* storage blocked: photos simply stay unavailable */ }
  },
  _tx(mode, fn) { const t = this.db.transaction('photos', mode); return fn(t.objectStore('photos')); },
  /** a Wikipedia photo (kept in memory only); never replaces your own photo */
  setRemote(slug, data) {
    if (this.map.has(slug) && !this.remote.has(slug)) return;
    this.remote.add(slug); this._set(slug, data);
  },
  isRemote(p) { return this.remote.has(slugOf(p.name)); },
  _set(slug, data) {
    this.map.set(slug, data);
    const img = new Image();
    img.onload = () => { this.imgs.set(slug, img); this._emit(slug); };
    img.src = data;
  },
  async put(slug, data) {
    this.remote.delete(slug);
    this._set(slug, data);
    if (this.db) await this._tx('readwrite', s => new Promise(res => { const r = s.put(data, slug); r.onsuccess = r.onerror = res; }));
  },
  async remove(slug) {
    this.map.delete(slug); this.imgs.delete(slug); this.remote.delete(slug);
    if (this.db) await this._tx('readwrite', s => new Promise(res => { const r = s.delete(slug); r.onsuccess = r.onerror = res; }));
    this._emit(slug);
  },
  async clear() {
    this.map.clear(); this.imgs.clear(); this.remote.clear();
    if (this.db) await this._tx('readwrite', s => new Promise(res => { const r = s.clear(); r.onsuccess = r.onerror = res; }));
    this._emit();
  },
  onChange(f) { this.listeners.push(f); },
  _emit(slug) { this.listeners.forEach(f => { try { f(slug); } catch (e) { /* ignore */ } }); },
  has(p) { return this.map.has(slugOf(p.name)); },
  url(p) { return this.map.get(slugOf(p.name)) || null; },
  img(p) { return this.imgs.get(slugOf(p.name)) || null; },
};

/** Crop an image file to a 360px square (face-biased: upper part) and return a JPEG data URL. */
function fileToSquare(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const S = 360, c = document.createElement('canvas'); c.width = c.height = S;
        const x = c.getContext('2d');
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = img.height > img.width ? Math.max(0, (img.height - side) * 0.15) : 0;
        x.drawImage(img, sx, sy, side, side, 0, 0, S, S);
        res(c.toDataURL('image/jpeg', 0.88));
      };
      img.onerror = rej;
      img.src = fr.result;
    };
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}

/** Import many files; returns {matched:[names], unmatched:[file names]}. */
async function importPhotoFiles(files, players) {
  const index = new Map();
  for (const p of players) { index.set(slugOf(p.name), p); index.set(looseKey(p.name), p); }
  const matched = [], unmatched = [];
  for (const f of files) {
    if (!/^image\//.test(f.type)) continue;
    const base = f.name.replace(/\.[^.]+$/, '');
    const p = index.get(slugOf(base)) || index.get(looseKey(base));
    if (!p) { unmatched.push(f.name); continue; }
    try { await Photos.put(slugOf(p.name), await fileToSquare(f)); matched.push(p.name); }
    catch (e) { unmatched.push(f.name); }
  }
  return { matched, unmatched };
}

/* ---------------- generated portrait ---------------- */
const avatarCache = new Map();
function teamOf(id) { return (typeof TEAMS !== 'undefined' && TEAMS.find(t => t.id === id)) || null; }
function shadeHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.min(255, Math.round(c + (amt < 0 ? c * amt : (255 - c) * amt))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function initialsOf(name) {
  const p = name.replace(/[^A-Za-z' -]/g, '').split(/[\s-]+/).filter(Boolean);
  return ((p[0] || ' ')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
/** Canvas portrait (cached). size = canvas px. */
function portraitCanvas(p, size = 320) {
  const key = p.id + ':' + size;
  if (avatarCache.has(key)) return avatarCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const s = size;
  const team = teamOf(p.prev);
  const [nc1, nc2] = NATION_COL[p.country] || ['#2c3b78', '#e8b64c'];
  const jersey = team ? team.color : nc1;
  const trim = team ? (team.ink === '#FFFFFF' ? '#ffffff' : team.ink) : nc2;
  // background: stadium glow
  const bg = x.createRadialGradient(s * 0.5, s * 0.25, s * 0.05, s * 0.5, s * 0.5, s * 0.75);
  bg.addColorStop(0, shadeHex(jersey, 0.35)); bg.addColorStop(0.55, shadeHex(jersey, -0.55)); bg.addColorStop(1, '#05070f');
  x.fillStyle = bg; x.fillRect(0, 0, s, s);
  // floodlight streaks
  x.globalAlpha = 0.12; x.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(s * (0.1 + i * 0.2), 0); x.lineTo(s * (0.18 + i * 0.2), 0); x.lineTo(s * (0.5 + (i - 2) * 0.05), s); x.closePath(); x.fill(); }
  x.globalAlpha = 1;
  // shoulders / jersey
  const top = s * 0.66;
  x.beginPath();
  x.moveTo(s * 0.06, s); x.bezierCurveTo(s * 0.08, top + s * 0.02, s * 0.22, top - s * 0.02, s * 0.36, top - s * 0.04);
  x.lineTo(s * 0.64, top - s * 0.04);
  x.bezierCurveTo(s * 0.78, top - s * 0.02, s * 0.92, top + s * 0.02, s * 0.94, s); x.closePath();
  const jg = x.createLinearGradient(0, top, 0, s);
  jg.addColorStop(0, shadeHex(jersey, 0.15)); jg.addColorStop(1, shadeHex(jersey, -0.35));
  x.fillStyle = jg; x.fill();
  // collar
  x.beginPath(); x.moveTo(s * 0.4, top - s * 0.04); x.lineTo(s * 0.5, top + s * 0.08); x.lineTo(s * 0.6, top - s * 0.04);
  x.lineWidth = s * 0.025; x.strokeStyle = trim; x.stroke();
  // neck
  const skin = x.createLinearGradient(s * 0.42, 0, s * 0.58, 0);
  skin.addColorStop(0, '#1d2131'); skin.addColorStop(0.5, '#2b3046'); skin.addColorStop(1, '#151826');
  x.fillStyle = skin; x.fillRect(s * 0.435, s * 0.48, s * 0.13, s * 0.16);
  // head
  x.beginPath(); x.ellipse(s * 0.5, s * 0.38, s * 0.145, s * 0.17, 0, 0, Math.PI * 2);
  const hg = x.createRadialGradient(s * 0.44, s * 0.32, s * 0.02, s * 0.5, s * 0.38, s * 0.2);
  hg.addColorStop(0, '#3a405c'); hg.addColorStop(1, '#141724');
  x.fillStyle = hg; x.fill();
  // rim light
  x.lineWidth = s * 0.012; x.strokeStyle = 'rgba(255,215,122,.55)';
  x.beginPath(); x.ellipse(s * 0.5, s * 0.38, s * 0.145, s * 0.17, 0, -Math.PI * 0.9, -Math.PI * 0.1); x.stroke();
  // cap (cricket cap) in jersey colour
  x.beginPath(); x.ellipse(s * 0.5, s * 0.29, s * 0.155, s * 0.09, 0, Math.PI, 0); x.fillStyle = shadeHex(jersey, -0.2); x.fill();
  x.fillRect(s * 0.47, s * 0.285, s * 0.22, s * 0.025);
  // initials on chest
  x.fillStyle = trim; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${Math.round(s * 0.13)}px Oswald, Impact, sans-serif`;
  x.fillText(initialsOf(p.name), s * 0.5, s * 0.86);
  // country badge
  x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.roundRect ? x.roundRect(s * 0.66, s * 0.05, s * 0.28, s * 0.12, s * 0.03) : x.rect(s * 0.66, s * 0.05, s * 0.28, s * 0.12); x.fill();
  x.fillStyle = '#ffffff'; x.font = `600 ${Math.round(s * 0.065)}px Oswald, Impact, sans-serif`;
  x.fillText(p.country, s * 0.8, s * 0.112);
  avatarCache.set(key, c);
  return c;
}
const portraitURLs = new Map();
/** Image source for HTML <img>: the imported photo, else the generated portrait. */
function avatarSrc(p) {
  const ph = Photos.url(p);
  if (ph) return ph;
  if (typeof WikiPhotos !== 'undefined') WikiPhotos.want(p);
  if (!portraitURLs.has(p.id)) portraitURLs.set(p.id, portraitCanvas(p, 256).toDataURL('image/png'));
  return portraitURLs.get(p.id);
}
/** Drawable for canvas/3D screens. */
function avatarDrawable(p) {
  const im = Photos.img(p); if (im) return im;
  if (typeof WikiPhotos !== 'undefined') WikiPhotos.want(p);
  return portraitCanvas(p, 320);
}
// fonts arrive late: drop cached portraits once so initials use Oswald
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { avatarCache.clear(); portraitURLs.clear(); });
const smallURLs = new Map();
/** Small thumbnail for lists. */
function avatarThumb(p) {
  const ph = Photos.url(p);
  if (ph) return ph;
  if (typeof WikiPhotos !== 'undefined') WikiPhotos.want(p);
  if (!smallURLs.has(p.id)) smallURLs.set(p.id, portraitCanvas(p, 72).toDataURL('image/png'));
  return smallURLs.get(p.id);
}
