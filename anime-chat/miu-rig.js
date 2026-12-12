/* Miu mini-rig — một nhân vật duy nhất tách part từ cùng một ảnh gốc:
   thân, đầu (mặt trống), mắt (lòng trắng + tròng riêng), mày, miệng,
   tóc mai hai bên. Cảm xúc là parameter nội suy liên tục trên Canvas,
   không đổi ảnh nên không nháy hình. Không thư viện, không license.
   Part sinh bằng anime-chat-source/build-rig-parts.py */
"use strict";

/* bbox [x, y] của từng part trong hệ tọa độ ảnh gốc 640x640 */
const MIU_PARTS = {
  bodyBase: [38, 347], headBase: [75, 36],
  eyeWhiteL: [213, 232], eyeWhiteR: [326, 232],
  irisL: [231, 228], irisR: [344, 228],
  lockL: [150, 285], lockR: [406, 285],
};
const EYE_L = [254, 252], EYE_R = [367, 252], MOUTH_C = [313, 330];

const MIU_PRESETS = {
  neutral:   { eyeOpen: 1,    browY: 0,   browAngle: 0,   mouthForm: .35, mouthOpen: 0,   cheek: .25, headTilt: 0,   headY: 0,  gazeX: 0,    gazeY: 0,    hairPose: 0, bookPose: 0 },
  happy:     { eyeOpen: .7,   browY: -5,  browAngle: -4,  mouthForm: 1,   mouthOpen: .3,  cheek: .55, headTilt: -2,  headY: -3, gazeX: 0,    gazeY: -.1,  hairPose: 0, bookPose: 0 },
  shy:       { eyeOpen: .8,   browY: -3,  browAngle: 6,   mouthForm: .55, mouthOpen: 0,   cheek: .95, headTilt: 3,   headY: 5,  gazeX: -.35, gazeY: .35,  hairPose: 0, bookPose: 0 },
  surprised: { eyeOpen: 1.15, browY: -11, browAngle: -6,  mouthForm: 0,   mouthOpen: .85, cheek: .3,  headTilt: 0,   headY: -5, gazeX: 0,    gazeY: -.15, hairPose: 0, bookPose: 0 },
  thinking:  { eyeOpen: .92,  browY: -2,  browAngle: 5,   mouthForm: .05, mouthOpen: 0,   cheek: .25, headTilt: -4,  headY: 2,  gazeX: -.45, gazeY: -.4,  hairPose: 0, bookPose: 0 },
  reading:   { eyeOpen: .85,  browY: 1,   browAngle: 0,   mouthForm: .3,  mouthOpen: 0,   cheek: .3,  headTilt: 1,   headY: 9,  gazeX: 0,    gazeY: .55,  hairPose: 0, bookPose: 1 },
  skeptical: { eyeOpen: .6,   browY: 3,   browAngle: 11,  mouthForm: -.25, mouthOpen: 0,  cheek: .2,  headTilt: 4,   headY: 1,  gazeX: .5,   gazeY: 0,    hairPose: 0, bookPose: 0 },
  waiting:   { eyeOpen: .95,  browY: -1,  browAngle: 2,   mouthForm: .15, mouthOpen: 0,   cheek: .25, headTilt: -3,  headY: 0,  gazeX: .65,  gazeY: -.1,  hairPose: 0, bookPose: 0 },
  sad:       { eyeOpen: .7,   browY: -4,  browAngle: 13,  mouthForm: -.8, mouthOpen: 0,   cheek: .18, headTilt: 2,   headY: 8,  gazeX: 0,    gazeY: .45,  hairPose: 0, bookPose: 0 },
  pout:      { eyeOpen: .66,  browY: 4,   browAngle: 12,  mouthForm: -.45, mouthOpen: .12, cheek: .6, headTilt: -3,  headY: 2,  gazeX: -.5,  gazeY: .1,   hairPose: 0, bookPose: 0 },
  love:      { eyeOpen: .78,  browY: -6,  browAngle: -5,  mouthForm: .9,  mouthOpen: .25, cheek: .9,  headTilt: -3,  headY: -2, gazeX: 0,    gazeY: -.05, hairPose: 0, bookPose: 0 },
  sleepy:    { eyeOpen: .3,   browY: 2,   browAngle: 3,   mouthForm: .1,  mouthOpen: .3,  cheek: .35, headTilt: 5,   headY: 10, gazeX: 0,    gazeY: .3,   hairPose: 0, bookPose: 0 },
  hair:      { eyeOpen: .9,   browY: -3,  browAngle: -3,  mouthForm: .5,  mouthOpen: 0,   cheek: .5,  headTilt: 4,   headY: 0,  gazeX: .3,   gazeY: -.1,  hairPose: 1, bookPose: 0 },
};

