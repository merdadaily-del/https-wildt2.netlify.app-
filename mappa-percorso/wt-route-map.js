/*
 * <wt-route-map> · Mappa 3D animata del percorso Wild Table
 * Barca: Porto di Marina di Camerota, Cala Fortuna, Cala Monte di Luna, Pozzallo,
 * Baia degli Infreschi, ritorno a Pozzallo. A piedi: Pozzallo, Monte di Luna.
 *
 * Uso:
 *   <script type="module" src="/mappa-percorso/wt-route-map.js"></script>
 *   <wt-route-map></wt-route-map>
 *
 * Tutti i dati sono in ./data (vedi tools/README.md per come rigenerarli).
 * Nessun servizio esterno a runtime: Three.js e i dati sono serviti dal sito.
 */
// Three.js (circa 700 KB) si scarica solo quando la mappa si avvicina allo schermo, non al caricamento della pagina
let THREE, OrbitControls, Line2, LineGeometry, LineMaterial, libsPromise;
function loadLibs() {
  libsPromise ||= Promise.all([
    import('./vendor/three.module.min.js'),
    import('./vendor/OrbitControls.js'),
    import('./vendor/Line2.js'),
    import('./vendor/LineGeometry.js'),
    import('./vendor/LineMaterial.js'),
  ]).then(([three, oc, l2, lg, lm]) => {
    THREE = three; OrbitControls = oc.OrbitControls; Line2 = l2.Line2;
    LineGeometry = lg.LineGeometry; LineMaterial = lm.LineMaterial;
  });
  return libsPromise;
}

const BASE = new URL('./data/', import.meta.url);

/* ---------- Impostazioni facili da modificare ---------- */
const CONFIG = {
  exaggeration: 1.5,          // esagerazione verticale del rilievo
  baseDepth: -150,            // spessore del "plastico" (m, sotto il livello del mare)
  boatColor: '#fbf6ea',       // avorio
  trekColor: '#c4532c',       // terracotta
  boatSeconds: 24,            // durata della navigazione
  trekSeconds: 17,            // durata della parte a piedi (Pozzallo, Cala Bianca, Monte di Luna)
  swim: 1.6,                  // sosta a Cala Bianca per il bagno (s)
  dwell: 0.9,                 // sosta a ogni tappa (s)
  sun: [-5200, 4600, 1800],   // luce calda da ovest, pomeriggio
};

const STOP_INFO = {
  porto: { side: 'n', narrowSide: 'se', short: 'Marina di Camerota' },
  fortuna: { side: 's' },
  montedi: { side: 's' },
  pozzallo: { side: 'w' },
  calabianca: { side: 's' },
  infreschi: { side: 's', narrowSide: 'sw', short: 'Infreschi' },
  montediluna: { side: 'n' },
};

const MODES = { tutto: 'Itinerario', barca: 'Barca', trek: 'Trekking' };

/* Tappe della modalità scroll: ogni scheda porta la mappa al momento indicato */
const STEPS = [
  { id: 'intro', title: 'La costa degli Infreschi', text: 'Da Marina di Camerota alla Baia degli Infreschi: un tratto di costa che si raggiunge soprattutto dal mare o a piedi.' },
  { id: 'porto', title: 'Porto di Marina di Camerota', text: 'Si parte in barca dal porto del paese.' },
  { id: 'fortuna', title: 'Cala Fortuna', text: 'Prima sosta, sotto la scogliera.' },
  { id: 'montedi', title: 'Cala Monte di Luna', text: 'Seconda cala, poco più a est.' },
  { id: 'infreschi', title: 'Baia degli Infreschi', text: 'Si passa davanti a Pozzallo e si arriva al porto naturale degli Infreschi.' },
  { id: 'pozzallo', title: 'Sbarco a Pozzallo', text: 'Si torna indietro e si scende a terra. Da qui si continua a piedi.' },
  { id: 'calabianca', title: 'Cala Bianca', text: 'Un chilometro di sentiero lungo la costa, poi il bagno.' },
  { id: 'montediluna', title: 'Monte di Luna', text: 'Si risale sul Sentiero degli Infreschi, tra macchia e ulivi, fino a Monte di Luna.' },
  { id: 'fine', title: 'Tutto il percorso', text: '' },
];

