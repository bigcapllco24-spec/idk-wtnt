// The 3D speed test (public/3d-test.html). Built with:
//   npx esbuild src/perf.js --bundle --minify --format=esm --outfile=public/3d-test.js
// It draws the poncho in several set-ups, times every frame, and writes a short report to paste back.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mount } from './wardrobe.js';

const $ = (s) => document.querySelector(s);
const host = $('#stage'), log = $('#log'), step = $('#step');
const MODEL = 'models/poncho.glb', RUN_MS = 3000, WARM_MS = 600;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const say = (t) => { step.textContent = t; };
const line = (t) => { log.textContent += t + '\n'; };

// ---------- what the browser and computer are ----------
async function about(){
  const c = document.createElement('canvas'), gl = c.getContext('webgl2'), gl1 = gl ? null : c.getContext('webgl');
  const g = gl || gl1, dbg = g && g.getExtension('WEBGL_debug_renderer_info');
  const strict = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  const info = {
    browser: navigator.userAgent, os: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform,
    cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null,
    dpr: devicePixelRatio, screen: [screen.width, screen.height], window: [innerWidth, innerHeight],
    webgl: gl ? 2 : gl1 ? 1 : 0,
    gpu: g ? (dbg ? g.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'none',
    gpuVendor: g && dbg ? g.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : '',
    // false here means the browser itself says 3D is running without real graphics-card help
    hardwareAccel: !!strict && !/swiftshader|llvmpipe|softpipe|basic render|software/i.test(g ? (dbg ? g.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : ''),
    gpuTimer: !!(gl && gl.getExtension('EXT_disjoint_timer_query_webgl2')),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  try { const b = await navigator.getBattery(); info.battery = { charging: b.charging, level: Math.round(b.level * 100) }; } catch {}
  [g, strict].forEach(x => { try { x && x.getExtension('WEBGL_lose_context').loseContext(); } catch {} });
  return info;
}

// ---------- the model and its materials (the same as the wardrobe viewer) ----------
function weave(){
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){
    const u = x % 8, v = y % 8, over = ((x >> 3) + (y >> 3)) % 2 === 0, a = Math.sin((over ? u : v) / 8 * Math.PI);
    const k = 110 + a * 110 + (over ? 12 : -12), i = (y * n + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = k; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26); t.anisotropy = 4; return t;
}
let SRC = null, TRIS = 0, LOAD_MS = 0;
async function loadModel(){
  const t0 = performance.now();
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(MODEL);
  LOAD_MS = Math.round(performance.now() - t0); SRC = g.scene;
  SRC.traverse(o => { if (o.isMesh) TRIS += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  TRIS = Math.round(TRIS);
}
function dress(model, kind, bump){
  model.traverse(o => {
    if (!o.isMesh) return;
    const n = (o.material && o.material.name) || '';
    let m;
    if (kind === 'flat') m = new THREE.MeshLambertMaterial({ color: 0x555555 });
    else {
      m = new THREE.MeshStandardMaterial({ color: o.material.color, roughness: o.material.roughness, metalness: o.material.metalness, side: THREE.FrontSide });
      if (/canvas/i.test(n)){ m.color.setRGB(.034, .034, .038); m.roughness = .9; if (kind === 'viewer') { m.bumpMap = bump; m.bumpScale = 1.6; } }
      else m.side = THREE.DoubleSide;
    }
    o.material = m;
  });
}

// ---------- numbers ----------
function stats(a){
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
  return { n: a.length, p50: q(.5), p95: q(.95), max: +s[s.length - 1].toFixed(1) };
}
function frameStats(dts, ms){
  const st = stats(dts); if (!st) return { fps: 0 };
  return { fps: +(dts.length / (ms / 1000)).toFixed(1), p50: st.p50, p95: st.p95, max: st.max, slowPct: Math.round(dts.filter(d => d > 25).length / dts.length * 100) };
}
const longTasks = [];
try { new PerformanceObserver(l => l.getEntries().forEach(e => longTasks.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true }); } catch {}

// ---------- one set-up, drawn non-stop for 3 seconds while the camera circles ----------
async function run(name, cfg){
  say(`Testing: ${name}`);
  const renderer = new THREE.WebGLRenderer({ antialias: cfg.aa, alpha: false });
  renderer.setPixelRatio(cfg.dpr); renderer.setSize(host.clientWidth, host.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement);
  const gl = renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xCFC6B6);
  const cam = new THREE.PerspectiveCamera(32, host.clientWidth / host.clientHeight, .05, 50);
  let pm = null;
  if (cfg.env){ pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; }
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(2.2, 3.2, 3);
  const rim = new THREE.DirectionalLight(0xffd9a8, 3.2); rim.position.set(-2.6, 2.4, -3);
  scene.add(key, rim, new THREE.AmbientLight(0xffffff, .3));
  let h = 1, bump = null;
  if (cfg.model){
    const m = SRC.clone(true); bump = cfg.mat === 'viewer' ? weave() : null; dress(m, cfg.mat, bump);
    const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()); h = box.getSize(new THREE.Vector3()).y;
    m.position.sub(c); scene.add(m);
  } else if (cfg.cube) scene.add(new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshStandardMaterial({ color: 0x888888 })));
  const d = (h * .58) / Math.tan(16 * Math.PI / 180);
  const t0 = performance.now(); renderer.compile(scene, cam); renderer.render(scene, cam); gl.finish();
  const firstMs = Math.round(performance.now() - t0);

  const dts = [], cpu = [], gpu = [], pend = []; let switchMs = [];
  let angle = 0, last = 0, f = 0, hidden = false;
  const start = performance.now() + WARM_MS, end = start + RUN_MS;
  await new Promise(done => {
    function frame(t){
      if (document.hidden) hidden = true;
      angle += .02; cam.position.set(Math.sin(angle) * d, h * .1, Math.cos(angle) * d); cam.lookAt(0, 0, 0);
      if (cfg.switchRatio && ++f % 15 === 0){             // the viewer changes resolution when you start and stop moving
        const s0 = performance.now(); renderer.setPixelRatio(renderer.getPixelRatio() === cfg.dpr ? 1 : cfg.dpr); renderer.setSize(host.clientWidth, host.clientHeight, false); switchMs.push(performance.now() - s0);
      }
      let q = null; if (tq){ q = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); }
      const c0 = performance.now(); renderer.render(scene, cam); const c1 = performance.now();
      if (q){ gl.endQuery(tq.TIME_ELAPSED_EXT); pend.push(q); }
      while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)){
        const qq = pend.shift(); if (!gl.getParameter(tq.GPU_DISJOINT_EXT) && t > start) gpu.push(gl.getQueryParameter(qq, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(qq);
      }
      if (t > start){ if (last) dts.push(t - last); cpu.push(c1 - c0); }
      last = t;
      if (t < end) requestAnimationFrame(frame); else done();
    }
    requestAnimationFrame(frame);
  });
  const res = { test: name, ...frameStats(dts, RUN_MS), cpuMs: stats(cpu) && stats(cpu).p95, gpuMs: gpu.length ? stats(gpu).p95 : null,
    firstFrameMs: firstMs, canvas: [renderer.domElement.width, renderer.domElement.height], calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
    ...(switchMs.length ? { resizeMs: stats(switchMs).p95 } : {}), ...(hidden ? { invalid: 'tab was hidden' } : {}) };
  pend.forEach(q => gl.deleteQuery(q)); if (bump) bump.dispose(); if (pm) pm.dispose();
  scene.traverse(o => { if (o.isMesh){ o.geometry.dispose(); [].concat(o.material).forEach(m => m.dispose()); } });
  renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  await wait(250);
  return res;
}

// ---------- the real wardrobe viewer, while you drag it ----------
async function dragTest(){
  say('Last step: drag the poncho around (left and right, up and down) until the counter reaches 0.');
  const view = mount(host, { still: true });
  await new Promise(r => view.load(MODEL, r));
  const cue = $('#cue'); cue.hidden = false;
  const dts = [], lag = []; let moves = 0, last = 0, started = 0;
  const onMove = (e) => { if (e.buttons){ moves++; lag.push(performance.now() - e.timeStamp); } };
  host.addEventListener('pointermove', onMove);
  await new Promise(done => {
    const go = () => { started = performance.now(); };
    host.addEventListener('pointerdown', go, { once: true });
    $('#skip').onclick = () => { started = -1; done(); };
    (function frame(t){
      if (started > 0){
        if (last) dts.push(t - last); last = t;
        const left = Math.max(0, 6 - (t - started) / 1000); cue.textContent = left > 0 ? `Keep dragging… ${left.toFixed(0)}` : 'Done';
        if (left <= 0) return done();
      } else if (started === 0) cue.textContent = 'Press on the poncho and drag';
      if (started >= 0) requestAnimationFrame(frame);
    })(performance.now());
  });
  host.removeEventListener('pointermove', onMove); cue.hidden = true;
  const canvas = host.querySelector('canvas'), size = canvas ? [canvas.width, canvas.height] : null;
  view.dispose();
  if (started < 0) return { test: 'drag (real viewer)', skipped: true };
  return { test: 'drag (real viewer)', ...frameStats(dts, 6000), moves, inputDelayMs: stats(lag) && stats(lag).p95, canvas: size };
}

// ---------- the report ----------
function report(info, rows){
  const pad = (v, n) => String(v ?? '–').padEnd(n);
  const head = pad('test', 22) + pad('fps', 7) + pad('p50', 7) + pad('p95', 7) + pad('max', 8) + pad('slow%', 7) + pad('cpu', 7) + pad('gpu', 7) + 'canvas';
  const rowsTxt = rows.map(r => r.skipped ? pad(r.test, 22) + 'skipped' : pad(r.test, 22) + pad(r.fps, 7) + pad(r.p50, 7) + pad(r.p95, 7) + pad(r.max, 8) + pad(r.slowPct, 7) + pad(r.cpuMs, 7) + pad(r.gpuMs, 7) + (r.canvas || []).join('x')
    + (r.resizeMs != null ? `  resize ${r.resizeMs}ms` : '') + (r.inputDelayMs != null ? `  input ${r.inputDelayMs}ms, ${r.moves} moves` : '') + (r.firstFrameMs != null ? `  first ${r.firstFrameMs}ms` : '') + (r.invalid ? '  (' + r.invalid + ')' : ''));
  const lt = longTasks.length ? `${longTasks.length}, longest ${Math.max(...longTasks)}ms` : 'none';
  return [
    `idk-wtnt 3D test · ${new Date().toISOString()}`,
    `GPU: ${info.gpu} (${info.gpuVendor}) · hardware accel: ${info.hardwareAccel ? 'yes' : 'NO'} · WebGL${info.webgl}`,
    `Browser: ${info.browser}`,
    `OS ${info.os} · ${info.cores} cores · dpr ${info.dpr} · screen ${info.screen.join('x')} · window ${info.window.join('x')}` + (info.battery ? ` · battery ${info.battery.level}% ${info.battery.charging ? 'charging' : 'on battery'}` : ''),
    `Model: ${TRIS} triangles, loaded in ${LOAD_MS}ms · long tasks: ${lt}`,
    '', head, ...rowsTxt,
    '', 'JSON ' + JSON.stringify({ info, model: { tris: TRIS, loadMs: LOAD_MS }, rows, longTasks: longTasks.slice(0, 20) }),
  ].join('\n');
}

$('#start').onclick = async () => {
  $('#start').disabled = true; log.textContent = '';
  const info = await about();
  line(`GPU: ${info.gpu} · hardware accel: ${info.hardwareAccel ? 'yes' : 'NO'}`);
  say('Loading the poncho…'); await loadModel(); line(`Model: ${TRIS} triangles in ${LOAD_MS}ms`);
  const dpr = Math.min(devicePixelRatio || 1, 2), rows = [];
  const tests = [
    ['empty screen', { dpr, aa: false }],
    ['cube', { dpr, aa: true, cube: true }],
    ['poncho flat 1x', { dpr: 1, aa: false, model: true, mat: 'flat' }],
    ['poncho flat full-res', { dpr, aa: true, model: true, mat: 'flat' }],
    ['poncho shaded 1x', { dpr: 1, aa: true, model: true, mat: 'standard', env: true }],
    ['poncho as viewer 1x', { dpr: 1, aa: true, model: true, mat: 'viewer', env: true }],
    ['poncho as viewer full', { dpr, aa: true, model: true, mat: 'viewer', env: true }],
    ['viewer full, no AA', { dpr, aa: false, model: true, mat: 'viewer', env: true }],
    ['viewer res switching', { dpr, aa: true, model: true, mat: 'viewer', env: true, switchRatio: true }],
  ];
  for (const [name, cfg] of tests){
    const r = await run(name, cfg); rows.push(r);
    line(`${name}: ${r.fps} fps, slowest ${r.max}ms`);
  }
  rows.push(await dragTest());
  const txt = report(info, rows);
  $('#out').value = txt; $('#done').hidden = false; say('Finished. Copy the report and paste it in the chat.');
  $('#start').disabled = false; $('#start').textContent = 'Run again';
};
$('#copy').onclick = async () => {
  const t = $('#out'); t.select();
  try { await navigator.clipboard.writeText(t.value); $('#copy').textContent = 'Copied'; } catch { document.execCommand('copy'); $('#copy').textContent = 'Copied'; }
  setTimeout(() => { $('#copy').textContent = 'Copy report'; }, 2000);
};
