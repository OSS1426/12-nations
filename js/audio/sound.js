// Sound: an original orchestral-style score and every sound effect are
// synthesised live with the Web Audio API, so the game ships no audio files.
//
// Music has two moods: 'menu' (slow and atmospheric) and 'battle' (driving
// drums and strings whose intensity follows the fighting). Effects are placed
// in space: louder near the camera, panned left or right on screen.

const SETTINGS_KEY = '12n-sound';
const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note number to Hz

// D minor: i - VI - III - VII (Dm, Bb, F, C), two bars each.
const CHORDS = [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]];
const MOTIF = [[62, 2], [69, 2], [67, 1], [65, 1], [64, 1], [62, 1], [65, 3], [64, 1], [62, 4]]; // [note, beats]
const MOTIF_B = [[69, 1.5], [70, 0.5], [69, 1], [67, 1], [65, 2], [67, 2], [64, 3], [62, 1], [62, 4]];

function loadSettings() {
  try { return { sfx: true, music: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { return { sfx: true, music: true }; }
}

export class Sound {
  constructor() {
    this.settings = loadSettings();
    this.ctx = null;
    this.mood = 'menu';
    this.intensity = 0;
    this.targetIntensity = 0;
    this.listener = null; // { camera, target } to place effects
    this.recent = new Map(); // rate limiting per effect name
    this.voices = 0;
  }

  get muted() { return !this.settings.sfx; }
  get musicOn() { return this.settings.music; }

  // Quieter music while people talk.
  duck(on) {
    if (this.ducked === on) return;
    this.ducked = on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this._musicLevel(), this.ctx.currentTime, 0.4);
  }
  _musicLevel() { return this.settings.music ? (this.ducked ? 0.16 : 0.55) : 0; }

  _save() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* storage unavailable */ } }

  toggle() {
    this.settings.sfx = !this.settings.sfx;
    this._save();
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.settings.sfx ? 1 : 0, this.ctx.currentTime, 0.05);
    if (this.uiBus) this.uiBus.gain.setTargetAtTime(this.settings.sfx ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  toggleMusic() {
    this.settings.music = !this.settings.music;
    this._save();
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this._musicLevel(), this.ctx.currentTime, 0.4);
  }

  // Browsers only allow audio after a tap or key press.
  unlock() {
    // Safari also leaves the sound 'interrupted' after a call or a switch to another app
    if (this.ctx) { if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let c;
    try { c = new AC({ latencyHint: 'interactive' }); } catch { return; }
    this._build(c);
    this._startMusic();
    if (c.state === 'suspended') c.resume().catch(() => {});
  }

  // The mixing graph: master with a compressor, reverb, and the music, effects and UI buses.
  _build(c) {
    this.ctx = c;
    this.master = c.createGain();
    this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master.connect(comp).connect(c.destination);
    this.reverb = c.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.2);
    this.reverbIn = c.createGain();
    this.reverbIn.gain.value = 0.5;
    this.reverbIn.connect(this.reverb).connect(this.master);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = this._musicLevel();
    this.musicBus.connect(this.master);
    this.musicVerb = c.createGain();
    this.musicVerb.gain.value = 0.6;
    this.musicBus.connect(this.musicVerb).connect(this.reverbIn);
    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = this.settings.sfx ? 1 : 0;
    this.sfxBus.connect(this.master);
    const sfxVerb = c.createGain();
    sfxVerb.gain.value = 0.18;
    this.sfxBus.connect(sfxVerb).connect(this.reverbIn);
    this.uiBus = c.createGain();
    this.uiBus.gain.value = this.settings.sfx ? 0.8 : 0;
    this.uiBus.connect(this.master);
    this.noise = this._noiseBuffer(2.5);
    this.brown = this._brownBuffer(4);
  }

  _noiseBuffer(sec) {
    const c = this.ctx, b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _brownBuffer(sec) {
    const c = this.ctx, b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    return b;
  }

  _impulse(sec, decay) {
    const c = this.ctx, len = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
    }
    return b;
  }

  // ------------------------------------------------------------ music
  setMood(mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (mood !== 'battle') this.targetIntensity = 0;
  }

  // 0..1, how much fighting is going on (smoothed)
  excite(amount) { this.targetIntensity = Math.min(1, this.targetIntensity + amount); }

  _startMusic() {
    this.beat = 0;
    this.nextTime = this.ctx.currentTime + 0.2;
    this._sched = setInterval(() => this._schedule(), 90);
  }

  _schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    // fighting cools down over time
    this.targetIntensity = Math.max(0, this.targetIntensity - 0.012);
    this.intensity += (this.targetIntensity - this.intensity) * 0.05;
    if (!this.settings.music) { this.nextTime = Math.max(this.nextTime, c.currentTime + 0.1); return; }
    const battle = this.mood === 'battle';
    const bpm = battle ? 96 + this.intensity * 18 : this.mood === 'intro' ? 84 : 66;
    const spb = 60 / bpm;
    while (this.nextTime < c.currentTime + 0.35) {
      this._playBeat(this.beat, this.nextTime, spb, battle);
      this.nextTime += spb / 2; // eighth notes
      this.beat++;
    }
  }

  // one eighth-note step of the score
  _playBeat(step, t, spb, battle) {
    const bar = Math.floor(step / 8), inBar = step % 8;
    const chord = CHORDS[Math.floor(bar / 2) % CHORDS.length];
    const phrase = Math.floor(bar / 8) % 2;
    const I = this.intensity;
    const intro = this.mood === 'intro';
    // pads: start of every chord
    if (step % 16 === 0) for (const n of chord) this._pad(NOTE(n), t, spb * 8, battle ? 0.05 : 0.07);
    if (step % 16 === 0 && !battle) this._pad(NOTE(chord[0] - 12), t, spb * 8, 0.06);
    // bass
    if (battle || intro) {
      const pattern = [1, 0, 1, 1, 1, 0, 1, 1];
      if (pattern[inBar]) this._bass(NOTE(chord[0] - 12), t, spb * 0.4, 0.16 + I * 0.06);
    } else if (inBar === 0) this._bass(NOTE(chord[0] - 12), t, spb * 3.5, 0.1);
    // drums
    if (battle || intro) {
      if (inBar === 0 || inBar === 3 || inBar === 6) this._taiko(t, inBar === 0 ? 0.55 : 0.35);
      if (inBar === 4) this._taiko(t, 0.45, 70);
      if ((I > 0.25 || intro) && (inBar === 2 || inBar === 7)) this._snare(t, 0.12 + I * 0.1);
      if (I > 0.55 && inBar % 2 === 1) this._snare(t, 0.06);
      if (step % 32 === 0) this._boom(t, 0.5);
    } else if (step % 32 === 0) this._taiko(t, 0.22, 48);
    // string ostinato
    if ((battle && (I > 0.15 || phrase === 1)) || intro) {
      const arp = [chord[0], chord[1], chord[2], chord[1]];
      for (let k = 0; k < 2; k++) this._string(NOTE(arp[(inBar * 2 + k) % 4] + 12), t + k * spb / 4, spb / 4.5, 0.035 + I * 0.03);
    }
    // horn melody: every other 8-bar phrase in the menu, rarely in battle
    const melody = intro || (!battle && phrase === 1) || (battle && Math.floor(bar / 8) % 4 === 2);
    if (melody) {
      const motif = Math.floor(bar / 4) % 2 ? MOTIF_B : MOTIF;
      const beatInPhrase = ((bar % 4) * 8 + inBar) / 2;
      let acc = 0;
      for (const [n, len] of motif) {
        if (Math.abs(acc - beatInPhrase) < 0.01) this._horn(NOTE(n - (battle ? 0 : 12)), t, len * spb, battle ? 0.09 : 0.08);
        acc += len;
      }
    }
  }

  _env(g, t, a, peak, d, sustain, rel, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * sustain, t + a, d);
    g.gain.setTargetAtTime(0.0001, end, rel);
  }

  _pad(f, t, dur, vol) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(1100, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(600, t + dur);
    this._env(g, t, dur * 0.25, vol, dur * 0.3, 0.8, 0.6, t + dur * 0.85);
    lp.connect(g).connect(this.musicBus);
    for (const det of [-7, 6]) {
      const o = c.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 2);
    }
  }

  _bass(f, t, dur, vol) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter(), o = c.createOscillator(), s = c.createOscillator();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    o.type = 'sawtooth'; o.frequency.value = f; s.type = 'sine'; s.frequency.value = f / 2;
    this._env(g, t, 0.01, vol, dur * 0.5, 0.6, 0.08, t + dur);
    o.connect(lp); s.connect(lp); lp.connect(g).connect(this.musicBus);
    o.start(t); s.start(t); o.stop(t + dur + 0.6); s.stop(t + dur + 0.6);
  }

  _string(f, t, dur, vol) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter(), o = c.createOscillator();
    lp.type = 'lowpass'; lp.frequency.value = 2200;
    o.type = 'sawtooth'; o.frequency.value = f;
    this._env(g, t, 0.012, vol, 0.05, 0.5, 0.05, t + dur);
    o.connect(lp).connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.4);
  }

  _horn(f, t, dur, vol) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(1500, t + 0.12); lp.frequency.setTargetAtTime(900, t + 0.12, 0.3);
    this._env(g, t, 0.08, vol, 0.3, 0.75, 0.15, t + dur * 0.92);
    lp.connect(g).connect(this.musicBus);
    for (const [type, det, mul] of [['sawtooth', 0, 1], ['sawtooth', 8, 1], ['square', -4, 0.5]]) {
      const o = c.createOscillator();
      o.type = type; o.frequency.value = f * mul; o.detune.value = det;
      const v = c.createOscillator(), vg = c.createGain();
      v.frequency.value = 5; vg.gain.value = 4;
      v.connect(vg).connect(o.detune);
      o.connect(lp); o.start(t); o.stop(t + dur + 1); v.start(t); v.stop(t + dur + 1);
    }
  }

  _taiko(t, vol, f0 = 95) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.35);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + 0.7);
    const n = this._src(this.noise), ng = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    ng.gain.setValueAtTime(vol * 0.5, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    n.connect(lp).connect(ng).connect(this.musicBus);
    n.start(t, Math.random()); n.stop(t + 0.2);
  }

  _snare(t, vol) {
    const c = this.ctx, n = this._src(this.noise), g = c.createGain(), bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.7;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    n.connect(bp).connect(g).connect(this.musicBus);
    n.start(t, Math.random()); n.stop(t + 0.2);
  }

  _boom(t, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.5);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + 2.1);
  }

  _src(buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; return s; }

  // ------------------------------------------------------------ effects
  // Where the listener is: the camera and the point it looks at.
  setListener(camera, target, width) { this.listener = { camera, target, width }; }

  // Volume and pan for a sound at a world position; null when too far away.
  _place(x, y, z, reach = 520) {
    const L = this.listener;
    if (!L) return { vol: 1, pan: 0 };
    const cam = L.camera.position;
    const d = Math.min(Math.hypot(x - L.target.x, z - L.target.z), Math.hypot(x - cam.x, y - cam.y, z - cam.z) * 0.8);
    const height = Math.max(0, cam.y - 60) * 0.35;
    const vol = Math.max(0, 1 - (d + height) / reach);
    if (vol < 0.03) return null;
    // pan from the camera's right vector
    const e = L.camera.matrixWorld.elements;
    const rx = e[0], rz = e[2];
    const dx = x - cam.x, dz = z - cam.z, len = Math.hypot(dx, dz) || 1;
    const pan = Math.max(-0.85, Math.min(0.85, (dx * rx + dz * rz) / len));
    return { vol: vol * vol, pan };
  }

  // Fewer copies of a sound when many play at once.
  _allow(name, gapMs, max = 1) {
    const now = performance.now();
    const r = this.recent.get(name) || { t: 0, n: 0 };
    if (now - r.t > gapMs) { r.t = now; r.n = 0; }
    if (r.n >= max) return false;
    r.n++;
    this.recent.set(name, r);
    return this.voices < 48;
  }

  _out(vol, pan, bus = this.sfxBus) {
    const c = this.ctx, g = c.createGain();
    g.gain.value = vol;
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(bus); } else g.connect(bus);
    return g;
  }

  // Starts (unless already started), counts and stops a sound source.
  _track(node, end, start = null) {
    this.voices++;
    node.onended = () => { this.voices--; };
    if (start != null) node.start(start);
    node.stop(end);
  }

  // Called by the particle effects: name, position, size and kind.
  fx(...args) { try { this._fxNow(...args); } catch (err) { console.warn('sound', err); } }

  _fxNow(name, x, y, z, size = 1, kind = '') {
    if (!this.ctx || this.ctx.state !== 'running' || !this.settings.sfx) return;
    const big = name === 'nuke' || name === 'thunder' || name === 'surge' || ['zap', 'blade', 'hum', 'rod', 'burnray', 'shatter'].includes(name) || (name === 'explosion' && size > 10) || (name === 'launch' && size >= 3);
    const at = this._place(x, y, z, big ? 4000 : name === 'launch' ? 700 : 520);
    if (!at) return;
    this._fxAt(this.ctx.currentTime + 0.005, name, size, kind, at, true);
  }

  // Plays an effect at time t with a placement { vol, pan }; limit: apply rate limits.
  _fxAt(t, name, size, kind, at, limit) {
    const allow = (key, gap, max) => !limit || this._allow(key, gap, max);
    switch (name) {
      case 'explosion':
        if (!allow('explosion', 90, 3)) return;
        this._explosion(t, size, at);
        if (this.mood === 'battle') this.excite(Math.min(0.25, 0.03 + size * 0.01));
        break;
      case 'nuke': this._nuke(t, at); this.excite(1); break;
      case 'gun':
        if (!allow(`gun${kind}`, 70, 2)) return;
        this._gun(t, at, kind);
        if (this.mood === 'battle') this.excite(0.01);
        break;
      case 'flak': if (allow('flak', 120, 1)) this._flak(t, at); break;
      case 'cannon': if (allow('cannon', 80, 2)) this._cannon(t, size, at); break;
      case 'launch': if (allow(`launch${size}`, 150, 2)) this._launch(t, size, kind, at); this.excite(size >= 2 ? 0.15 : 0.04); break;
      case 'flares': if (allow('flares', 300, 1)) this._flares(t, at); break;
      case 'splash': if (allow('splash', 150, 2)) this._splash(t, size, at); break;
      case 'bomb': if (allow('bomb', 120, 2)) this._whistle(t, at); break;
      case 'sink': this._sink(t, at); break;
      case 'thunder': if (allow('thunder', 600, 1)) this._thunder(t + (limit ? 0.12 + (1 - at.vol) * 1.3 : 0), at); break;
      case 'zap': if (allow('zap', 200, 1)) this._zap(t, at); break;
      case 'blade': if (allow('blade', 300, 1)) this._blade(t, at); break;
      case 'hum': if (allow('hum', 200, 2)) this._hum(t, at, size); break;
      case 'rod': if (allow('rod', 120, 3)) { this._whistle(t, at); this._noiseHit(t, at, { type: 'bandpass', f0: 5200, f1: 900, q: 1.2, a: 0.02, dur: 0.5, vol: 0.4 }); } break;
      case 'burnray': if (allow('burnray', 260, 1)) { this._noiseHit(t, at, { type: 'bandpass', f0: 1700, f1: 1500, q: 0.7, a: 0.05, dur: 0.42, vol: 0.3 }); this._thump(t, at, 70, 60, 0.4, 0.4); } break;
      case 'shatter': if (allow('shatter', 400, 1)) for (let i = 0; i < 14; i++) this._noiseHit(t + Math.random() * 0.7, at, { type: 'bandpass', f0: 4200 + Math.random() * 4200, f1: 2600, q: 5, dur: 0.12 + Math.random() * 0.2, vol: 0.22 }); break;
      case 'surge': if (allow('surge', 650, 1)) this._surge(t, at); break;
      case 'landslide': if (allow('landslide', 700, 1)) this._landslide(t, size, at); break;
      default: break;
    }
  }

  _noiseHit(t, at, { type = 'lowpass', f0 = 1000, f1 = f0, q = 0.7, a = 0.003, dur = 0.3, vol = 0.5, rate = 1, buf = this.noise }) {
    const c = this.ctx, n = this._src(buf), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    n.playbackRate.value = rate;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    n.connect(f).connect(g).connect(this._out(at.vol, at.pan));
    n.start(t, Math.random() * (buf.duration - dur - 0.1 > 0 ? buf.duration - dur - 0.1 : 0));
    this._track(n, t + dur + 0.05);
  }

  _thump(t, at, f0, f1, dur, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this._out(at.vol, at.pan));
    this._track(o, t + dur + 0.05, t);
  }

  _explosion(t, size, at) {
    const s = Math.min(1, size / 14);
    const dur = 0.5 + s * 2.2;
    this._noiseHit(t, at, { f0: 2600 - s * 1600, f1: 120, dur, vol: 0.45 + s * 0.4, buf: this.noise });
    this._noiseHit(t, at, { f0: 400, f1: 60, dur: dur * 1.3, vol: 0.5 + s * 0.4, buf: this.brown, a: 0.02 });
    this._thump(t, at, 90 - s * 40, 28, 0.4 + s * 0.9, 0.55 + s * 0.35);
    if (size > 5) this._noiseHit(t + 0.12, at, { type: 'bandpass', f0: 3000, f1: 800, q: 1.5, dur: 0.6, vol: 0.12 }); // debris
  }

  _nuke(t, at) {
    this._thump(t, at, 70, 18, 6, 1);
    this._noiseHit(t, at, { f0: 5000, f1: 300, dur: 1.2, vol: 0.7 });
    this._noiseHit(t, at, { f0: 600, f1: 40, dur: 7, vol: 0.95, buf: this.brown, a: 0.3 });
    this._noiseHit(t + 1.5, at, { f0: 300, f1: 30, dur: 6, vol: 0.6, buf: this.brown, a: 1 });
  }

  _gun(t, at, kind) {
    const heavy = kind === 'tank' || kind === 'cannon';
    this._noiseHit(t, at, { type: 'highpass', f0: heavy ? 600 : 1400, f1: heavy ? 200 : 900, dur: heavy ? 0.22 : 0.07, vol: heavy ? 0.4 : 0.18 });
    if (heavy) this._thump(t, at, 120, 45, 0.25, 0.4);
  }

  _flak(t, at) {
    for (let i = 0; i < 6; i++) this._noiseHit(t + i * 0.045, at, { type: 'highpass', f0: 2000, f1: 1200, dur: 0.035, vol: 0.12 });
  }

  _cannon(t, size, at) {
    const s = Math.min(1, size / 4);
    this._noiseHit(t, at, { f0: 3000, f1: 200, dur: 0.35 + s * 0.3, vol: 0.4 + s * 0.2 });
    this._thump(t, at, 110, 35, 0.35 + s * 0.3, 0.5 + s * 0.2);
  }

  _launch(t, size, kind, at) {
    const big = size >= 3, mid = size === 2;
    const dur = big ? 3.2 : mid ? 1.8 : 0.9;
    // ignition roar, then the whoosh climbing away
    this._noiseHit(t, at, { type: 'bandpass', f0: big ? 300 : 600, f1: big ? 1400 : 2600, q: 0.9, a: 0.08, dur, vol: big ? 0.8 : 0.35 });
    this._noiseHit(t, at, { f0: 500, f1: 80, dur: dur * 1.2, vol: big ? 0.7 : 0.25, buf: this.brown, a: 0.05 });
    if (big) this._thump(t, at, 60, 30, 1.5, 0.6);
    if (kind === 'nuclear') this._siren(t + 0.4, at, 2);
  }

  _flares(t, at) {
    for (let i = 0; i < 4; i++) this._noiseHit(t + i * 0.09, at, { type: 'highpass', f0: 3000, f1: 1500, dur: 0.25, vol: 0.12 });
    this._noiseHit(t, at, { type: 'bandpass', f0: 4000, f1: 2500, q: 2, dur: 1.2, vol: 0.06 });
  }

  _thunder(t, at) {
    const v = 0.35 + at.vol * 0.4, near = { vol: v, pan: at.pan };
    this._noiseHit(t, near, { type: 'bandpass', f0: 3800, f1: 700, q: 0.7, dur: 0.35, vol: 0.5 * at.vol });
    this._noiseHit(t + 0.05, near, { f0: 900, f1: 70, dur: 2.6, vol: 0.8, buf: this.brown, a: 0.03 });
    for (let i = 0; i < 4; i++) this._noiseHit(t + 0.4 + i * (0.35 + Math.random() * 0.3), near, { f0: 300, f1: 50, dur: 1.4, vol: 0.5 - i * 0.1, buf: this.brown, a: 0.12 });
  }
  _zap(t, at) {
    this._thump(t, at, 160, 24, 1.6, 0.9);
    this._noiseHit(t, at, { f0: 7000, f1: 200, dur: 1.4, vol: 0.5 });
    for (let i = 0; i < 9; i++) this._noiseHit(t + 0.2 + Math.random() * 1.6, at, { type: 'bandpass', f0: 3000 + Math.random() * 3000, f1: 1500, q: 6, dur: 0.07, vol: 0.2 });
  }
  _blade(t, at) {
    const c = this.ctx, g = this._out(at.vol * 0.5, at.pan);
    for (const [f, v] of [[523, 0.12], [786, 0.1], [1318, 0.07], [2093, 0.05]]) {
      const o = c.createOscillator(), a = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.02, t + 2);
      a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(v * 2, t + 0.02); a.gain.exponentialRampToValueAtTime(0.0005, t + 2.4);
      o.connect(a).connect(g);
      this._track(o, t + 2.5, t);
    }
    this._noiseHit(t, at, { type: 'bandpass', f0: 6000, f1: 700, q: 0.8, a: 0.05, dur: 1.4, vol: 0.4 });
    this._thump(t, at, 90, 30, 1.2, 0.7);
  }
  _hum(t, at, n) {
    this._thump(t, at, 58 + n * 4, 52, 1.1, 0.9);
    this._thump(t, at, 116 + n * 8, 108, 0.9, 0.35);
    this._noiseHit(t, at, { f0: 700, f1: 120, dur: 0.9, vol: 0.3, buf: this.brown, a: 0.08 });
  }
  _surge(t, at) {
    this._noiseHit(t, at, { f0: 420, f1: 110, dur: 2.2, vol: 0.6, buf: this.brown, a: 0.35 });
    this._noiseHit(t, at, { type: 'bandpass', f0: 1500, f1: 600, q: 0.5, dur: 1.6, vol: 0.16, a: 0.3 });
  }
  _landslide(t, size, at) {
    this._noiseHit(t, at, { f0: 260, f1: 60, dur: 2.4, vol: 0.6, buf: this.brown, a: 0.25 });
    for (let i = 0; i < 7; i++) this._noiseHit(t + 0.15 + Math.random() * 1.6, at, { type: 'bandpass', f0: 500 + Math.random() * 900, f1: 200, q: 1.4, dur: 0.18, vol: 0.12 });
  }

  // Rain and wind that go on as long as the weather does (0 to 1 each).
  weather(rain, wind) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.settings.sfx) { rain = 0; wind = 0; }
    if (!this.air) {
      if (rain < 0.02 && wind < 0.02) return;
      const loop = (buf, type, freq, q) => {
        const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        s.buffer = buf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
        s.connect(f).connect(g).connect(this.sfxBus); s.start();
        return { f, g };
      };
      this.air = { rain: loop(this.noise, 'bandpass', 2600, 0.35), wind: loop(this.brown, 'bandpass', 380, 1.1) };
    }
    const t = this.ctx.currentTime;
    this.air.rain.g.gain.setTargetAtTime(rain * 0.055, t, 0.8);
    this.air.wind.g.gain.setTargetAtTime(wind * 0.3, t, 0.8);
    this.air.wind.f.frequency.setTargetAtTime(320 + 160 * Math.sin(t * 0.37) + 90 * Math.sin(t * 1.13), t, 0.5);
  }

  _splash(t, size, at) {
    this._noiseHit(t, at, { type: 'bandpass', f0: 900, f1: 300, q: 0.6, a: 0.01, dur: 0.6 + size * 0.05, vol: 0.3 });
  }

  _whistle(t, at) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(500, t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.08, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.95);
    o.connect(g).connect(this._out(at.vol, at.pan));
    this._track(o, t + 1, t);
  }

  _sink(t, at) {
    this._thump(t, at, 70, 40, 2.5, 0.3); // hull groan
    for (let i = 0; i < 8; i++) this._noiseHit(t + 0.3 + i * 0.25, at, { type: 'bandpass', f0: 400 + Math.random() * 500, f1: 200, q: 4, dur: 0.15, vol: 0.12 });
  }

  _siren(t, at, cycles = 3, vol = 0.12, bus = this.sfxBus) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth';
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    for (let i = 0; i < cycles; i++) {
      o.frequency.setValueAtTime(560, t + i * 0.9);
      o.frequency.linearRampToValueAtTime(880, t + i * 0.9 + 0.45);
      o.frequency.linearRampToValueAtTime(560, t + i * 0.9 + 0.9);
    }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.1);
    g.gain.setValueAtTime(vol, t + cycles * 0.9 - 0.15); g.gain.linearRampToValueAtTime(0.0001, t + cycles * 0.9);
    o.connect(lp).connect(g).connect(bus === this.sfxBus ? this._out(at.vol, at.pan) : this._out(1, 0, bus));
    this._track(o, t + cycles * 0.9 + 0.05, t);
  }

  _tone(t, f, dur, vol, type = 'sine', bus = this.uiBus, f1 = f) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t); if (f1 !== f) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(bus);
    this._track(o, t + dur + 0.05, t);
  }

  _radio(t, vol = 0.05) {
    // a short burst of radio static
    const c = this.ctx, n = this._src(this.noise), bp = c.createBiquadFilter(), g = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 1.2;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    n.connect(bp).connect(g).connect(this.uiBus);
    n.start(t, Math.random()); this._track(n, t + 0.1);
  }

  // Interface and unit voice cues.
  ui(kind) { try { this._uiNow(kind); } catch (err) { console.warn('sound', err); } }

  _uiNow(kind) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.settings.sfx) return;
    if (!this._allow(`ui-${kind}`, kind === 'click' ? 40 : 250, 1)) return;
    const t = this.ctx.currentTime + 0.005;
    const T = (dt, f, dur, vol, type, f1) => this._tone(t + dt, f, dur, vol, type, this.uiBus, f1);
    switch (kind) {
      case 'click': T(0, 1800, 0.03, 0.05, 'triangle'); break;
      case 'chat': T(0.0, 1046, 0.07, 0.07, 'sine'); T(0.08, 1568, 0.12, 0.06, 'sine'); break;
      case 'ring': for (let i = 0; i < 6; i++) T(i * 0.09, i % 2 ? 1175 : 932, 0.09, 0.09, 'triangle'); break;
      case 'dial': T(0, 425, 0.7, 0.05, 'sine'); break;
      case 'select': this._radio(t, 0.04); T(0.02, 1320, 0.06, 0.06, 'square'); T(0.09, 1760, 0.07, 0.05, 'square'); break;
      case 'move': this._radio(t, 0.05); T(0.03, 990, 0.08, 0.06, 'square'); T(0.12, 1320, 0.1, 0.05, 'square'); break;
      case 'attack': this._radio(t, 0.06); T(0.03, 660, 0.07, 0.07, 'sawtooth'); T(0.1, 660, 0.07, 0.07, 'sawtooth'); T(0.17, 990, 0.12, 0.06, 'sawtooth'); break;
      case 'patrol': this._radio(t, 0.05); T(0.03, 880, 0.08, 0.06, 'square'); T(0.12, 1100, 0.08, 0.05, 'square'); T(0.21, 880, 0.1, 0.05, 'square'); break;
      case 'stop': this._radio(t, 0.05); T(0.03, 700, 0.12, 0.06, 'square', 500); break;
      case 'build': for (let i = 0; i < 3; i++) { T(i * 0.13, 2400, 0.05, 0.05, 'square', 1800); T(i * 0.13, 180, 0.08, 0.12, 'sine', 90); } break;
      case 'place': T(0, 300, 0.15, 0.12, 'sine', 120); T(0, 2000, 0.05, 0.04, 'triangle'); break;
      case 'cancel': T(0, 600, 0.1, 0.06, 'triangle', 300); break;
      case 'produced': T(0, 784, 0.12, 0.06, 'triangle'); T(0.1, 1175, 0.18, 0.06, 'triangle'); break;
      case 'constructed': T(0, 523, 0.15, 0.07, 'sawtooth'); T(0.12, 659, 0.15, 0.07, 'sawtooth'); T(0.24, 784, 0.35, 0.07, 'sawtooth'); break;
      case 'research': T(0, 880, 0.12, 0.05, 'sine'); T(0.1, 1320, 0.12, 0.05, 'sine'); T(0.2, 1760, 0.3, 0.05, 'sine'); break;
      case 'good': T(0, 1046, 0.12, 0.05, 'sine'); T(0.09, 1568, 0.25, 0.05, 'sine'); break;
      case 'warn': T(0, 880, 0.1, 0.07, 'square'); T(0.16, 880, 0.1, 0.07, 'square'); break;
      case 'super': [392, 523, 659, 1046].forEach((f, i) => T(i * 0.09, f, i === 3 ? 0.9 : 0.16, 0.08, 'sawtooth')); T(0.27, 130, 1.1, 0.14, 'sine', 65); break;
      case 'siren': this._siren(t, null, 5, 0.1, this.uiBus); break;
      case 'alert': this._siren(t, null, 2, 0.06, this.uiBus); break;
      case 'incoming': for (let i = 0; i < 4; i++) T(i * 0.22, 1250, 0.14, 0.08, 'square', 1150); break;
      case 'launch': T(0, 300, 0.4, 0.08, 'sawtooth', 900); break;
      case 'victory': [523, 659, 784, 1046].forEach((f, i) => T(i * 0.18, f, i === 3 ? 1.2 : 0.2, 0.09, 'sawtooth')); break;
      case 'defeat': [392, 349, 311, 262].forEach((f, i) => T(i * 0.35, f, i === 3 ? 1.6 : 0.4, 0.08, 'sawtooth')); break;
      case 'error': T(0, 220, 0.18, 0.08, 'square'); break;
      default: T(0, 1200, 0.05, 0.04, 'triangle');
    }
  }

  dispose() { clearInterval(this._sched); }
}

// Renders music and a list of timed effects to an AudioBuffer, faster than
// real time. Used to make the intro video's soundtrack.
// events: [{ t, name, size, kind, vol, pan }]
export async function renderSoundtrack({ seconds, events = [], mood = 'intro', rate = 44100 }) {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const s = new Sound();
  s.settings = { sfx: true, music: true };
  s._build(c);
  s.mood = mood;
  s.beat = 0;
  const bpm = mood === 'intro' ? 84 : mood === 'battle' ? 96 : 66, spb = 60 / bpm;
  for (let t = 0.2; t < seconds; t += spb / 2) s._playBeat(s.beat++, t, spb, mood === 'battle');
  for (const e of events) if (e.t < seconds) s._fxAt(Math.max(0, e.t), e.name, e.size, e.kind, { vol: e.vol, pan: e.pan }, false);
  return c.startRendering();
}
