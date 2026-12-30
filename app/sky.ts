/* The whole celebration: canvas scenery, fireworks, lanterns, countdown and sound.
   startSky() wires everything to the DOM rendered by <NewYear /> and returns a cleanup function. */

/* ---------- Things you may want to change ---------- */
export const GREETING = 'Happy New Year';
const COLORS = ['#ffd27a', '#ff6b3d', '#5fe0b5', '#fff3da', '#ff8fa8', '#7cc8ff'];
const PREVIEW_SECONDS = 5;

type Ctx = CanvasRenderingContext2D;
type Mode = 'count' | 'preview' | 'party';
interface Grain { x: number; y: number; vx: number; vy: number; tx: number; ty: number; size: number; color: string; phase: number }
interface Shell { x: number; y: number; sx: number; tx: number; ty: number; t: number; time: number; color: string }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; age: number; fall: number; drag: number; color: string; long: number }
interface Flash { x: number; y: number; r: number; age: number; color: string }
interface Lantern { x: number; y: number; size: number; speed: number; text?: string; phase: number; age: number }

const TAU = Math.PI * 2;
const P = Math.PI;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const layer = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });

/* ---------- Art deco digits, drawn as single strokes in a 1 x 1.6 box ---------- */
const DIGITS: Record<string, (c: Ctx) => void> = {
  0: c => { c.arc(.5, .5, .5, P, 0); c.arc(.5, 1.1, .5, 0, P); c.closePath(); },
  1: c => { c.moveTo(.2, .3); c.lineTo(.6, 0); c.lineTo(.6, 1.6); },
  2: c => { c.arc(.5, .5, .5, P, .2 * P); c.lineTo(.05, 1.6); c.lineTo(1, 1.6); },
  3: c => { c.arc(.5, .4, .4, 1.1 * P, .5 * P); c.arc(.5, 1.2, .4, -.5 * P, .9 * P); },
  4: c => { c.moveTo(.75, 1.6); c.lineTo(.75, 0); c.lineTo(0, 1.1); c.lineTo(1, 1.1); },
  5: c => { c.moveTo(.95, 0); c.lineTo(.15, 0); c.lineTo(.1, .7); c.arc(.5, 1.1, .5, -.75 * P, .85 * P); },
  6: c => { c.moveTo(.8, 0); c.arc(.5, 1.1, .5, -.83 * P, 1.17 * P); },
  7: c => { c.moveTo(0, 0); c.lineTo(1, 0); c.lineTo(.35, 1.6); },
  8: c => { c.arc(.5, .4, .4, .5 * P, 2.5 * P); c.arc(.5, 1.2, .4, -.5 * P, 1.5 * P); },
  9: c => { c.translate(1, 1.6); c.scale(-1, -1); DIGITS[6](c); }
};