const css = `
:host { display:block; position:relative; font-family: var(--f-testo, Figtree, system-ui, sans-serif); color: var(--terra, #1d211b);
  --wt-sabbia: var(--sabbia, #f4efe6); --wt-mare: var(--mare, #1e2d4a); --wt-salvia: var(--salvia, #4a5c3a); --wt-terra: var(--terra, #1d211b); }
.wrap { position:relative; }
.frame { position:relative; width:100%; aspect-ratio: 16 / 9; max-height: 82vh; min-height: 420px; overflow:hidden; border-radius: 2px;
  background: radial-gradient(120% 90% at 50% 40%, #fbf8f2 0%, var(--wt-sabbia) 60%, #ebe4d6 100%); }
@media (max-width: 720px) { .frame { aspect-ratio: 1 / 1.08; min-height: 0; max-height: 80vh; } }
canvas { position:absolute; inset:0; width:100%; height:100%; display:block; opacity:0; transition: opacity 1.2s ease; touch-action: pan-y; outline:none; }
canvas.ready { opacity:1; }
.poster { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transition: opacity 1.2s ease; }
.poster.hide { opacity:0; pointer-events:none; }
.status { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); font-size:0.85rem; color:#555; letter-spacing:0.01em;
  background: rgba(244,239,230,0.85); padding: 8px 14px; border-radius: 2px; transition: opacity .6s; }
.status.hide { opacity:0; pointer-events:none; }
.labels { position:absolute; inset:0; pointer-events:none; }
.stop { position:absolute; left:0; top:0; will-change: transform; }
.dot { position:absolute; width:7px; height:7px; margin:-3.5px 0 0 -3.5px; border-radius:50%; background:#fbf6ea; border:1.5px solid var(--wt-mare);
  opacity:0; transform: scale(.4); transition: opacity .6s, transform .6s; }
.stop.trek .dot { border-color: ${CONFIG.trekColor}; }
.stop.on .dot { opacity:1; transform: scale(1); }
.tag { position:absolute; white-space:nowrap; opacity:0; transform: translateY(3px); transition: opacity .7s ease, transform .7s ease;
  font-size: 0.76rem; font-weight:500; letter-spacing:0.01em; color: var(--wt-terra);
  text-shadow: 0 0 5px rgba(251,248,240,.95), 0 0 2px rgba(251,248,240,.9); }
.stop.named .tag { opacity:1; transform:none; }
.stop[data-side="s"] .tag { left:-12px; top:9px; }
.stop[data-side="n"] .tag { left:8px; bottom:7px; }
.stop[data-side="se"] .tag { left:-4px; top:9px; }
.stop[data-side="sw"] .tag { right:-4px; top:9px; text-align:right; }
.stop[data-side="w"] .tag { right:10px; top:-9px; text-align:right; }
.stop[data-side="e"] .tag { left:10px; top:-9px; }
.bar { position:absolute; left:14px; bottom:14px; display:flex; align-items:center; gap:2px; padding:3px;
  background: rgba(251,248,242,0.86); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); border-radius:2px; }
.sep { width:1px; height:18px; background: rgba(29,33,27,0.15); margin: 0 6px; }
button { font: inherit; font-size: 0.8rem; font-weight:500; color: #555; background: transparent; border:0; border-radius:2px;
  min-height: 34px; padding: 0 9px; cursor:pointer; display:inline-flex; align-items:center; position:relative; }
button:hover { color: var(--wt-terra); }
button:focus-visible { outline: 2px solid var(--wt-salvia); outline-offset: 1px; }
button[aria-pressed="true"] { color: var(--wt-salvia); }
button[aria-pressed="true"]::after { content:''; position:absolute; left:9px; right:9px; bottom:6px; height:1.5px; background: currentColor; }
button.icon { width:34px; padding:0; justify-content:center; color: var(--wt-terra); }
svg { width:16px; height:16px; fill:none; stroke: currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.meta { display:flex; flex-wrap:wrap; gap:6px 20px; margin-top:12px; font-size:0.78rem; color:#555; }
.meta i { display:inline-block; width:18px; height:2px; vertical-align:middle; margin-right:7px; }
.meta .b i { background: var(--wt-mare); opacity:.55; }
.meta .t i { background:${CONFIG.trekColor}; }
.credit { font-size:0.68rem; color:#767676; margin-top:4px; line-height:1.5; }
.credit a { color:inherit; }
.hint { position:absolute; right:14px; top:12px; font-size:0.72rem; color:#555; opacity:0; transition: opacity .6s; pointer-events:none;
  text-shadow: 0 0 5px rgba(251,248,240,.95); }
.hint.on { opacity:1; }
@media (max-width: 720px) {
  .bar { position:static; margin-top:8px; padding:0; background:none; backdrop-filter:none; -webkit-backdrop-filter:none; justify-content:space-between; }
  .hint { left:12px; right:auto; top:10px; }
}
.scrolly { position:relative; }
.sticky { position:sticky; top: var(--wt-sticky-top, 0px); height: calc(100vh - var(--wt-sticky-top, 0px)); height: calc(100dvh - var(--wt-sticky-top, 0px)); }
.sticky .wrap { height:100%; }
.sticky .frame { aspect-ratio:auto; height:100%; max-height:none; min-height:0; }
.steps { position:relative; margin-top: calc(-100vh + var(--wt-sticky-top, 0px)); margin-top: calc(-100dvh + var(--wt-sticky-top, 0px)); pointer-events:none; }
.step { min-height: 48vh; min-height: 48dvh; display:flex; align-items:center; padding: 0 28px; }
.step:first-child { min-height: 40vh; min-height: 40dvh; }
.card { pointer-events:auto; max-width: 320px; background: rgba(251,248,242,0.94); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
  padding: 18px 20px 16px; border-radius:2px; opacity:.25; transform: translateY(10px); transition: opacity .5s ease, transform .5s ease; }
.step.active .card { opacity:1; transform:none; }
.card small { display:block; font-size:0.72rem; font-weight:600; color: var(--wt-salvia); margin-bottom:6px; letter-spacing:0.01em; font-variant-numeric: tabular-nums; }
.card h3 { font-family: var(--f-titoli, Newsreader, Georgia, serif); font-weight:400; font-size:1.35rem; line-height:1.2; color: var(--wt-terra); margin:0 0 6px; }
.card p { font-size:0.9rem; line-height:1.6; color:#2a2a2a; margin:0; text-wrap: pretty; }
.card .km { margin-top:8px; font-size:0.82rem; color:#555; }
.scrolly .bar, .scrolly .hint { display:none; }
@media (max-width: 720px) {
  .step { align-items:flex-end; padding: 0 14px 4vh; }
  .card { max-width:none; width:100%; padding: 14px 16px 12px; }
  .card h3 { font-size:1.15rem; }
  .card p { font-size:0.86rem; }
}
@media (prefers-reduced-motion: reduce) { canvas, .poster, .tag, .dot { transition:none; } }
`;

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8.5 5.5v13M15.5 5.5v13"/></svg>',
  restart: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

/* ---------- Utilità ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const easeIO = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));
const lerp = (a, b, t) => a + (b - a) * t;

class Polyline {
  constructor(pts) { // pts: array di THREE.Vector3
    this.p = pts; this.c = [0];
    for (let i = 1; i < pts.length; i++) this.c.push(this.c[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.length = this.c[this.c.length - 1];
  }
  index(f) { // indice del segmento e frazione locale
    const d = clamp(f, 0, 1) * this.length; let lo = 0, hi = this.c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.c[m] <= d) lo = m; else hi = m; }
    const seg = this.c[hi] - this.c[lo] || 1;
    return [lo, (d - this.c[lo]) / seg];
  }
  at(f, out = new THREE.Vector3()) { const [i, u] = this.index(f); return out.lerpVectors(this.p[i], this.p[Math.min(i + 1, this.p.length - 1)], u); }
}

/* Posa di camera: bersaglio, distanza, azimut (0 = da sud), inclinazione sull'orizzonte */
const pose = (x, y, z, dist, az, pitch) => ({ x, y, z, dist, az, pitch });
function lerpPoseInto(cur, to, k) { for (const key of ['x', 'y', 'z', 'dist', 'az', 'pitch']) cur[key] += (to[key] - cur[key]) * k; }

