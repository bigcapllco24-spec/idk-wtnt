// The wardrobe's 3D viewer (three.js). Built into public/wardrobe.js with:
//   npx esbuild src/wardrobe.js --bundle --minify --format=esm --outfile=public/wardrobe.js
// It is only loaded when the Wardrobe room is opened.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// a small woven-canvas bump texture, drawn once (the Blender file's canvas weave is procedural, so it is rebuilt here)
function weave(){
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++){
    const u = x % 8, v = y % 8, over = ((x >> 3) + (y >> 3)) % 2 === 0;
    const a = Math.sin((over ? u : v) / 8 * Math.PI);            // each thread is rounded
    const k = 110 + a * 110 + (Math.random() - .5) * 26 + (over ? 12 : -12);
    const i = (y * n + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, k)); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26); t.anisotropy = 4;
  return t;
}
function shadowTex(){
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(0,0,0,.6)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

// the stage's backdrop, painted into the scene so the canvas can be opaque
function backdrop(on){
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 100, 10, 128, 128, 190);
  (on ? [[0, '#EFE8DB'], [.55, '#CFC6B6'], [1, '#A79E8E']] : [[0, '#2A2A34'], [.6, '#15151B'], [1, '#0A0A0D']]).forEach(([t, col]) => r.addColorStop(t, col));
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function mount(host, opts = {}){
  // Kept light on purpose: an opaque canvas (the page behind it never has to be re-blended), plain materials,
  // and a lower resolution while the piece is moving that sharpens again once it rests.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });   // no powerPreference: asking for the big GPU makes some MacBooks stall while they switch
  const DPR = Math.min(devicePixelRatio || 1, 2), MOVING = DPR;   // full sharpness all the time (tested at 60 fps on an M1 while dragging)
  let ratio = DPR; renderer.setPixelRatio(ratio);
  const setRatio = (r) => { if (r === ratio) return; ratio = r; renderer.setPixelRatio(r); const w = host.clientWidth || 1, h = host.clientHeight || 1; renderer.setSize(w, h, false); };
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement); renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(2.2, 3.2, 3);
  const rim = new THREE.DirectionalLight(0xffffff, 3.2); rim.position.set(-2.6, 2.4, -3);
  const fill = new THREE.DirectionalLight(0xffffff, .9); fill.position.set(-3, 1, 2.5);
  scene.add(key, rim, fill);
  const pivot = new THREE.Group(); scene.add(pivot);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enableDamping = true; ctl.dampingFactor = .08; ctl.enablePan = false; ctl.rotateSpeed = .8;
  ctl.minPolarAngle = Math.PI * .2; ctl.maxPolarAngle = Math.PI * .62;
  ctl.autoRotate = !opts.still; ctl.autoRotateSpeed = 1.1;
  let idleT = 0, dragging = false;
  ctl.addEventListener('start', () => { dragging = true; ctl.autoRotate = false; clearTimeout(idleT); kick(); });
  ctl.addEventListener('end', () => { dragging = false; clearTimeout(idleT); kick(); if (!opts.still && S.spin) idleT = setTimeout(() => { ctl.autoRotate = true; kick(); }, 4000); });
  ctl.addEventListener('change', () => kick());

  const S = { spin: !opts.still, alive: true, raf: 0, until: 0, home: null, model: null, size: 1 };
  function render(){
    S.raf = 0; if (!S.alive) return;
    const busy = ctl.autoRotate || dragging || performance.now() < S.until;
    setRatio(busy ? MOVING : DPR);                       // sharp only when it has come to rest
    ctl.update();                                        // this can fire 'change', which calls kick() and books the next frame itself
    renderer.render(scene, cam);
    if (busy && !S.raf) S.raf = requestAnimationFrame(render);   // only one loop, ever (booking a second one here made them multiply while dragging)
  }
  function kick(ms = 500){ S.until = Math.max(S.until, performance.now() + ms); if (!S.raf && S.alive) S.raf = requestAnimationFrame(render); }
  function size(){ const w = host.clientWidth || 1, h = host.clientHeight || 1; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); frame(false); kick(); }
  const ro = new ResizeObserver(size); ro.observe(host);

  // camera distance that fits the piece in the frame, whatever the shape of the stage
  function frame(reset){
    if (!S.model) return;
    const h = S.size, fov = cam.fov * Math.PI / 180, d = (h * .58) / Math.tan(fov / 2) / Math.min(1, cam.aspect * 1.25);
    ctl.minDistance = d * .35; ctl.maxDistance = d * 1.5;
    if (reset || !S.home){ S.home = d; cam.position.set(Math.sin(.5) * d, h * .12, Math.cos(.5) * d); ctl.target.set(0, 0, 0); }
  }
  function look(name){
    const d = cam.position.distanceTo(ctl.target), a = name === 'back' ? Math.PI : name === 'side' ? Math.PI / 2 : 0;
    cam.position.set(Math.sin(a) * d, S.size * .08, Math.cos(a) * d); ctl.autoRotate = false; kick();
  }
  function lights(on){   // lamp on: warm studio. Lamp off: cool rim light, like the room at night
    key.color.set(on ? 0xfff1dc : 0x9fb6ff); key.intensity = on ? 2.6 : 1.1;
    rim.color.set(on ? 0xffd9a8 : 0x6fd3e8); rim.intensity = on ? 3.2 : 4.2;
    fill.color.set(on ? 0xffffff : 0x8a5cff); fill.intensity = on ? .9 : .7;
    scene.environmentIntensity = on ? 1 : .45; renderer.toneMappingExposure = on ? 1.15 : 1;
    if (scene.background) scene.background.dispose(); scene.background = backdrop(on); kick();
  }
  lights(opts.lit !== false);

  function clear(){ if (!S.model) return; pivot.remove(S.model); S.model.traverse(o => { if (o.isMesh){ o.geometry.dispose(); [].concat(o.material).forEach(m => m.dispose()); } }); S.model = null; }
  const bump = weave();
  function load(url, onDone){
    clear();
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(url, (g) => {
      if (!S.alive) return;
      const m = g.scene;
      // plain standard materials (the exported ones carry sheen and are two-sided, which costs a lot per pixel)
      const made = {};
      const plain = (src) => {
        const n = src.name || 'm'; if (made[n]) return made[n];
        const mat = new THREE.MeshStandardMaterial({ name: n, color: src.color, roughness: src.roughness, metalness: src.metalness, side: THREE.FrontSide });
        if (/canvas/i.test(n)){ mat.color.setRGB(.034, .034, .038); mat.roughness = .9; mat.bumpMap = bump; mat.bumpScale = 1.6; }
        else if (/lining/i.test(n)){ mat.color.setRGB(.075, .075, .085); mat.roughness = .8; }
        else if (/thread/i.test(n)){ mat.color.setRGB(.42, .42, .44); mat.roughness = .7; mat.side = THREE.DoubleSide; }
        else if (/brass/i.test(n)){ mat.roughness = .32; mat.envMapIntensity = 1.6; mat.side = THREE.DoubleSide; }
        else mat.side = THREE.DoubleSide;
        return (made[n] = mat);
      };
      m.traverse(o => { if (o.isMesh){ const old = o.material; o.material = plain(old); old.dispose(); o.frustumCulled = false; } });
      const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      m.position.sub(c); S.size = s.y; S.model = m; pivot.add(m);
      shadow.position.y = -s.y / 2 - .28 * s.y; shadow.scale.set(s.x * 1.5, s.x * 1.5, 1);   // it hangs in the air, so its shadow sits well below
      S.home = null; size(); frame(true); kick(1500); if (onDone) onDone(true);
    }, undefined, () => { if (onDone) onDone(false); });
  }
  return {
    load, look, lights,
    spin(on){ S.spin = on; ctl.autoRotate = on; kick(); },
    reset(){ frame(true); ctl.autoRotate = S.spin; kick(); },
    pause(){ S.alive = false; cancelAnimationFrame(S.raf); S.raf = 0; },
    resume(){ if (!S.alive){ S.alive = true; kick(); } },
    dispose(){ S.alive = false; cancelAnimationFrame(S.raf); ro.disconnect(); clear(); ctl.dispose(); pm.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}
