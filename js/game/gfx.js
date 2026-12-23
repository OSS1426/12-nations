// Graphics quality and the picture pipeline.
//
// Auto picks Medium on phones and tablets and High on computers, then steps
// down by itself if the frame rate stays low in a battle. Players can pick
// Low, Medium, High or Ultra in the battle menu or on the start screen.
//
//   Low     no shadows, simple shading, fewer trees: for old phones
//   Medium  sun shadows, cloud shadows, sky reflections on every model
//   High    + anti-aliasing, bloom on lights, fire and sun glints, colour
//           grading, the cloud layer seen from high up
//   Ultra   + ambient occlusion (soft contact shadows), sharper shadows,
//           full screen resolution

import * as THREE from 'three';

const KEY = '12n-gfx';
const DROP_KEY = '12n-gfx-drop';
export const LEVELS = ['low', 'medium', 'high', 'ultra'];
export const LEVEL_NAMES = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
export const LEVEL_NOTES = {
  auto: 'Picks the best level for this device and lowers it if the game slows down.',
  low: 'No shadows and simple shading. For older phones.',
  medium: 'Sun and cloud shadows, sky reflections on every model.',
  high: 'Adds anti-aliasing, glowing lights and fire, colour grading and clouds.',
  ultra: 'Adds soft contact shadows, sharper shadows and full resolution. For strong computers.',
};

const mobile = matchMedia('(pointer: coarse)').matches;

const PRESETS = {
  low: { shadows: 0, pixel: 1, standard: false, clouds: 0, cloudLayer: false, post: false, bloom: false, ao: false, msaa: 0, decor: 0.4, water: 0, modelPx: 90 },
  medium: { shadows: mobile ? 1024 : 2048, pixel: 1.5, standard: true, clouds: 1, cloudLayer: false, post: false, bloom: false, ao: false, msaa: 0, decor: mobile ? 0.55 : 0.8, water: 1, modelPx: 50 },
  high: { shadows: 2048, pixel: mobile ? 1.5 : 2, standard: true, clouds: 1, cloudLayer: true, post: true, bloom: true, ao: false, msaa: 4, decor: mobile ? 0.7 : 1, water: 2, modelPx: 38 },
  ultra: { shadows: 4096, pixel: 2, standard: true, clouds: 1, cloudLayer: true, post: true, bloom: true, ao: true, msaa: 4, decor: 1, water: 2, modelPx: 28 },
};

function stored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function store(key, v) {
  try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* storage unavailable */ }
}

// Steps Auto has dropped on this device; forgotten after a week.
function storedDrop() {
  try {
    const d = JSON.parse(stored(DROP_KEY) || 'null');
    return d && Date.now() - d.at < 7 * 86400000 ? Math.max(0, Math.min(3, d.n | 0)) : 0;
  } catch { return 0; }
}

const pick = stored(KEY);
export const GFX = {
  mobile,
  choice: pick && (pick === 'auto' || LEVELS.includes(pick)) ? pick : 'auto',
  drop: storedDrop(),
  get level() {
    if (this.choice !== 'auto') return this.choice;
    return LEVELS[Math.max(0, LEVELS.indexOf(mobile ? 'medium' : 'high') - this.drop)];
  },
  get p() { return PRESETS[this.level]; },
};

// ----------------------------------------------------------------- picture
// Draws each frame: straight to the screen on Low and Medium, through the
// effect chain on High and Ultra. Also watches the frame rate for Auto.
export class Picture {
  constructor(renderer, scene, camera, look) {
    Object.assign(this, { renderer, scene, camera, look });
    this.composer = null;
    this.building = null;
    this.size = new THREE.Vector2(1, 1);
    this.onDrop = null; // (level) => void: Auto lowered the quality
    this.onChange = null; // () => void: anything that depends on the level
    this.watch = { t: 0, frames: 0, slow: 0, grace: 8 };
    this.fps = 60;
    this.apply();
  }

  // Pick a level ('auto', 'low', ...). Saved on this device.
  set(choice) {
    GFX.choice = choice;
    store(KEY, choice === 'auto' ? null : choice);
    if (choice === 'auto') { GFX.drop = 0; store(DROP_KEY, null); }
    this.watch = { t: 0, frames: 0, slow: 0, grace: 6 };
    this.apply();
  }

