// The end-of-game scene behind the result card: a stage with fireworks and sparklers for a win,
// a quiet scene with slowly drifting light for a loss, and a few twinkles for a draw.
// Loaded only when a game ends. Nothing moves for people who prefer reduced motion, or with Animation speed off.
//
// Everything moves by the clock, not by the frame, so the show runs at the same speed and ends on time on every
// screen. The number of sparks is limited, and drops when a device can't keep up. The glow is a second, wide and
// faint stroke: canvas shadows look the same but cost many times more to draw.

const WIN_COLOURS = ['#F8DE97', '#E3A81F', '#FF6FB5', '#B98CFF', '#5EE0D6', '#7EE07A', '#FFFFFF', '#FF9A4D'];
const MOST = 900;        // sparks in the air at once
const STEP = 1000 / 60;  // the speeds below are per sixtieth of a second

export function celebrate(kind, host) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.anim === 'off';
  const fast = document.documentElement.dataset.anim === 'fast';
  const layer = document.createElement('div');
  layer.className = 'celebrate ' + kind + (host ? ' in-host' : '');
  layer.setAttribute('aria-hidden', 'true');
  // the stage: three spotlights (the lit floor is drawn under the fox, in site.css)
  layer.innerHTML = '<i class="spot s1"></i><i class="spot s2"></i><i class="spot s3"></i>';
  if (host) host.prepend(layer); else document.body.appendChild(layer);
  if (still) return () => layer.remove();

  const c = document.createElement('canvas');
  layer.appendChild(c);
  const ctx = c.getContext('2d');
  const dpr = Math.min(1.5, devicePixelRatio || 1);
  let W = 0, H = 0;
  const size = () => { W = host ? host.clientWidth : innerWidth; H = host ? host.clientHeight : innerHeight; c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = 'round'; };
  size();
  addEventListener('resize', size);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  let parts = [];   // every moving thing: { x, y, vx, vy, life, max, kind, … }
  // how long new rockets go up for; the last sparks fade within about a second after
  const duration = (kind === 'win' ? 4200 : 4500) * (fast ? 0.6 : 1);
  const speed = kind === 'win' ? 1.35 : 1;
  let raf = 0, stopped = false, t0 = 0, last = 0;
  let load = 1;   // 1: the full show; less when frames come slowly

  // ---- a win: a volley of rockets that burst in the sky, sparklers at the foot of the stage
  function rocket() {
    const x = rnd(W * 0.12, W * 0.88), top = rnd(H * 0.12, H * 0.42), col = pick(WIN_COLOURS);
    parts.push({ x, y: H + 10, vx: rnd(-0.6, 0.6), vy: -Math.sqrt(2 * 0.2 * (H - top)), g: 0.2, life: 0, max: 400, kind: 'rocket', col });
  }
  function burst(x, y, col) {
    const n = Math.min(Math.round(rnd(90, 130) * load), MOST - parts.length), sp = rnd(4.5, 7) * Math.min(1.2, Math.max(0.6, W / 900)), two = Math.random() < 0.4 ? pick(WIN_COLOURS) : col;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.05, 0.05), v = sp * rnd(0.55, 1);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.05, drag: 0.975, life: 0, max: rnd(55, 80), kind: 'spark', col: i % 3 ? col : two, r: rnd(1.6, 2.6) });
    }
    // one soft flash where it bursts
    parts.push({ x, y, vx: 0, vy: 0, g: 0, life: 0, max: 14, kind: 'flash', col: '#FFF6D6', r: 26 });
  }
  function sparkler(x) {
    parts.push({ x: x + rnd(-6, 6), y: H - 6, vx: rnd(-1.2, 1.2), vy: -rnd(5, 9), g: 0.2, life: 0, max: rnd(30, 50), kind: 'spark', col: pick(['#FFF3C4', '#F8DE97', '#FFFFFF']), r: rnd(0.8, 1.6) });
  }
  // ---- a loss: soft light drifting up; a draw: twinkles
  function mote() { parts.push({ x: rnd(0, W), y: H + 10, vx: rnd(-0.2, 0.2), vy: -rnd(0.3, 0.8), g: 0, life: 0, max: rnd(260, 420), kind: 'mote', col: pick(['#C9B8E8', '#9FB5D8', '#E8D9C0']), r: rnd(2, 5) }); }
  function twinkle() { parts.push({ x: rnd(W * 0.1, W * 0.9), y: rnd(H * 0.1, H * 0.6), vx: 0, vy: 0, g: 0, life: 0, max: rnd(40, 70), kind: 'twinkle', col: pick(['#F8DE97', '#FFFFFF']), r: rnd(2, 4) }); }

  const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  function draw(p, fade) {
    if (p.kind === 'rocket') {
      ctx.fillStyle = '#FFF3C4';
      ctx.globalAlpha = 1; dot(p.x, p.y, 2);
      ctx.globalAlpha = 0.4; dot(p.x - p.vx * 2, p.y - p.vy * 2, 1.4);
    } else if (p.kind === 'spark') {
      // a short streak along its path reads as a firework rather than a dot
      ctx.strokeStyle = p.col;
      ctx.beginPath(); ctx.moveTo(p.x - p.vx * 3, p.y - p.vy * 3); ctx.lineTo(p.x, p.y);
      if (load > 0.5) { ctx.globalAlpha = fade * 0.22; ctx.lineWidth = p.r * 3.6; ctx.stroke(); }
      ctx.globalAlpha = fade; ctx.lineWidth = p.r; ctx.stroke();
    } else if (p.kind === 'flash') {
      ctx.fillStyle = p.col;
      ctx.globalAlpha = fade * 0.18; dot(p.x, p.y, p.r * (3 - fade));
      ctx.globalAlpha = fade * 0.5; dot(p.x, p.y, p.r * (2 - fade));
    } else {
      const a = p.kind === 'twinkle' ? Math.sin(Math.PI * p.life / p.max) : Math.min(1, fade * 1.5) * 0.7;
      ctx.fillStyle = p.col;
      ctx.globalAlpha = Math.max(0, a * 0.22); dot(p.x, p.y, p.r * 2.6);
      ctx.globalAlpha = Math.max(0, a); dot(p.x, p.y, p.r);
      if (p.kind === 'twinkle') { ctx.fillRect(p.x - p.r * 2.5, p.y - 0.5, p.r * 5, 1); ctx.fillRect(p.x - 0.5, p.y - p.r * 2.5, 1, p.r * 5); }
    }
  }

  let nextRocket = 250, nextSparkle = 0, nextMote = 0, nextTwinkle = 0;
  function frame(t) {
    if (stopped) return;
    if (!t0) { t0 = last = t; if (kind === 'win') for (let i = 0; i < 4; i++) rocket(); }   // a win opens with a volley
    const gap = Math.min(250, t - last);   // a tab left in the background doesn't jump ahead
    last = t;
    if (gap > 28) load = Math.max(0.3, load - 0.06); else if (gap && gap < 20) load = Math.min(1, load + 0.01);
    const el = t - t0, running = el < duration, k = gap / STEP * speed;
    ctx.clearRect(0, 0, W, H);
    if (running) {
      if (kind === 'win') {
        // then two or three rockets are kept in the air
        if (el > nextRocket) { rocket(); if (load > 0.5) rocket(); if (load > 0.8 && Math.random() < 0.6) rocket(); nextRocket = el + rnd(220, 400); }
        if (el > nextSparkle && el < duration - 700) { for (let i = 0; i < 4 * load; i++) sparkler(W * (i % 2 ? 0.06 : 0.94)); nextSparkle = el + 25; }
      } else if (kind === 'lose') {
        if (el > nextMote) { mote(); nextMote = el + 90; }
      } else if (el > nextTwinkle) { twinkle(); nextTwinkle = el + 160; }
    }
    const now = parts;
    parts = [];
    for (const p of now) {
      p.life += k;
      if (p.drag) { const d = p.drag ** k; p.vx *= d; p.vy *= d; }
      p.vy += p.g * k; p.x += p.vx * k; p.y += p.vy * k;
      if (p.kind === 'rocket' && p.vy >= -0.5) { burst(p.x, p.y, p.col); continue; }   // the top of its climb
      const fade = 1 - p.life / p.max;
      if (fade <= 0 || (p.vy > 0 && p.y > H + 40)) continue;
      draw(p, fade);
      parts.push(p);
    }
    ctx.globalAlpha = 1;
    if (running || parts.length) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => { stopped = true; cancelAnimationFrame(raf); removeEventListener('resize', size); layer.classList.add('going'); setTimeout(() => layer.remove(), 300); };
}
