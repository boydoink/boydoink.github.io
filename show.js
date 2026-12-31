const $ = (s) => document.querySelector(s),
  stage = $("#stage"),
  center = $("#center"),
  prints = $("#prints"),
  canvas = $("canvas"),
  ctx = canvas.getContext("2d");
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
let audio,
  noise,
  playing = false,
  preview = false,
  trial = false,
  target,
  last,
  frame,
  barTimer,
  lock,
  queue = [],
  seen = new Set(),
  nextPrint = 0,
  slot = 0,
  particles = [],
  burst = 0,
  track = new Audio(),
  current = "",
  mid = false,
  paused = false,
  historyTracks = [];
function unlock() {
  audio ??= new AudioContext();
  audio.resume();
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    let d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
}
function fx(name) {
  if (!audio || !cfg[name] || preview || guest) return;
  let s = audio.createBufferSource(),
    f = audio.createBiquadFilter(),
    g = audio.createGain(),
    t = audio.currentTime;
  let [duration, hz] = {
    fire: [0.95, 280],
    tick: [0.055, 2600],
    paper: [0.18, 1300],
    shutter: [0.1, 3500],
    print: [0.65, 700],
  }[name];
  s.buffer = noise;
  f.frequency.value = hz;
  g.gain.setValueAtTime(cfg.effects / 100, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  s.connect(f).connect(g).connect(audio.destination);
  s.start();
  s.stop(t + duration);
}
function song(force = false) {
  if (guest || preview || !playing || paused) return;
  let list = items.filter((x) => x.kind === "song" && x.url);
  if (force && cfg.midnight) list = list.filter((x) => x.id === cfg.midnight);
  else if (list.length > 1) list = list.filter((x) => x.id !== cfg.midnight);
  if (!list.length) {
    if (force) song();
    return;
  }
  let index = list.findIndex((x) => x.id === current),
    a = cfg.shuffle ? list.filter((x) => x.id !== current) : [];
  if (!force && !cfg.repeat && !cfg.shuffle && index === list.length - 1) {
    paused = true;
    return;
  }
  if (cfg.shuffle && !cfg.repeat && !force) {
    a = list.filter((x) => !historyTracks.includes(x.id));
    if (!a.length) {
      paused = true;
      return;
    }
  }
  let x = a.length
    ? a[Math.floor(Math.random() * a.length)]
    : list[(index + 1) % list.length];
  current = x.id;
  historyTracks.push(current);
  track.src = x.url;
  track.play().catch(() => notify("Tap the screen to resume music"));
}
track.onended = () => {
  if (
    current === cfg.midnight &&
    items.filter((x) => x.kind === "song").length === 1 &&
    !cfg.repeat
  ) {
    paused = true;
    return;
  }
  song();
};
function action(cmd) {
  if (cmd === "next") {
    paused = false;
    song();
  }
  if (cmd === "pause") {
    paused = !paused;
    if (paused) track.pause();
    else if (current) track.play().catch(() => {});
    else song();
  }
}
function pick() {
  let all = items.filter((a) => a.url && a.kind === "photo");
  if (cfg.order === "Year in review" && !trial && target > Date.now()) {
    let months = [...new Set(all.map((x) => x.date?.slice(5) || "13"))].sort();
    let part = Math.max(
      0,
      1 - (target - Date.now()) / Math.max(1, target - cfg.start),
    );
    let m = months[Math.floor(part * months.length)];
    all = all.filter((x) => (x.date?.slice(5) || "13") === m);
  }
  if (!all.length) return;
  let pool = all.filter((x) => !seen.has(x.id));
  if (!pool.length) {
    seen.clear();
    pool = all;
  }
  if (cfg.order === "Shuffle") pool.sort(() => Math.random() - 0.5);
  if (["Chronological", "Year in review"].includes(cfg.order))
    pool.sort((a, b) => (a.date || "z").localeCompare(b.date || "z"));
  let x =
    queue.shift() ||
    pool.find((a) => !cells.some((c) => c.photo.id === a.id)) ||
    pool[0];
  seen.add(x.id);
  return x;
}
let cells = [],
  layoutKey = "";
function layoutPhotos() {
  const w = stage.clientWidth,
    h = stage.clientHeight;
  if (!w || !h) return;
  const n = cells.length;
  let rows = 1,
    best = Infinity;
  for (let r = 1; r <= n; r++) {
    const score =
      Math.abs(Math.log((w * r * r) / (h * n))) + (n % r ? 0.45 : 0);
    if (score < best) {
      rows = r;
      best = score;
    }
  }
  const key = [n, w, h].join();
  if (key === layoutKey) return;
  layoutKey = key;
  let offset = 0;
  for (let r = 0; r < rows; r++) {
    const count = Math.ceil((n - offset) / (rows - r));
    for (let c = 0; c < count; c++) {
      const tile = cells[offset++];
      Object.assign(tile.style, {
        left: (c * 100) / count + "%",
        top: (r * 100) / rows + "%",
        width: 100 / count + "%",
        height: 100 / rows + "%",
      });
      tile.classList.toggle("upper", r < rows / 2);
    }
  }
}
function paint(tile, x) {
  tile.photo = x;
  const layer = document.createElement("div");
  layer.className = "layer";
  const date = x.date
    ? new Date(x.date + "-15").toLocaleString("en", {
        month: "short",
        year: "numeric",
      })
    : "";
  const caption = [x.caption, date, cfg.names && x.name]
    .filter(Boolean)
    .join(" · ");
  if (x.url) {
    const img = new Image();
    img.alt = x.caption || "";
    img.src = x.url;
    layer.append(img);
    if (caption) {
      const label = document.createElement("span");
      label.textContent = caption;
      layer.append(label);
    }
  } else {
    layer.classList.add("message");
    layer.textContent = [x.note, x.name].filter(Boolean).join(" — ");
  }
  tile.append(layer);
  setTimeout(() => {
    if (layer === tile.lastChild)
      while (tile.firstChild !== layer) tile.firstChild.remove();
  }, 1100);
}
function place(initial = false) {
  const available = items.filter((a) => a.kind === "photo" && a.url);
  const notes = items.filter((a) => a.note);
  const capacity = Math.min(12, available.length);
  if (!available.length && !notes.length) return;
  let note =
    !initial && notes.length && slot % 5 === 4
      ? notes[slot % notes.length]
      : null;
  let x = note || pick() || notes[0];
  if (!x) return;
  const existing = cells.find((c) => c.photo.id === x.id);
  if ((cells.length < capacity && !existing) || !cells.length) {
    const tile = document.createElement("div");
    tile.className = "tile";
    prints.append(tile);
    cells.push(tile);
    paint(tile, x);
    layoutPhotos();
  } else if (!initial) {
    let tile = cells[slot % cells.length];
    if (existing === tile && cells.length > 1)
      tile = cells[(slot + 1) % cells.length];
    if (tile !== existing) {
      if (existing) paint(existing, tile.photo);
      paint(tile, x);
      fx("paper");
    }
  }
  if (!initial) slot++;
}
function resetGrid() {
  prints.replaceChildren();
  prints.className = "";
  cells = [];
  layoutKey = "";
}
function fillGrid() {
  const count = Math.min(
    12,
    items.filter((a) => a.kind === "photo" && a.url).length,
  );
  for (let i = 0; i < count; i++) place(true);
}
// Each shell expands in three dimensions with drag and gravitational fall.
let nextBurst = 0;
function fire(t) {
  const portrait = canvas.width < canvas.height;
  const x = (burst % 2 ? 0.81 : 0.19) + (Math.random() - 0.5) * 0.16;
  const y = portrait
    ? 0.14 + Math.random() * 0.14
    : 0.19 + Math.random() * 0.22;
  const color = ["#ffbf71", "#addfff", "#ffa486", "#ffe1ad", "#d1bfff"][
    burst % 5
  ];
  const radius = 0.18 + Math.random() * 0.16;
  const sparks = Array.from({ length: 160 }, (_, i) => {
    const theta = i * 2.39996,
      speed =
        radius *
        Math.sqrt(1 - (1 - (2 * i) / 160) ** 2) *
        (0.68 + Math.random() * 0.36);
    return {
      u: Math.cos(theta) * speed,
      v: Math.sin(theta) * speed,
      life: 1.7 + Math.random() * 1.25,
      seed: Math.random() * 20,
    };
  });
  particles.push({ x, y, color, sparks, t });
  burst++;
  fx("fire");
}
let lastPaint = -Infinity;
function sky(t) {
  if (t >= lastPaint && t - lastPaint < 31) return;
  lastPaint = t;
  const w = canvas.width,
    h = canvas.height,
    scale = Math.min(w, h);
  ctx.clearRect(0, 0, w, h);
  if (t >= nextBurst && t < cfg.duration * 1000) {
    fire(t);
    nextBurst =
      t + (cfg.duration * 1000 - t < 5000 ? 360 : 760 + Math.random() * 160);
  }
  particles = particles.filter((p) => t - p.t < 3000);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (const shell of particles) {
    const x = shell.x * w,
      y = shell.y * h,
      a = (t - shell.t) / 1000;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, scale * 0.32);
    glow.addColorStop(0, shell.color);
    glow.addColorStop(1, shell.color + "00");
    ctx.globalAlpha = 0.45 * Math.exp(-a * 2.6);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = shell.color;
    for (const p of shell.sparks) {
      if (a > p.life) continue;
      const fade = (1 - a / p.life) ** 0.8,
        len = 1 - Math.exp(-a * 2);
      let px = x + scale * p.u * len,
        py = y + scale * (p.v * len + 0.048 * a * a);
      for (let k = 1; k <= 5; k++) {
        const b = Math.max(0, a - k * 0.067),
          l = 1 - Math.exp(-b * 2);
        let nx = x + scale * p.u * l,
          ny = y + scale * (p.v * l + 0.048 * b * b);
        ctx.globalAlpha = Math.min(1, 1.6 * fade * (1 - k * 0.16));
        ctx.lineWidth = Math.max(0.55, scale * 0.0022);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        px = nx;
        py = ny;
        if (!b) break;
      }
      const sx = x + scale * p.u * len,
        sy = y + scale * (p.v * len + 0.048 * a * a);
      ctx.globalAlpha = fade * (0.72 + 0.28 * Math.sin(p.seed + a * 23));
      ctx.fillStyle = "#fff6df";
      ctx.fillRect(sx, sy, 2, 2);
      ctx.fillStyle = shell.color;
      ctx.globalAlpha *= 0.3;
      ctx.fillRect(sx - 2, sy - 2, 6, 6);
    }
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}
function tick() {
  if (!playing) return;
  let now = Date.now(),
    t = now - target,
    n = Math.max(0, Math.ceil(-t / 1000));
  if (!preview && !guest)
    track.volume =
      (cfg.volume / 100) * (n && cfg.midnight ? Math.min(1, n / 20) : 1);
  if (n !== last) {
    if (n > 10 || (preview && n > 0)) {
      let parts = [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60];
      center.style.setProperty(
        "--scale",
        Math.min(1, 4.5 / (String(parts[0]).length + 2.5)),
      );
      if (!center.querySelector(".time"))
        center.innerHTML =
          esc(cfg.title) +
          '<div class="time"><div></div><b>:</b><div></div><b>:</b><div></div></div>';
      center.querySelectorAll(".time div").forEach((d, i) => {
        if (d.dataset.v != parts[i]) {
          d.dataset.v = parts[i];
          d.innerHTML =
            "<span>" +
            String(parts[i]).padStart(2, "0") +
            "</span><i>" +
            ["HOURS", "MINS", "SECS"][i] +
            "</i>";
        }
      });
    } else if (n) {
      center.innerHTML = "<strong>" + n + "</strong>";
      fx("tick");
      if (guest && vibrate) navigator.vibrate?.(60);
      prints.classList.toggle("fly", n <= 5);
    } else {
      resetGrid();
      prints.className = "";
      center.className = "final";
      center.innerHTML =
        '<div class="wish">' +
        esc(cfg.greeting) +
        '</div><div class="family">' +
        esc(cfg.family) +
        "</div><em>" +
        esc(cfg.year) +
        "</em>";
      if (cfg.midnight && !preview && !guest && t < 5000) {
        paused = false;
        song(true);
      }
      nextPrint = target + cfg.duration * 1000;
    }
    last = n;
  }
  if (t >= -3000) {
    canvas.style.opacity = Math.min(1, (t + 3000) / 3000);
    sky(t);
  }
  if ((n > 5 || t >= cfg.duration * 1000) && now >= nextPrint) {
    if (!cells.length) fillGrid();
    else place();
    nextPrint =
      now +
      (trial
        ? 3800
        : Math.max(
            4200,
            Math.min(
              18000,
              -t /
                Math.max(
                  1,
                  items.filter((a) => a.kind === "photo").length - seen.size,
                ),
            ),
          ));
  }
  frame = requestAnimationFrame(tick);
}
function size() {
  canvas.width = stage.clientWidth;
  canvas.height = stage.clientHeight;
  layoutPhotos();
}
window.addEventListener("resize", size);
function controls() {
  if (preview || guest) return;
  let bar = $("#bar");
  bar.hidden = false;
  clearTimeout(barTimer);
  barTimer = setTimeout(() => (bar.hidden = true), 4000);
  if (track.paused && !paused && current) track.play().catch(() => {});
}
function launch(mode) {
  stopShow();
  preview = mode === "preview";
  trial = mode === "trial";
  playing = true;
  target = trial ? Date.now() + 30000 : cfg.end;
  last = -1;
  slot = burst = nextBurst = 0;
  seen.clear();
  particles = [];
  queue = [];
  nextPrint = Date.now() + 5000;
  stage.hidden = false;
  stage.className = preview ? "preview" : "";
  // Move the show outside the wizard before hiding its preview container.
  if (!preview) document.body.append(stage);
  main.hidden = !preview;
  size();
  canvas.style.opacity = 0;
  center.className = "";
  center.innerHTML = "";
  resetGrid();
  $("#qr").innerHTML = room && !guest ? qr(link(false)) : "";
  $("#bar").hidden = true;
  stage.onclick = controls;
  $("#bar").innerHTML =
    '<button onclick="action(\'pause\')">Play / pause</button><button onclick="action(\'next\')">Next</button><button onclick="exitShow()">Exit</button>';
  fillGrid();
  if (!preview && !guest) {
    unlock();
    paused = false;
    historyTracks = [];
    song();
    navigator.wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => {});
    stage.requestFullscreen?.().catch(() => {});
  }
  tick();
}
function stopShow() {
  playing = false;
  cancelAnimationFrame(frame);
  stage.hidden = true;
  main.hidden = false;
  track.pause();
  current = "";
  lock?.release();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function exitShow() {
  stopShow();
  wizard(5);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && playing && !preview && !guest) exitShow();
});
