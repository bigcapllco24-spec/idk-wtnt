// idk∗world: the home screen as a small planet, one landmark per part of the work.
// Built with:  npx esbuild src/world.js --bundle --minify --format=esm --outfile=public/world.js
//
// Same ideas as screens (the TV launcher): the time and a status line, a dock you move along,
// focus that pulls the thing you're on towards you, and "enter" to go in. Here the dock turns the planet,
// and going in flies the camera down into that world, where the work plays.
//
// Drawn like the rest of idk∗wtnt: every surface is shaded with pencil hatching in screen space and outlined
// in ink (lamp on: ink on paper; lamp off: chalk on black). One render loop, and it only runs while something moves.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const $ = (s) => document.querySelector(s);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- look
const INK = { on: new THREE.Color('#171512'), off: new THREE.Color('#EDEAE4') };
const PAPER = { on: new THREE.Color('#F4F1EA'), off: new THREE.Color('#0B0D14') };
const QS = new URLSearchParams(location.search);
// embed: living inside the laptop on the desk. The desk owns the lamp and the music; the world asks it.
const EMBED = QS.has('embed');
let dark = QS.get('dark') === '1';
if (!EMBED) try { if (localStorage.getItem('idk-world-dark') === '1') dark = true; } catch {}
if (EMBED) document.body.classList.add('embed');
const toDesk = (m) => { if (EMBED) parent.postMessage({ src: 'idk-world', ...m }, location.origin); };
const music = { playing: false, id: null };     // what the desk's player is doing (embed)
const U = { uInk: { value: new THREE.Color() }, uPaper: { value: new THREE.Color() }, uLight: { value: new THREE.Vector3(.5, .8, .6).normalize() }, uPx: { value: 1 }, uT: { value: 0 }, uDark: { value: 0 } };

