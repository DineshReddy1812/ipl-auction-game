'use strict';
/* ============================================================
 * 3D auction hall (Three.js r128).
 * Stage + LED wall, auctioneer at the podium with a gavel,
 * 10 franchise tables with seated delegates who raise paddles,
 * purse board + live-bid board, broadcast-style camera director.
 * The game logic in app.js drives it through Hall3D.event(...).
 * ============================================================ */
(function () {
  if (typeof THREE === 'undefined') { window.Hall3D = null; return; }

  const H = { ready: false };
  window.Hall3D = H;

  const FONT = '"Oswald", Impact, "Arial Narrow", sans-serif';
  let renderer, scene, camera, controls, clock, container;
  const tables = {};
  const arms = [];
  const onFrame = []; // per-frame hooks (people3d.js drives the bones of the Blender people)
  let auct = null;
  let mainScr, purseScr, bidScr;
  let roamSpot, flashLight;
  let camMode = 'broadcast';
  const camGoal = { pos: new THREE.Vector3(0, 8.5, 15), look: new THREE.Vector3(0, 2.4, -8) };
  const camLook = new THREE.Vector3(0, 2.4, -8);
  let lastCut = 0;
  let G = null, curLot = null, overlay = null, lastPurseDraw = 0, pursePending = false;

  /* ---------------- helpers ---------------- */
  function canvasTex(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
    return { c, ctx: c.getContext('2d'), tex, w, h };
  }
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.08, envMapIntensity: 0.55, ...o });
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  const cyl = (rt, rb, h, m, seg = 12) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fit(ctx, text, maxW, size, weight = 700) {
    let s = size;
    ctx.font = `${weight} ${s}px ${FONT}`;
    while (ctx.measureText(text).width > maxW && s > 14) { s -= 2; ctx.font = `${weight} ${s}px ${FONT}`; }
  }
  function dark(hex) {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 70;
  }
  const teamTone = t => dark(t.color) ? t.ink : t.color;
  function inits(name) {
    const p = name.replace(/[^A-Za-z' -]/g, '').split(/[\s-]+/).filter(Boolean);
    return ((p[0] || ' ')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function yawToward(from, to) { return Math.atan2(-(to.x - from.x), -(to.z - from.z)); }

  /* ---------------- people ---------------- */
  const SKIN = [0xc99572, 0xa8754f, 0xe0b08a, 0x8d5a3b, 0xb98463];
  const HAIR = [0x1d1a18, 0x2b2420, 0x3a2e26, 0x111111, 0x6b6b6b];
  const pick = a => a[Math.floor(Math.random() * a.length)];

  function makePerson(shirt, standing, female) {
    const g = new THREE.Group();
    const skin = std(pick(SKIN)), shirtM = std(shirt);
    const torso = box(0.46, 0.58, 0.27, shirtM); torso.position.y = 1.06; g.add(torso);
    const collar = box(0.2, 0.06, 0.02, std(0xf2f2f2)); collar.position.set(0, 1.31, -0.14); g.add(collar);
    const neck = cyl(0.05, 0.055, 0.1, skin, 8); neck.position.y = 1.39; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), skin); head.position.y = 1.53; g.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.142, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), std(pick(HAIR)));
    hair.position.set(0, 1.55, 0.01); g.add(hair);
    const armList = [];
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(0.29 * side, 1.3, 0);
      const upper = box(0.11, 0.58, 0.11, shirtM); upper.position.y = -0.29; pivot.add(upper);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), skin); hand.position.y = -0.6; pivot.add(hand);
      const rest = standing ? 0.25 : 1.15;
      pivot.rotation.x = rest;
      pivot.userData = { cur: rest, target: rest, rest, k: 7 };
      g.add(pivot); armList.push(pivot); arms.push(pivot);
    }
    // shirt cuffs
    for (const a of armList) { const cuff = box(0.118, 0.06, 0.118, std(0xf2f2f2)); cuff.position.y = -0.53; a.add(cuff); }
    if (standing && female) {
      // female auctioneer: white tailored suit, long dark hair, earrings
      torso.scale.set(0.9, 1, 0.92);
      collar.visible = false;
      const legM = std(0xeeebe3);
      const legL = box(0.15, 0.8, 0.2, legM); legL.position.set(-0.085, 0.4, 0); g.add(legL);
      const legR = legL.clone(); legR.position.x = 0.085; g.add(legR);
      for (const sx of [-0.085, 0.085]) { const shoe = box(0.12, 0.07, 0.24, std(0xc9a27a, { roughness: 0.35 })); shoe.position.set(sx, 0.035, -0.03); g.add(shoe); }
      const lapelL = box(0.05, 0.3, 0.02, std(0xdcd8cf)); lapelL.position.set(-0.07, 1.18, -0.137); lapelL.rotation.z = 0.25; g.add(lapelL);
      const lapelR = lapelL.clone(); lapelR.position.x = 0.07; lapelR.rotation.z = -0.25; g.add(lapelR);
      const top = box(0.1, 0.18, 0.02, std(0x1a1a1a)); top.position.set(0, 1.24, -0.135); g.add(top);
      const hairM = std(0x2a1a12, { roughness: 0.6 });
      hair.material = hairM; hair.scale.set(1.05, 1.05, 1.08);
      const longHair = box(0.3, 0.38, 0.1, hairM); longHair.position.set(0, 1.36, 0.09); g.add(longHair);
      for (const sx of [-0.12, 0.12]) { const side = box(0.06, 0.3, 0.16, hairM); side.position.set(sx, 1.42, 0.02); g.add(side); }
      for (const sx of [-0.135, 0.135]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), std(0xffd77a, { metalness: 0.9, roughness: 0.2 })); ear.position.set(sx, 1.49, -0.02); g.add(ear); }
      for (const a of armList) a.children[0].material = shirtM;
    } else if (standing) {
      const legL = box(0.17, 0.8, 0.22, std(0x161a26)); legL.position.set(-0.1, 0.4, 0); g.add(legL);
      const legR = legL.clone(); legR.position.x = 0.1; g.add(legR);
      for (const sx of [-0.1, 0.1]) { const shoe = box(0.16, 0.08, 0.3, std(0x0b0b0b, { roughness: 0.3 })); shoe.position.set(sx, 0.04, -0.04); g.add(shoe); }
      // jacket lapels, shirt and tie
      const shirt = box(0.16, 0.36, 0.02, std(0xf5f5f5)); shirt.position.set(0, 1.16, -0.137); g.add(shirt);
      const tie = box(0.06, 0.32, 0.02, std(0x9c1b2a)); tie.position.set(0, 1.14, -0.148); g.add(tie);
      const pocket = box(0.08, 0.02, 0.01, std(0xffffff)); pocket.position.set(0.15, 1.2, -0.14); g.add(pocket);
    } else {
      // lanyard + accreditation card
      const card = box(0.1, 0.13, 0.01, std(0xffffff)); card.position.set(0, 0.98, -0.142); g.add(card);
      const strap = box(0.02, 0.24, 0.01, std(0x111111)); strap.position.set(0, 1.12, -0.141); g.add(strap);
      const lap = box(0.42, 0.16, 0.5, std(0x22252e)); lap.position.set(0, 0.62, -0.18); g.add(lap);
      const shins = box(0.4, 0.5, 0.14, std(0x22252e)); shins.position.set(0, 0.3, -0.4); g.add(shins);
    }
    g.userData = { arms: armList, head, phase: Math.random() * 6 };
    return g;
  }

  function teamBanner(team, w, h, withShort) {
    const s = canvasTex(w, h); const { ctx } = s;
    const gr = ctx.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, team.color); gr.addColorStop(1, shade(team.color, -0.35));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = team.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    if (withShort) {
      fit(ctx, team.id, w * 0.3, h * 0.7); ctx.fillText(team.id, w * 0.18, h / 2 + 4);
      fit(ctx, team.name.toUpperCase(), w * 0.62, h * 0.32, 600); ctx.fillText(team.name.toUpperCase(), w * 0.64, h / 2 + 2);
    } else {
      fit(ctx, team.name.toUpperCase(), w * 0.9, h * 0.42); ctx.fillText(team.name.toUpperCase(), w / 2, h / 2 + 4);
    }
    return s;
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = c => Math.max(0, Math.min(255, Math.round(c + c * amt)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  function makePaddle(team) {
    const g = new THREE.Group();
    const handle = cyl(0.018, 0.018, 0.34, std(0xe5e5e5), 8); handle.position.y = -0.74; g.add(handle);
    const s = canvasTex(256, 256); const { ctx } = s;
    ctx.fillStyle = team.color; ctx.beginPath(); ctx.arc(128, 128, 122, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 12; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.fillStyle = team.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${team.id.length > 3 ? 76 : 96}px ${FONT}`; ctx.fillText(team.id, 128, 134);
    const m = new THREE.MeshBasicMaterial({ map: s.tex });
    const geo = new THREE.CircleGeometry(0.3, 36);
    const f = new THREE.Mesh(geo, m); f.position.set(0, -1.1, 0.006); f.rotation.z = Math.PI; g.add(f);
    const b = new THREE.Mesh(geo, m); b.position.set(0, -1.1, -0.006); b.rotation.set(0, Math.PI, Math.PI); g.add(b);
    return g;
  }

  function makeGavel() {
    const gv = new THREE.Group();
    const gh = cyl(0.018, 0.018, 0.34, std(0x8a5a2b), 8); gh.position.y = -0.72; gv.add(gh);
    const ghd = cyl(0.05, 0.05, 0.2, std(0x6b3f1a), 14); ghd.position.y = -0.9; ghd.rotation.z = Math.PI / 2; gv.add(ghd);
    return gv;
  }

  /* ---------------- franchise table ---------------- */
  /* swivel office chair, seat centre at the origin's +z side (built in the sitter's frame: faces -z) */
  function makeChair(col) {
    const g = new THREE.Group();
    const frameM = std(0x2a2d33, { metalness: 0.8, roughness: 0.35 }), padM = std(col, { roughness: 0.75 });
    for (let i = 0; i < 5; i++) {
      const arm = box(0.04, 0.03, 0.3, frameM); const h = new THREE.Group(); h.rotation.y = i * Math.PI * 0.4;
      arm.position.set(0, 0.06, 0.15); h.add(arm);
      const wheel = cyl(0.03, 0.03, 0.03, std(0x111111), 10); wheel.rotation.z = Math.PI / 2; wheel.position.set(0, 0.03, 0.29); h.add(wheel);
      h.position.z = 0.06; g.add(h);
    }
    const post = cyl(0.025, 0.03, 0.36, frameM, 10); post.position.set(0, 0.25, 0.06); g.add(post);
    const seat = cyl(0.25, 0.24, 0.08, padM, 28); seat.scale.z = 0.95; seat.position.set(0, 0.47, 0.06); g.add(seat);
    // backrest: a rounded panel (extruded rounded rectangle with bevel)
    const sh = new THREE.Shape(); const w = 0.44, h = 0.5, r = 0.08;
    sh.moveTo(-w / 2 + r, 0); sh.lineTo(w / 2 - r, 0); sh.quadraticCurveTo(w / 2, 0, w / 2, r); sh.lineTo(w / 2, h - r); sh.quadraticCurveTo(w / 2, h, w / 2 - r, h);
    sh.lineTo(-w / 2 + r, h); sh.quadraticCurveTo(-w / 2, h, -w / 2, h - r); sh.lineTo(-w / 2, r); sh.quadraticCurveTo(-w / 2, 0, -w / 2 + r, 0);
    const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 8 });
    const back = new THREE.Mesh(bg, padM); back.position.set(0, 0.62, 0.33); back.rotation.x = 0.1; g.add(back);
    const spine = box(0.05, 0.22, 0.03, frameM); spine.position.set(0, 0.55, 0.33); spine.rotation.x = 0.1; g.add(spine);
    for (const sx of [-1, 1]) { const ar = box(0.04, 0.03, 0.26, frameM); ar.position.set(sx * 0.25, 0.68, 0.1); g.add(ar); const as = box(0.03, 0.18, 0.03, frameM); as.position.set(sx * 0.25, 0.58, 0.2); g.add(as); }
    return g;
  }
  let contactTex = null;
  function contactShadow(rad) {
    if (!contactTex) {
      const s = canvasTex(128, 128); const gr = s.ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      s.ctx.fillStyle = gr; s.ctx.fillRect(0, 0, 128, 128); contactTex = s.tex;
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rad * 2, rad * 2), new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.userData.noShadow = true; return m;
  }

  /* ---------------- franchise table (round) ---------------- */
  const TABLE_R = 1.05, TABLE_C = 0.1;                    // radius, centre z (front of the table faces -z, the stage)
  // five delegates round the back half of the table; the middle one (PADDLE_SEAT) holds the paddle
  const SEAT_ANG = [-1.45, -0.72, 0, 0.72, 1.45], SEAT_R = TABLE_R + 0.27, PADDLE_SEAT = 2;
  function makeTable(team, human) {
    const g = new THREE.Group();
    const cz = TABLE_C;
    // floor-length cloth in a deep team shade, white top with a rounded edge
    const clothM = std(new THREE.Color(shade(team.color, -0.5)), { roughness: 0.9 });
    const clothG = new THREE.CylinderGeometry(TABLE_R, TABLE_R + 0.06, 0.74, 144, 6, true);
    { const P = clothG.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i); const a = Math.atan2(v.x, v.z), down = (0.37 - v.y) / 0.74;   // 0 at the top edge, 1 at the floor
        const k = 1 + (Math.sin(a * 22) * 0.012 + Math.sin(a * 9 + 1.3) * 0.008) * down * down;
        P.setXYZ(i, v.x * k, v.y, v.z * k);
      }
      clothG.computeVertexNormals(); }
    const cloth = new THREE.Mesh(clothG, clothM);
    cloth.position.set(0, 0.37, cz); g.add(cloth);
    const topProfile = [[0, 0], [TABLE_R - 0.02, 0], [TABLE_R + 0.02, 0.012], [TABLE_R + 0.035, 0.035], [TABLE_R + 0.02, 0.058], [TABLE_R - 0.02, 0.065], [0, 0.065]].map(([x, y]) => new THREE.Vector2(x, y));
    const top = new THREE.Mesh(new THREE.LatheGeometry(topProfile, 72), std(0xf4f1ea, { roughness: 0.35 }));
    top.position.set(0, 0.74, cz); g.add(top);
    // team banner wrapped round the front arc of the cloth
    const sk = teamBanner(team, 1024, 200, true);
    const skirtMat = new THREE.MeshStandardMaterial({ map: sk.tex, emissive: 0xffffff, emissiveMap: sk.tex, emissiveIntensity: 0.25, roughness: 0.8 });
    const arc = 1.9;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R + 0.035, TABLE_R + 0.075, 0.6, 48, 1, true, Math.PI - arc / 2, arc), skirtMat);
    skirt.position.set(0, 0.4, cz); g.add(skirt);
    const sh = contactShadow(2.3); sh.position.set(0, 0.012, cz + 0.35); g.add(sh);

    // laptops for the side seats, water bottles and a notepad in the middle
    const lapM = std(0x2a2d35, { metalness: 0.6, roughness: 0.35 });
    const scrM = new THREE.MeshBasicMaterial({ color: 0x7fb6ff });
    const atSeat = (i, d) => [Math.sin(SEAT_ANG[i]) * d, cz + Math.cos(SEAT_ANG[i]) * d];
    for (const i of [0, 1, 3, 4]) {
      const lp = new THREE.Group(); const [x, z] = atSeat(i, TABLE_R - 0.4); lp.position.set(x, 0, z); lp.rotation.y = SEAT_ANG[i];
      const base = box(0.34, 0.02, 0.23, lapM); base.position.set(0, 0.82, 0); lp.add(base);
      const lid = box(0.34, 0.22, 0.012, lapM); lid.position.set(0, 0.93, -0.11); lid.rotation.x = -0.25; lp.add(lid);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.18), scrM); scr.position.set(0, 0.93, -0.103); scr.rotation.x = -0.25; lp.add(scr);
      g.add(lp);
    }
    const pad = box(0.22, 0.012, 0.3, std(0xfafafa, { roughness: 0.9 })); pad.position.set(0.18, 0.815, cz + 0.45); pad.rotation.y = 0.2; g.add(pad);
    const glassM = std(0x9fd6ff, { transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.1 });
    for (const [x, z] of [[-0.35, cz - 0.1], [0.4, cz - 0.05], [0.02, cz - 0.3]]) {
      const bottle = cyl(0.03, 0.032, 0.21, glassM, 16); bottle.position.set(x, 0.915, z); g.add(bottle);
      const capB = cyl(0.016, 0.016, 0.025, std(0x1d5bd8), 10); capB.position.set(x, 1.03, z); g.add(capB);
    }

    const people = [];
    const shirts = [team.color, 0xf5f5f5, 0x1b2540, team.color, 0xf5f5f5];
    SEAT_ANG.forEach((ang, i) => {
      const x = Math.sin(ang) * SEAT_R, z = cz + Math.cos(ang) * SEAT_R;
      const ch = makeChair(0x1b1d24); ch.position.set(x, 0, z); ch.rotation.y = ang; g.add(ch);
      const p = makePerson(typeof shirts[i] === 'string' ? new THREE.Color(shirts[i]) : shirts[i], false);
      p.position.set(x, -0.2, z); p.rotation.y = ang;
      g.add(p); people.push(p);
    });
    const paddleArm = people[PADDLE_SEAT].userData.arms[1];
    paddleArm.add(makePaddle(team));

    // A-frame name stand at the front of the table
    const tent = teamBanner(team, 512, 160, false);
    const tentM = new THREE.MeshBasicMaterial({ map: tent.tex, color: 0xdddddd });
    for (const sx of [-1, 1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.28), tentM);
      face.position.set(0, 0.89, TABLE_C - 0.62 + sx * 0.045); face.rotation.set(sx * -0.32, sx < 0 ? Math.PI : 0, 0);
      g.add(face);
    }

    // backboard (visible from the rear of the hall)
    const bb = teamBanner(team, 1024, 220, false);
    const bbMat = new THREE.MeshStandardMaterial({ map: bb.tex, emissive: 0xffffff, emissiveMap: bb.tex, emissiveIntensity: 0.35 });
    const bbGeo = new THREE.PlaneGeometry(3.4, 0.72);
    // (no standing banner behind the table: the cloth banner and name stand identify the team)

    let ring = null;
    if (human) {
      ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.45, 96), new THREE.MeshBasicMaterial({ color: 0xffd77a, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.015, 0.3); g.add(ring);
      const you = canvasTex(256, 96);
      you.ctx.fillStyle = '#ffd77a'; rr(you.ctx, 4, 4, 248, 88, 18); you.ctx.fill();
      you.ctx.fillStyle = '#1b1300'; you.ctx.font = `700 64px ${FONT}`; you.ctx.textAlign = 'center'; you.ctx.textBaseline = 'middle'; you.ctx.fillText('YOU', 128, 52);
      const yp = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.3), new THREE.MeshBasicMaterial({ map: you.tex, transparent: true }));
      // small "YOU" plate just above the name stand, facing the stage
      yp.scale.setScalar(0.55); yp.position.set(0, 1.12, TABLE_C - 0.66); yp.rotation.y = Math.PI; g.add(yp);
      const yb = yp.clone(); yb.rotation.y = 0; yb.position.z = TABLE_C - 0.58; g.add(yb);
    }
    return { group: g, skirtMat, bbMat, people, paddleArm, glow: 0.25, glowT: 0.25, ring };
  }

  /* ---------------- screens ---------------- */
  function drawMain() {
    const { ctx, tex, w: W, h: Hh } = mainScr;
    const gr = ctx.createLinearGradient(0, 0, W, Hh);
    gr.addColorStop(0, '#0a1442'); gr.addColorStop(1, '#2b0d4d');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, Hh);
    ctx.globalAlpha = 0.06; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 200, Hh); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e8b64c'; ctx.fillRect(0, 0, W, 66);
    ctx.fillStyle = '#1b1300'; ctx.textBaseline = 'middle'; ctx.font = `700 38px ${FONT}`;
    const set = G && G.sets[G.setIdx];
    ctx.textAlign = 'left'; ctx.fillText(set ? set.name.toUpperCase() : 'MEGA AUCTION', 30, 35);
    ctx.textAlign = 'right'; ctx.fillText(G && G.lotNo ? `LOT ${G.lotNo}` : '', W - 30, 35);

    const lot = curLot;
    if (!lot) {
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffd77a'; ctx.font = `700 150px ${FONT}`;
      ctx.fillText('MEGA AUCTION', W / 2, Hh / 2 + 10);
      ctx.fillStyle = '#c9d2f5'; ctx.font = `500 40px ${FONT}`; ctx.fillText('THE AUCTION WILL BEGIN SHORTLY', W / 2, Hh / 2 + 120);
      tex.needsUpdate = true; return;
    }
    const p = lot.player;
    // avatar
    ctx.save();
    ctx.beginPath(); ctx.arc(230, 320, 158, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    const av = typeof avatarDrawable === 'function' ? avatarDrawable(p) : null;
    if (av) ctx.drawImage(av, 72, 162, 316, 316);
    else { ctx.fillStyle = '#1b2350'; ctx.fillRect(72, 162, 316, 316); ctx.fillStyle = '#ffd77a'; ctx.textAlign = 'center'; ctx.font = `700 120px ${FONT}`; ctx.fillText(inits(p.name), 230, 328); }
    ctx.restore();
    ctx.beginPath(); ctx.arc(230, 320, 158, 0, Math.PI * 2);
    ctx.lineWidth = 10; ctx.strokeStyle = '#e8b64c'; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff'; ctx.font = `600 40px ${FONT}`; ctx.fillText((COUNTRIES[p.country] || p.country).toUpperCase(), 230, 525);
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 28px ${FONT}`; ctx.fillText(p.overseas ? 'OVERSEAS' : 'INDIAN', 230, 568);

    // name & meta
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
    fit(ctx, p.name.toUpperCase(), 690, 96); ctx.fillText(p.name.toUpperCase(), 430, 150);
    ctx.fillStyle = '#c9d2f5'; ctx.font = `500 36px ${FONT}`;
    ctx.fillText(`${ROLE_LABEL[p.role].toUpperCase()}${p.style ? '  ·  ' + p.style : ''}`, 432, 218);
    // tags
    let tx = 432;
    const tag = (text, bg, fg) => {
      ctx.font = `600 26px ${FONT}`; const w = ctx.measureText(text).width + 32;
      ctx.fillStyle = bg; rr(ctx, tx, 252, w, 44, 10); ctx.fill();
      ctx.fillStyle = fg; ctx.fillText(text, tx + 16, 275); tx += w + 12;
    };
    if (lot.hype > 1) tag('★ MARQUEE', '#e8b64c', '#1b1300');
    tag(p.capped ? 'CAPPED' : 'UNCAPPED', p.capped ? '#2a3768' : '#155c3c', '#ffffff');
    if (lot.accel) tag('ACCELERATED', '#7a1f2b', '#ffffff');
    // bars
    const bar = (label, v, y) => {
      ctx.fillStyle = '#9aa5c9'; ctx.font = `500 30px ${FONT}`; ctx.fillText(label, 432, y);
      ctx.fillStyle = 'rgba(255,255,255,.12)'; rr(ctx, 600, y - 14, 420, 28, 14); ctx.fill();
      const gb = ctx.createLinearGradient(600, 0, 1020, 0); gb.addColorStop(0, '#e8b64c'); gb.addColorStop(1, '#ffd77a');
      ctx.fillStyle = gb; rr(ctx, 600, y - 14, Math.max(28, 420 * v / 100), 28, 14); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = `700 34px ${FONT}`; ctx.fillText(String(v), 1040, y + 2);
    };
    bar('BATTING', p.bat, 360); bar('BOWLING', p.bowl, 420); bar('OVERALL', p.ovr, 480);
    const prev = p.prev && G.teams[p.prev];
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 30px ${FONT}`;
    ctx.fillText(prev ? `2024 TEAM: ${prev.name.toUpperCase()}` : "2024 TEAM: NONE", 432, 560);

    // price panel
    ctx.fillStyle = 'rgba(0,0,0,.45)'; rr(ctx, 1150, 100, 415, 525, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(232,182,76,.6)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 30px ${FONT}`; ctx.fillText('BASE PRICE', 1357, 150);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 58px ${FONT}`; ctx.fillText(fmt(p.base), 1357, 205);
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 30px ${FONT}`; ctx.fillText('CURRENT BID', 1357, 285);
    ctx.fillStyle = '#ffd77a'; fit(ctx, lot.bid == null ? '—' : fmt(lot.bid), 380, 100); ctx.fillText(lot.bid == null ? '—' : fmt(lot.bid), 1357, 365);
    if (lot.leader) {
      const t = G.teams[lot.leader];
      ctx.fillStyle = t.color; rr(ctx, 1180, 440, 355, 150, 18); ctx.fill();
      ctx.fillStyle = t.ink; ctx.font = `700 66px ${FONT}`; ctx.fillText(t.id, 1357, 495);
      fit(ctx, t.name.toUpperCase(), 320, 28, 600); ctx.fillText(t.name.toUpperCase(), 1357, 555);
    } else {
      ctx.fillStyle = '#5b678f'; ctx.font = `500 34px ${FONT}`; ctx.fillText('AWAITING BIDS', 1357, 515);
    }

    // overlays
    if (overlay && (overlay.type === 'sold' || overlay.type === 'unsold')) {
      ctx.fillStyle = 'rgba(4,8,30,.93)'; ctx.fillRect(0, 66, W, Hh - 66);
      const sold = overlay.type === 'sold';
      const col = sold ? teamTone(overlay.team) : '#9aa5c9';
      ctx.save(); ctx.translate(W / 2, 290); ctx.rotate(-0.05);
      ctx.strokeStyle = col; ctx.lineWidth = 16; rr(ctx, -380, -115, 760, 230, 24); ctx.stroke();
      ctx.fillStyle = col; ctx.font = `700 180px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(sold ? 'SOLD' : 'UNSOLD', 0, 12);
      ctx.restore();
      ctx.textAlign = 'center';
      if (sold) {
        ctx.fillStyle = '#ffffff'; fit(ctx, `${p.name.toUpperCase()}  →  ${overlay.team.name.toUpperCase()}`, 1400, 54);
        ctx.fillText(`${p.name.toUpperCase()}  →  ${overlay.team.name.toUpperCase()}`, W / 2, 480);
        ctx.fillStyle = '#ffd77a'; ctx.font = `700 76px ${FONT}`;
        ctx.fillText(fmt(overlay.price) + (overlay.how === 'RTM' ? '  ·  RTM' : ''), W / 2, 570);
      } else {
        ctx.fillStyle = '#ffffff'; ctx.font = `600 50px ${FONT}`; ctx.fillText(p.name.toUpperCase(), W / 2, 500);
      }
    } else if (overlay && overlay.type === 'rtm') {
      ctx.fillStyle = '#1d6fd1'; ctx.fillRect(0, Hh - 70, W, 70);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = `700 42px ${FONT}`;
      ctx.fillText(`RIGHT TO MATCH  ·  ${overlay.team.name.toUpperCase()}`, W / 2, Hh - 34);
    }
    tex.needsUpdate = true;
  }

  function drawPurse() {
    if (!G) return;
    const { ctx, tex, w: W, h: Hh } = purseScr;
    ctx.fillStyle = '#060b22'; ctx.fillRect(0, 0, W, Hh);
    ctx.fillStyle = '#e8b64c'; ctx.fillRect(0, 0, W, 76);
    ctx.fillStyle = '#1b1300'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 44px ${FONT}`;
    ctx.fillText('PURSE REMAINING', W / 2, 40);
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 24px ${FONT}`;
    ctx.textAlign = 'left'; ctx.fillText('TEAM', 34, 108);
    ctx.textAlign = 'right'; ctx.fillText('PURSE', 480, 108); ctx.fillText('SQUAD', 620, 108); ctx.fillText('OVERSEAS', 760, 108); ctx.fillText('RTM', 866, 108);
    let y = 136;
    for (const t of Object.values(G.teams)) {
      const lead = curLot && curLot.leader === t.id;
      if (lead) { ctx.fillStyle = 'rgba(232,182,76,.28)'; ctx.fillRect(14, y - 2, W - 28, 58); }
      ctx.fillStyle = t.color; rr(ctx, 30, y + 4, 120, 46, 8); ctx.fill();
      ctx.fillStyle = t.ink; ctx.textAlign = 'center'; ctx.font = `700 30px ${FONT}`; ctx.fillText(t.id, 90, y + 28);
      if (t.id === G.humanId) { ctx.fillStyle = '#ffd77a'; ctx.font = `700 22px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('YOU', 162, y + 28); }
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff'; ctx.font = `700 38px ${FONT}`; ctx.fillText(fmt(t.purse), 480, y + 28);
      ctx.font = `500 32px ${FONT}`; ctx.fillStyle = '#c9d2f5';
      ctx.fillText(`${tCount(t)}/25`, 620, y + 28); ctx.fillText(`${tOverseas(t)}/8`, 760, y + 28); ctx.fillText(String(t.rtm.left), 866, y + 28);
      y += 61;
    }
    tex.needsUpdate = true;
    lastPurseDraw = performance.now();
  }

  function drawBids() {
    const { ctx, tex, w: W, h: Hh } = bidScr;
    ctx.fillStyle = '#060b22'; ctx.fillRect(0, 0, W, Hh);
    ctx.fillStyle = '#e8b64c'; ctx.fillRect(0, 0, W, 76);
    ctx.fillStyle = '#1b1300'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 44px ${FONT}`;
    ctx.fillText('LIVE BIDDING', W / 2, 40);
    const lot = curLot;
    if (!lot) { tex.needsUpdate = true; return; }
    ctx.fillStyle = '#ffffff'; fit(ctx, lot.player.name.toUpperCase(), W - 60, 52); ctx.fillText(lot.player.name.toUpperCase(), W / 2, 130);
    ctx.fillStyle = '#ffd77a'; ctx.font = `700 118px ${FONT}`;
    ctx.fillText(lot.bid == null ? fmt(lot.player.base) : fmt(lot.bid), W / 2, 250);
    ctx.fillStyle = '#9aa5c9'; ctx.font = `500 28px ${FONT}`;
    ctx.fillText(lot.bid == null ? 'BASE PRICE' : 'CURRENT BID', W / 2, 330);
    if (lot.leader) {
      const t = G.teams[lot.leader];
      ctx.fillStyle = t.color; rr(ctx, 120, 360, W - 240, 80, 14); ctx.fill();
      ctx.fillStyle = t.ink; fit(ctx, t.name.toUpperCase(), W - 280, 40); ctx.fillText(t.name.toUpperCase(), W / 2, 402);
    }
    const hist = lot.history.slice(-6).reverse();
    let y = 490;
    for (let i = 0; i < hist.length; i++) {
      const h = hist[i], t = G.teams[h.team];
      ctx.globalAlpha = 1 - i * 0.13;
      ctx.fillStyle = t.color; rr(ctx, 150, y - 22, 110, 44, 8); ctx.fill();
      ctx.fillStyle = t.ink; ctx.font = `700 28px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(t.id, 205, y);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'right'; ctx.font = `600 34px ${FONT}`; ctx.fillText(fmt(h.amt), W - 150, y);
      y += 52;
    }
    ctx.globalAlpha = 1;
    tex.needsUpdate = true;
  }

  /* ---------------- build scene ---------------- */
  /** box-section lattice truss along x (four chords + zig-zag braces), merged per piece type for few draw calls */
  function makeTruss(len, mat, x, y, z) {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const s = 0.3, h = s / 2;
    for (const [dy, dz] of [[h, h], [h, -h], [-h, h], [-h, -h]]) {
      const c = cyl(0.025, 0.025, len, mat, 8); c.rotation.z = Math.PI / 2; c.position.set(0, dy, dz); g.add(c);
    }
    const n = Math.round(len / s), braceLen = Math.hypot(s, s);
    const brace = new THREE.CylinderGeometry(0.012, 0.012, braceLen, 6);
    const im = new THREE.InstancedMesh(brace, mat, n * 4);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const cx = -len / 2 + (i + 0.5) * s, sg = i % 2 ? 1 : -1;
      for (const [face, dy, dz] of [['z', 0, h], ['z', 0, -h], ['y', h, 0], ['y', -h, 0]]) {
        if (face === 'z') e.set(0, 0, sg * Math.PI / 4); else e.set(sg * Math.PI / 4, 0, Math.PI / 2);
        if (face === 'y') e.set(0, sg * Math.PI / 4, Math.PI / 2);
        q.setFromEuler(e); p.set(cx, dy, dz); im.setMatrixAt(k++, m4.compose(p, q, one));
      }
    }
    g.add(im);
    return g;
  }

  function buildHall() {
    // room
    // walls: dark acoustic panels with fine vertical grooves
    const wp = canvasTex(512, 256);
    { const x = wp.ctx; const gr = x.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0d1433'); gr.addColorStop(1, '#070b1f'); x.fillStyle = gr; x.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 512; i += 32) { x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(i, 0, 3, 256); x.fillStyle = 'rgba(120,150,255,.06)'; x.fillRect(i + 3, 0, 1, 256); } }
    wp.tex.wrapS = wp.tex.wrapT = THREE.RepeatWrapping; wp.tex.repeat.set(14, 3);
    const room = new THREE.Mesh(new THREE.BoxGeometry(46, 12, 42), std(0xffffff, { map: wp.tex, side: THREE.BackSide, roughness: 0.85 }));
    room.position.set(0, 6, -1); room.userData.noShadow = true; scene.add(room);
    // carpet
    // carpet: woven fibre noise + a subtle gold lattice
    const cp = canvasTex(1024, 1024);
    { const x = cp.ctx; x.fillStyle = '#1a2042'; x.fillRect(0, 0, 1024, 1024);
      const img = x.getImageData(0, 0, 1024, 1024), d = img.data;
      for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 22 + ((i >> 2) % 2 ? 4 : -4); d[i] += n; d[i + 1] += n; d[i + 2] += n * 1.2; }
      x.putImageData(img, 0, 0);
      x.strokeStyle = 'rgba(232,182,76,.10)'; x.lineWidth = 4;
      for (let i = -1024; i < 2048; i += 128) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 1024, 1024); x.stroke(); x.beginPath(); x.moveTo(i + 1024, 0); x.lineTo(i, 1024); x.stroke(); }
      x.fillStyle = 'rgba(232,182,76,.16)';
      for (let i = 0; i < 1024; i += 128) for (let j = 64; j < 1024; j += 128) { x.beginPath(); x.arc(i + 64, j - 64, 5, 0, Math.PI * 2); x.fill(); } }
    cp.tex.wrapS = cp.tex.wrapT = THREE.RepeatWrapping; cp.tex.repeat.set(6, 6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 42), std(0xffffff, { map: cp.tex, roughness: 0.95, envMapIntensity: 0.2 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -1); scene.add(floor);
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 20), std(0x5a1420));
    runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.01, 2.5); scene.add(runner);

    // wall light strips
    const stripM = new THREE.MeshBasicMaterial({ color: 0xe8b64c });
    const blueM = new THREE.MeshBasicMaterial({ color: 0x2d5bff });
    for (const x of [-22.9, 22.9]) {
      const s1 = box(0.05, 0.08, 40, stripM); s1.position.set(x, 3, -1); scene.add(s1);
      const s2 = box(0.05, 0.05, 40, blueM); s2.position.set(x, 6.5, -1); scene.add(s2);
    }
    // ceiling truss with lamps
    const trussM = std(0x2b2f3a, { metalness: 0.8, roughness: 0.4 });
    const lampM = new THREE.MeshBasicMaterial({ color: 0xfff1c9 });
    for (const z of [-9, -4, 1]) {
      scene.add(makeTruss(30, trussM, 0, 10, z));
      for (let x = -13; x <= 13; x += 3.25) { const l = cyl(0.16, 0.2, 0.3, lampM, 10); l.position.set(x, 9.75, z); scene.add(l); }
    }

    // stage
    const stage = box(22, 0.6, 5.6, std(0x0d1230, { roughness: 0.16, metalness: 0.35, envMapIntensity: 1.1 })); stage.position.set(0, 0.3, -10.2); scene.add(stage);
    const lip = canvasTex(2048, 64);
    lip.ctx.fillStyle = '#0a1a66'; lip.ctx.fillRect(0, 0, 2048, 64);
    lip.ctx.fillStyle = '#ffd77a'; lip.ctx.font = `700 40px ${FONT}`; lip.ctx.textBaseline = 'middle';
    for (let x = 10; x < 2048; x += 340) lip.ctx.fillText('MEGA AUCTION  •', x, 34);
    const lipM = new THREE.Mesh(new THREE.PlaneGeometry(22, 0.6), new THREE.MeshBasicMaterial({ map: lip.tex }));
    lipM.position.set(0, 0.3, -7.39); scene.add(lipM);
    const ledM = new THREE.MeshBasicMaterial({ color: 0x4f7bff });
    const edge = box(22, 0.025, 0.03, ledM); edge.position.set(0, 0.61, -7.39); edge.userData.noShadow = true; scene.add(edge);
    const edge2 = box(22, 0.025, 0.03, new THREE.MeshBasicMaterial({ color: 0xe8b64c })); edge2.position.set(0, 0.012, -7.36); edge2.userData.noShadow = true; scene.add(edge2);
    for (let r = 0; r < 4; r++) { const st = box(30, 0.02, 0.03, new THREE.MeshBasicMaterial({ color: r % 2 ? 0xe8b64c : 0x4f7bff })); st.position.set(0, 0.35 * (r + 1) + 0.01, 10.5 + r * 1.4 - 0.7); st.userData.noShadow = true; scene.add(st); }
    for (let i = 0; i < 3; i++) { const st = box(2.4, 0.2, 0.4, std(0x0f1430)); st.position.set(0, 0.1 + i * 0.2 - 0.0, -6.6 - i * 0.35 + 0.0); st.scale.y = 1; scene.add(st); }

    // LED wall
    const frame = box(12.2, 5.4, 0.3, std(0x05060c, { metalness: 0.6 })); frame.position.set(0, 4.75, -12.75); scene.add(frame);
    mainScr = canvasTex(1600, 662);
    const main = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 4.8), new THREE.MeshBasicMaterial({ map: mainScr.tex, color: 0xe2e2e2 }));
    main.position.set(0, 4.75, -12.58); scene.add(main);
    // side screens
    purseScr = canvasTex(900, 756);
    bidScr = canvasTex(900, 756);
    for (const [x, ry, s] of [[-10.2, 0.42, purseScr], [10.2, -0.42, bidScr]]) {
      const g = new THREE.Group(); g.position.set(x, 4.4, -11.6); g.rotation.y = ry;
      const fr = box(5.3, 4.6, 0.25, std(0x05060c, { metalness: 0.6 })); g.add(fr);
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 4.2), new THREE.MeshBasicMaterial({ map: s.tex, color: 0xe2e2e2 })); sc.position.z = 0.13; g.add(sc);
      const pole = box(0.25, 2.2, 0.25, std(0x222633)); pole.position.y = -3.4; g.add(pole);
      scene.add(g);
    }

    // podium + auctioneer
    const podium = new THREE.Group(); podium.position.set(-6.3, 0.6, -8.7); podium.rotation.y = 0.18;
    const woodM = std(0x4a2f18, { roughness: 0.55 });
    const body = box(1.4, 1.15, 0.75, woodM); body.position.y = 0.575; podium.add(body);
    const ptop = box(1.55, 0.07, 0.9, std(0x2b1a0c)); ptop.position.y = 1.18; ptop.rotation.x = -0.08; podium.add(ptop);
    const plate = canvasTex(512, 160);
    plate.ctx.fillStyle = '#e8b64c'; plate.ctx.fillRect(0, 0, 512, 160);
    plate.ctx.fillStyle = '#1b1300'; plate.ctx.font = `700 64px ${FONT}`; plate.ctx.textAlign = 'center'; plate.ctx.textBaseline = 'middle';
    plate.ctx.fillText('AUCTIONEER', 256, 84);
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.32), new THREE.MeshBasicMaterial({ map: plate.tex }));
    pl.position.set(0, 0.75, 0.381); podium.add(pl);
    const block = cyl(0.12, 0.13, 0.06, std(0x2b1a0c), 20); block.position.set(0.35, 1.25, 0.1); podium.add(block);
    const mic = cyl(0.012, 0.012, 0.4, std(0x111111), 6); mic.position.set(-0.35, 1.4, 0.15); mic.rotation.x = 0.5; podium.add(mic);
    const micH = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), std(0x222222)); micH.position.set(-0.35, 1.58, 0.25); podium.add(micH);
    const lampP = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.04), new THREE.MeshBasicMaterial({ color: 0xffd77a })); lampP.position.set(0, 1.05, 0.382); podium.add(lampP);
    scene.add(podium);

    // trophy on a plinth beside the podium (generic championship cup)
    const tro = new THREE.Group(); tro.position.set(-7.75, 0.6, -8.75);
    const plinth = box(0.55, 0.9, 0.55, std(0x0f1430, { metalness: 0.3, roughness: 0.4 })); plinth.position.y = 0.45; tro.add(plinth);
    const plinthEdge = box(0.58, 0.03, 0.58, new THREE.MeshBasicMaterial({ color: 0xffc95a })); plinthEdge.position.y = 0.9; tro.add(plinthEdge);
    const goldM = std(0xd9a93c, { metalness: 1, roughness: 0.22, emissive: 0x3a2a08, emissiveIntensity: 0.6 });
    const pts = [[0, 0], [0.14, 0], [0.14, 0.05], [0.06, 0.09], [0.05, 0.2], [0.07, 0.24], [0.16, 0.32], [0.2, 0.46], [0.2, 0.56], [0.17, 0.58]].map(([x, y]) => new THREE.Vector2(x, y));
    const cup = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), goldM); cup.position.y = 0.92; tro.add(cup);
    for (const sx of [-1, 1]) { const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.015, 8, 20, Math.PI), goldM); handle.position.set(sx * 0.21, 1.33, 0); handle.rotation.z = sx * -Math.PI / 2; tro.add(handle); }
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), goldM); crown.position.y = 1.55; tro.add(crown);
    scene.add(tro);
    const troSpot = new THREE.SpotLight(0xfff1c9, 1.6, 10, 0.25, 0.5); troSpot.position.set(-7.2, 5.5, -6); troSpot.target = cup; scene.add(troSpot);

    const a = makePerson(0xf4f2ec, true, true);
    a.position.set(-6.4, 0.6, -9.45);
    a.rotation.y = Math.PI;
    a.scale.setScalar(1.08);
    scene.add(a);
    const gavelArm = a.userData.arms[1];
    gavelArm.add(makeGavel());
    gavelArm.userData.rest = gavelArm.userData.cur = gavelArm.userData.target = 0.85;
    a.userData.arms[0].userData.rest = a.userData.arms[0].userData.target = 0.55;
    auct = { group: a, gavelArm, pointArm: a.userData.arms[0], yaw: Math.PI, yawT: Math.PI };

    // broadcast cameras
    for (const [x, ry] of [[-8.5, -0.9 + Math.PI], [8.5, 0.9 + Math.PI]]) {
      const c = new THREE.Group(); c.position.set(x, 0, -6); c.rotation.y = ry;
      const camM = std(0x1a1a1a, { metalness: 0.5 });
      for (let i = 0; i < 3; i++) { const l = cyl(0.025, 0.025, 1.6, camM, 6); l.position.y = 0.75; l.rotation.z = 0.22; l.rotation.y = i * 2.1; const holder = new THREE.Group(); holder.rotation.y = i * 2.1; holder.add(l); c.add(holder); }
      const bodyc = box(0.32, 0.32, 0.75, camM); bodyc.position.y = 1.65; c.add(bodyc);
      const lens = cyl(0.11, 0.13, 0.25, std(0x000000), 14); lens.rotation.x = Math.PI / 2; lens.position.set(0, 1.65, -0.48); c.add(lens);
      const tally = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); tally.position.set(0, 1.85, -0.2); c.add(tally);
      scene.add(c);
    }

    // franchise tables: two rows of five, angled toward the stage
    const xs = [-10.6, -5.3, 0, 5.3, 10.6];
    TEAMS.forEach((t, i) => {
      const row = Math.floor(i / 5);
      const x = xs[i % 5], z = row === 0 ? -2.4 : 3.6;
      const tb = makeTable(G.teams[t.id], t.id === G.humanId);
      tb.group.position.set(x, 0, z);
      tb.group.rotation.y = Math.atan2(x, 24 + z);
      scene.add(tb.group);
      tables[t.id] = tb;
    });

    // lighting
    scene.add(new THREE.AmbientLight(0x8090c0, 0.42));
    scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x20121a, 0.4));
    const dir = new THREE.DirectionalLight(0xffffff, 0.55); dir.position.set(6, 12, 10); scene.add(dir);
    const key = new THREE.SpotLight(0xffe6b0, 1.6, 50, 0.95, 0.55); key.position.set(0, 11.5, 5); key.target.position.set(0, 0, -4);
    key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.02; key.shadow.radius = 3; key.shadow.camera.near = 2; key.shadow.camera.far = 40;
    keyLight = key;
    scene.add(key); scene.add(key.target);
    const pod = new THREE.SpotLight(0xfff4e0, 1.4, 20, 0.32, 0.5); pod.position.set(-3, 9, -3); pod.target.position.set(-6.3, 1.2, -9);
    scene.add(pod); scene.add(pod.target);
    roamSpot = new THREE.SpotLight(0xffd77a, 0, 26, 0.22, 0.45); roamSpot.position.set(0, 10.5, 0);
    scene.add(roamSpot); scene.add(roamSpot.target);
    flashLight = new THREE.PointLight(0xffffff, 0, 14); flashLight.position.set(-6.3, 3, -7.5); scene.add(flashLight);
  }

  /* ---------------- animation ---------------- */
  function raisePaddle(id, hold = 1300) {
    const t = tables[id]; if (!t) return;
    const u = t.paddleArm.userData;
    u.target = 2.85; u.k = 11;
    clearTimeout(t.lowerT);
    t.lowerT = setTimeout(() => { u.target = u.rest; u.k = 4.5; }, hold);
    // the colleagues glance over
    t.people.forEach((p, i) => { if (i !== PADDLE_SEAT) p.userData.head.rotation.y = (i < PADDLE_SEAT ? -0.9 : 0.9); });
    setTimeout(() => t.people.forEach(p => { p.userData.head.rotation.y = 0; }), hold);
  }
  function highlight(id) {
    for (const [tid, t] of Object.entries(tables)) t.glowT = tid === id ? 1.1 : 0.25;
    if (id && tables[id]) {
      const p = tables[id].group.position;
      roamSpot.target.position.set(p.x, 0.8, p.z);
      roamSpot.position.set(p.x * 0.6, 10.5, p.z + 2);
      roamSpot.intensity = 3;
      auct.yawT = yawToward(auct.group.position, p);
      const pu = auct.pointArm.userData; pu.target = 1.5; pu.k = 8;
      clearTimeout(auct.pointT); auct.pointT = setTimeout(() => { pu.target = pu.rest; pu.k = 4; }, 900);
    } else {
      roamSpot.intensity = 0;
      auct.yawT = Math.PI + 0.25;
    }
  }
  function gavel(action) {
    const u = auct.gavelArm.userData;
    if (action === 'raise') { u.target = 2.5; u.k = 5; }
    if (action === 'strike') {
      u.cur = Math.max(u.cur, 2.5); u.target = 0.7; u.k = 26;
      flashLight.intensity = 3.5;
      clearTimeout(auct.strikeT);
      auct.strikeT = setTimeout(() => { u.target = u.rest; u.k = 5; }, 550);
    }
  }

  /* ---------------- camera director ---------------- */
  function setGoal(pos, look) { camGoal.pos.copy(pos); camGoal.look.copy(look); }
  function tableView(id, behind) {
    const t = tables[id]; const g = t.group; const p = g.position;
    const fx = -Math.sin(g.rotation.y), fz = -Math.cos(g.rotation.y); // table forward (toward stage)
    if (behind) return [new THREE.Vector3(p.x - fx * 3.4, 2.7, p.z - fz * 3.4), new THREE.Vector3(0, 3.6, -12.4)];
    return [new THREE.Vector3(p.x + fx * 4.2 + fz * 0.8, 2.3, p.z + fz * 4.2 - fx * 0.8), new THREE.Vector3(p.x, 1.35, p.z)];
  }
  const VIEW = {
    wide: () => [new THREE.Vector3(0, 9, 16.5), new THREE.Vector3(0, 2.6, -8)],
    stage: () => [new THREE.Vector3(1.2, 3.4, 1.5), new THREE.Vector3(0, 4.2, -12.5)],
    auctioneer: () => [new THREE.Vector3(-3.3, 2.7, -4.6), new THREE.Vector3(-6.4, 2.1, -9.3)],
  };
  function applyMode() {
    if (controls) controls.enabled = camMode === 'free';
    if (camMode === 'wide' || camMode === 'broadcast') setGoal(...VIEW.wide());
    if (camMode === 'mine') setGoal(...tableView(G.humanId, true));
    if (camMode === 'free' && controls) { controls.target.copy(camLook); controls.update(); }
  }
  function direct(shot, id) {
    if (camMode !== 'broadcast' || (G && G.simSet)) return;
    const now = performance.now();
    if (shot === 'bid' && now - lastCut < 650) return;
    lastCut = now;
    if (shot === 'bid' && id) setGoal(...tableView(id, false));
    else if (VIEW[shot]) setGoal(...VIEW[shot]());
  }

  /* ---------------- broadcast split screen (two live table cameras) ---------------- */
  const SPLIT_BOXES = [{ x0: 0.07, x1: 0.487, y0: 0.08, y1: 0.66 }, { x0: 0.513, x1: 0.93, y0: 0.08, y1: 0.66 }];
  const splitCams = [new THREE.PerspectiveCamera(34, 1.6, 0.1, 80), new THREE.PerspectiveCamera(34, 1.6, 0.1, 80)];
  let split = null, splitEl = null;
  function buildSplitDom() {
    splitEl = document.createElement('div');
    splitEl.className = 'tv-split';
    splitEl.innerHTML = SPLIT_BOXES.map((b, i) => `<div class="tv-box" style="left:${b.x0 * 100}%;width:${(b.x1 - b.x0) * 100}%;top:${b.y0 * 100}%;height:${(b.y1 - b.y0) * 100}%"><span class="tv-badge ${i ? 'r' : 'l'}"></span><span class="tv-boxname"></span></div>`).join('');
    container.appendChild(splitEl);
  }
  function aimSplitCam(cam, id, i) {
    const g = tables[id].group, p = g.position;
    const fx = -Math.sin(g.rotation.y), fz = -Math.cos(g.rotation.y);
    const side = i ? -0.35 : 0.35;
    cam.userData.base = new THREE.Vector3(p.x + fx * 2.9 + fz * side, 1.75, p.z + fz * 2.9 - fx * side);
    cam.userData.look = new THREE.Vector3(p.x - fx * 0.55, 1.12, p.z - fz * 0.55);
    cam.position.copy(cam.userData.base); cam.lookAt(cam.userData.look);
  }
  function setSplit(a, b, lead) {
    if (camMode !== 'broadcast' || (G && G.simSet)) { clearSplit(); return; }
    if (!split || split.a !== a || split.b !== b) { aimSplitCam(splitCams[0], a, 0); aimSplitCam(splitCams[1], b, 1); }
    split = { a, b, lead };
    container.classList.add('split');
    const boxes = splitEl.querySelectorAll('.tv-box');
    [a, b].forEach((id, i) => {
      const t = G.teams[id];
      const badge = boxes[i].querySelector('.tv-badge');
      badge.textContent = t.id; badge.style.background = t.color; badge.style.color = t.ink;
      boxes[i].querySelector('.tv-boxname').textContent = t.name.toUpperCase();
      boxes[i].classList.toggle('lead', id === lead);
      boxes[i].style.setProperty('--tc', dark(t.color) ? t.ink : t.color);
    });
  }
  function clearSplit() { split = null; if (container) container.classList.remove('split'); }
  function renderSplit(t) {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.setScissorTest(true);
    SPLIT_BOXES.forEach((b, i) => {
      const cam = splitCams[i];
      const x = b.x0 * w, y = (1 - b.y1) * h, bw = (b.x1 - b.x0) * w, bh = (b.y1 - b.y0) * h;
      renderer.setViewport(x, y, bw, bh); renderer.setScissor(x, y, bw, bh);
      renderer.setClearColor(0x0b1028, 1);
      cam.aspect = bw / bh; cam.updateProjectionMatrix();
      if (cam.userData.base) {
        cam.position.copy(cam.userData.base);
        cam.position.x += Math.sin(t * 0.6 + i) * 0.04; cam.position.y += Math.sin(t * 0.8 + i * 2) * 0.02;
        cam.lookAt(cam.userData.look);
      }
      renderer.render(scene, cam);
    });
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.setClearColor(0x000000, 1);
  }
  /** Pick the split pair for a new bid by `id`: the previous different bidder vs this one. */
  function splitForBid(id) {
    const hist = (curLot && curLot.history) || [];
    let other = null;
    for (let i = hist.length - 2; i >= 0; i--) if (hist[i].team !== id) { other = hist[i].team; break; }
    if (!other) return false;
    if (split && ((split.a === other && split.b === id) || (split.a === id && split.b === other))) setSplit(split.a, split.b, id);
    else setSplit(other, id, id);
    return !!split;
  }

  /* ---------------- main loop ---------------- */
  function loop() {
    requestAnimationFrame(loop);
    if (!container || !container.isConnected || container.offsetWidth === 0) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    for (const a of arms) {
      const u = a.userData;
      u.cur += (u.target - u.cur) * (1 - Math.exp(-u.k * dt));
      a.rotation.x = u.cur;
    }
    for (const f of onFrame) f(dt, t);
    auct.yaw += (auct.yawT - auct.yaw) * (1 - Math.exp(-4 * dt));
    auct.group.rotation.y = auct.yaw;
    for (const tb of Object.values(tables)) {
      tb.glow += (tb.glowT - tb.glow) * (1 - Math.exp(-6 * dt));
      tb.skirtMat.emissiveIntensity = tb.glow;
      tb.bbMat.emissiveIntensity = 0.3 + tb.glow * 0.5;
      tb.people.forEach(p => { p.position.y = -0.2 + Math.sin(t * 1.6 + p.userData.phase) * 0.006; });
      if (tb.ring) tb.ring.material.color.setHSL(0.11, 1, 0.6 + Math.sin(t * 3) * 0.12);
    }
    flashLight.intensity *= Math.exp(-5 * dt);
    updateFX(dt, t);
    if (camMode === 'free' && controls) controls.update();
    else {
      const k = 1 - Math.exp(-2.4 * dt);
      camera.position.lerp(camGoal.pos, k);
      camLook.lerp(camGoal.look, k);
      camera.lookAt(camLook);
      if (camMode === 'broadcast') { camera.position.x += Math.sin(t * 0.7) * 0.004; camera.position.y += Math.sin(t * 0.9) * 0.003; }
    }
    if (split && camMode === 'broadcast') renderSplit(t);
    else if (fxOn && composer) composer.render(); else renderer.render(scene, camera);
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    if (composer) { composer.setSize(w, h); }
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  /* ================= effects: beams, hologram, confetti, crowd, ribbons ================= */
  let composer = null, bloom = null, fxOn = true;
  let tableBeam = null, leaderRing = null, holo = null, confetti = null, crowd = null;
  const heads = [];       // moving-head beams on the truss
  const ribbons = [];     // scrolling LED ribbons
  let sweepUntil = 0;

  function beamTexture() {
    const s = canvasTex(64, 256); const { ctx } = s;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,255,255,0.0)');
    g.addColorStop(0.15, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 256);
    s.tex.encoding = THREE.LinearEncoding;
    return s.tex;
  }
  let beamTex = null;
  function makeBeam(color, rBottom, len) {
    beamTex = beamTex || beamTexture();
    const geo = new THREE.CylinderGeometry(0.12, rBottom, len, 32, 1, true);
    geo.translate(0, -len / 2, 0); // origin at the lamp, beam hangs down -Y
    const m = new THREE.MeshBasicMaterial({ color, map: beamTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = 5;
    return mesh;
  }
  /** Point a beam (origin at lamp) at a world target. */
  function aimBeam(beam, from, to) {
    beam.position.copy(from);
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    beam.scale.set(1, len / beam.userData.len, 1);
  }

  function buildFX() {
    // team-coloured beam onto the leading table
    tableBeam = makeBeam(0xffd77a, 1.9, 12); tableBeam.userData.len = 12; tableBeam.visible = false; tableBeam.material.opacity = 0.26;
    scene.add(tableBeam);
    // glowing floor ring under the leading table
    leaderRing = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.75, 64),
      new THREE.MeshBasicMaterial({ color: 0xffd77a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    leaderRing.rotation.x = -Math.PI / 2; leaderRing.position.y = 0.03; leaderRing.visible = false;
    scene.add(leaderRing);
    // floating bid hologram
    const hs = canvasTex(640, 200);
    holo = new THREE.Sprite(new THREE.SpriteMaterial({ map: hs.tex, transparent: true, depthWrite: false }));
    holo.scale.set(2.6, 0.81, 1); holo.visible = false; holo.userData = { s: hs, pop: 0 };
    holo.renderOrder = 10;
    scene.add(holo);
    // moving heads on the front truss
    for (let i = 0; i < 6; i++) {
      const x = -11 + i * 4.4;
      const lamp = new THREE.Group(); lamp.position.set(x, 9.6, -4);
      const fixM = std(0x15171d, { metalness: 0.8, roughness: 0.3 });
      const base = box(0.5, 0.14, 0.36, fixM); base.position.y = 0.2; lamp.add(base);
      for (const sx of [-1, 1]) { const arm = box(0.05, 0.36, 0.12, fixM); arm.position.set(sx * 0.24, 0, 0); lamp.add(arm); }
      const body = cyl(0.2, 0.26, 0.42, fixM, 20); lamp.add(body);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.19, 20), new THREE.MeshBasicMaterial({ color: [0xffe3a0, 0xa8c8ff, 0xffa8d8][i % 3] }));
      lens.rotation.x = Math.PI / 2; lens.position.y = -0.215; lamp.add(lens);
      scene.add(lamp);
      const col = [0xffd77a, 0x5aa0ff, 0xff5ab4][i % 3];
      const b = makeBeam(col, 1.4, 14); b.userData.len = 14; b.material.opacity = 0.16;
      scene.add(b);
      heads.push({ lamp, beam: b, x, phase: i * 1.1 });
    }
    // gold edge lines on the stage
    const edgeM = new THREE.MeshBasicMaterial({ color: 0xffc95a });
    const e1 = box(22, 0.04, 0.04, edgeM); e1.position.set(0, 0.62, -7.42); scene.add(e1);
    const e2 = box(0.04, 0.04, 5.6, edgeM); e2.position.set(-11, 0.62, -10.2); scene.add(e2);
    const e3 = e2.clone(); e3.position.x = 11; scene.add(e3);
    // LED frame around the main screen
    const fm = new THREE.MeshBasicMaterial({ color: 0x3b7bff });
    for (const [w, h, x, y] of [[12.3, 0.06, 0, 7.45], [12.3, 0.06, 0, 2.05], [0.06, 5.4, -6.12, 4.75], [0.06, 5.4, 6.12, 4.75]]) {
      const f = box(w, h, 0.05, fm); f.position.set(x, y, -12.55); scene.add(f);
    }
    // scrolling LED ribbons on the walls
    const rs = canvasTex(2048, 96);
    rs.ctx.fillStyle = '#050a24'; rs.ctx.fillRect(0, 0, 2048, 96);
    rs.ctx.font = `700 54px ${FONT}`; rs.ctx.textBaseline = 'middle';
    const words = ['MEGA AUCTION 2025', '577 PLAYERS', '10 FRANCHISES', '₹120 CR PURSE', 'RIGHT TO MATCH'];
    let x = 20;
    for (let i = 0; x < 2048; i++) {
      const wtxt = words[i % words.length];
      rs.ctx.fillStyle = i % 2 ? '#ffd77a' : '#9fc2ff'; rs.ctx.fillText(wtxt, x, 52);
      x += rs.ctx.measureText(wtxt).width + 30;
      rs.ctx.fillStyle = '#e8b64c'; rs.ctx.fillText('•', x, 52); x += 50;
    }
    rs.tex.wrapS = THREE.RepeatWrapping;
    for (const [px, pz, ry, w] of [[-22.8, -1, Math.PI / 2, 40], [22.8, -1, -Math.PI / 2, 40], [0, 19.8, Math.PI, 44]]) {
      const t = rs.tex.clone(); t.needsUpdate = true; t.wrapS = THREE.RepeatWrapping; t.repeat.set(w / 14, 1);
      const r = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.7), new THREE.MeshBasicMaterial({ map: t, color: 0xdddddd }));
      r.position.set(px, 7.6, pz); r.rotation.y = ry; scene.add(r); ribbons.push(t);
    }
    // seated crowd on risers at the back
    const rows = 4, per = 18;
    const riserM = std(0x121733);
    for (let r = 0; r < rows; r++) {
      const riser = box(30, 0.35 * (r + 1), 1.4, riserM); riser.position.set(0, 0.175 * (r + 1), 10.5 + r * 1.4); scene.add(riser);
    }
    const bodyG = new THREE.BoxGeometry(0.44, 0.55, 0.26), headG = new THREE.SphereGeometry(0.13, 10, 8);
    const bodies = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: 0.8 }), rows * per);
    const headsM = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ roughness: 0.7 }), rows * per);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    let k = 0;
    for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) {
      if (Math.random() < 0.12) continue;
      const px = -13.6 + i * 1.6 + (Math.random() - 0.5) * 0.2, py = 0.35 * (r + 1), pz = 10.5 + r * 1.4;
      m4.makeTranslation(px, py + 0.62, pz); bodies.setMatrixAt(k, m4);
      c.setHSL(Math.random(), 0.35, 0.25 + Math.random() * 0.35); bodies.setColorAt(k, c);
      m4.makeTranslation(px, py + 1.05, pz); headsM.setMatrixAt(k, m4);
      c.setHex(SKIN[Math.floor(Math.random() * SKIN.length)]); headsM.setColorAt(k, c);
      k++;
    }
    bodies.count = headsM.count = k;
    scene.add(bodies); scene.add(headsM);
    crowd = { bodies, headsM };
    // confetti (instanced)
    const N = 500;
    const cm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.12), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), N);
    cm.count = 0; cm.frustumCulled = false;
    scene.add(cm);
    confetti = { mesh: cm, N, parts: [] };
  }

  function drawHolo(team, amt) {
    const { ctx, tex, w: W, h: Hh } = holo.userData.s;
    ctx.clearRect(0, 0, W, Hh);
    ctx.fillStyle = team.color; rr(ctx, 6, 6, W - 12, Hh - 12, 30); ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.25)'; rr(ctx, 20, 20, 170, Hh - 40, 20); ctx.fill();
    ctx.fillStyle = team.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    fit(ctx, team.id, 150, 84); ctx.fillText(team.id, 105, Hh / 2 + 4);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    fit(ctx, fmt(amt), W - 240, 104); ctx.fillText(fmt(amt), 215, Hh / 2 + 6);
    tex.needsUpdate = true;
  }
  function fxBid(team, amt) {
    const t = tables[team.id]; if (!t) return;
    const p = t.group.position;
    const col = new THREE.Color(dark(team.color) ? team.ink : team.color);
    tableBeam.material.color.copy(col); tableBeam.visible = true;
    aimBeam(tableBeam, new THREE.Vector3(p.x * 0.55, 9.7, p.z + 1.5), new THREE.Vector3(p.x, 0, p.z + 0.2));
    leaderRing.material.color.copy(col); leaderRing.position.set(p.x, 0.03, p.z + 0.3); leaderRing.visible = true;
    drawHolo(team, amt);
    holo.position.set(p.x, 3.55, p.z + 0.6); holo.visible = true; holo.userData.pop = 1;
  }
  function fxClear() { if (!tableBeam) return; tableBeam.visible = false; leaderRing.visible = false; holo.visible = false; }
  function burstConfetti(team, price) {
    const t = tables[team.id]; if (!t) return;
    const p = t.group.position;
    const n = price >= 1000 ? 420 : price >= 300 ? 220 : 90;
    const cols = [team.color, dark(team.color) ? team.ink : '#ffffff', '#ffd77a'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 2.4;
      confetti.parts.push({
        p: new THREE.Vector3(p.x + (Math.random() - 0.5) * 1.5, 4.2 + Math.random(), p.z + (Math.random() - 0.5) * 1.5),
        v: new THREE.Vector3(Math.cos(a) * s, 2 + Math.random() * 3.5, Math.sin(a) * s),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), w: (Math.random() - 0.5) * 12,
        c: new THREE.Color(cols[i % 3]), life: 3.5 + Math.random() * 1.5,
      });
    }
    if (confetti.parts.length > confetti.N) confetti.parts.splice(0, confetti.parts.length - confetti.N);
    if (price >= 300) sweepUntil = performance.now() + 2600;
  }
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1);
  function updateFX(dt, t) {
    // confetti
    const parts = confetti.parts;
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.life -= dt;
      if (q.life <= 0 || q.p.y < 0.02) { parts.splice(i, 1); continue; }
      q.v.y -= 3.2 * dt; q.v.multiplyScalar(1 - 0.9 * dt);
      q.p.addScaledVector(q.v, dt);
      q.r.x += q.w * dt; q.r.y += q.w * 0.7 * dt;
    }
    for (let i = 0; i < parts.length; i++) {
      _q.setFromEuler(parts[i].r); _m.compose(parts[i].p, _q, _s);
      confetti.mesh.setMatrixAt(i, _m); confetti.mesh.setColorAt(i, parts[i].c);
    }
    confetti.mesh.count = parts.length;
    confetti.mesh.instanceMatrix.needsUpdate = true;
    if (confetti.mesh.instanceColor) confetti.mesh.instanceColor.needsUpdate = true;
    // moving heads: slow idle drift, fast sweeps after big sales
    const sweeping = performance.now() < sweepUntil;
    for (const h of heads) {
      const sp = sweeping ? 2.6 : 0.35, amp = sweeping ? 9 : 4;
      const tx = h.x * 0.6 + Math.sin(t * sp + h.phase) * amp;
      const tz = (sweeping ? 2 : -6) + Math.cos(t * sp * 0.8 + h.phase) * (sweeping ? 7 : 3);
      aimBeam(h.beam, h.lamp.position, new THREE.Vector3(tx, 0, tz));
      h.beam.material.opacity += ((sweeping ? 0.42 : 0.13) - h.beam.material.opacity) * Math.min(1, dt * 4);
      h.lamp.lookAt(tx, 0, tz);
    }
    // leader ring pulse + hologram pop/bob
    if (leaderRing.visible) leaderRing.material.opacity = 0.55 + Math.sin(t * 5) * 0.35;
    if (holo.visible) {
      holo.userData.pop = Math.max(0, holo.userData.pop - dt * 3);
      const s = 1 + holo.userData.pop * 0.35;
      holo.scale.set(2.6 * s, 0.81 * s, 1);
      holo.position.y = 3.55 + Math.sin(t * 2) * 0.06;
    }
    for (const r of ribbons) r.offset.x = (r.offset.x + dt * 0.04) % 1;
    // auctioneer talks: little head nods while speaking
    if (auct) {
      const talking = (window.speechSynthesis && speechSynthesis.speaking) || (typeof GVoice !== 'undefined' && GVoice.speaking);
      const head = auct.group.userData.head;
      head.rotation.x = talking ? Math.sin(t * 9) * 0.07 : head.rotation.x * 0.9;
    }
  }

  function setupComposer() {
    if (!THREE.EffectComposer || !THREE.UnrealBloomPass || !THREE.GammaCorrectionShader) return;
    // multisampled target = anti-aliased edges even with post-processing (WebGL2)
    let rt;
    if (renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget) {
      const sz = renderer.getDrawingBufferSize(new THREE.Vector2());
      rt = new THREE.WebGLMultisampleRenderTarget(Math.max(1, sz.x), Math.max(1, sz.y), { format: THREE.RGBAFormat, encoding: THREE.LinearEncoding });
      rt.samples = 4;
    }
    composer = new THREE.EffectComposer(renderer, rt);
    composer.addPass(new THREE.RenderPass(scene, camera));
    bloom = new THREE.UnrealBloomPass(new THREE.Vector2(512, 512), 0.5, 0.4, 0.86);
    composer.addPass(bloom);
    grade = new THREE.ShaderPass(GRADE_SHADER);
    composer.addPass(grade);
  }
  /* filmic tone mapping (ACES), exposure, a touch of saturation and contrast, vignette, then sRGB */
  let grade = null;
  const GRADE_SHADER = {
    uniforms: { tDiffuse: { value: null }, exposure: { value: 1.0 }, sat: { value: 1.1 }, vig: { value: 0.32 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float exposure, sat, vig; varying vec2 vUv;
      vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      void main() {
        vec4 t = texture2D(tDiffuse, vUv);
        vec3 c = aces(t.rgb * exposure);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, sat);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);            // gentle S-curve
        vec2 d = vUv - 0.5; c *= 1.0 - vig * dot(d, d) * 2.0;
        gl_FragColor = vec4(toSRGB(clamp(c, 0.0, 1.0)), t.a);
      }`,
  };
  /* image-based lighting: a soft "studio" environment (ceiling light strips, LED wall glow) for reflections */
  function setupEnvironment() {
    if (!THREE.PMREMGenerator) return;
    const pm = new THREE.PMREMGenerator(renderer);
    const es = new THREE.Scene();
    es.add(new THREE.Mesh(new THREE.BoxGeometry(40, 14, 40), new THREE.MeshBasicMaterial({ color: 0x0a0f28, side: THREE.BackSide })));
    const panel = (w, h, col, k, pos, rot) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...pos); if (rot) m.rotation.set(...rot); es.add(m);
    };
    for (const z of [-9, -4, 1, 6]) panel(26, 1.2, 0xfff1d6, 4, [0, 6.8, z], [Math.PI / 2, 0, 0]);
    panel(12, 5, 0x5a78ff, 2.2, [0, 4.5, -19.8]);
    panel(40, 0.4, 0xe8b64c, 3, [-19.8, 3, 0], [0, Math.PI / 2, 0]);
    panel(40, 0.4, 0xe8b64c, 3, [19.8, 3, 0], [0, -Math.PI / 2, 0]);
    panel(8, 4, 0xffffff, 1.4, [0, 5, 19.8]);
    scene.environment = pm.fromScene(es, 0.035).texture;
    pm.dispose();
  }
  function setupShadows() {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.traverse(o => {
      if (!o.isMesh || o.userData.noShadow || o.material.blending === THREE.AdditiveBlending || o.material.isMeshBasicMaterial) return;
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }
  H.setFX = function (on) {
    fxOn = !!on;
    renderer.shadowMap.enabled = fxOn;
    scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    if (keyLight) keyLight.castShadow = fxOn;
    renderer.outputEncoding = THREE.sRGBEncoding; // render targets carry their own (linear) encoding
    return fxOn;
  };
  let keyLight = null;

  /* ---------------- public API ---------------- */
  H.init = function (el, state) {
    if (H.ready) return true;
    try {
      container = el; G = state;
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputEncoding = THREE.sRGBEncoding;
      el.prepend(renderer.domElement);
      scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x070b1a, 30, 60);
      camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 120);
      camera.position.copy(camGoal.pos);
      clock = new THREE.Clock();
      buildHall();
      buildFX();
      buildSplitDom();
      setupComposer();
      setupEnvironment();
      setupShadows();
      H.setFX(true);
      if (THREE.OrbitControls) {
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enabled = false; controls.enableDamping = true;
        controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 3; controls.maxDistance = 30;
      }
      new ResizeObserver(resize).observe(el);
      resize();
      drawMain(); drawPurse(); drawBids();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { drawMain(); drawPurse(); drawBids(); });
      H.ready = true;
      loop();
      // realistic Blender people (js/people3d.js) replace the box figures once loaded
      H._people = {
        tables, get auct() { return auct; }, makePaddle, makeGavel, onFrame, scene, get crowd() { return crowd; },
        refreshShadows() { if (fxOn) setupShadows(); },
      };
      if (window.People3D || typeof People3D !== 'undefined') { try { People3D.attach(H); } catch (e) { console.error('people3d', e); } }
      return true;
    } catch (e) {
      console.error('3D hall failed', e);
      return false;
    }
  };

  H.setMode = function (m) { camMode = m; clearSplit(); applyMode(); };
  /** Close-up shot for testing: H.shot('table', 'MI') or H.shot('auctioneer'). */
  H.shot = function (kind, id) {
    if (!H.ready) return; camMode = 'shot'; clearSplit();
    if (Array.isArray(kind)) setGoal(new THREE.Vector3(...kind[0]), new THREE.Vector3(...kind[1])); else if (kind === 'table') setGoal(...tableView(id, false)); else if (VIEW[kind]) setGoal(...VIEW[kind]());
    camera.position.copy(camGoal.pos); camLook.copy(camGoal.look);
  };
  /** Redraw screens (e.g. after a photo was imported). */
  H.redraw = function () { if (!H.ready) return; drawMain(); drawBids(); drawPurse(); };

  H.event = function (ev, state, a, b, c) {
    if (!H.ready) return;
    if (typeof People3D !== 'undefined' && /^(thinkEnd|bid|raise|sold|unsold|lot|set)$/.test(ev)) People3D.talk(ev === 'thinkEnd' && a ? a.id : null, false);
    G = state;
    const sim = G.simSet;
    switch (ev) {
      case 'set':
        curLot = null; overlay = null; fxClear(); clearSplit(); drawMain(); drawBids();
        if (!sim) { highlight(null); direct('stage'); }
        break;
      case 'lot':
        curLot = a; overlay = null;
        drawMain(); drawBids(); drawPurse();
        fxClear(); clearSplit();
        if (!sim) { highlight(null); direct('stage'); }
        break;
      case 'bid':
        if (sim) break;
        raisePaddle(a.id); highlight(a.id); fxBid(a, b);
        drawMain(); drawBids(); schedulePurse();
        if (!splitForBid(a.id)) { clearSplit(); direct('bid', a.id); }
        break;
      case 'raise':
        clearSplit(); raisePaddle(a.id, 2000); highlight(a.id); fxBid(a, b); drawMain(); drawBids(); direct('bid', a.id);
        break;
      case 'call':
        if (sim) break;
        if (a === 'twice') gavel('raise');
        if (a !== 'base') { clearSplit(); direct('auctioneer'); }
        break;
      case 'rtm':
        overlay = { type: 'rtm', team: a };
        clearSplit(); raisePaddle(a.id, 2200); highlight(a.id); if (curLot) fxBid(a, curLot.bid); drawMain(); direct('bid', a.id);
        break;
      case 'sold':
        overlay = { type: 'sold', team: a, price: b, how: c };
        drawMain(); drawBids(); drawPurse();
        if (sim) break;
        if (typeof People3D !== 'undefined') People3D.celebrate(a.id);   // handshakes and applause at the winning table
        gavel('strike'); highlight(a.id); fxBid(a, b); clearSplit();
        direct('auctioneer');
        setTimeout(() => { burstConfetti(a, b); direct('bid', a.id); lastCut = 0; }, 650);
        setTimeout(() => direct('stage'), 2300);
        break;
      case 'unsold':
        overlay = { type: 'unsold' };
        drawMain(); fxClear(); clearSplit();
        if (sim) break;
        gavel('strike'); highlight(null); direct('stage');
        break;
      case 'think':
        if (sim) break;
        if (window.People3D || typeof People3D !== 'undefined') People3D.talk(a.id, true);
        if (!split || (split.a !== a.id && split.b !== a.id)) { clearSplit(); direct('bid', a.id); lastCut = 0; }
        break;
      case 'purses':
        schedulePurse();
        break;
    }
  };
  function schedulePurse() {
    if (pursePending) return;
    const wait = Math.max(0, 250 - (performance.now() - lastPurseDraw));
    pursePending = true;
    setTimeout(() => { pursePending = false; drawPurse(); }, wait);
  }
})();