class WTRouteMap extends HTMLElement {
  connectedCallback() {
    if (this._init) return; this._init = true;
    const root = this.attachShadow({ mode: 'open' });
    this.scrollMode = this.hasAttribute('scroll');
    const stepsHtml = this.scrollMode ? `<div class="steps">${STEPS.map((st, i) => `<section class="step" data-step="${st.id}">
        <div class="card"><small>${i === 0 ? 'Il percorso' : i === STEPS.length - 1 ? 'In sintesi' : `Tappa ${i} di ${STEPS.length - 2}`}</small><h3>${st.title}</h3>${st.text ? `<p>${st.text}</p>` : ''}${st.id === 'fine' ? '<p class="km"></p>' : ''}</div></section>`).join('')}</div>` : '';
    root.innerHTML = `<style>${css}</style>
      ${this.scrollMode ? '<div class="scrolly"><div class="sticky">' : ''}
      <div class="wrap">
      <div class="frame" part="frame">
        <img class="poster" alt="" src="${new URL('poster.webp', BASE)}" onerror="this.remove()">
        <canvas role="img" aria-label="Mappa tridimensionale della costa tra Marina di Camerota e la Baia degli Infreschi, con la rotta in barca fino a Pozzallo e il percorso a piedi da Pozzallo a Cala Bianca e poi a Monte di Luna" tabindex="-1"></canvas>
        <div class="labels" aria-hidden="true"></div>
        <div class="status" role="status">Carico il territorio…</div>
        <div class="hint">${matchMedia('(pointer: coarse)').matches ? 'Usa due dita per ruotare e ingrandire' : 'Trascina per ruotare'}</div>
      </div>
        <div class="bar">
          <button class="icon" data-act="play" aria-label="Pausa">${ICON.pause}</button>
          <button class="icon" data-act="restart" aria-label="Riavvia l'animazione">${ICON.restart}</button>
          <button class="icon" data-act="full" aria-label="Mostra l'intero itinerario" title="Vista d'insieme">${ICON.full}</button>
          <span class="sep" aria-hidden="true"></span>
          <span class="modes" role="group" aria-label="Scegli il percorso" style="display:contents">
            ${Object.entries(MODES).map(([k, v]) => `<button data-mode="${k}" aria-pressed="${k === 'tutto'}">${v}</button>`).join('')}
          </span>
        </div>
      </div>
      ${this.scrollMode ? `</div>${stepsHtml}</div>` : ''}
      <div class="meta"><span class="b"><i></i>In barca <span class="km-b"></span></span><span class="t"><i></i>A piedi <span class="km-t"></span></span></div>
      <div class="credit">Dati: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>,
        ESA WorldCover 2021 (CC BY 4.0), AWS Terrain Tiles. La rotta della barca è indicativa: segue la costa a distanza di sicurezza.</div>`;
    this.$ = (s) => root.querySelector(s);
    this.canvas = this.$('canvas');
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        this.visible = e.isIntersecting;
        if (e.isIntersecting && !this._loading) { this._loading = true; this.load(); }
        if (e.isIntersecting && e.intersectionRatio > 0.35 && this.ready && !this._started) this.autostart();
        if (this.visible) this.kick();
      }
    }, { rootMargin: '300px 0px', threshold: [0, 0.35, 0.6] });
    io.observe(this);
    this._io = io;
  }

  disconnectedCallback() { this._io?.disconnect(); this._ro?.disconnect(); cancelAnimationFrame(this._raf); this.renderer?.dispose(); }

  /* ---------- Caricamento progressivo ---------- */
  async load() {
    try {
      await loadLibs();
      const [route, heightImg, lowTex] = await Promise.all([
        fetch(new URL('route.json', BASE)).then((r) => r.json()),
        fetch(new URL('terrain-height.png', BASE)).then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
        new THREE.TextureLoader().loadAsync(new URL('terrain-color-low.jpg', BASE).href),
      ]);
      this.route = route;
      this.decodeHeights(heightImg);
      this.setupScene(lowTex);
      this.ready = true;
      this.$('.status').classList.add('hide');
      this.canvas.classList.add('ready');
      setTimeout(() => this.$('.poster')?.classList.add('hide'), 300);
      if (this.visible) this.autostart();
      // dettaglio ad alta risoluzione in un secondo momento
      const big = !matchMedia('(max-width: 720px)').matches && this.renderer.capabilities.maxTextureSize >= 4096;
      new THREE.TextureLoader().loadAsync(new URL(big ? 'terrain-color-4k.jpg' : 'terrain-color.jpg', BASE).href).then((hi) => {
        this.prepTexture(hi); const old = this.terrain.material.map;
        this.terrain.material.map = hi; this.terrain.material.needsUpdate = true; old.dispose(); this.kick();
        return fetch(new URL('buildings.json', BASE)).then((r) => r.json()).then((b) => { this.buildBuildings(b); this.kick(); });
      }).catch((e) => console.warn('[wt-route-map] dettagli non caricati', e));
    } catch (err) {
      console.error('[wt-route-map]', err);
      this.$('.status').textContent = 'La mappa 3D non è disponibile su questo dispositivo.';
    }
  }

  decodeHeights(bmp) {
    const [gw, gh] = this.route.meta.grid;
    const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
    const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, gw, gh).data; const H = new Float32Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) H[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10 - 100;
    this.H = H; this.gw = gw; this.gh = gh;
    this.wm = this.route.meta.width_m; this.hm = this.route.meta.height_m;
  }

  /* quota (m, già esagerata, mare = 0) in coordinate locali x est, y nord */
  heightAt(x, y) {
    const { gw, gh, wm, hm, H } = this;
    const c = clamp((x + wm / 2) / wm * gw - 0.5, 0, gw - 1.001), r = clamp((hm / 2 - y) / hm * gh - 0.5, 0, gh - 1.001);
    const c0 = c | 0, r0 = r | 0, fc = c - c0, fr = r - r0;
    const h = lerp(lerp(H[r0 * gw + c0], H[r0 * gw + c0 + 1], fc), lerp(H[(r0 + 1) * gw + c0], H[(r0 + 1) * gw + c0 + 1], fc), fr);
    return Math.max(h, 0) * CONFIG.exaggeration;
  }

  /* Case del paese: sagome reali estruse, tetti piani chiari come nel Cilento costiero */
  buildBuildings({ h, p }) {
    const pos = [], col = []; const ex = 1.4;
    const cream = new THREE.Color('#efe8d9'), white = new THREE.Color('#f7f4ec'), tile = new THREE.Color('#d8b9a0'), wall = new THREE.Color('#d9cfbc');
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const c = new THREE.Color();
    for (let i = 0; i < p.length; i++) {
      const f = p[i]; let ring = [];
      for (let k = 0; k < f.length; k += 2) ring.push(new THREE.Vector2(f[k], f[k + 1]));
      if (THREE.ShapeUtils.isClockWise(ring)) ring = ring.reverse();
      let lo = Infinity, hi = -Infinity;
      for (const v of ring) { const z = this.heightAt(v.x, v.y); lo = Math.min(lo, z); hi = Math.max(hi, z); }
      if (hi < 0.3) continue; // sagoma finita in mare: la scarto
      const base = lo - 2, top = hi + h[i] * ex;
      const r = rnd(); const roof = r < 0.06 ? tile : r < 0.3 ? white : cream;
      const tint = 0.97 + rnd() * 0.05;
      // pareti
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], b = ring[(k + 1) % ring.length];
        pos.push(a.x, base, -a.y, b.x, base, -b.y, b.x, top, -b.y, a.x, base, -a.y, b.x, top, -b.y, a.x, top, -a.y);
        c.copy(wall).multiplyScalar(tint); for (let q = 0; q < 6; q++) col.push(c.r, c.g, c.b);
      }
      // tetto
      c.copy(roof).multiplyScalar(tint);
      for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(ring, [])) {
        for (const v of [ring[i0], ring[i1], ring[i2]]) { pos.push(v.x, top, -v.y); col.push(c.r, c.g, c.b); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    m.castShadow = m.receiveShadow = true; this.scene.add(m); this.buildings = m;
  }

  prepTexture(t) {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  }

  setupScene(tex) {
    const mobile = matchMedia('(max-width: 720px)').matches;
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.75 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;
    this.prepTexture(tex);

    const scene = new THREE.Scene(); this.scene = scene;
    const camera = new THREE.PerspectiveCamera(30, 1, 20, 60000); this.camera = camera;

    // luci: cielo morbido + sole caldo radente
    scene.add(new THREE.HemisphereLight('#fffaf0', '#c9bda2', 1.55));
    const sun = new THREE.DirectionalLight('#fff1dc', 2.1);
    sun.position.set(...CONFIG.sun); sun.castShadow = true;
    const sc = sun.shadow.camera; const half = Math.max(this.wm, this.hm) * 0.62;
    Object.assign(sc, { left: -half, right: half, top: half, bottom: -half, near: 100, far: 20000 });
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 6; sun.shadow.radius = 3;
    scene.add(sun, sun.target);

    this.buildTerrain(tex);
    this.buildRoutes();
    this.buildLabels();

    // controlli per esplorare (attivi in pausa o a fine animazione)
    const controls = new OrbitControls(camera, this.canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.rotateSpeed = 0.5;
    controls.minDistance = 700; controls.maxDistance = 14000;
    controls.minPolarAngle = 0.25; controls.maxPolarAngle = 1.2;
    controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
    controls.enableZoom = false; // la rotella attiva lo zoom solo dopo un clic sulla mappa
    this.canvas.style.touchAction = 'pan-y';
    controls.addEventListener('start', () => { this.userCam = true; if (this.playing) this.setPlaying(false); this.$('.hint').classList.remove('on'); });
    controls.addEventListener('change', () => this.kick());
    this.canvas.addEventListener('pointerdown', () => { controls.enableZoom = true; });
    this.canvas.addEventListener('pointerleave', () => { controls.enableZoom = false; });
    this.controls = controls;

    // interfaccia
    this.$('[data-act="play"]').onclick = () => { if (!this.playing && this.T >= this.timeline.total) this.restart(); else this.setPlaying(!this.playing); };
    this.$('[data-act="restart"]').onclick = () => this.restart();
    this.$('[data-act="full"]').onclick = () => this.showAll();
    this.shadowRoot.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => this.setMode(b.dataset.mode)));
    this.$('.km-b').textContent = `circa ${(this.route.boat.length_m / 1000).toFixed(0)} km`;
    this.$('.km-t').textContent = `${(this.route.trek.length_m / 1000).toFixed(1).replace('.', ',')} km, circa ${Math.round(this.route.trek.climb_m / 10) * 10} m di salita`;
    this.canvas.addEventListener('pointermove', (e) => this.onHover(e));
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; this.kick(); });
    this.canvas.addEventListener('click', (e) => this.onHover(e, true));

    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(this.$('.frame'));
    this.resize();

    this.mode = 'tutto'; this.timeline = this.buildTimeline('tutto'); this.T = 0; this.playing = false;
    if (this.scrollMode) {
      controls.enabled = false;
      this.stepEls = [...this.shadowRoot.querySelectorAll('.step')];
      const km = this.$('.card .km'); const r = this.route; if (km) km.textContent = `Circa ${(r.boat.length_m / 1000).toFixed(0)} km in barca e ${(r.trek.length_m / 1000).toFixed(1).replace('.', ',')} km a piedi, con circa ${Math.round(r.trek.climb_m / 10) * 10} m di salita.`;
    }
    this.cam = { ...this.timeline.poseAt(0) };
    this.clock = new THREE.Clock();
    if (this.reduced) { this.T = this.timeline.total; this.cam = { ...this.timeline.poseAt(this.T) }; }
    this.applyState(true);
    this.loop();
  }

  buildTerrain(tex) {
    const { gw, gh, wm, hm } = this; const ex = CONFIG.exaggeration;
    const sx = wm * (gw - 1) / gw, sy = hm * (gh - 1) / gh;
    const geo = new THREE.PlaneGeometry(sx, sy, gw - 1, gh - 1); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) {
      const i = r * gw + c; pos.setY(i, Math.max(this.H[i], 0) * ex);
      uv.setXY(i, (c + 0.5) / gw, 1 - (r + 0.5) / gh);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
    const terrain = new THREE.Mesh(geo, mat); terrain.castShadow = terrain.receiveShadow = true;
    this.scene.add(terrain); this.terrain = terrain;

    // fianchi del plastico: terra in sezione e acqua in sezione
    const B = CONFIG.baseDepth; const verts = [], cols = [], idx = [];
    const earthTop = new THREE.Color('#a8977a'), earthBot = new THREE.Color('#7d6e57'), seaTop = new THREE.Color('#4f8ea3'), seaBot = new THREE.Color('#23506d');
    const edge = (list) => {
      const start = verts.length / 3;
      list.forEach(([x, z, h]) => {
        const land = h > 0.4; verts.push(x, Math.max(h, 0) * ex, z, x, B, z);
        const t = land ? earthTop : seaTop, b = land ? earthBot : seaBot; cols.push(t.r, t.g, t.b, b.r, b.g, b.b);
      });
      for (let k = 0; k < list.length - 1; k++) { const a = start + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    };
    const P = (r, c) => [-sx / 2 + c * sx / (gw - 1), -sy / 2 + r * sy / (gh - 1), this.H[r * gw + c]];
    const south = [], north = [], west = [], east = [];
    for (let c = 0; c < gw; c++) { south.push(P(gh - 1, c)); north.unshift(P(0, c)); }
    for (let r = 0; r < gh; r++) { west.push(P(r, 0)); east.unshift(P(r, gw - 1)); }
    [south, east, north, west].forEach(edge);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); sg.setIndex(idx); sg.computeVertexNormals();
    const skirt = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    this.scene.add(skirt);

    // ombra morbida sotto il modello
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64); grd.addColorStop(0, 'rgba(40,36,28,0.32)'); grd.addColorStop(1, 'rgba(40,36,28,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(sx * 1.5, sy * 1.7), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(500, B - 2, 400); this.scene.add(sh);
  }

  buildRoutes() {
    const lift = 9;
    const V = (x, y, h) => new THREE.Vector3(x, h, -y);
    const boatPts = this.route.boat.points.map(([x, y]) => V(x, y, 6));
    const trekPts = this.route.trek.points.map(([x, y]) => V(x, y, this.heightAt(x, y) + lift));
    this.boatPath = new Polyline(boatPts); this.trekPath = new Polyline(trekPts);

    const mkLine = (pts, color, width, opacity = 1, order = 2) => {
      const g = new LineGeometry(); g.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
      const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity, worldUnits: false, depthTest: true, depthWrite: false });
      const l = new Line2(g, m); l.computeLineDistances(); l.renderOrder = order; l.frustumCulled = false; this.scene.add(l);
      l.userData.n = pts.length - 1; return l;
    };
    this.boatHalo = mkLine(boatPts, '#1e2d4a', 4.5, 0.12, 2);
    this.boatLine = mkLine(boatPts, CONFIG.boatColor, 1.8, 0.95, 3);
    this.trekHalo = mkLine(trekPts, '#fbf6ea', 4.5, 0.4, 2);
    this.trekLine = mkLine(trekPts, CONFIG.trekColor, 2.2, 1, 3);
    this.lines = [this.boatHalo, this.boatLine, this.trekHalo, this.trekLine];

    // piccola imbarcazione: scafo affusolato e tuga, nessuna icona da navigatore
    const s = new THREE.Shape();
    s.moveTo(-0.5, -0.17); s.lineTo(0.18, -0.17); s.quadraticCurveTo(0.42, -0.14, 0.55, 0); s.quadraticCurveTo(0.42, 0.14, 0.18, 0.17); s.lineTo(-0.5, 0.17); s.lineTo(-0.5, -0.17);
    const hull = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    hull.rotateX(-Math.PI / 2);
    const boat = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: '#fdfbf6', roughness: 0.6 });
    const hm = new THREE.Mesh(hull, white); hm.castShadow = true; boat.add(hm);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.2), new THREE.MeshStandardMaterial({ color: '#d9d2c2', roughness: 0.7 }));
    cab.position.set(-0.08, 0.19, 0); boat.add(cab);
    this.scene.add(boat); this.boat = boat;

    // indicatore del trekking: punto terracotta con alone che pulsa
    const walker = new THREE.Group();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: CONFIG.trekColor, roughness: 0.5 }));
    const ring = new THREE.Mesh(new THREE.SphereGeometry(1.45, 20, 14), new THREE.MeshBasicMaterial({ color: '#fbf6ea', side: THREE.BackSide }));
    const halo = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.8, 40), new THREE.MeshBasicMaterial({ color: CONFIG.trekColor, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    halo.rotation.x = -Math.PI / 2; dot.castShadow = true;
    walker.add(ring, dot, halo); walker.userData.halo = halo; ring.renderOrder = 3; dot.renderOrder = 4;
    this.scene.add(walker); this.walker = walker;
  }

  buildLabels() {
    const wrap = this.$('.labels');
    this.stops = this.route.stops.map((s) => {
      const info = STOP_INFO[s.id] || { side: 's' };
      const el = document.createElement('div'); el.className = 'stop' + (['montediluna', 'calabianca'].includes(s.id) ? ' trek' : ''); el.dataset.side = info.side;
      el.innerHTML = `<div class="dot"></div><div class="tag">${s.name}</div>`;
      el.title = s.name;
      wrap.appendChild(el);
      const [x, y] = s.xy; const h = this.heightAt(x, y);
      return { ...s, el, info, pos: new THREE.Vector3(x, h + 12, -y), sx: -1e4, sy: -1e4 };
    });
    // la tappa Pozzallo coincide con l'inizio del sentiero: uso il punto della linea
    const pz = this.stops.find((s) => s.id === 'pozzallo'); if (pz) pz.pos.copy(this.trekPath.p[0]);
    const md = this.stops.find((s) => s.id === 'montediluna'); if (md) md.pos.copy(this.trekPath.p[this.trekPath.p.length - 1]);
    const cb = this.stops.find((s) => s.id === 'calabianca'); const tcb = this.route.trek.marks?.find((m) => m.stop === 'calabianca');
    if (cb && tcb) this.trekPath.at(tcb.t, cb.pos);
  }

  /* ---------- Sequenza: posa di camera e avanzamento in funzione del tempo ---------- */
  buildTimeline(mode) {
    const marks = this.route.boat.marks; const B = this.boatPath, Tk = this.trekPath;
    const aspect = this.aspect || 16 / 9; const narrow = aspect < 1;
    const fit = (pts, pitch, pad = 1.18) => { // posa che inquadra un insieme di punti
      const box = new THREE.Box3().setFromPoints(pts); const c = box.getCenter(new THREE.Vector3()); const sz = box.getSize(new THREE.Vector3());
      const vf = THREE.MathUtils.degToRad(this.camera.fov); const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect * (this.scrollMode && !narrow ? 0.72 : 1));
      const dist = Math.max((sz.x * pad) / 2 / Math.tan(hf / 2), (sz.z * pad * Math.sin(pitch) + 300) / 2 / Math.tan(vf / 2));
      return pose(c.x, 40, c.z + 120, dist, 0, pitch);
    };
    const stopPos = (id) => this.stops.find((s) => s.id === id).pos;
    const all = [...B.p, ...Tk.p];
    const overview = fit(all, 0.95, narrow ? 1.05 : 1.3);
    const establishing = { ...overview, dist: overview.dist * 1.25, az: -0.32, pitch: 0.72 };
    const followDist = narrow ? 2600 : 2100;
    const port = stopPos('porto');
    const portPose = pose(port.x + (narrow ? 250 : 600), 20, port.z + 150, followDist * 1.1, -0.18, 0.86);

    // avanzamento della barca con soste: tratte con ease in/out
    const legs = []; const totalLen = B.length; let tt = 0;
    const speed = totalLen / CONFIG.boatSeconds;
    for (let i = 0; i < marks.length - 1; i++) {
      const dur = ((marks[i + 1].t - marks[i].t) * totalLen) / speed;
      legs.push({ a: marks[i].t, b: marks[i + 1].t, t0: tt, t1: tt + dur, stop: marks[i + 1].stop }); tt += dur + (i < marks.length - 2 ? CONFIG.dwell : 0);
    }
    const boatDur = tt;
    const boatAt = (t) => {
      if (t <= 0) return 0;
      for (const L of legs) { if (t < L.t0) return L.a; if (t <= L.t1) return lerp(L.a, L.b, easeIO((t - L.t0) / (L.t1 - L.t0))); }
      return 1;
    };
    // a piedi: Pozzallo -> Cala Bianca, sosta per il bagno, poi su fino a Monte di Luna
    const tCB = (this.route.trek.marks.find((m) => m.stop === 'calabianca') || { t: 0.22 }).t;
    const walkT = CONFIG.trekSeconds - CONFIG.swim, d1 = walkT * tCB, d2 = walkT - d1;
    const trekAt = (t) => t <= d1 ? lerp(0, tCB, easeIO(t / d1)) : t <= d1 + CONFIG.swim ? tCB : lerp(tCB, 1, easeIO((t - d1 - CONFIG.swim) / d2));
    const cbReached = d1;

    const pz = stopPos('pozzallo');
    const pozzPose = pose(pz.x - 150, 60, pz.z - 300, followDist * 0.9, 0.42, 0.9);
    const finalAll = fit(all, narrow ? 1.12 : 1.0, narrow ? 1.12 : 1.28);
    if (narrow) finalAll.z = (finalAll.z + 0) / 2;
    const finalBoat = fit(B.p, 0.98, narrow ? 1.05 : 1.25);
    const finalTrek = { ...fit(Tk.p, 1.0, 1.6), az: 0.2 };
    const tmp = new THREE.Vector3(), ahead = new THREE.Vector3();
    const trekCenter = new THREE.Box3().setFromPoints(Tk.p).getCenter(new THREE.Vector3());
    const followBoat = (f, az) => { B.at(f, tmp); B.at(Math.min(1, f + 0.035), ahead); tmp.lerp(ahead, 0.5); return pose(tmp.x, 0, tmp.z + 60, followDist, az, 0.84); };
    const followTrek = (f) => { Tk.at(f, tmp); Tk.at(Math.min(1, f + 0.08), ahead); tmp.lerp(ahead, 0.5); tmp.lerp(trekCenter, narrow ? 0.12 : 0.55); return pose(tmp.x, tmp.y * 0.5, tmp.z + 120, followDist * (narrow ? 1.4 : 1.5), lerp(0.42, 0.18, f), 0.95); };

    // fasi
    const ph = [];
    let t = 0; const add = (name, dur, fn) => { ph.push({ name, t0: t, t1: t + dur, fn }); t += dur; };
    if (mode === 'tutto' || mode === 'barca') {
      add('intro', mode === 'tutto' ? 3.2 : 1.6, (u) => ({ cam: lerpPose(establishing, overview, smooth(u)), boat: 0, trek: mode === 'tutto' ? null : null, show: [] }));
      add('porto', 2.4, (u) => ({ cam: portPose, boat: 0, show: u > 0.3 ? ['porto'] : [] }));
      add('barca', boatDur, (u, lt) => { const f = boatAt(lt); return { cam: followBoat(f, lerp(-0.18, 0.12, f)), boat: f, reached: legs.filter((L) => lt >= L.t1).map((L) => ({ id: L.stop, at: L.t1 })) }; });
    }
    if (mode === 'tutto') {
      add('pozzallo', 2.6, () => ({ cam: pozzPose, boat: 1, trek: 0, show: ['pozzallo'] }));
    }
    if (mode === 'trek') {
      add('intro', 2.2, (u) => ({ cam: lerpPose(overview, pozzPose, smooth(u)), boat: null, trek: 0, show: u > 0.5 ? ['pozzallo'] : [] }));
    }
    if (mode === 'tutto' || mode === 'trek') {
      add('trek', CONFIG.trekSeconds, (u) => {
        const lt = u * CONFIG.trekSeconds, f = trekAt(lt); const show = [];
        if (lt < 2.5) show.push('pozzallo');
        if (lt >= cbReached - 0.2 && lt < cbReached + CONFIG.swim + 2.2) show.push('calabianca');
        if (f > 0.97) show.push('montediluna');
        return { cam: followTrek(f), boat: mode === 'tutto' ? 1 : null, trek: f, show, dots: lt >= cbReached ? ['calabianca'] : [] };
      });
    }
    const fin = mode === 'tutto' ? finalAll : mode === 'barca' ? finalBoat : finalTrek;
    add('fine', 3.8, () => ({ cam: fin, boat: mode === 'trek' ? null : 1, trek: mode === 'barca' ? null : 1, final: true }));
    const total = t;

    const at = (T) => {
      T = clamp(T, 0, total);
      const p = ph.find((x) => T < x.t1) || ph[ph.length - 1];
      const lt = T - p.t0; const st = p.fn(clamp(lt / (p.t1 - p.t0), 0, 1), lt);
      st.phase = p.name; st.T = T;
      if (p.name === 'barca' && st.reached) st.recent = st.reached.filter((r) => lt - r.at < 3.4).map((r) => r.id);
      if (p.name === 'barca' && st.reached) st.dots = st.reached.map((r) => r.id).concat('porto');
      return st;
    };
    // istante in cui la mappa "si ferma" su ogni tappa (modalità scroll)
    const P = (n) => ph.find((x) => x.name === n) || { t0: 0, t1: 0 };
    const steps = {};
    if (mode === 'tutto') {
      const bt = P('barca').t0, tk = P('trek').t0;
      Object.assign(steps, { intro: P('intro').t1 - 0.2, porto: P('porto').t1, pozzallo: P('pozzallo').t1 - 0.6,
        calabianca: tk + cbReached + CONFIG.swim / 2, montediluna: P('trek').t1, fine: total });
      for (const L of legs) if (L.stop !== 'pozzallo') steps[L.stop] = bt + L.t1 + CONFIG.dwell / 2;
    }
    return { total, at, poseAt: (T) => at(T).cam, final: fin, mode, phases: ph, steps };
  }

  /* ---------- Stato e interazione ---------- */
  setPlaying(on) {
    this.playing = on;
    const b = this.$('[data-act="play"]'); b.innerHTML = on ? ICON.pause : ICON.play; b.setAttribute('aria-label', on ? 'Pausa' : 'Riproduci');
    this.$('.hint').classList.toggle('on', !on && !this.hintShown && (this.hintShown = true));
    if (!on) setTimeout(() => this.$('.hint').classList.remove('on'), 3200);
    if (on) this.releaseCam();
    this.kick();
  }
  /* salta a un istante della sequenza (utile per anteprime e test) */
  seek(T, mode) {
    if (mode && mode !== this.mode) this.setMode(mode);
    this.T = clamp(T, 0, this.timeline.total); this.releaseCam(); this.setPlaying(false); this.applyState(true); this.renderer.render(this.scene, this.camera);
  }
  /* dopo un'esplorazione libera, riparte dalla vista attuale senza scatti */
  releaseCam() {
    if (!this.userCam) return; this.userCam = false;
    const t = this.controls.target, off = this.camera.position.clone().sub(t); const d = off.length();
    Object.assign(this.cam, { x: t.x, y: t.y, z: t.z, dist: d, az: Math.atan2(off.x, off.z), pitch: Math.asin(clamp(off.y / d, -1, 1)) });
  }
  autostart() { this._started = true; if (this.reduced || this.scrollMode) return; this.setPlaying(true); }

  /* modalità scroll: posizione delle schede -> istante della sequenza */
  scrollTarget() {
    const els = this.stepEls, st = this.timeline.steps; if (!els?.length) return this.T;
    const anchor = innerHeight * 0.55; const tops = els.map((e) => e.getBoundingClientRect().top + e.offsetHeight / 2);
    const times = els.map((e) => st[e.dataset.step] ?? 0);
    let active = 0; tops.forEach((t, i) => { if (t - els[i].offsetHeight / 2 < anchor) active = i; });
    els.forEach((e, i) => e.classList.toggle('active', i === active));
    if (anchor <= tops[0]) return Math.max(0, times[0] - (tops[0] - anchor) / innerHeight * 3);
    for (let i = 0; i < tops.length - 1; i++) {
      if (anchor < tops[i + 1]) return lerp(times[i], times[i + 1], (anchor - tops[i]) / (tops[i + 1] - tops[i]));
    }
    return times[times.length - 1];
  }
  restart() { this.T = 0; this.releaseCam(); this.setPlaying(true); }
  setMode(m) {
    this.mode = m; this.timeline = this.buildTimeline(m);
    this.shadowRoot.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    this.T = 0; this.releaseCam(); this.setPlaying(!this.reduced);
    if (this.reduced) { this.T = this.timeline.total; }
  }
  showAll() {
    this.mode = 'tutto'; this.timeline = this.buildTimeline('tutto');
    this.shadowRoot.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === 'tutto')));
    this.T = this.timeline.total; this.releaseCam(); this.setPlaying(false);
  }
  onHover(e, tap) {
    const r = this.canvas.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = tap ? 34 : 24;
    for (const s of this.stops) { const d = Math.hypot(s.sx - x, s.sy - y); if (d < bd && s.el.classList.contains('on')) { bd = d; best = s.id; } }
    if (best !== this.hover) { this.hover = best; this.kick(); }
  }

  resize() {
    const f = this.$('.frame'); const w = f.clientWidth, h = f.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    // in modalità scroll le schede coprono una parte della mappa: sposto l'inquadratura
    if (this.scrollMode) { if (w >= 720) this.camera.setViewOffset(w, h, -w * 0.15, 0, w, h); else this.camera.setViewOffset(w, h, 0, h * 0.16, w, h); }
    this.camera.updateProjectionMatrix();
    const prev = this.aspect; this.aspect = w / h; this.W = w; this.Hh = h;
    for (const l of this.lines) l.material.resolution.set(w, h);
    const narrow = w < 560;
    for (const s of this.stops || []) {
      s.el.dataset.side = (narrow && s.info.narrowSide) || s.info.side;
      s.el.querySelector('.tag').textContent = (narrow && s.info.short) || s.name;
    }
    if (this.timeline && prev && Math.abs(prev - this.aspect) > 0.05) this.timeline = this.buildTimeline(this.mode);
    this.kick();
  }

  kick() { this._dirty = 2; }

  applyState(snap) {
    const st = this.timeline.at(this.T); this.state = st;
    // linee: disegno progressivo
    const draw = (line, path, f) => {
      line.visible = f != null && f > 0; if (!line.visible) return;
      const [i, u] = path.index(f); line.geometry.instanceCount = f >= 1 ? line.userData.n : Math.max(1, i + (u > 0.5 ? 1 : 0));
    };
    draw(this.boatLine, this.boatPath, st.boat); draw(this.boatHalo, this.boatPath, st.boat);
    draw(this.trekLine, this.trekPath, st.trek); draw(this.trekHalo, this.trekPath, st.trek);
    // barca
    this.boat.visible = st.boat != null && (st.phase !== 'fine' || this.mode === 'barca') && st.phase !== 'trek' ;
    if (this.boat.visible) {
      const f = st.boat; const p = this.boatPath.at(f), q = this.boatPath.at(Math.min(1, f + 0.002)), q0 = this.boatPath.at(Math.max(0, f - 0.002));
      this.boat.position.copy(p).setY(2 + Math.sin(performance.now() / 600) * 0.6);
      const dx = q.x - q0.x, dz = q.z - q0.z; if (dx || dz) this.boat.rotation.y = Math.atan2(-dz, dx);
    }
    // camminatore
    this.walker.visible = st.trek != null && st.trek > 0 && st.trek < 1 || (st.phase === 'pozzallo');
    if (this.walker.visible) this.walker.position.copy(this.trekPath.at(st.trek || 0));
    // camera
    if (!this.userCam) {
      const target = st.cam;
      if (snap) Object.assign(this.cam, target);
      else lerpPoseInto(this.cam, target, this._k || 0.05);
      const c = this.cam; const cp = Math.cos(c.pitch);
      this.camera.position.set(c.x + c.dist * Math.sin(c.az) * cp, c.y + c.dist * Math.sin(c.pitch), c.z + c.dist * Math.cos(c.az) * cp);
      this.controls.target.set(c.x, c.y, c.z); this.camera.lookAt(this.controls.target);
    }
    // dimensione costante a schermo per barca e indicatore
    const dB = this.camera.position.distanceTo(this.boat.position), dW = this.camera.position.distanceTo(this.walker.position);
    const k = 1 / (this.Hh || 600) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * 2;
    this.boat.scale.setScalar(clamp(dB * k * 26, 40, 260));
    const ws = clamp(dW * k * 5, 6, 60); this.walker.scale.setScalar(ws);
    const pulse = (performance.now() / 1400) % 1; const h = this.walker.userData.halo; h.scale.setScalar(1 + pulse * 1.6); h.material.opacity = 0.55 * (1 - pulse);
    this.updateLabels(st);
  }

  updateLabels(st) {
    const narrow = (this.W || 800) < 560; const v = new THREE.Vector3();
    const visibleIds = new Set(), named = new Set();
    const boatOn = st.boat != null, trekOn = st.trek != null;
    if (st.final) {
      if (boatOn) ['porto', 'fortuna', 'montedi', 'pozzallo', 'infreschi'].forEach((i) => visibleIds.add(i));
      if (trekOn) ['pozzallo', 'calabianca', 'montediluna'].forEach((i) => visibleIds.add(i));
      const nm = narrow ? ['porto', 'pozzallo', 'calabianca', 'infreschi', 'montediluna'] : [...visibleIds];
      nm.filter((i) => visibleIds.has(i)).forEach((i) => named.add(i));
      if (!boatOn) named.add('pozzallo');
    } else {
      (st.show || []).forEach((i) => { visibleIds.add(i); named.add(i); });
      (st.dots || []).forEach((i) => visibleIds.add(i));
      (st.recent || []).forEach((i) => named.add(i));
      if (st.phase === 'trek' || st.phase === 'pozzallo') { if (this.mode === 'tutto') ['porto', 'fortuna', 'montedi', 'infreschi'].forEach((i) => visibleIds.add(i)); visibleIds.add('pozzallo'); }
    }
    if (this.hover) { visibleIds.add(this.hover); named.add(this.hover); }
    for (const s of this.stops) {
      v.copy(s.pos).project(this.camera);
      s.sx = (v.x * 0.5 + 0.5) * this.W; s.sy = (-v.y * 0.5 + 0.5) * this.Hh;
      const behind = v.z > 1;
      s.el.style.transform = `translate(${s.sx.toFixed(1)}px, ${s.sy.toFixed(1)}px)`;
      s.el.classList.toggle('on', visibleIds.has(s.id) && !behind);
      s.el.classList.toggle('named', named.has(s.id) && !behind);
    }
  }

  loop() {
    this._raf = requestAnimationFrame(() => this.loop());
    if (!this.visible) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.scrollMode) {
      const target = this.scrollTarget(); const d = target - this.T;
      if (Math.abs(d) > 0.005) { this.T += d * (1 - Math.exp(-dt / 0.35)); this._dirty = 2; }
    }
    if (this.playing) {
      this.T += dt;
      if (this.T >= this.timeline.total) { this.T = this.timeline.total; this.setPlaying(false); }
    }
    this._k = 1 - Math.exp(-dt / 0.9);
    const settling = !this.userCam && this.state && camDelta(this.cam, this.state.cam) > 0.5;
    const animating = this.playing || settling || this.walker.visible || this.boat.visible && this.playing;
    if (this.userCam) this.controls.update();
    if (!animating && !this._dirty) return;
    if (this._dirty) this._dirty--;
    this.applyState(false);
    this.renderer.render(this.scene, this.camera);
  }
}

function lerpPose(a, b, t) { const o = {}; for (const k of ['x', 'y', 'z', 'dist', 'az', 'pitch']) o[k] = lerp(a[k], b[k], t); return o; }
function camDelta(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.z - b.z) + Math.abs(a.dist - b.dist) + 300 * (Math.abs(a.az - b.az) + Math.abs(a.pitch - b.pitch)); }

if (!customElements.get('wt-route-map')) customElements.define('wt-route-map', WTRouteMap);
export { WTRouteMap };