const MiuRig = (() => {
  let ctx, canvas, imgs = {}, ready = false;
  let cur = { ...MIU_PRESETS.neutral }, target = { ...MIU_PRESETS.neutral };
  let gazeOverride = null, blinkUntil = 0, nextBlink = performance.now() + 1800;
  let lockL = { a: 0, v: 0 }, lockR = { a: 0, v: 0 }, lastT = performance.now();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DPR = Math.min(2, devicePixelRatio || 1);

  function mount(el, basePath) {
    canvas = document.createElement("canvas");
    canvas.className = "miu-rig-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Miu");
    canvas.width = 640 * DPR; canvas.height = 680 * DPR;
    el.appendChild(canvas);
    ctx = canvas.getContext("2d");
    let loaded = 0;
    for (const name in MIU_PARTS) {
      const img = new Image();
      img.onload = () => { if (++loaded === Object.keys(MIU_PARTS).length) ready = true; };
      img.src = `${basePath}${name}.webp`;
      imgs[name] = img;
    }
    requestAnimationFrame(frame);
  }
  function setEmotion(name) { if (MIU_PRESETS[name]) target = { ...MIU_PRESETS[name] }; }
  function setGaze(x, y) { gazeOverride = (x == null) ? null : { x, y }; }

  function part(name, cx, cy, dx, dy, rot, sx, sy) {
    const [bx, by] = MIU_PARTS[name], img = imgs[name];
    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.rotate(rot * Math.PI / 180);
    ctx.scale(sx, sy);
    ctx.drawImage(img, bx - cx, by - cy);
    ctx.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!ready) return;
    const dt = Math.min(50, now - lastT); lastT = now;
    const k = 1 - Math.pow(.0018, dt / 1000);
    for (const key in target) cur[key] += (target[key] - cur[key]) * k;

    const t = now / 1000;
    const breath = reduced ? 0 : Math.sin(t * 1.25) * 2.6;
    const sway = reduced ? 0 : Math.sin(t * .55) * .9;
    if (!reduced && now > nextBlink) {
      blinkUntil = now + 150;
      nextBlink = now + 2400 + Math.random() * 2600 + (Math.random() < .16 ? -2100 : 0);
    }
    const eye = Math.max(.05, cur.eyeOpen * (now < blinkUntil ? .06 : 1));
    const gx = (gazeOverride ? gazeOverride.x : cur.gazeX) * 6;
    const gy = (gazeOverride ? gazeOverride.y : cur.gazeY) * 4.5;
    const tilt = cur.headTilt + sway;

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, 640, 680);
    ctx.translate(0, 26);

    /* thân thở nhẹ, đầu nghiêng quanh cổ (320, 405) */
    part("bodyBase", 320, 520, 0, breath, 0, 1, 1);
    ctx.save();
    ctx.translate(gx * .5, cur.headY + breath * .45);
    ctx.translate(320, 405); ctx.rotate(tilt * Math.PI / 180); ctx.translate(-320, -405);

    part("headBase", 320, 230, 0, 0, 0, 1, 1);

    /* má hồng theo parameter */
    ctx.save();
    for (const cx of [248, 392]) {
      const g = ctx.createRadialGradient(cx, 302, 2, cx, 302, 30);
      g.addColorStop(0, `rgba(244,155,132,${cur.cheek * .55})`);
      g.addColorStop(1, "rgba(244,155,132,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx, 302, 30, 16, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    /* mắt: lòng trắng + tròng dịch theo hướng nhìn, khép mi bằng scaleY */
    for (const [white, iris, [cx, cy]] of [["eyeWhiteL", "irisL", EYE_L], ["eyeWhiteR", "irisR", EYE_R]]) {
      ctx.save();
      ctx.translate(cx, cy); ctx.scale(1, eye); ctx.translate(-cx, -cy);
      part(white, cx, cy, 0, 0, 0, 1, 1);
      part(iris, cx, cy, gx, gy, 0, 1, 1);
      ctx.restore();
    }
    /* mày + mũi + miệng vẽ nét trực tiếp: sạch, biến dạng theo parameter */
    ctx.save();
    ctx.strokeStyle = "#4a3428"; ctx.lineWidth = 4.6; ctx.lineCap = "round";
    for (const [cx, dir] of [[254, -1], [367, 1]]) {
      ctx.save();
      ctx.translate(cx, 219 + cur.browY);
      ctx.rotate(dir * cur.browAngle * Math.PI / 180);
      ctx.beginPath();
      ctx.moveTo(-27, 3); ctx.quadraticCurveTo(0, -7, 27, 1);
      ctx.stroke(); ctx.restore();
    }
    ctx.strokeStyle = "rgba(205,140,105,.85)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(312, 292); ctx.quadraticCurveTo(317, 304, 311, 309); ctx.stroke();
    const f = cur.mouthForm, mw = 19 + Math.abs(f) * 7, my = 331 + cur.mouthOpen * 4;
    if (cur.mouthOpen > .03) {
      ctx.fillStyle = "#8c3b34";
      ctx.beginPath();
      ctx.ellipse(MOUTH_C[0], my + 3, 8.5, cur.mouthOpen * 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#b45a4a"; ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(MOUTH_C[0] - mw, my - f * 4);
    ctx.quadraticCurveTo(MOUTH_C[0], my + f * 19, MOUTH_C[0] + mw, my - f * 4);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    /* tóc mai: lò xo theo nghiêng đầu */
    const spring = (s, drive) => {
      s.v += ((drive - s.a) * .012 - s.v * .055) * (dt / 16.7);
      s.a += s.v * (dt / 16.7);
      return s.a;
    };
    const drive = reduced ? 0 : tilt * .85 + Math.sin(t * .9) * .7;
    part("lockL", 198, 300, gx * .3, breath * .5, spring(lockL, drive), 1, 1);
    part("lockR", 442, 300, gx * .3, breath * .5, spring(lockR, drive * 1.15) + cur.hairPose * 5, 1, 1);

    if (cur.bookPose > .02) drawBook(cur.bookPose);
  }

  function drawBook(a) {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(0, (1 - a) * 46);
    const poly = (pts, fill) => {
      ctx.fillStyle = fill; ctx.beginPath();
      pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath(); ctx.fill();
    };
    poly([[320, 552], [212, 522], [212, 640], [320, 666]], "#a8574e");
    poly([[320, 552], [428, 522], [428, 640], [320, 666]], "#c06a5e");
    poly([[320, 562], [228, 536], [228, 630], [320, 652]], "#fff6e8");
    poly([[320, 562], [412, 536], [412, 630], [320, 652]], "#fff6e8");
    ctx.strokeStyle = "#cbb69b"; ctx.lineWidth = 3; ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(246, 562 + i * 22); ctx.lineTo(300, 576 + i * 22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(340, 576 + i * 22); ctx.lineTo(394, 562 + i * 22); ctx.stroke();
    }
    ctx.fillStyle = "#ffe3d3";
    for (const cx of [218, 422]) {
      ctx.beginPath(); ctx.ellipse(cx, 634, 19, 25, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  return { mount, setEmotion, setGaze, presets: Object.keys(MIU_PRESETS) };
})();
