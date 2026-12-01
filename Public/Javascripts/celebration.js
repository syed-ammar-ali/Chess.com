const PALETTE = [
  "#d4a345", // brass gold
  "#fde68a", // champagne
  "#81b64c", // tournament emerald
  "#fb7185", // warm rose
  "#fff7ed", // pearl ivory
  "#f59e0b", // amber
];

let activeCleanup = null;

export function stopVipFireworks() {
  if (typeof activeCleanup === "function") {
    activeCleanup();
    activeCleanup = null;
  }
}

export function launchVipFireworks({ durationMs = 4800 } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  stopVipFireworks();

  const canvas = document.createElement("canvas");
  canvas.id = "vip-fireworks-canvas";
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100dvh;pointer-events:none;z-index:90;";
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }

  let width = window.innerWidth;
  let height = window.innerHeight;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize, { passive: true });

  const rockets = [];
  const particles = [];

  const spawnRocket = (xRatio, targetYRatio, paletteIdx) => {
    const startX = width * xRatio;
    const startY = height * 0.96;
    const targetY = height * targetYRatio;
    const color = PALETTE[paletteIdx % PALETTE.length];
    rockets.push({
      x: startX,
      y: startY,
      vx: (Math.random() - 0.5) * 1.4,
      vy: -Math.sqrt(2 * 0.24 * (startY - targetY)) - 0.5,
      targetY,
      color,
      trail: [],
    });
  };

  const burstAt = (x, y, primaryColor) => {
    const count = 46 + Math.floor(Math.random() * 20);
    const secondary = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
      const speed = 1.6 + Math.random() * 4.4;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        decay: 0.011 + Math.random() * 0.011,
        radius: 1.5 + Math.random() * 1.8,
        color: i % 3 === 0 ? secondary : primaryColor,
        twinkle: Math.random() > 0.45,
      });
    }
    // Inner golden core ring
    for (let j = 0; j < 14; j++) {
      const angle = (Math.PI * 2 * j) / 14;
      const speed = 1.0 + Math.random() * 1.2;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        decay: 0.018,
        radius: 1.4,
        color: "#fff7ed",
        twinkle: false,
      });
    }
  };

  // Choreographed multi-wave finale
  const waveSchedule = [
    { delay: 0, x: 0.28, y: 0.26, c: 0 },
    { delay: 120, x: 0.72, y: 0.28, c: 2 },
    { delay: 320, x: 0.5, y: 0.2, c: 1 },
    { delay: 780, x: 0.22, y: 0.34, c: 3 },
    { delay: 980, x: 0.76, y: 0.24, c: 0 },
    { delay: 1450, x: 0.42, y: 0.22, c: 2 },
    { delay: 1750, x: 0.62, y: 0.3, c: 3 },
    { delay: 2250, x: 0.5, y: 0.19, c: 0 },
  ];

  const timers = waveSchedule.map((w) =>
    setTimeout(() => spawnRocket(w.x, w.y, w.c), w.delay)
  );

  const startedAt = performance.now();
  let rafId = null;
  let stopped = false;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    timers.forEach((t) => clearTimeout(t));
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
    canvas.remove();
  };
  activeCleanup = cleanup;

  const tick = (now) => {
    if (stopped) return;
    ctx.clearRect(0, 0, width, height);

    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 6) r.trail.shift();

      r.x += r.vx;
      r.y += r.vy;
      r.vy += 0.24;

      for (let t = 0; t < r.trail.length; t++) {
        const pt = r.trail[t];
        ctx.globalAlpha = (t + 1) / (r.trail.length * 1.6);
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.4, 0, Math.PI * 2);
      ctx.fill();

      if (r.vy >= 0 || r.y <= r.targetY) {
        burstAt(r.x, r.y, r.color);
        rockets.splice(i, 1);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.97;
      p.vy = p.vy * 0.97 + 0.055;
      p.alpha -= p.decay;

      if (p.alpha <= 0.02) {
        particles.splice(i, 1);
        continue;
      }

      const flicker = p.twinkle ? 0.65 + Math.random() * 0.35 : 1;
      ctx.globalAlpha = Math.max(0, p.alpha * flicker);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    if (now - startedAt > durationMs && rockets.length === 0 && particles.length === 0) {
      cleanup();
      return;
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
}