// pencil shading: how lit a surface is decides how many layers of hatching it gets, drawn in screen space
const VS = `varying vec3 vN; varying vec3 vW;
void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FS = `uniform vec3 uInk, uPaper, uLight, uTint; uniform float uPx, uTone, uT, uGlow, uDark;
varying vec3 vN; varying vec3 vW;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float line(float s, float sp, float on){ float d = abs(fract(s / sp) - .5) * sp; return on * (1. - smoothstep(.55, 1.35, d)); }
void main(){
  vec3 n = normalize(vN);
  float l = clamp(dot(n, uLight) * .75 + .3, 0., 1.);
  // day: hatching is shadow, drawn in ink. Night: hatching is moonlight, drawn in chalk on the lit side
  float shade = mix(clamp((1. - l) * uTone + uTone * .18, 0., 1.), clamp(l * uTone * .95 - .08, 0., 1.), uDark);
  vec2 p = gl_FragCoord.xy / uPx;
  float w = (h21(floor(p / 9.)) - .5) * .6;
  float ink = max(line(p.x + p.y + w, 7., step(.18, shade)), max(line(p.x - p.y + w, 7., step(.42, shade)), line(p.y + w * 2., 5., step(.68, shade))));
  // a soft rim so shapes read against the paper
  ink = max(ink, smoothstep(.25, .0, abs(n.z)) * .0);
  ink *= .7 + .3 * h21(floor(p * .8));
  vec3 base = mix(mix(uPaper, uTint, .55), uTint * (.38 + .4 * l), uDark);
  vec3 chalk = mix(uInk, uTint * 1.5 + .2, .3 * uDark);
  vec3 col = mix(base, chalk, ink * mix(.85, .7, uDark));
  col = mix(col, mix(uTint, uTint * 1.25 + .08, uDark), uGlow);
  gl_FragColor = vec4(col, 1.);
}`;
function pencil(tone = 1, tint = null, glow = 0){
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uTone: { value: tone }, uTint: { value: new THREE.Color(tint || '#F4F1EA') }, uGlow: { value: glow } },
    vertexShader: VS, fragmentShader: FS,
  });
}
const tintMats = [];   // materials whose tint follows the lamp (paper on, chalk colours off)
function tinted(tone, on, off, glow = 0){ const m = pencil(tone, dark ? off : on, glow); m.userData.tint = [on, off]; tintMats.push(m); return m; }
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
// an ink outline: the same shape, a touch bigger, inside out
function outline(mesh, k = 1.04){
  const o = new THREE.Mesh(mesh.geometry, outlineMat); o.scale.setScalar(k); o.raycast = () => {}; mesh.add(o); return mesh;
}
function M(geo, mat, k){ return outline(new THREE.Mesh(geo, mat), k); }

// ---------------------------------------------------------------- scene
const host = $('#world');
const renderer = new THREE.WebGLRenderer({ antialias: true });
const DPR = Math.min(devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(DPR); U.uPx.value = DPR;
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(34, 1, .1, 100);
const CAM_FAR = new THREE.Vector3(0, .35, 11.5);
cam.position.copy(CAM_FAR); cam.lookAt(0, -.3, 0);

const R = 2.2;                                    // planet radius
const planet = new THREE.Group(); scene.add(planet);
const globe = M(new THREE.IcosahedronGeometry(R, 24), tinted(.55, '#EDE8DD', '#2B3D6B'), 1.012);
planet.add(globe);

// little bits of land so it reads as a world, not a ball
function blob(lat, lon, size, h, mat){
  const g = new THREE.SphereGeometry(size, 18, 12); g.scale(1, h, 1);
  const m = M(g, mat, 1.05); onSurface(m, lat, lon, -size * h * .35); return m;
}
const land = tinted(.8, '#E2DCCD', '#3E5C4A');
// put an object on the planet at a latitude/longitude, standing up along the surface normal
function onSurface(obj, lat, lon, lift = 0){
  const la = THREE.MathUtils.degToRad(lat), lo = THREE.MathUtils.degToRad(lon);
  const n = new THREE.Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
  obj.position.copy(n).multiplyScalar(R + lift);
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  planet.add(obj); return n;
}

// ---------------------------------------------------------------- the worlds
const PAL = {
  music:   ['#F2E6D8', '#D9744A'], videos: ['#E6E8F0', '#5E7FE6'], art:    ['#F0E4EC', '#D65CA0'],
  photos:  ['#E8EEE6', '#4FB88C'], wardrobe: ['#EEE8DE', '#C29558'], games: ['#ECE6F2', '#9466F0'], about: ['#F2EEDC', '#E8C25A'],
};
const mat = (k, tone = 1, glow = 0) => tinted(tone, PAL[k][0], PAL[k][1], glow);
const WORLDS = [];
function world(key, name, lat, lon, build, line){
  const g = new THREE.Group(); build(g);
  const n = onSurface(g, lat, lon, -.02);
  // an invisible, generous target for the pointer
  const hit = new THREE.Mesh(new THREE.SphereGeometry(.62, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = .35; hit.userData.world = key; g.add(hit);
  const w = { key, name, line, group: g, n, hit, lat, lon };
  WORLDS.push(w); return w;
}
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cyl = (r1, r2, h, s = 20) => new THREE.CylinderGeometry(r1, r2, h, s);
let disc = null, notes = [], screenMesh = null, easelCanvas = null, polaroids = [], cabinetScreen = null, lampLight = null, rack = null;

world('music', 'music', 18, -8, (g) => {               // a turntable on a hill, speakers either side
  const hill = M(cyl(.62, .78, .16, 28), mat('music', .7)); hill.position.y = .02; g.add(hill);
  const deck = M(box(.62, .1, .5), mat('music')); deck.position.y = .15; g.add(deck);
  disc = M(cyl(.21, .21, .025, 36), tinted(1, '#2A2622', '#E8D8C8')); disc.position.set(-.08, .215, 0); g.add(disc);
  const label = new THREE.Mesh(cyl(.07, .07, .03, 20), mat('music', .2, .5)); label.position.y = .005; disc.add(label);
  const arm = M(box(.03, .03, .3), mat('music')); arm.position.set(.2, .25, .03); arm.rotation.y = .5; g.add(arm);
  [-1, 1].forEach(s => { const sp = M(box(.18, .36, .18), mat('music', .9)); sp.position.set(s * .5, .28, -.08); g.add(sp);
    const cone = new THREE.Mesh(cyl(.06, .06, .02, 18), mat('music', .3, .4)); cone.rotation.x = Math.PI / 2; cone.position.set(0, .03, .1); sp.add(cone); });
  for (let i = 0; i < 4; i++){ const nn = M(new THREE.SphereGeometry(.035, 10, 8), mat('music', .3, .6)); nn.position.set(-.1 + i * .08, .5 + i * .1, 0); nn.visible = false; g.add(nn); notes.push(nn); }
}, 'your tracks and spotify, on the turntable');

world('videos', 'videos', -10, 50, (g) => {            // a drive-in screen
  const base = M(cyl(.55, .7, .12, 24), mat('videos', .7)); base.position.y = .02; g.add(base);
  [-1, 1].forEach(s => { const post = M(box(.05, .62, .05), mat('videos')); post.position.set(s * .38, .37, 0); g.add(post); });
  const frame = M(box(.86, .5, .04), mat('videos', .9)); frame.position.y = .62; g.add(frame);
  screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(.8, .45), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  screenMesh.position.set(0, .62, .022); g.add(screenMesh);
  for (let i = 0; i < 3; i++){ const car = M(box(.14, .08, .22), mat('videos', .8)); car.position.set(-.25 + i * .25, .12, .35); g.add(car); }
}, 'films and clips, on the drive-in');

world('art', 'art', 40, 62, (g) => {                    // an easel with the current piece on it
  const base = M(cyl(.45, .6, .1, 24), mat('art', .7)); g.add(base);
  [[-.15, -.12], [.15, -.12], [0, .16]].forEach(([x, z], i) => { const leg = M(box(.03, .8, .03), mat('art')); leg.position.set(x, .42, z); leg.rotation.x = i === 2 ? -.25 : .12; g.add(leg); });
  easelCanvas = new THREE.Mesh(new THREE.PlaneGeometry(.44, .54), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  easelCanvas.position.set(0, .6, -.05); easelCanvas.rotation.x = -.12; g.add(outline(easelCanvas, 1.06));
}, 'paintings and sketches, on the easel');

world('photos', 'photos', -42, 12, (g) => {             // a camera on a tripod, polaroids drying on a line
  const base = M(cyl(.5, .62, .1, 24), mat('photos', .7)); g.add(base);
  [0, 2.1, 4.2].forEach(a => { const leg = M(box(.025, .5, .025), mat('photos')); leg.position.set(Math.cos(a) * .1, .26, Math.sin(a) * .1); leg.rotation.z = Math.cos(a) * .2; leg.rotation.x = -Math.sin(a) * .2; g.add(leg); });
  const body = M(box(.3, .2, .16), mat('photos', .9)); body.position.y = .58; g.add(body);
  const lens = M(cyl(.07, .07, .12, 20), mat('photos', .5)); lens.rotation.x = Math.PI / 2; lens.position.set(0, .58, .13); g.add(lens);
  for (let i = 0; i < 4; i++){ const p = new THREE.Mesh(new THREE.PlaneGeometry(.16, .19), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    p.position.set(-.33 + i * .22, .92, -.1); p.rotation.z = (i - 1.5) * .08; g.add(outline(p, 1.08)); polaroids.push(p); }
  const string = M(box(.9, .008, .008), mat('photos')); string.position.set(0, 1.03, -.1); g.add(string);
}, 'rolls and contact sheets');

world('wardrobe', 'wardrobe', 8, 120, (g) => {          // a clothes rack, with the poncho on it
  const base = M(cyl(.5, .64, .1, 24), mat('wardrobe', .7)); g.add(base);
  [-1, 1].forEach(s => { const post = M(box(.04, .9, .04), mat('wardrobe')); post.position.set(s * .32, .5, 0); g.add(post); });
  const bar = M(box(.7, .035, .035), mat('wardrobe')); bar.position.y = .94; g.add(bar);
  rack = new THREE.Group(); rack.position.y = .5; g.add(rack);
}, 'clothes i design, in 3d');

world('games', 'games', -30, -70, (g) => {              // an arcade cabinet
  const base = M(cyl(.45, .58, .1, 24), mat('games', .7)); g.add(base);
  const cab = M(box(.36, .66, .3), mat('games', .9)); cab.position.y = .4; g.add(cab);
  cabinetScreen = new THREE.Mesh(new THREE.PlaneGeometry(.26, .2), mat('games', .2, .7)); cabinetScreen.position.set(0, .55, .152); g.add(cabinetScreen);
  const panel = M(box(.36, .05, .14), mat('games')); panel.position.set(0, .36, .2); panel.rotation.x = .4; g.add(panel);
  const stick = M(new THREE.SphereGeometry(.03, 10, 8), mat('games', .3, .6)); stick.position.set(-.08, .42, .22); g.add(stick);
}, 'little games, from capcade');

world('about', 'about', 55, -60, (g) => {               // a small house with its lamp on
  const base = M(cyl(.48, .6, .1, 24), mat('about', .7)); g.add(base);
  const house = M(box(.42, .3, .34), mat('about', .9)); house.position.y = .22; g.add(house);
  const roof = M(new THREE.ConeGeometry(.34, .24, 4), mat('about', 1)); roof.position.y = .48; roof.rotation.y = Math.PI / 4; g.add(roof);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(.12, .1), mat('about', .1, .85)); win.position.set(.06, .24, .172); g.add(win);
  const post = M(box(.025, .5, .025), mat('about')); post.position.set(-.33, .3, .15); g.add(post);
  lampLight = M(new THREE.SphereGeometry(.05, 12, 10), mat('about', .1, .9)); lampLight.position.set(-.33, .57, .15); g.add(lampLight);
}, 'what this desk is');

// trees and rocks between the worlds
const treeMat = tinted(.9, '#E4DED0', '#3F6B4C');
for (let i = 0; i < 46; i++){
  const lat = (Math.random() * 2 - 1) * 75, lon = Math.random() * 360;
  if (WORLDS.some(w => Math.hypot(w.lat - lat, ((w.lon - lon + 540) % 360) - 180) < 24)) continue;
  if (i % 4 === 0){ blob(lat, lon, .16 + Math.random() * .2, .35, land); continue; }
  const t = new THREE.Group(), h = .2 + Math.random() * .18;
  const c = M(new THREE.ConeGeometry(.08 + Math.random() * .05, h, 7), treeMat); c.position.y = h / 2 + .04; t.add(c);
  onSurface(t, lat, lon, -.01);
}
// clouds and a moon going round
const sky = new THREE.Group(); scene.add(sky);
const cloudMat = tinted(.35, '#FFFFFF', '#6F7BA0');
for (let i = 0; i < 6; i++){
  const c = new THREE.Group(), a = i / 6 * Math.PI * 2, r = R + .55 + Math.random() * .25, y = (Math.random() - .5) * 2.2;
  for (let k = 0; k < 3; k++){ const s = M(new THREE.SphereGeometry(.12 + Math.random() * .08, 12, 10), cloudMat, 1.06); s.position.set(k * .14 - .14, Math.random() * .05, 0); c.add(s); }
  c.position.set(Math.cos(a) * r, y, Math.sin(a) * r); c.lookAt(0, y, 0); sky.add(c);
}
const moon = M(new THREE.SphereGeometry(.28, 20, 16), tinted(.6, '#F7F3EA', '#F2EEDC', 0)); moon.userData.nightGlow = .55; moon.position.set(4.1, 1.4, -1.2); sky.add(moon);

const stars = (() => {
  const n = 420, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++){ const v = new THREE.Vector3().randomDirection().multiplyScalar(26 + Math.random() * 14); pos.set([v.x, v.y, v.z], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xF2EEDC, size: .09, sizeAttenuation: true, transparent: true, opacity: .8 }));
  p.visible = false; scene.add(p); return p;
})();
// ---------------------------------------------------------------- lamp
function applyLamp(){
  const k = dark ? 'off' : 'on';
  U.uInk.value.copy(INK[k]); U.uPaper.value.copy(PAPER[k]);
  outlineMat.color.copy(INK[k]); renderer.setClearColor(PAPER[k]);
  tintMats.forEach(m => { m.uniforms.uTint.value.set(m.userData.tint[dark ? 1 : 0]);
    // things that give off light (windows, the lamp, notes, the arcade) glow brighter at night
    if (m.userData.glow == null) m.userData.glow = m.uniforms.uGlow.value;
    m.uniforms.uGlow.value = dark ? Math.min(1, m.userData.glow * 1.2) : m.userData.glow; });
  U.uDark.value = dark ? 1 : 0; stars.visible = dark;
  moon.material.uniforms.uGlow.value = dark ? moon.userData.nightGlow : 0;
  outlineMat.color.set(dark ? '#D9D3C6' : INK.on);
  document.body.classList.toggle('dark', dark);
  $('#lamp').setAttribute('aria-pressed', String(!dark)); $('#lamp b').textContent = dark ? 'lamp off' : 'lamp on';
  if (!EMBED) try { localStorage.setItem('idk-world-dark', dark ? '1' : '0'); } catch {}
  kick();
}

// ---------------------------------------------------------------- content
let ITEMS = [];
const SAMPLE = [
  { id: 's1', type: 'track', title: 'feels', url: '', views: 4 }, { id: 's2', type: 'track', title: 'working', url: '', views: 5 },
  { id: 's3', type: 'video', title: 'I found you', url: '', views: 3 },
];
async function loadItems(){
  try { const r = await fetch('/api/items'); if (r.ok){ ITEMS = (await r.json()).items || []; return; } } catch {}
  ITEMS = SAMPLE;
}
let GAMES = [], SHELF = [];
// spotify playlists: from the desk when we live in the laptop, else straight from the site
async function loadShelf(){ if (EMBED) return; try { SHELF = (await (await fetch('/api/spotify/public')).json()).items || []; } catch {} }
async function loadGames(){ try { GAMES = (await (await fetch('apps/apps.json')).json()).apps || []; } catch {} }
const texLoader = new THREE.TextureLoader();
function putImage(mesh, url, aspectFit){
  if (!url){ mesh.material.map = null; mesh.material.needsUpdate = true; kick(); return; }
  texLoader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; mesh.material.map = t; mesh.material.color.set(0xffffff); mesh.material.needsUpdate = true;
    if (aspectFit && t.image){ const a = t.image.width / t.image.height; mesh.scale.set(Math.min(1, a / aspectFit), Math.min(1, aspectFit / a), 1); } kick(); });
}
// the poncho, on the rack in the wardrobe
let poncho = null;
function loadPoncho(){
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('models/poncho.glb', (g) => {
    poncho = g.scene; const m = mat('wardrobe', 1.1);
    poncho.traverse(o => { if (o.isMesh){ o.material = m; } });
    const b = new THREE.Box3().setFromObject(poncho), s = .78 / b.getSize(new THREE.Vector3()).y, c = b.getCenter(new THREE.Vector3());
    poncho.scale.setScalar(s); poncho.position.sub(c.multiplyScalar(s)); rack.add(poncho); kick();
  });
}

// ---------------------------------------------------------------- audio and video
const audio = new Audio(); audio.preload = 'none';
const video = document.createElement('video'); video.playsInline = true; video.crossOrigin = 'anonymous'; video.preload = 'none';
let vtex = null, playingTrack = null;
const musicOn = () => EMBED ? music.playing : !audio.paused;
const musicId = () => EMBED ? music.id : playingTrack;
function playTrack(it){
  if (EMBED){ toDesk({ type: 'play', id: it.id }); video.pause(); return; }
  if (!it.url){ toast('this one is a sample'); return; }
  if (playingTrack === it.id && !audio.paused){ audio.pause(); return; }
  video.pause(); audio.src = it.url; audio.play().catch(() => {}); playingTrack = it.id;
}
// a spotify playlist: the desk plays it (yours in full, or Spotify's player on the monitor for visitors)
function playSpotify(it){
  if (EMBED){ toDesk({ type: 'spotify', id: it.id }); video.pause(); music.spotify = it.id; return; }
  if (it.url) window.open(it.url, '_blank', 'noopener');
}
function playVideo(it){
  if (!it.url){ toast('this one is a sample'); return; }
  audio.pause(); toDesk({ type: 'pauseMusic' });
  if (!vtex){ vtex = new THREE.VideoTexture(video); vtex.colorSpace = THREE.SRGBColorSpace; }
  video.src = it.url; video.play().catch(() => {});
  screenMesh.material.map = vtex; screenMesh.material.needsUpdate = true; kick();
}
['play', 'pause', 'ended'].forEach(ev => { audio.addEventListener(ev, () => { renderPanel(); kick(); }); video.addEventListener(ev, () => { renderPanel(); kick(); }); });

// ---------------------------------------------------------------- moving the planet
// target rotation: the planet turns so a world faces the camera; dragging adds to it with inertia
const rot = { x: .25, y: 0, vx: 0, vy: 0, tx: null, ty: null };
let focus = 0, inside = null;
const LOOK_FAR = new THREE.Vector3(0, -.3, 0);
const camTo = new THREE.Vector3().copy(CAM_FAR), lookTo = new THREE.Vector3().copy(LOOK_FAR), lookAt = new THREE.Vector3().copy(LOOK_FAR);
// inside a world, the planet turns so the world sits up on the front shoulder (latitude 50°), and the camera
// comes down beside it: a low three-quarter view of the landmark standing up against the sky
const SHOULDER = THREE.MathUtils.degToRad(50);
const SP = new THREE.Vector3(0, Math.sin(SHOULDER), Math.cos(SHOULDER));
function faceWorld(i, close){
  focus = (i + WORLDS.length) % WORLDS.length; const w = WORLDS[focus];
  // the rotation that brings this lat/lon to the front (towards +z), or to the shoulder when going in
  rot.ty = -THREE.MathUtils.degToRad(w.lon); rot.tx = THREE.MathUtils.degToRad(w.lat) - (close ? SHOULDER : 0);
  // go the short way round
  while (rot.ty - rot.y > Math.PI) rot.ty -= Math.PI * 2; while (rot.ty - rot.y < -Math.PI) rot.ty += Math.PI * 2;
  renderDock(); kick(1600);
}
function enter(i){
  faceWorld(i, true); inside = WORLDS[focus].key;
  const P = SP.clone().multiplyScalar(R);
  camTo.copy(P).add(new THREE.Vector3(.55, .62, 2.55)); lookTo.copy(P).addScaledVector(SP, .4).add(new THREE.Vector3(.55, 0, 0));
  document.body.classList.add('inside'); renderPanel(); kick(2000); toDesk({ type: 'state', inside });
  if (inside === 'wardrobe' && !poncho) loadPoncho();
}
function leave(){
  if (!inside) return; inside = null; camTo.copy(CAM_FAR); lookTo.copy(LOOK_FAR); faceWorld(focus);
  document.body.classList.remove('inside'); renderPanel(); kick(2000); toDesk({ type: 'state', inside: null });
}

// ---------------------------------------------------------------- the UI around it (screens' fundamentals)
function renderDock(){
  const d = $('#dock'); if (!d.children.length) WORLDS.forEach((w, i) => {
    const b = el('button', null, w.name); b.type = 'button';
    b.addEventListener('mouseenter', () => { if (!inside) faceWorld(i); });
    b.addEventListener('click', () => enter(i)); d.appendChild(b);
  });
  [...d.children].forEach((b, i) => { const dd = Math.min(Math.abs(i - focus), WORLDS.length - Math.abs(i - focus)), m = Math.exp(-.5 * (dd / 1.1) ** 2);
    b.style.fontSize = (22 + 30 * m).toFixed(1) + 'px'; b.style.opacity = (.4 + .6 * m).toFixed(2); b.classList.toggle('f', i === focus); });
  const w = WORLDS[focus]; $('#hoverName').textContent = w.name; $('#hoverLine').textContent = w.line;
}
function toast(t){ const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }
function renderPanel(){
  const p = $('#panel'), body = $('#panelBody'); if (!inside){ p.classList.remove('on'); return; }
  const w = WORLDS.find(x => x.key === inside); p.classList.add('on');
  $('#panelTitle').textContent = w.name; $('#panelLine').textContent = w.line; body.innerHTML = '';
  const list = (items, onPick, isOn, sub, img) => {
    if (!items.length){ body.appendChild(el('p', 'empty', 'nothing here yet.')); return; }
    const ol = el('ol', 'list'); items.forEach(it => { const b = el('button', isOn(it) ? 'on' : ''); b.type = 'button';
      if (img && img(it)){ const im = el('img', 'th'); im.src = img(it); im.alt = ''; im.loading = 'lazy'; b.appendChild(im); }
      b.prepend(el('span', 'n')); b.append(el('b', null, it.title || it.name), el('i', 'lead'), el('small', null, sub(it))); b.addEventListener('click', () => onPick(it)); const li = el('li'); li.style.setProperty('--i', ol.children.length); li.appendChild(b); ol.appendChild(li); });
    body.appendChild(ol);
  };
  const by = (t) => ITEMS.filter(i => i.type === t);
  if (inside === 'music'){
    if (musicOn()){ const np = el('p', 'nowp'); np.append(el('i'), el('span', null, 'now: ' + ((ITEMS.find(i => i.id === musicId()) || {}).title || music.title || 'music'))); body.appendChild(np); }
    body.appendChild(el('h3', 'sec', 'my tracks'));
    list(by('track'), playTrack, (it) => musicId() === it.id && musicOn(), (it) => musicId() === it.id && musicOn() ? '▮▮ playing' : `${it.views || 0} plays`);
    body.appendChild(el('h3', 'sec', 'spotify'));
    list(SHELF, playSpotify, (it) => music.spotify === it.id && musicOn(),
      (it) => music.spotify === it.id && musicOn() ? '▮▮ playing' : it.type === 'playlist' && it.count != null ? `${it.count} songs` : (it.by || it.type || ''), (it) => it.image);
    if (!SHELF.length) body.lastChild.textContent = 'no playlists shared yet.';
  }
  if (inside === 'videos') list(by('video'), playVideo, (it) => video.currentSrc.endsWith(it.url) && it.url && !video.paused, (it) => `${it.views || 0} views`);
  if (inside === 'art' || inside === 'photos'){
    const pics = by(inside === 'art' ? 'art' : 'photo');
    list(pics, (it) => { if (inside === 'art') putImage(easelCanvas, it.url, .44 / .54); else putImage(polaroids[pics.indexOf(it) % 4], it.url); }, () => false, () => 'show it');
    if (!pics.length) body.appendChild(el('p', 'empty', inside === 'art' ? 'upload art in the dashboard and it goes on the easel.' : 'upload photos and they hang on the line.'));
  }
  if (inside === 'wardrobe'){ body.appendChild(el('p', null, 'the hooded poncho, designed and draped in blender. drag the planet to see it from every side.'));
    const a = el('a', 'btn', 'open it in the wardrobe'); a.href = '/#tees';
    if (EMBED) a.addEventListener('click', (e) => { e.preventDefault(); toDesk({ type: 'room', room: 'tees' }); });
    body.appendChild(a); }
  if (inside === 'games') list(GAMES, (g) => window.open(g.url || 'https://playcapcade.com', '_blank', 'noopener'), () => false, (g) => (g.tags || []).join(' · ').toLowerCase());
  if (inside === 'about') ['this is my space to explore ways of showcasing my art the way i want to.', 'a place to show the work, a place to push myself, and a diary of every project.', 'this world, like the desk, is still a wip.'].forEach(t => body.appendChild(el('p', null, t)));
}
function clock(){
  const d = new Date();
  $('#time').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).toLowerCase().replace(',', '');
  const now = musicOn() ? '♪ ' + ((ITEMS.find(i => i.id === musicId()) || {}).title || music.title || 'music') : !video.paused ? '▶ a film' : 'nothing playing';
  $('#status').textContent = `${day} · ${now} · ${dark ? 'lamp off' : 'lamp on'}`;
}

// ---------------------------------------------------------------- pointer
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let drag = null, moved = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; moved = 0; rot.tx = rot.ty = null; renderer.domElement.setPointerCapture(e.pointerId); kick(); });
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  if (drag){
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy); drag = { x: e.clientX, y: e.clientY };
    rot.vy = dx * .006; rot.vx = dy * .004; rot.y += rot.vy; rot.x = THREE.MathUtils.clamp(rot.x + rot.vx, -1.1, 1.1); kick();
  } else hover();
});
renderer.domElement.addEventListener('pointerup', () => {
  if (drag && moved < 6){ const w = pick(); if (w >= 0) enter(w); else if (inside) leave(); }
  drag = null; kick(1500);
});
renderer.domElement.addEventListener('wheel', (e) => { e.preventDefault(); if (e.deltaY < 0 && !inside) enter(focus); else if (e.deltaY > 0) leave(); }, { passive: false });
function pick(){
  ray.setFromCamera(ptr, cam);
  const hits = ray.intersectObjects(WORLDS.map(w => w.hit), false);
  return hits.length ? WORLDS.findIndex(w => w.key === hits[0].object.userData.world) : -1;
}
let hovered = -1;
function hover(){ const w = pick(); if (w !== hovered){ hovered = w; renderer.domElement.style.cursor = w >= 0 ? 'pointer' : 'grab'; kick(); } }
function key(k){
  if (k === 'ArrowRight' && !inside){ faceWorld(focus + 1); return true; }
  if (k === 'ArrowLeft' && !inside){ faceWorld(focus - 1); return true; }
  if (k === 'Enter' && !inside){ enter(focus); return true; }
  if ((k === 'Escape' || k === 'Backspace') && inside){ leave(); return true; }
  return false;
}
addEventListener('keydown', (e) => {
  if (key(e.key)){ e.preventDefault(); return; }
  // keys the world doesn't use belong to the desk (Esc back to the desk, space to play or pause)
  if (EMBED && (e.key === 'Escape' || e.key === ' ')){ e.preventDefault(); toDesk({ type: 'key', key: e.key }); }
});

// ---------------------------------------------------------------- labels that float over the worlds
const labels = WORLDS.map((w, i) => { const b = el('button', 'tag', w.name); b.type = 'button'; b.addEventListener('click', () => enter(i)); $('#tags').appendChild(b); return b; });
const v3 = new THREE.Vector3(), camDir = new THREE.Vector3();
function placeTags(){
  const r = renderer.domElement.getBoundingClientRect();
  WORLDS.forEach((w, i) => {
    w.hit.getWorldPosition(v3); v3.y += .35;
    const n = w.n.clone().applyQuaternion(planet.quaternion), facing = n.dot(camDir.copy(cam.position).normalize());
    v3.project(cam);
    const show = facing > .25 && !inside;
    labels[i].style.transform = `translate(${((v3.x + 1) / 2 * r.width).toFixed(1)}px, ${((1 - v3.y) / 2 * r.height).toFixed(1)}px) translate(-50%, -100%)`;
    labels[i].style.opacity = show ? Math.min(1, (facing - .25) * 4).toFixed(2) : 0;
    labels[i].classList.toggle('f', i === focus || i === hovered);
    labels[i].style.pointerEvents = show ? 'auto' : 'none';
  });
}

// ---------------------------------------------------------------- the one render loop
let raf = 0, until = 0, last = performance.now(), mode = 'full', drawn = 0;
const eul = new THREE.Euler(), q = new THREE.Quaternion();
function kick(ms = 1200){ until = Math.max(until, performance.now() + ms); if (!raf) raf = requestAnimationFrame(frame); }
function frame(t){
  raf = 0;
  if (mode === 'off') return;
  if (mode === 'low' && t - drawn < 66){ raf = requestAnimationFrame(frame); return; }   // ~15 fps while it's small on the desk
  drawn = t;
  const dt = Math.min(.05, (t - last) / 1000); last = t; U.uT.value = t / 1000;
  // turn: towards a world if one was chosen, else coast with inertia, else drift slowly
  if (rot.ty !== null){ rot.y += (rot.ty - rot.y) * Math.min(1, dt * 4); rot.x += (rot.tx - rot.x) * Math.min(1, dt * 4); }
  else if (!drag){ rot.vy *= .94; rot.vx *= .9; rot.y += rot.vy + (inside || reduce ? 0 : dt * .05); rot.x = THREE.MathUtils.clamp(rot.x + rot.vx, -1.1, 1.1); }
  eul.set(rot.x, rot.y, 0, 'XYZ'); q.setFromEuler(eul); planet.quaternion.slerp(q, Math.min(1, dt * 10));
  cam.position.lerp(camTo, Math.min(1, dt * 2.6)); lookAt.lerp(lookTo, Math.min(1, dt * 2.6)); cam.lookAt(lookAt);
  sky.rotation.y += dt * .04;
  // little lives: the record spins and notes rise while music plays, the cabinet and lamp flicker
  const playing = musicOn();
  if (disc) disc.rotation.y += playing ? dt * 3.5 : 0;
  notes.forEach((n, i) => { n.visible = playing; if (playing){ const k = (t / 1000 * .5 + i / notes.length) % 1; n.position.y = .4 + k * .7; n.position.x = -.1 + Math.sin(k * 6 + i) * .12; n.scale.setScalar(1 - k * .6); } });
  if (cabinetScreen) cabinetScreen.material.uniforms.uGlow.value = .55 + .2 * Math.sin(t / 300);
  if (lampLight) lampLight.material.uniforms.uGlow.value = .8 + .1 * Math.sin(t / 700);
  if (poncho) poncho.rotation.y += dt * .4;
  placeTags();
  renderer.render(scene, cam);
  const settling = Math.abs(rot.vy) > 1e-4 || Math.abs(rot.vx) > 1e-4 || cam.position.distanceTo(camTo) > .01 || lookAt.distanceTo(lookTo) > .01 || (rot.ty !== null && Math.abs(rot.ty - rot.y) > 1e-3);
  const alive = settling || t < until || playing || !video.paused || (!reduce && !inside) || (poncho && inside === 'wardrobe');
  if (alive && !document.hidden && !raf) raf = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
function size(){ const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < 1 ? 48 : 34; cam.updateProjectionMatrix(); kick(); }
new ResizeObserver(size).observe(host);

// ---------------------------------------------------------------- start
$('#lamp').addEventListener('click', () => { dark = !dark; applyLamp(); clock(); });
$('#back').addEventListener('click', leave);
applyLamp(); renderDock(); size(); clock(); setInterval(clock, 5000);
faceWorld(0);
Promise.all([loadItems(), loadGames(), loadShelf()]).then(() => {
  const art = ITEMS.find(i => i.type === 'art'), pics = ITEMS.filter(i => i.type === 'photo');
  if (art) putImage(easelCanvas, art.url, .44 / .54);
  pics.slice(0, 4).forEach((p, i) => putImage(polaroids[i], p.url));
  const v = ITEMS.find(i => i.type === 'video' && i.cover); if (v) putImage(screenMesh, v.cover);
  renderPanel();
});
// messages from the desk (embed): the lamp, the player, keys, and whether anyone can see us
addEventListener('message', (e) => {
  if (!EMBED || e.origin !== location.origin || !e.data || e.data.src !== 'idk-desk') return;
  const m = e.data;
  if (m.type === 'lamp' && m.dark !== dark){ dark = m.dark; applyLamp(); clock(); }
  if (m.type === 'now'){ const ch = music.playing !== m.playing || music.id !== m.id; Object.assign(music, { playing: m.playing, id: m.id, title: m.title }); if (ch){ renderPanel(); clock(); kick(); } }
  if (m.type === 'key') key(m.key);
  if (m.type === 'shelf'){ SHELF = m.items || []; renderPanel(); }
  if (m.type === 'mode' && m.mode !== mode){ mode = m.mode; if (mode !== 'off') kick(); }
});
toDesk({ type: 'ready' });
window.__world = { WORLDS, enter, leave, faceWorld, renderer, get inside(){ return inside; } };
