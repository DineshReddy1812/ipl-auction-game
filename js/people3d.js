'use strict';
/* ============================================================
 * Realistic 3D people for the auction hall.
 *
 * The models are made in Blender with MPFB (MakeHuman, CC0 assets) by
 * tools/blender/make_people.py and packed into js/people-data.js.
 * hall3d.js first builds simple box figures; once the models are parsed
 * this file puts a Blender person inside each figure and hides the boxes.
 *
 *  - Franchise tables: three people in the team-management jersey (the
 *    T-shirt recoloured to the team colour with a contrasting collar and
 *    shoulder yoke). Mostly men, with a woman where one usually sat at the
 *    real table. The middle one holds the paddle.
 *  - Bids: the paddle comes up with a springy, natural arm motion (shoulder
 *    and elbow aimed by simple IK), a little hold wobble and a lean.
 *  - "Need a moment": the three turn to each other and talk (head turns,
 *    leaning in, hand gestures, nods) until the team decides.
 *  - Audience: the same people, posed with hands on their laps, baked into
 *    static instanced meshes (cheap to draw) and seated on the risers.
 * ============================================================ */
const People3D = (() => {
  const P = {};
  const models = {};          // name -> gltf.scene (template)
  const rigs = [];
  let api = null;
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qf = new THREE.Quaternion();
  const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d0 = new THREE.Vector3(), _d1 = new THREE.Vector3();

  /* who sits where, left to right; the middle one (seat 2) holds the paddle — broad look of the real 2025 tables */
  const CAST = {
    CSK: ['j_ind_young', 'j_ind_mid', 'j_for_old', 'j_ind_b', 'j_ind_young'],
    MI: ['f_tee', 'j_ind_b', 'j_ind_young', 'j_ind_mid', 'j_for_mid'],
    RCB: ['j_ind_young', 'j_for_mid', 'j_for_old', 'j_ind_b', 'j_ind_mid'],
    KKR: ['j_ind_young', 'j_ind_mid', 'j_ind_b', 'j_for_mid', 'j_ind_young'],
    SRH: ['f_tee', 'j_ind_mid', 'j_for_old', 'j_ind_b', 'j_ind_young'],
    DC: ['j_ind_b', 'j_ind_young', 'j_ind_mid', 'j_for_mid', 'j_ind_young'],
    PBKS: ['f_tee', 'j_ind_mid', 'j_for_old', 'j_ind_young', 'j_ind_b'],
    RR: ['j_ind_young', 'j_for_mid', 'j_ind_mid', 'j_ind_b', 'j_for_old'],
    GT: ['j_ind_b', 'j_ind_mid', 'j_for_mid', 'j_ind_young', 'j_ind_mid'],
    LSG: ['j_ind_young', 'j_ind_mid', 'j_ind_b', 'j_for_old', 'j_ind_young'],
  };
  // seats sit on an arc round the table, each facing its centre (must match hall3d SEAT_ANG / SEAT_R / PADDLE_SEAT)
  const SEAT_ANG = [-1.45, -0.72, 0, 0.72, 1.45], SEAT_R = 1.32, NSEAT = 5, PADDLE_SEAT = 2;
  /** where seat j is, seen from seat i, in seat i's own frame (it faces -z, +x = its right) */
  function seatLocal(i, j) {
    const a = SEAT_ANG[i];
    const vx = (Math.sin(SEAT_ANG[j]) - Math.sin(a)) * SEAT_R, vz = (Math.cos(SEAT_ANG[j]) - Math.cos(a)) * SEAT_R;
    return [vx * Math.cos(a) - vz * Math.sin(a), vx * Math.sin(a) + vz * Math.cos(a)];
  }
  /** head yaw for seat i to look at seat j (positive = toward the figure's left) */
  function lookYaw(i, j) { const [lx, lz] = seatLocal(i, j); return Math.atan2(-lx, -lz); }
  // handshake partners after a successful bid (the paddle holder lifts the paddle instead)
  const PARTNER = { 0: 1, 1: 0, 3: 4, 4: 3 };

  function b64ToBuf(b64) {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  }
  function load() {
    if (!window.PEOPLE_GLB || !THREE.GLTFLoader || !THREE.SkeletonUtils) return Promise.resolve(false);
    const loader = new THREE.GLTFLoader();
    const jobs = Object.entries(window.PEOPLE_GLB).map(([name, b64]) => new Promise(res => {
      try {
        loader.parse(b64ToBuf(b64), '', g => { models[name] = g.scene; res(true); }, e => { console.warn('people model', name, e); res(false); });
      } catch (e) { console.warn('people model', name, e); res(false); }
    }));
    return Promise.all(jobs).then(r => r.some(Boolean));
  }

  /* ---------------- materials ---------------- */
  const isShirt = m => /casualsuit06/i.test(m.name);
  // keeps only the white T-shirt pixels (not the jeans or the chest print) for recolouring
  const WHITE_MASK = `float lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      float white = smoothstep(0.35, 0.6, lo) * (1.0 - smoothstep(0.08, 0.2, hi - lo));
      float shade = clamp(lo * 1.3, 0.0, 1.0);`;

  /** team jersey: team colour body, ink-coloured collar and shoulder yoke */
  function jerseyMaterial(m, team, top) {
    const mat = m.clone();
    const u = { teamColor: { value: new THREE.Color(team.color) }, inkColor: { value: new THREE.Color(team.ink) }, shirtTop: { value: top } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vShirtPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vShirtPos = position;');
      sh.fragmentShader = 'uniform vec3 teamColor; uniform vec3 inkColor; uniform float shirtTop; varying vec3 vShirtPos;\n' +
        sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          { ${WHITE_MASK}
            float collar = step(shirtTop - 0.04, vShirtPos.y);
            float yoke = step(shirtTop - 0.13, vShirtPos.y) * smoothstep(0.08, 0.11, abs(vShirtPos.x));
            vec3 jc = mix(teamColor, inkColor, clamp(collar + yoke, 0.0, 1.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, jc * (0.35 + 0.75 * shade), white); }`);
    };
    mat.customProgramCacheKey = () => 'team-jersey';
    return mat;
  }
  /** audience T-shirt: each instance gets its own colour (instanceColor -> vColor) */
  function crowdShirtMaterial(m) {
    const mat = m.clone();
    mat.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `
        #ifdef USE_COLOR
          { ${WHITE_MASK}
            diffuseColor.rgb = mix(diffuseColor.rgb, vColor * (0.35 + 0.75 * shade), white); }
        #endif`);
    };
    mat.customProgramCacheKey = () => 'crowd-shirt';
    return mat;
  }
  function fixAlpha(m) {
    if (m.transparent || m.alphaTest) { m.transparent = false; m.alphaTest = /lash|brow/i.test(m.name) ? 0.25 : 0.45; m.depthWrite = true; }
    m.envMapIntensity = 0.6;
    // skin: a soft sheen; hair: less plastic; clothes: matte fabric
    if (/skin|body|human/i.test(m.name)) { m.roughness = 0.58; m.metalness = 0; }
    else if (/hair|short|bob|long|ponytail|brow|lash/i.test(m.name)) { m.roughness = 0.7; m.metalness = 0; m.envMapIntensity = 0.35; }
    else if (/suit|shoe/i.test(m.name)) { m.roughness = /shoe/i.test(m.name) ? 0.35 : 0.85; }
    if (m.map) m.map.anisotropy = 8;
  }
  function prepMaterials(root, team, dim) {
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      o.frustumCulled = false; // skinned bounds don't follow the pose
      fixAlpha(o.material);
      if (dim && /suit/i.test(o.material.name)) { o.material = o.material.clone(); o.material.color.multiplyScalar(dim); } // keep a white suit from blooming
      if (team && isShirt(o.material)) {
        o.geometry.computeBoundingBox();
        o.material = jerseyMaterial(o.material, team, o.geometry.boundingBox.max.y);
      }
    });
  }

  function bonesOf(root) {
    const b = {};
    root.traverse(o => { if (o.isBone) b[o.name] = o; });
    return b;
  }

  /* ---------------- bone helpers ---------------- */
  /** rotate a bone by `angle` about an axis given in world space (on top of its current pose) */
  function rotWorld(bone, axisWorld, angle) {
    if (!bone || !angle) return;
    bone.parent.getWorldQuaternion(_q).invert();
    _v.copy(axisWorld).applyQuaternion(_q).normalize();
    _q2.setFromAxisAngle(_v, angle);
    bone.quaternion.premultiply(_q2);
  }
  /** turn `bone` so its direction (bone -> child) moves a fraction s toward dirWorld */
  function aimBone(bone, child, dirWorld, s) {
    if (!bone || !child || s <= 0) return;
    bone.updateMatrixWorld(true);
    bone.getWorldPosition(_a); child.getWorldPosition(_b);
    _d0.subVectors(_b, _a).normalize();
    _d1.copy(_d0).lerp(dirWorld, Math.min(1, s)).normalize();
    _q2.setFromUnitVectors(_d0, _d1);
    bone.parent.getWorldQuaternion(_qp);
    _q.copy(_qp).invert().multiply(_q2).multiply(_qp);
    bone.quaternion.premultiply(_q);
    bone.updateMatrixWorld(true);
  }
  const _t = new THREE.Vector3();
  /** a direction given in the figure's own frame (faces -z, +x = its right) -> world */
  const dirW = (x, y, z) => _t.set(x, y, z).applyQuaternion(_qf).normalize();

  const CTRL = ['upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'head', 'neck_01', 'spine_03'];

  /** Put the Blender model `name` inside the box figure `fig` and hide the boxes. */
  function dress(fig, name, opts = {}) {
    const tpl = models[name]; if (!tpl) return null;
    fig.traverse(o => { if (o.isMesh && !o.userData.keep) o.visible = false; });
    const person = THREE.SkeletonUtils.clone(tpl);
    person.rotation.y = Math.PI;                 // models face +z, figures face -z
    person.position.set(0, opts.y || 0, opts.z || 0);
    fig.add(person);
    prepMaterials(person, opts.team, opts.dim);
    const bones = bonesOf(person);
    const rest = {};
    for (const n of CTRL) if (bones[n]) rest[n] = bones[n].quaternion.clone();
    const headProxy = new THREE.Object3D();      // hall3d animates head.rotation (glance / nod) on this
    fig.userData.head = headProxy;
    const r = {
      fig, person, bones, rest, arms: fig.userData.arms || [], head: headProxy, kind: opts.kind || 'seat',
      team: opts.teamId, seat: opts.seat, gain: opts.gain || 1, unbend: opts.unbend == null ? 0.55 : opts.unbend,
      raise: 0, raiseV: 0, talk: 0, gest: 0, phase: Math.random() * 10,
    };
    rigs.push(r);
    return r;
  }

  /** Hold a prop (paddle / gavel, built hanging down -Y) in a hand. Its pose is set every frame in place(). */
  function toHand(r, side, prop, along, scale) {
    if (!r.bones['hand_' + side] || !r.bones['lowerarm_' + side] || !prop) return;
    prop.parent && prop.parent.remove(prop);
    if (scale) prop.scale.setScalar(scale);
    r.fig.add(prop);
    prop.traverse(o => { if (o.isMesh) { o.visible = true; o.userData.keep = true; } });
    r.prop = { obj: prop, side, along: along * (scale || 1) };
  }

  /* the prop runs on along the forearm, its face turned to the figure's front (-z) */
  const _h = new THREE.Vector3(), _e = new THREE.Vector3(), _px = new THREE.Vector3(), _py = new THREE.Vector3(), _pz = new THREE.Vector3(), _m = new THREE.Matrix4();
  function place(r) {
    const p = r.prop; if (!p) return;
    r.bones['hand_' + p.side].getWorldPosition(_h); r.fig.worldToLocal(_h);
    r.bones['lowerarm_' + p.side].getWorldPosition(_e); r.fig.worldToLocal(_e);
    _py.subVectors(_e, _h).normalize();               // prop +Y points back up the forearm, so -Y runs past the hand
    _pz.set(0, 0, -1); _pz.addScaledVector(_py, -_pz.dot(_py));
    if (_pz.lengthSq() < 1e-4) _pz.set(0, 1, 0).addScaledVector(_py, -_py.y);
    _pz.normalize(); _px.crossVectors(_py, _pz);
    _m.makeBasis(_px, _py, _pz); p.obj.quaternion.setFromRotationMatrix(_m);
    p.obj.position.copy(_h).addScaledVector(_py, p.along);   // the grip (local y = -along) sits in the hand
  }

  /* ---------------- team talk ("Need a moment") ---------------- */
  const talking = {};   // teamId -> { speaker, next }
  P.talk = function (teamId, on) {
    if (on && teamId) talking[teamId] = { speaker: PADDLE_SEAT, next: 0 };
    else if (teamId) delete talking[teamId];
    else for (const k of Object.keys(talking)) delete talking[k];
  };

  /* ---------------- celebration after a successful bid ---------------- */
  const celebrating = {};   // teamId -> start time
  let clockNow = 0;
  P.celebrate = function (teamId) { if (teamId) celebrating[teamId] = -1; };   // start time is stamped on the next frame
  const win = (e, a, b, fade = 0.35) => Math.max(0, Math.min(1, (e - a) / fade, (b - e) / fade));

  /* ---------------- per-frame animation ---------------- */
  const _ax = new THREE.Vector3(), _up = new THREE.Vector3(), _fw = new THREE.Vector3();
  function update(dt, time) {
    dt = Math.min(dt || 0.016, 0.05);
    clockNow = time;
    for (const s of Object.values(talking)) {
      if (time > s.next) { s.speaker = (s.speaker + 1 + Math.floor(Math.random() * (NSEAT - 1))) % NSEAT; s.next = time + 1.1 + Math.random() * 1.3; }
    }
    for (const [id, t0] of Object.entries(celebrating)) { if (t0 < 0) celebrating[id] = time; else if (time - t0 > 5) delete celebrating[id]; }
    for (const r of rigs) {
      const B = r.bones;
      for (const n of CTRL) if (B[n]) B[n].quaternion.copy(r.rest[n]);
      r.fig.getWorldQuaternion(_qf);
      _ax.set(1, 0, 0).applyQuaternion(_qf);     // figure's side axis (+x = its right)
      _up.set(0, 1, 0).applyQuaternion(_qf);
      _fw.set(0, 0, -1).applyQuaternion(_qf);    // figure's forward

      let yaw = r.head.rotation.y, pitch = r.head.rotation.x, leanF = 0, leanS = 0;

      // talk: ease in/out; look at whoever speaks (the speaker looks from one listener to the other)
      const tk = r.team && talking[r.team];
      r.talk += ((tk ? 1 : 0) - r.talk) * (1 - Math.exp(-4 * dt));
      let speaking = false;
      if (r.talk > 0.01 && r.seat != null) {
        const sp = tk ? tk.speaker : PADDLE_SEAT;
        speaking = sp === r.seat;
        let target = sp;
        // the speaker looks from one neighbour to the other
        if (speaking) target = Math.sin(time * 0.9 + r.phase) > 0 ? Math.min(NSEAT - 1, r.seat + 1) : Math.max(0, r.seat - 1);
        if (target === r.seat) target = r.seat === 0 ? 1 : r.seat - 1;
        const want = THREE.MathUtils.clamp(lookYaw(r.seat, target), -1.1, 1.1);
        yaw += want * r.talk;
        leanS += -Math.sign(want) * 0.1 * r.talk;
        leanF += 0.14 * r.talk;
        pitch += (speaking ? Math.sin(time * 5.2 + r.phase) * 0.06 : Math.max(0, Math.sin(time * 2.3 + r.phase)) * -0.08) * r.talk;
      }
      r.gest += ((speaking ? 1 : 0) * r.talk - r.gest) * (1 - Math.exp(-5 * dt));

      // celebration: 0.2–2.4 s handshakes with a neighbour, 2.2–4.6 s applause
      const c0 = r.team != null && celebrating[r.team];
      const ce = c0 != null && c0 !== false ? time - c0 : 99;
      const shake = r.seat in PARTNER ? win(ce, 0.2, 2.4) : 0, clap = win(ce, 2.2, 4.6), cheer = win(ce, 0, 4.4);
      if (shake > 0) {
        const want = THREE.MathUtils.clamp(lookYaw(r.seat, PARTNER[r.seat]), -1.2, 1.2);
        yaw += want * shake; leanS += -Math.sign(want) * 0.12 * shake; leanF += 0.08 * shake;
        pitch += Math.sin(time * 4 + r.phase) * 0.04 * shake;
      }
      if (clap > 0) { yaw *= 1 - clap * 0.7; pitch += (-0.06 + Math.sin(time * 3 + r.phase) * 0.04) * clap; }

      // paddle raise: spring toward the hall's arm target, so it overshoots a touch and settles
      if (r.prop && r.kind === 'seat') {
        const u = r.arms[1] && r.arms[1].userData;
        let tgt = u ? THREE.MathUtils.clamp((u.target - u.rest) / (2.85 - u.rest), 0, 1) : 0;
        if (cheer > 0) tgt = Math.max(tgt, 0.95 * cheer);     // the winning paddle goes up again
        const up = tgt > r.raise, k = up ? 95 : 32, c = up ? 12 : 10.5;
        r.raiseV += (k * (tgt - r.raise) - c * r.raiseV) * dt;
        r.raise = THREE.MathUtils.clamp(r.raise + r.raiseV * dt, -0.05, 1.12);
        const s = Math.max(0, r.raise);
        leanF += 0.07 * s; leanS -= 0.05 * s; pitch -= 0.12 * s;
      }

      // torso lean (forward / sideways) on the upper spine
      rotWorld(B.spine_03, _ax, -leanF);
      rotWorld(B.spine_03, _fw, leanS);
      r.person.updateMatrixWorld(true);

      if (r.kind === 'auct') {
        // auctioneer: the hall's gavel / pointing arms drive the shoulders and elbows
        r.arms.forEach((a, i) => {
          const side = i === 0 ? 'l' : 'r';
          const d = (a.userData.cur - a.userData.rest) * r.gain;
          rotWorld(B['upperarm_' + side], _ax, d);
          r.person.updateMatrixWorld(true);
          rotWorld(B['lowerarm_' + side], _ax, -d * r.unbend);
        });
        r.person.updateMatrixWorld(true);
      } else {
        const s = Math.max(0, r.raise);
        if (s > 0.001) {
          const wob = Math.sin(time * 6.5 + r.phase) * 0.05 * Math.min(1, s);
          aimBone(B.upperarm_r, B.lowerarm_r, dirW(0.32, 0.7, -0.62).clone(), s);
          aimBone(B.lowerarm_r, B.hand_r, dirW(0.05 + wob, 1, -0.16).clone(), s);
        }
        if (shake > 0.01) {
          // right hand out to the neighbour's: aim at the point halfway between us, at chest height, and shake
          const [lx, lz] = seatLocal(r.seat, PARTNER[r.seat]);
          const sh = Math.sin(time * 11 + r.seat) * 0.1;
          aimBone(B.upperarm_r, B.lowerarm_r, dirW(lx * 0.5 - 0.2, -0.35, lz * 0.5 - 0.15).clone(), 0.9 * shake);
          aimBone(B.lowerarm_r, B.hand_r, dirW(lx * 0.5 - 0.1, -0.05 + sh, lz * 0.5 - 0.1).clone(), shake);
        }
        if (clap > 0.01 && !r.prop) {
          // applause: both forearms up in front of the chest, hands meeting and parting
          const k = Math.sin(time * 13 + r.phase) * 0.16;
          aimBone(B.lowerarm_r, B.hand_r, dirW(-0.42 + k, 0.55, -0.72).clone(), 0.85 * clap);
          aimBone(B.lowerarm_l, B.hand_l, dirW(0.42 - k, 0.55, -0.72).clone(), 0.85 * clap);
        }
        if (r.gest > 0.01) {
          // talking hands: forearms lift off the table and move a little
          const g = r.gest, w = Math.sin(time * 3.1 + r.phase), w2 = Math.sin(time * 2.4 + r.phase * 1.7);
          aimBone(B.lowerarm_l, B.hand_l, dirW(0.35 + 0.15 * w, 0.45 + 0.2 * w2, -0.85).clone(), 0.55 * g);
          if (!r.prop || r.raise < 0.05) aimBone(B.lowerarm_r, B.hand_r, dirW(-0.3 - 0.12 * w2, 0.35 + 0.15 * w, -0.88).clone(), 0.4 * g);
        }
      }

      rotWorld(B.head, _up, yaw);
      rotWorld(B.head, _ax, pitch);
      r.person.updateMatrixWorld(true);
      if (r.prop) place(r);
    }
  }

  /* ---------------- audience ---------------- */
  /** bake a (skinned) mesh in its current pose into a static geometry, in world space */
  function bakeMesh(mesh) {
    const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    const out = new THREE.BufferGeometry();
    const Pa = new Float32Array(pos.count * 3), Na = nor ? new Float32Array(nor.count * 3) : null;
    const v = new THREE.Vector3(), n = new THREE.Vector3(), acc = new THREE.Matrix4(), m3 = new THREE.Matrix3();
    if (mesh.isSkinnedMesh) {
      mesh.skeleton.update();
      const bm = mesh.skeleton.boneMatrices, nb = mesh.skeleton.bones.length;
      const BK = [];   // per bone: world * bindInverse * boneMatrix * bind
      for (let k = 0; k < nb; k++) {
        const M = new THREE.Matrix4().fromArray(bm, k * 16);
        BK.push(new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).multiply(M).multiply(mesh.bindMatrix));
      }
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, e = acc.elements;
      const SI = si.array, SW = sw.array, sis = si.itemSize, sws = sw.itemSize;
      const wScale = sw.normalized ? (SW instanceof Uint8Array ? 1 / 255 : SW instanceof Uint16Array ? 1 / 65535 : 1) : 1;
      for (let i = 0; i < pos.count; i++) {
        e.fill(0);
        for (let j = 0; j < 4; j++) {
          const w = SW[i * sws + j] * wScale; if (!w) continue;
          const be = BK[SI[i * sis + j]].elements;
          for (let q = 0; q < 16; q++) e[q] += w * be[q];
        }
        v.fromBufferAttribute(pos, i).applyMatrix4(acc); Pa[i * 3] = v.x; Pa[i * 3 + 1] = v.y; Pa[i * 3 + 2] = v.z;
        if (Na) { n.fromBufferAttribute(nor, i).applyMatrix3(m3.setFromMatrix4(acc)).normalize(); Na[i * 3] = n.x; Na[i * 3 + 1] = n.y; Na[i * 3 + 2] = n.z; }
      }
    } else {
      m3.getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); Pa[i * 3] = v.x; Pa[i * 3 + 1] = v.y; Pa[i * 3 + 2] = v.z;
        if (Na) { n.fromBufferAttribute(nor, i).applyMatrix3(m3).normalize(); Na[i * 3] = n.x; Na[i * 3 + 1] = n.y; Na[i * 3 + 2] = n.z; }
      }
    }
    out.setAttribute('position', new THREE.BufferAttribute(Pa, 3));
    if (Na) out.setAttribute('normal', new THREE.BufferAttribute(Na, 3));
    if (g.attributes.uv) out.setAttribute('uv', g.attributes.uv);
    if (g.index) out.setIndex(g.index);
    out.computeBoundingSphere();
    return out;
  }
  /** pose a copy of a model with hands resting on the lap (head turned a little) and bake it */
  function bakeLap(tpl, lookYaw) {
    const c = THREE.SkeletonUtils.clone(tpl);
    c.rotation.y = Math.PI;                 // face -z (the stage), like the figures
    c.updateMatrixWorld(true);
    const B = bonesOf(c);
    _qf.identity();
    for (const [side, sx] of [['l', -1], ['r', 1]]) {
      aimBone(B['upperarm_' + side], B['lowerarm_' + side], dirW(0.1 * sx, -0.93, -0.3).clone(), 1);
      aimBone(B['lowerarm_' + side], B['hand_' + side], dirW(-0.22 * sx, -0.42, -0.88).clone(), 1);
    }
    if (lookYaw) rotWorld(B.head, new THREE.Vector3(0, 1, 0), lookYaw);
    c.updateMatrixWorld(true);
    const parts = [];
    c.traverse(o => { if (o.isMesh) parts.push({ geo: bakeMesh(o), mat: o.material }); });
    return parts;
  }
  const CROWD_SHIRTS = ['#F9CD05', '#004BA0', '#C8102E', '#3A225D', '#F26522', '#17479E', '#DD1F2D', '#E4007C', '#1C2C5B', '#1D7FD6',
    '#ffffff', '#202020', '#5a6b7d', '#2e7d4f', '#8b5a2b', '#d9d2c3', '#7a1f3d', '#3b6ea5'];
  function buildAudience() {
    const crowd = api.crowd, scene = api.scene;
    if (!crowd || !scene) return;
    const names = ['j_ind_young', 'j_ind_mid', 'j_ind_b', 'j_for_mid', 'j_for_old', 'f_tee', 'j_ind_young', 'j_ind_b'].filter(n => models[n]);
    if (!names.length) return;
    const variants = names.map((n, i) => bakeLap(models[n], (i % 3 - 1) * 0.25));
    const rows = 4, per = 24, seats = variants.map(() => []);
    const benchM = new THREE.MeshStandardMaterial({ color: 0x1a1f3d, roughness: 0.8 });
    for (let r = 0; r < rows; r++) {
      const y = 0.35 * (r + 1), z = 10.5 + r * 1.4;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(29.5, 0.46, 0.5), benchM);
      bench.position.set(0, y + 0.23, z + 0.32); scene.add(bench);
      for (let i = 0; i < per; i++) {
        if (Math.random() < 0.1) continue;
        const x = -13.5 + i * (27 / (per - 1)) + (Math.random() - 0.5) * 0.15;
        seats[Math.floor(Math.random() * variants.length)].push({ x, y, z: z + 0.2, yaw: (Math.random() - 0.5) * 0.3 - x * 0.012 });
      }
    }
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), ps = new THREE.Vector3(), col = new THREE.Color(), yAx = new THREE.Vector3(0, 1, 0);
    variants.forEach((parts, vi) => {
      const list = seats[vi]; if (!list.length) return;
      for (const part of parts) {
        const shirt = isShirt(part.mat);
        const mat = shirt ? crowdShirtMaterial(part.mat) : part.mat.clone();
        fixAlpha(mat);
        const im = new THREE.InstancedMesh(part.geo, mat, list.length);
        im.frustumCulled = false;
        list.forEach((s, k) => {
          qq.setFromAxisAngle(yAx, s.yaw); ps.set(s.x, s.y, s.z);
          im.setMatrixAt(k, m4.compose(ps, qq, sc));
          if (shirt) im.setColorAt(k, col.set(CROWD_SHIRTS[Math.floor(Math.random() * CROWD_SHIRTS.length)]));
        });
        scene.add(im);
      }
    });
    crowd.bodies.visible = false; crowd.headsM.visible = false;
  }

  /** Called by hall3d.js once the hall is built. */
  P.attach = function (H) {
    api = H._people; if (!api) return;
    load().then(ok => {
      if (!ok) return;
      for (const [id, tb] of Object.entries(api.tables)) {
        const team = G.teams[id];
        const cast = CAST[id] || ['j_ind_young', 'j_ind_mid', 'j_ind_b', 'j_for_mid', 'j_ind_young'];
        tb.people.forEach((fig, k) => {
          const r = dress(fig, models[cast[k]] ? cast[k] : 'j_ind_young', { y: 0.2, z: 0.17, team, teamId: id, seat: k });
          if (r && k === PADDLE_SEAT) toHand(r, 'r', api.makePaddle(team), 0.6, 0.75);
          // the two extra outer seats don't cast shadows (keeps 50 people cheap to draw)
          if (r && (k === 0 || k === NSEAT - 1)) r.person.traverse(o => { if (o.isMesh) { o.castShadow = false; o.userData.noShadow = true; } });
        });
      }
      const a = api.auct;
      if (a) {
        const r = dress(a.group, 'auctioneer', { kind: 'auct', gain: 0.9, unbend: 0.35, dim: 0.6 });
        if (r) toHand(r, 'r', api.makeGavel(), 0.6, 0.8);
      }
      try { buildAudience(); } catch (e) { console.warn('audience', e); }
      api.onFrame.push(update);
      api.refreshShadows();
      document.body.classList.add('people-hd');
    });
  };
  P._rigs = rigs; P._talking = talking; P._cel = celebrating; P._now = () => clockNow; P._update = update;
  return P;
})();
