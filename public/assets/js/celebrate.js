// The end-of-game scene behind the result card: a stage with fireworks, confetti and sparklers for a win,
// a quiet scene with slowly drifting light for a loss, and a few twinkles for a draw.
// Loaded only when a game ends. Nothing moves for people who prefer reduced motion, or with Animation speed off.

const WIN_COLOURS = ['#F8DE97', '#E3A81F', '#FF6FB5', '#B98CFF', '#5EE0D6', '#7EE07A', '#FFFFFF', '#FF9A4D'];
const CONFETTI = ['#F8DE97', '#E3A81F', '#FF6FB5', '#5EE0D6', '#7EE07A', '#B98CFF', '#FFFFFF'];

export function celebrate(kind, host) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.anim === 'off';
  const fast = document.documentElement.dataset.anim === 'fast';
  const layer = document.createElement('div');
  layer.className = 'celebrate ' + kind + (host ? ' in-host' : '');
  layer.setAttribute('aria-hidden', 'true');
  // the stage: bunting along the top and three spotlights (the lit floor is drawn under the fox, in site.css)
  layer.innerHTML = '<i class="bunting"></i><i class="spot s1"></i><i class="spot s2"></i><i class="spot s3"></i>';
  if (host) host.prepend(layer); else document.body.appendChild(layer);
  if (still) return () => layer.remove();

  const c = document.createElement('canvas');
  layer.appendChild(c);
  const ctx = c.getContext('2d');
  const dpr = Math.min(2, devicePixelRatio || 1);
  let W = 0, H = 0;
  const size = () => { W = host ? host.clientWidth : innerWidth; H = host ? host.clientHeight : innerHeight; c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  addEventListener('resize', size);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const parts = [];   // every moving thing: { x, y, vx, vy, life, max, draw }
  const duration = (kind === 'win' ? 6000 : 4500) * (fast ? 0.6 : 1);
  const t0 = performance.now();
  let raf = 0, stopped = false;

  // ---- a win: rockets that burst, confetti from the top, sparklers at the foot of the stage
  function rocket() {
    const x = rnd(W * 0.12, W * 0.88), top = rnd(H * 0.12, H * 0.42), col = pick(WIN_COLOURS);
    parts.push({ x, y: H + 10, vx: rnd(-0.6, 0.6), vy: -(Math.sqrt(2 * 0.16 * (H - top)) ), g: 0.16, life: 0, max: 400, kind: 'rocket', col, top });
  }
  function burst(x, y, col) {
    const n = Math.round(rnd(80, 120)), sp = rnd(4, 6.5) * Math.min(1.2, Math.max(0.6, W / 900)), two = Math.random() < 0.4 ? pick(WIN_COLOURS) : col;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.05, 0.05), v = sp * rnd(0.55, 1);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.05, drag: 0.975, life: 0, max: rnd(60, 90), kind: 'spark', col: i % 3 ? col : two, r: rnd(1.6, 2.6) });
    parts.push({ x, y, vx: 0, vy: 0, g: 0, life: 0, max: 14, kind: 'flash', col: '#FFF6D6', r: 26 });
    }
  }
  function confetti(n) {
    for (let i = 0; i < n; i++) parts.push({ x: rnd(0, W), y: rnd(-H * 0.3, -10), vx: rnd(-1, 1), vy: rnd(1.5, 3.2), g: 0.02, life: 0, max: 400, kind: 'confetti', col: pick(CONFETTI), w: rnd(5, 9), h: rnd(8, 13), rot: rnd(0, 6), vr: rnd(-0.15, 0.15), sway: rnd(0, 6) });
  }
  function sparkler(x) {
    for (let i = 0; i < 3; i++) parts.push({ x: x + rnd(-6, 6), y: H - 6, vx: rnd(-1.2, 1.2), vy: -rnd(5, 9), g: 0.2, life: 0, max: rnd(30, 50), kind: 'spark', col: pick(['#FFF3C4', '#F8DE97', '#FFFFFF']), r: rnd(0.8, 1.6) });
  }
  // ---- a loss: soft light drifting up; a draw: twinkles
  function mote() { parts.push({ x: rnd(0, W), y: H + 10, vx: rnd(-0.2, 0.2), vy: -rnd(0.3, 0.8), g: 0, life: 0, max: rnd(260, 420), kind: 'mote', col: pick(['#C9B8E8', '#9FB5D8', '#E8D9C0']), r: rnd(2, 5) }); }
  function twinkle() { parts.push({ x: rnd(W * 0.1, W * 0.9), y: rnd(H * 0.1, H * 0.6), vx: 0, vy: 0, g: 0, life: 0, max: rnd(40, 70), kind: 'twinkle', col: pick(['#F8DE97', '#FFFFFF']), r: rnd(2, 4) }); }

  if (kind === 'win') confetti(140);
  let nextRocket = 100, nextMote = 0, nextTwinkle = 0;
  function frame(t) {
    if (stopped) return;
    const el = t - t0, running = el < duration;
    ctx.clearRect(0, 0, W, H);
    if (running) {
      if (kind === 'win') {
        if (el > nextRocket) { rocket(); if (Math.random() < 0.5) rocket(); nextRocket = el + rnd(380, 700); }
        if (el < duration - 1500) { sparkler(W * 0.06); sparkler(W * 0.94); }
        if (el < 2600 && Math.random() < 0.25) confetti(3);
      } else if (kind === 'lose') {
        if (el > nextMote) { mote(); nextMote = el + 90; }
      } else if (el > nextTwinkle) { twinkle(); nextTwinkle = el + 160; }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life++;
      if (p.drag) { p.vx *= p.drag; p.vy *= p.drag; }
      p.vy += p.g; p.x += p.vx; p.y += p.vy;
      if (p.kind === 'rocket') {
        // a short trail, then the burst at the top of its climb
        ctx.globalAlpha = 1; ctx.fillStyle = '#FFF3C4';
        ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, 7); ctx.fill();
        ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(p.x - p.vx * 2, p.y - p.vy * 2, 1.4, 0, 7); ctx.fill();
        if (p.vy >= -0.5) { burst(p.x, p.y, p.col); parts.splice(i, 1); }
        continue;
      }
      const fade = 1 - p.life / p.max;
      if (fade <= 0 || p.y > H + 40) { parts.splice(i, 1); continue; }
      if (p.kind === 'confetti') {
        p.rot += p.vr; p.x += Math.sin((p.life + p.sway * 10) / 12) * 0.6;
        ctx.save(); ctx.globalAlpha = Math.min(1, fade * 2); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.col; ctx.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.life / 9)), p.w, p.h * Math.abs(Math.cos(p.life / 9)) + 1); ctx.restore();
      } else {
        const a = p.kind === 'twinkle' ? Math.sin(Math.PI * p.life / p.max) : p.kind === 'mote' ? Math.min(1, fade * 1.5) * 0.7 : fade;
        ctx.globalAlpha = Math.max(0, a);
        ctx.fillStyle = p.col;
        ctx.shadowColor = p.col; ctx.shadowBlur = p.kind === 'spark' ? 8 : 12;
        if (p.kind === 'spark') {
          // a short streak along its path reads as a firework rather than a dot
          ctx.strokeStyle = p.col; ctx.lineWidth = p.r; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x - p.vx * 3, p.y - p.vy * 3); ctx.lineTo(p.x, p.y); ctx.stroke();
        } else if (p.kind === 'flash') {
          ctx.globalAlpha = fade * 0.5; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (2 - fade), 0, 7); ctx.fill();
        } else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
        if (p.kind === 'twinkle') { ctx.fillRect(p.x - p.r * 2.5, p.y - 0.5, p.r * 5, 1); ctx.fillRect(p.x - 0.5, p.y - p.r * 2.5, 1, p.r * 5); }
        ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
    if (running || parts.length) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => { stopped = true; cancelAnimationFrame(raf); removeEventListener('resize', size); layer.classList.add('going'); setTimeout(() => layer.remove(), 300); };
}