  apply() {
    const p = GFX.p;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixel));
    const shadowsChanged = this.look.quality();
    if (shadowsChanged) {
      // lit materials are rebuilt with or without shadow sampling
      this.scene.traverse((o) => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
      });
    }
    this.onChange?.(p);
    if (p.post) this._post(p);
    else this._dropPost();
    this.setSize(this.size.x, this.size.y);
  }

  setSize(w, h) {
    this.size.set(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  async _post(p) {
    const key = `${p.bloom}|${p.ao}|${p.msaa}`;
    if (this.composer && this.composerKey === key) return;
    const job = (this.building = key);
    let mods;
    try {
      mods = await Promise.all([
        import('../lib/post/postprocessing/EffectComposer.js'),
        import('../lib/post/postprocessing/RenderPass.js'),
        import('../lib/post/postprocessing/ShaderPass.js'),
        p.bloom ? import('../lib/post/postprocessing/UnrealBloomPass.js') : null,
        p.ao ? import('../lib/post/postprocessing/GTAOPass.js') : null,
      ]);
    } catch {
      return; // offline or blocked: keep drawing straight to the screen
    }
    if (this.building !== job || !GFX.p.post) return;
    const [{ EffectComposer }, { RenderPass }, { ShaderPass }, bloomMod, aoMod] = mods;
    this._dropPost();
    const r = this.renderer;
    const pr = r.getPixelRatio();
    const w = this.size.x, h = this.size.y;
    const target = new THREE.WebGLRenderTarget(Math.max(1, Math.round(w * pr)), Math.max(1, Math.round(h * pr)), { type: THREE.HalfFloatType, samples: p.msaa });
    const composer = new EffectComposer(r, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (aoMod) {
      const AO = aoPass(aoMod.GTAOPass);
      const ao = new AO(this.scene, this.camera, Math.round(w * pr), Math.round(h * pr));
      ao.updateGtaoMaterial({ radius: 5, distanceExponent: 1.4, thickness: 3, scale: 1.3, samples: 12, distanceFallOff: 1 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
      ao.blendIntensity = 1;
      composer.addPass(ao);
      this.ao = ao;
    }
    if (bloomMod) {
      const bloom = new bloomMod.UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.5, 0.9);
      // one invalid or runaway pixel must never be blurred over the whole picture
      const bright = bloom.materialHighPassFilter;
      bright.fragmentShader = bright.fragmentShader.replace('float v = luminance', `if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0);
        texel.rgb = clamp(texel.rgb, 0.0, 40.0);
        float v = luminance`);
      composer.addPass(bloom);
      this.bloom = bloom;
    }
    const grade = new ShaderPass(GRADE);
    composer.addPass(grade);
    this.grade = grade;
    this.composer = composer;
    this.composerKey = key;
    this.setSize(w, h);
  }

  _dropPost() {
    if (!this.composer) return;
    for (const pass of this.composer.passes) pass.dispose?.();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer = null;
    this.composerKey = null;
    this.ao = this.bloom = this.grade = null;
  }

  render(dt, { battle = false } = {}) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (battle) this._watch(dt);
    else this.watch.grace = Math.max(this.watch.grace, 4);
  }

  // Auto: if a battle runs below about 26 frames a second for a while, step down.
  _watch(dt) {
    const w = this.watch;
    if (document.hidden || dt <= 0 || dt > 0.25) return;
    if (w.grace > 0) { w.grace -= dt; return; }
    w.t += dt; w.frames++;
    if (w.t < 4) return;
    this.fps = w.frames / w.t;
    w.slow = this.fps < 26 ? w.slow + 1 : 0;
    w.t = 0; w.frames = 0;
    if (w.slow < 2 || GFX.choice !== 'auto' || navigator.webdriver) return;
    if (LEVELS.indexOf(GFX.level) <= 0) return;
    GFX.drop++;
    store(DROP_KEY, JSON.stringify({ n: GFX.drop, at: Date.now() }));
    this.watch = { t: 0, frames: 0, slow: 0, grace: 6 };
    this.apply();
    this.onDrop?.(GFX.level);
  }
}

// Ambient occlusion that skips effects, markers and other see-through overlays.
function aoPass(GTAOPass) {
  return class extends GTAOPass {
    _overrideVisibility() {
      super._overrideVisibility();
      this.scene.traverse((o) => {
        if (!o.visible || !o.material || o.userData.aoKeep) return;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (m.transparent && !m.depthWrite || m.blending === THREE.AdditiveBlending || o.isSprite || o.isPoints || o.isLine) {
          this._visibilityCache.push(o); // restored with the rest
          o.visible = false;
        }
      });
    }
  };
}

// Last step on High and Ultra: tone mapping, a touch of colour grading and a
// soft vignette, written straight to the screen.
const GRADE = {
  name: 'Grade',
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.02 }, uContrast: { value: 1.06 }, uVignette: { value: 0.32 }, uWarm: { value: 0.025 } },
  vertexShader: `varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat; uniform float uContrast; uniform float uVignette; uniform float uWarm;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      #ifdef TONE_MAPPING
        c.rgb = toneMapping(c.rgb);
      #endif
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = max(mix(vec3(l), c.rgb, uSat), 0.0);
      c.rgb *= vec3(1.0 + uWarm, 1.0, 1.0 - uWarm);
      c = linearToOutputTexel(c);
      c.rgb = clamp((c.rgb - 0.5) * uContrast + 0.5, 0.0, 1.0);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVignette * dot(d, d) * 1.5;
      gl_FragColor = vec4(c.rgb, 1.0);
    }`,
};