export function startSky(): () => void {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const canvas = $<HTMLCanvasElement>('sky'), ctx = canvas.getContext('2d')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Everything below is torn down by the returned cleanup.
  const abort = new AbortController(), signal = abort.signal;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
  };
  let raf = 0;

  let W = 0, H = 0, dpr = 1, horizon = 0, unit = 0, yearY = 0;
  let backdrop: HTMLCanvasElement, city: HTMLCanvasElement, mirror: HTMLCanvasElement;
  let grains: Grain[] = [], shells: Shell[] = [], sparks: Spark[] = [], flashes: Flash[] = [], lanterns: Lantern[] = [];
  let shown = '', finaleUntil = 0, nextShell = 0, nextLantern = 0;
  const pointer = { x: -999, y: -999 };

  /* ---------- Date logic: always follows the visitor's own clock ---------- */
  const opened = new Date();
  const inJanuary = opened.getMonth() === 0;
  let mode: Mode = inJanuary ? 'party' : 'count';
  const newYear = opened.getFullYear() + (inJanuary ? 0 : 1);
  const target = new Date(newYear, 0, 1).getTime();
  let previewEnd = 0, lastTick: number | null = null;

  function pointsFor(text: string) {
    const gap = .42, pad = .2;
    const units = text.length + gap * (text.length - 1);
    const off = layer(Math.ceil((units + pad * 2) * unit), Math.ceil((1.6 + pad * 2) * unit));
    const c = off.getContext('2d', { willReadFrequently: true })!;
    c.lineCap = 'butt'; c.lineJoin = 'round';
    // A wide stroke, hollowed out, with a fine line down its centre.
    ([[.27, 'source-over'], [.17, 'destination-out'], [.055, 'source-over']] as const).forEach(([width, op]) => {
      c.globalCompositeOperation = op;
      [...text].forEach((ch, i) => {
        c.save();
        c.scale(unit, unit);
        c.translate(pad + i * (1 + gap), pad);
        c.beginPath();
        DIGITS[ch](c);
        c.lineWidth = width;
        c.stroke();
        c.restore();
      });
    });
    const data = c.getImageData(0, 0, off.width, off.height).data;
    const step = Math.max(2.3, unit * .026), pts: [number, number][] = [];
    for (let y = 0; y < off.height; y += step)
      for (let x = 0; x < off.width; x += step)
        if (data[((y | 0) * off.width + (x | 0)) * 4 + 3] > 120)
          pts.push([x + (W - off.width) / 2, y + yearY - off.height / 2]);
    return pts;
  }

  function showDigits(text: string, force?: boolean) {
    if (text === shown && !force) return;
    shown = text;
    const pts = pointsFor(text);
    for (let i = pts.length - 1; i > 0; i--) {           // shuffle so grains cross over
      const j = Math.floor(Math.random() * (i + 1));
      [pts[i], pts[j]] = [pts[j], pts[i]];
    }
    const old = grains;
    grains = pts.map(([tx, ty], i) => {
      const g = old.length ? old[i % old.length] : null;
      const start = calm || !g ? { x: tx, y: ty } : g;
      return {
        x: start.x, y: start.y, vx: g ? g.vx : 0, vy: g ? g.vy : 0, tx, ty,
        size: Math.max(1.7, unit * .019) * rand(.75, 1.3),
        color: Math.random() < .12 ? '#ff9d5c' : Math.random() < .3 ? '#fff3da' : '#ffd27a',
        phase: rand(0, TAU)
      };
    });
  }

  /* ---------- Scenery (drawn once per resize) ---------- */
  function buildScene() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    horizon = Math.round(H * .78);
    unit = Math.min(W * .84 / 5.6, H * .3 / 1.6, 170);
    yearY = Math.max(H * .27, unit * .95 + 70);
    if (H < 480) yearY = H * .31;
    document.documentElement.style.setProperty('--below-year', yearY + unit * 1.02 + 6 + 'px');

    backdrop = layer(W * dpr, H * dpr);
    let c = backdrop.getContext('2d')!;
    c.scale(dpr, dpr);
    const g = c.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#041118'); g.addColorStop(.55, '#0a2c37'); g.addColorStop(.85, '#1d4d52'); g.addColorStop(1, '#8a6a48');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 6500; i++) {
      c.globalAlpha = rand(.15, .75); c.fillStyle = '#e8f4ef';
      const r = rand(.5, 1.4);
      c.fillRect(rand(0, W), Math.pow(Math.random(), 1.4) * horizon * .8, r, r);
    }

    city = layer(W * dpr, H * dpr);
    c = city.getContext('2d')!;
    c.scale(dpr, dpr);
    ([['#14383f', .11, .3], ['#04141b', .085, 1]] as const).forEach(([fill, tall, lit], row) => {
      for (let x = -20; x < W;) {
        const bw = rand(20, 58), bh = H * tall * rand(.35, 1.25) + (row ? 0 : 14);
        const mid = x + bw / 2;
        c.fillStyle = fill;
        c.fillRect(x, horizon - bh, bw, bh);
        const crown = Math.random();
        if (crown < .4) {                                  // stepped tower with a mast
          c.fillRect(x + bw * .18, horizon - bh - 7, bw * .64, 8);
          c.fillRect(x + bw * .34, horizon - bh - 14, bw * .32, 8);
          c.fillRect(mid - .75, horizon - bh - 14 - rand(6, 22), 1.5, 26);
        } else if (crown < .58) {                          // pitched roof
          c.beginPath(); c.moveTo(x, horizon - bh + 1); c.lineTo(mid, horizon - bh - bw * .5); c.lineTo(x + bw, horizon - bh + 1); c.fill();
        }
        for (let wy = horizon - bh + 6; wy < horizon - 5; wy += 7)
          for (let wx = x + 5; wx < x + bw - 5; wx += 6)
            if (Math.random() < .3) {
              c.globalAlpha = lit * rand(.35, .95);
              c.fillStyle = Math.random() < .8 ? '#ffc56b' : '#bfe8dd';
              c.fillRect(wx, wy, 2, 3);
            }
        c.globalAlpha = 1;
        x += bw + (Math.random() < .25 ? rand(3, 12) : 0);
      }
    });
    mirror = layer(Math.ceil(W / 2), Math.ceil(horizon / 2));
    if (shown) { grains = []; showDigits(shown, true); }
  }

  /* ---------- Fireworks ---------- */
  function launch(x = rand(W * .08, W * .92), y = rand(H * .08, H * .5)) {
    if (shells.length > 24) return;
    y = Math.min(y, horizon - 60);
    const sx = x + rand(-50, 50), time = rand(.75, 1.05);
    shells.push({ x: sx, y: horizon, sx, tx: x, ty: y, t: 0, time, color: pick(COLORS) });
  }

  function burst(x: number, y: number, color: string) {
    const kind = pick(['peony', 'peony', 'ring', 'willow', 'double']);
    const power = Math.min(W, H) * rand(.26, .42);
    const n = sparks.length > 1800 ? 28 : kind === 'ring' ? 54 : 88;
    const second = pick(COLORS), tilt = rand(.35, 1), spin = rand(0, P);
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + rand(-.04, .04);
      const v = power * Math.sqrt(rand(.06, 1));
      let col = color, life = rand(1.1, 1.9), fall = 48, drag = 1.7;
      let vx = Math.cos(a) * v, vy = Math.sin(a) * v;
      if (kind === 'ring') {
        const ex = Math.cos(a) * power * .85, ey = Math.sin(a) * power * .85 * tilt;
        vx = ex * Math.cos(spin) - ey * Math.sin(spin); vy = ex * Math.sin(spin) + ey * Math.cos(spin);
      }
      if (kind === 'willow') { col = '#ffc56b'; life = rand(2, 3.1); fall = 62; drag = 1.35; vx *= .8; vy *= .8; }
      if (kind === 'double' && i % 2) { col = second; vx *= .5; vy *= .5; }
      sparks.push({ x, y, vx, vy, life, age: 0, fall, drag, color: col, long: kind === 'willow' ? .2 : .085 });
    }
    flashes.push({ x, y, r: power * 1.5, age: 0, color });
    boom(x);
  }

  /* ---------- Lanterns ---------- */
  function release(text?: string) {
    const mine = Boolean(text);
    const size = mine ? 25 : rand(7, 14);
    lanterns.push({ x: mine ? W / 2 + pick([-1, 1]) * W * rand(.24, .36) : rand(0, W), y: mine ? H * .86 : horizon + 5,
      size, speed: mine ? 36 : rand(9, 18), text, phase: rand(0, TAU), age: 0 });
    if (lanterns.length > 40) lanterns.shift();
  }

  function drawLantern(l: Lantern, t: number) {
    const s = l.size, x = l.x + Math.sin(t * .6 + l.phase) * s * .7;
    const fade = Math.min(1, l.age * 2, Math.max(0, (l.y + 60) / 110));
    ctx.save();
    ctx.globalAlpha = fade * .5;
    const halo = ctx.createRadialGradient(x, l.y, 0, x, l.y, s * 2.6);
    halo.addColorStop(0, 'rgba(255,140,50,.75)'); halo.addColorStop(1, 'rgba(255,140,50,0)');
    ctx.fillStyle = halo; ctx.fillRect(x - s * 3, l.y - s * 3, s * 6, s * 6);
    ctx.globalAlpha = fade;
    const body = ctx.createLinearGradient(0, l.y - s, 0, l.y + s);
    body.addColorStop(0, '#d9531f'); body.addColorStop(.6, '#ff9d3f'); body.addColorStop(1, '#ffeab0');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x - s * .5, l.y + s);
    ctx.bezierCurveTo(x - s * .7, l.y, x - s * 1.05, l.y - s, x, l.y - s * 1.1);
    ctx.bezierCurveTo(x + s * 1.05, l.y - s, x + s * .7, l.y, x + s * .5, l.y + s);
    ctx.fill();
    if (l.text) {
      ctx.font = '500 17px ' + getComputedStyle(document.body).fontFamily;
      ctx.textAlign = 'center';
      const half = Math.min(ctx.measureText(l.text).width, W - 24) / 2;
      const tx = Math.max(half + 12, Math.min(W - half - 12, x));
      ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,26,34,.85)';
      ctx.strokeText(l.text, tx, l.y + s + 24, W - 24);
      ctx.fillStyle = '#fff3da';
      ctx.fillText(l.text, tx, l.y + s + 24, W - 24);
    }
    ctx.restore();
  }

  /* ---------- Sound (generated, no audio files) ---------- */
  let audio: AudioContext | null = null, noise: AudioBuffer | null = null, soundOn = false;
  function boom(x: number) {
    if (!soundOn || !audio) return;
    const t = audio.currentTime, src = audio.createBufferSource(), low = audio.createBiquadFilter(), gain = audio.createGain();
    src.buffer = noise; src.playbackRate.value = rand(.6, 1.1);
    low.type = 'lowpass'; low.frequency.setValueAtTime(rand(700, 1300), t); low.frequency.exponentialRampToValueAtTime(70, t + .9);
    gain.gain.setValueAtTime(.32, t); gain.gain.exponentialRampToValueAtTime(.001, t + 1.2);
    src.connect(low).connect(gain);
    if (audio.createStereoPanner) {
      const pan = audio.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, x / W * 2 - 1)) * .7;
      gain.connect(pan).connect(audio.destination);
    } else gain.connect(audio.destination);
    src.start(t); src.stop(t + 1.3);
  }
  function chime(freq: number, length = .5) {
    if (!soundOn || !audio) return;
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + length);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + length);
  }

  /* ---------- Countdown ---------- */
  const two = (n: number) => String(n).padStart(2, '0');
  const set = (id: string, v: string) => { if ($(id).textContent !== v) $(id).textContent = v; };

  function celebrate() {
    mode = 'party';
    shown = '';
    if (!calm) for (const g of grains) {
      const a = Math.atan2(g.y - yearY, g.x - W / 2) + rand(-.5, .5), v = rand(200, 900);
      g.vx = Math.cos(a) * v; g.vy = Math.sin(a) * v;
    }
    finaleUntil = performance.now() + 25000;
    [523, 659, 784, 1047].forEach((f, i) => later(() => chime(f, 1.6), i * 130));
    $('live').textContent = `${GREETING} ${newYear}`;
    if (!calm) for (let i = 0; i < 9; i++) later(release, i * 350);
    updateClock();
  }

  function updateClock() {
    const now = Date.now();
    if (mode === 'preview' ? now >= previewEnd : mode === 'count' && now >= target) return celebrate();
    const left = Math.ceil(((mode === 'preview' ? previewEnd : target) - now) / 1000);
    $('clock').hidden = mode !== 'count';
    if (mode === 'party') {
      set('title', GREETING);
      showDigits(String(newYear));
    } else {
      const close = left <= 10;
      set('title', close ? 'Get ready' : `Counting down to ${newYear}`);
      showDigits(close ? String(left) : String(newYear - 1));
      if (close && left !== lastTick) { lastTick = left; chime(440); }
      $('days').hidden = left < 86400;
      set('d', String(Math.floor(left / 86400)));
      set('h', two(Math.floor(left / 3600) % 24));
      set('m', two(Math.floor(left / 60) % 60));
      set('s', two(left % 60));
    }
    const real = now >= target;
    $('preview').textContent = real ? 'Play again' : mode === 'count' ? 'Preview midnight' : 'Back to countdown';
  }

  /* ---------- Frame loop ---------- */
  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min(.04, (now - last) / 1000), t = now / 1000;
    last = now;
    updateClock();

    const finale = now < finaleUntil;
    if (!calm && now > nextShell) {
      launch();
      if (finale && Math.random() < .5) launch();
      nextShell = now + (finale ? rand(130, 380) : mode === 'party' ? rand(700, 1700) : rand(1800, 3800));
    }
    if (!calm && now > nextLantern) { release(); nextLantern = now + rand(2500, 5500); }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(backdrop, 0, 0, W, H);

    // Quiet the sky a little behind the digits so they stay readable.
    ctx.globalAlpha = .42;
    const veilW = unit * 4.2, veil = ctx.createRadialGradient(0, 0, 0, 0, 0, veilW);
    veil.addColorStop(0, '#061a22'); veil.addColorStop(.5, '#061a22'); veil.addColorStop(1, 'rgba(6,26,34,0)');
    ctx.save(); ctx.translate(W / 2, yearY); ctx.scale(1, .42);
    ctx.fillStyle = veil; ctx.fillRect(-veilW, -veilW, veilW * 2, veilW * 2); ctx.restore();
    ctx.globalAlpha = 1;

    lanterns = lanterns.filter(l => l.y > -70);
    for (const l of lanterns) { l.age += dt; l.y -= l.speed * dt; if (!l.text) drawLantern(l, t); }

    ctx.globalCompositeOperation = 'lighter';
    flashes = flashes.filter(f => (f.age += dt) < .5);
    if (!calm) for (const f of flashes) {
      ctx.globalAlpha = .2 * (1 - f.age / .5);
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, f.color); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }

    ctx.lineCap = 'round';
    shells = shells.filter(s => {
      s.t += dt / s.time;
      const e = 1 - Math.pow(1 - Math.min(1, s.t), 2.2), px = s.x, py = s.y;
      s.x = s.sx + (s.tx - s.sx) * e; s.y = horizon + (s.ty - horizon) * e;
      ctx.globalAlpha = .8; ctx.strokeStyle = '#ffdf9e'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(px - (s.x - px) * 2, py - (s.y - py) * 2); ctx.stroke();
      if (s.t < 1) return true;
      burst(s.tx, s.ty, s.color);
      return false;
    });

    sparks = sparks.filter(p => (p.age += dt) < p.life);
    for (const p of sparks) {
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow; p.vy = p.vy * slow + p.fall * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.age / p.life;
      ctx.globalAlpha = k < .35 ? k / .35 * rand(.4, 1) : 1;
      ctx.strokeStyle = p.color; ctx.lineWidth = .6 + k * 1.7;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * p.long, p.y - p.vy * p.long - .5); ctx.stroke();
    }

    ctx.globalCompositeOperation = 'source-over';
    const drag = Math.exp(-5.2 * dt), reach = Math.max(46, unit * .55);
    for (const g of grains) {
      if (!calm) {
        const dx = g.x - pointer.x, dy = g.y - pointer.y, d = Math.hypot(dx, dy);
        if (d < reach && d > 0) { const f = (1 - d / reach) * 2600 * dt; g.vx += dx / d * f; g.vy += dy / d * f; }
        g.vx = (g.vx + (g.tx - g.x) * 38 * dt) * drag;
        g.vy = (g.vy + (g.ty - g.y) * 38 * dt) * drag;
        g.x += g.vx * dt; g.y += g.vy * dt;
      }
      ctx.globalAlpha = calm ? .95 : .78 + Math.sin(t * 3 + g.phase) * .22;
      ctx.fillStyle = g.color;
      ctx.fillRect(g.x - g.size / 2, g.y - g.size / 2, g.size, g.size);
    }

    ctx.globalAlpha = 1;
    ctx.drawImage(city, 0, 0, W, H);

    // River: a flipped copy of the scene, drawn in strips that sway.
    const mc = mirror.getContext('2d')!;
    mc.drawImage(canvas, 0, 0, W * dpr, horizon * dpr, 0, 0, mirror.width, mirror.height);
    ctx.fillStyle = '#06202a'; ctx.fillRect(0, horizon, W, H - horizon);
    const depth = H - horizon, strip = 3;
    ctx.globalAlpha = .62;
    for (let y = 0; y < depth; y += strip) {
      const src = mirror.height * (1 - y / depth * .92) - 2;
      const sway = calm ? 0 : Math.sin(y * .32 + t * 2.1) * (1 + y * .035) + Math.sin(y * .11 - t * 1.3) * 2;
      ctx.drawImage(mirror, 0, Math.max(0, src), mirror.width, 2, sway - 8, horizon + y, W + 16, strip);
    }
    ctx.globalAlpha = 1;
    const deep = ctx.createLinearGradient(0, horizon, 0, H);
    deep.addColorStop(0, 'rgba(6,26,34,.1)'); deep.addColorStop(1, 'rgba(4,17,24,.88)');
    ctx.fillStyle = deep; ctx.fillRect(0, horizon, W, depth);

    for (const l of lanterns) if (l.text) drawLantern(l, t);
    raf = requestAnimationFrame(frame);
  }

  /* ---------- Interaction ---------- */
  canvas.addEventListener('pointerdown', e => launch(e.clientX, e.clientY), { signal });
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { pointer.x = e.clientX; pointer.y = e.clientY; } }, { signal });
  document.addEventListener('pointerleave', () => { pointer.x = pointer.y = -999; }, { signal });
  addEventListener('keydown', e => {
    if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); launch(); }
  }, { signal });

  $('wish').addEventListener('submit', e => {
    e.preventDefault();
    const input = $<HTMLInputElement>('text'), text = input.value.trim();
    if (!text) { input.focus(); return; }
    release(text);
    input.value = '';
    $('live').textContent = `Lantern released: ${text}`;
    chime(784, 1.2);
  }, { signal });

  $('preview').addEventListener('click', () => {
    if (mode === 'count' || Date.now() >= target) {
      mode = 'preview'; previewEnd = Date.now() + PREVIEW_SECONDS * 1000;
    } else { mode = 'count'; }
    finaleUntil = 0; lastTick = null;
    updateClock();
  }, { signal });

  $('sound').addEventListener('click', () => {
    soundOn = !soundOn;
    if (soundOn && !audio) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audio = new AC();
      noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (soundOn) audio!.resume();
    $('sound').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('sound').setAttribute('aria-pressed', String(soundOn));
  }, { signal });

  // Ignore height-only changes on touch devices (the on-screen keyboard).
  addEventListener('resize', () => {
    if (innerWidth === W && matchMedia('(pointer: coarse)').matches) return;
    buildScene();
  }, { signal });

  buildScene();
  if (mode === 'party') finaleUntil = performance.now() + 12000;
  updateClock();
  raf = requestAnimationFrame(frame);

  return () => {
    abort.abort();
    cancelAnimationFrame(raf);
    timers.forEach(clearTimeout);
    audio?.close();
  };
}
