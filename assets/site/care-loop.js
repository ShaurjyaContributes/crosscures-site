// CrossCures care loop: a ring of flowing light (the patient's data) passing five stops of care.
// One WebGL context, mounted only while on screen; the SVG still stays when WebGL is missing,
// on a phone-sized coarse pointer it still runs but ignores the pointer; reduced motion draws one frame.
// ponytail: analytic ellipse in the vertex shader instead of a tube mesh; swap for a CatmullRom tube if the path needs real bends.
import * as THREE from '../vendor/three.module.min.js';

const host = document.querySelector('[data-care-loop]');
if (host) mount(host);

function mount(host) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch { return; } // the SVG still stays
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  host.prepend(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
  camera.position.set(0, 3.3, 6.6);
  camera.lookAt(0, 0, 0);
  const world = new THREE.Group();
  scene.add(world);

  const A = 2.5, B = 1.85, H = 0.3;                 // ellipse radii and its gentle saddle
  const curve = th => new THREE.Vector3(A * Math.cos(th), H * Math.sin(2 * th), B * Math.sin(th));
  const NODES = [Math.PI, Math.PI * 1.32, Math.PI * 1.68, 0, Math.PI * 0.5]; // daily life, pre-visit, clinic, guardian, EHR
  const PULSE_SPEED = 0.16, PULSES = 3;
  const pulseAt = (t, k) => (((t * PULSE_SPEED + k / PULSES) % 1) * Math.PI * 2);

  // the flowing particles
  const N = 9000;
  const g = new THREE.BufferGeometry();
  const aTheta = new Float32Array(N), aSpeed = new Float32Array(N), aRad = new Float32Array(N), aAng = new Float32Array(N), aSize = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    aTheta[i] = Math.random() * Math.PI * 2;
    aSpeed[i] = 0.05 + Math.random() * 0.07;
    const r = Math.abs(gauss()) * 0.13;
    aRad[i] = i % 9 === 0 ? r * 3.2 : r;               // a thin halo round a dense core
    aAng[i] = Math.random() * Math.PI * 2;
    aSize[i] = 0.6 + Math.random() * 1.4;
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  for (const [k, v] of Object.entries({ aTheta, aSpeed, aRad, aAng, aSize })) g.setAttribute(k, new THREE.BufferAttribute(v, 1));
  const uniforms = { uTime: { value: 0 }, uPix: { value: renderer.getPixelRatio() }, uPulse: { value: new THREE.Vector3() } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aTheta, aSpeed, aRad, aAng, aSize;
      uniform float uTime, uPix; uniform vec3 uPulse;
      varying float vGlow; varying float vFade;
      const float A = ${A.toFixed(3)}, B = ${B.toFixed(3)}, H = ${H.toFixed(3)};
      float adist(float a, float b){ float d = mod(a - b + 3.14159265, 6.2831853) - 3.14159265; return abs(d); }
      void main(){
        float th = aTheta + uTime * aSpeed;
        vec3 c = vec3(A * cos(th), H * sin(2.0 * th), B * sin(th));
        vec3 radial = normalize(vec3(cos(th) / A, 0.0, sin(th) / B));
        vec3 p = c + (radial * cos(aAng) + vec3(0.0, 1.0, 0.0) * sin(aAng)) * aRad;
        float g = 0.0;
        g += exp(-pow(adist(th, uPulse.x), 2.0) * 40.0);
        g += exp(-pow(adist(th, uPulse.y), 2.0) * 40.0);
        g += exp(-pow(adist(th, uPulse.z), 2.0) * 40.0);
        vGlow = g;
        vFade = 1.0 - smoothstep(0.08, 0.42, aRad);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * uPix * (1.0 + g * 1.6) * (7.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vGlow; varying float vFade;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        vec3 col = mix(vec3(0.0, 0.69, 0.83), vec3(0.85, 0.97, 1.0), clamp(vGlow, 0.0, 1.0));
        gl_FragColor = vec4(col, a * (0.28 + 0.72 * vFade) * (0.55 + vGlow * 0.9));
      }`,
  });
  world.add(new THREE.Points(g, mat));

  // the five stops: a bright point and a faint ring each
  const nodeMat = new THREE.MeshBasicMaterial({ color: 0xe6f7fb });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x00b0d4, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
  const nodes = NODES.map(th => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 20), nodeMat);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.15, 48), ringMat.clone());
    m.position.copy(curve(th)); ring.position.copy(m.position);
    world.add(m, ring);
    return { th, m, ring };
  });

  // the record at the centre: a slow wire icosahedron round a dim core
  const core = new THREE.Group();
  core.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.62, 1)), new THREE.LineBasicMaterial({ color: 0x00b0d4, transparent: true, opacity: 0.28 })));
  core.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 2), new THREE.MeshBasicMaterial({ color: 0x0077a8, transparent: true, opacity: 0.35 })));
  world.add(core);
  // spokes from the record to each stop
  const spokePos = [];
  for (const n of nodes) spokePos.push(0, 0, 0, n.m.position.x, n.m.position.y, n.m.position.z);
  const spokes = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spokePos, 3)), new THREE.LineBasicMaterial({ color: 0x00b0d4, transparent: true, opacity: 0.12 }));
  world.add(spokes);

  const labels = [...host.querySelectorAll('.cc-loop__labels li')];
  const texts = labels.map(l => l.textContent);
  const hot = labels.map(() => false);
  const pauseBtn = host.querySelector('.cc-loop__pause');
  let paused = false, visible = false, raf = 0, t = 0, last = performance.now();
  const target = { x: 0, y: 0 }, rot = { x: 0, y: 0 };

  function resize() {
    const r = host.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.position.z = camera.aspect < 1.2 ? 9.6 : 6.6;
    camera.updateProjectionMatrix();
  }

  const v = new THREE.Vector3();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused && !reduced) t += dt;
    uniforms.uTime.value = t;
    uniforms.uPulse.value.set(pulseAt(t, 0), pulseAt(t, 1), pulseAt(t, 2));
    rot.x += (target.x - rot.x) * 0.05; rot.y += (target.y - rot.y) * 0.05;
    world.rotation.set(rot.x * 0.25, rot.y * 0.5 + Math.sin(t * 0.1) * 0.08, 0);
    core.rotation.set(t * 0.12, t * 0.18, 0);
    const r = host.getBoundingClientRect();
    nodes.forEach((n, i) => {
      const near = Math.min(...[0, 1, 2].map(k => { const d = Math.abs(((pulseAt(t, k) - n.th + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI); return d; }));
      const h = near < 0.22;
      n.ring.scale.setScalar(1 + Math.max(0, 0.22 - near) * 6);
      n.ring.material.opacity = 0.25 + Math.max(0, 0.22 - near) * 3;
      n.ring.lookAt(camera.position);
      n.m.getWorldPosition(v).project(camera);
      const lab = labels[i];
      if (lab) {
        lab.style.transform = `translate(${((v.x + 1) / 2 * r.width).toFixed(1)}px, ${((1 - v.y) / 2 * r.height).toFixed(1)}px) translate(-50%, -150%)`;
        if (h !== hot[i]) { hot[i] = h; lab.classList.toggle('is-hot', h); if (h && !reduced) scramble(lab, texts[i]); }
      }
    });
    renderer.render(scene, camera);
    if (visible && !paused && !reduced) raf = requestAnimationFrame(frame);
  }
  const kick = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); };

  labels.forEach(l => { l.style.left = '0'; l.style.top = '0'; });
  host.classList.add('is-live');
  resize();
  frame(performance.now()); // drawn at rest, before it is scrolled to
  new ResizeObserver(() => { resize(); kick(); }).observe(host);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); else cancelAnimationFrame(raf); }, { rootMargin: '100px' }).observe(host);
  if (!coarse) host.addEventListener('pointermove', e => {
    const r = host.getBoundingClientRect();
    target.y = ((e.clientX - r.left) / r.width - 0.5) * 2;
    target.x = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (paused || reduced) kick();
  });
  host.addEventListener('pointerleave', () => { target.x = target.y = 0; });
  if (reduced && pauseBtn) pauseBtn.hidden = true;
  pauseBtn?.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.setAttribute('aria-label', paused ? 'Play the animation' : 'Pause the animation');
    kick();
  });
  renderer.domElement.addEventListener('webglcontextlost', () => { host.classList.remove('is-live'); cancelAnimationFrame(raf); });
}

// the label decodes from mono glyphs into its word as a pulse reaches its stop
function scramble(el, text) {
  const glyphs = '01<>/[]#+=:·';
  let f = 0;
  const step = () => {
    f++;
    el.textContent = [...text].map((c, i) => (c === ' ' || i < f / 2) ? c : glyphs[(Math.random() * glyphs.length) | 0]).join('');
    if (f / 2 < text.length) requestAnimationFrame(step); else el.textContent = text;
  };
  step();
}

function gauss() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); }
