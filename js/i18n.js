// Interface languages: English (the source text), Arabic, Hebrew and Thai.
//
// The game writes its interface in English. When another language is chosen,
// a watcher translates text and labels as they appear on screen, using the
// dictionary in js/lang/<code>.js. Keys are the English text; numbers in the
// text match "{n}" in a key, and "{*}" matches any text, which is translated
// on its own (a unit or nation name, for example). A paragraph with bold words
// or icons is looked up whole first. Text with no entry is split at " · ",
// ": " and between sentences, and the parts are looked up on their own;
// anything still missing stays in English.

export const LANGS = [
  { id: 'en', name: 'English', native: 'English', dir: 'ltr' },
  { id: 'ar', name: 'Arabic', native: 'العربية', dir: 'rtl' },
  { id: 'he', name: 'Hebrew', native: 'עברית', dir: 'rtl' },
  { id: 'th', name: 'Thai', native: 'ไทย', dir: 'ltr' },
];
const KEY = '12n-lang';
const ATTRS = ['title', 'aria-label', 'placeholder'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CANVAS', 'svg', 'SVG', 'CODE']);
// paragraphs looked up whole when they hold only text, bold words and icons
const BLOCKS = new Set(['P', 'LI', 'H2', 'H3']);
const INLINE = new Set(['B', 'I', 'EM', 'STRONG', 'SMALL', 'BR', 'svg', 'SVG']);
const NUM = /\d+(?:[.,]\d+)*/g;

let lang = 'en';
let dict = null;          // exact keys (numbers replaced by {n})
let patterns = [];        // keys with {*}: [{ re, out, slots }]
let cache = new Map();    // source -> translation
let produced = new Set(); // our own output, so it is not translated twice
let observer = null;
const listeners = new Set();
let names = new Set();    // players' nicknames: they stay as they are inside a sentence

function stored() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function currentLang() { return lang; }
export function langInfo(id = lang) { return LANGS.find((l) => l.id === id) || LANGS[0]; }
export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function properNames(list) { names = new Set(list); cache = new Map(); }

// Text in the current language, for code that builds strings itself.
export function t(text) { return lang === 'en' || !dict ? text : translate(text); }

function compile(table) {
  dict = new Map();
  patterns = [];
  for (const [k, v] of Object.entries(table)) {
    if (k.includes('{*}')) {
      const parts = k.split(/(\{\*\}|\{n\})/);
      const slots = [];
      const src = parts.map((p) => {
        if (p === '{*}') { slots.push('*'); return '(.+?)'; }
        if (p === '{n}') { slots.push('n'); return '(\\d+(?:[.,]\\d+)*)'; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      patterns.push({ re: new RegExp(`^${src}$`, 's'), out: v, slots });
    } else dict.set(k, v);
  }
  // longer patterns first: they are more specific
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);
}

function lookup(core, depth = 0) {
  let r = dict.get(core);
  if (r === undefined) {
    const nums = core.match(NUM) || [];
    const key = core.replace(NUM, '{n}');
    const v = nums.length ? dict.get(key) : undefined;
    if (v !== undefined) r = v.replace(/\{n\}/g, () => nums.shift() ?? '');
  }
  if (r === undefined) {
    for (const p of patterns) {
      const m = p.re.exec(core);
      if (!m) continue;
      // every {*} must translate too, or the pattern is the wrong one
      let whole = true;
      const vals = m.slice(1).map((v, i) => {
        if (p.slots[i] !== '*') return v;
        if (names.has(v)) return v;
        const t = lookup(v.trim(), depth + 1);
        if (t === undefined && /[A-Za-z]/.test(v)) whole = false; // (MIRV stays MIRV in some languages: that is known)
        return t === undefined ? v : t;
      });
      if (!whole) continue;
      r = p.out.replace(/\{(\*|n)\}/g, () => vals.shift() ?? '');
      break;
    }
  }
  // a name inside a sentence is often lower case ("our tank")
  if (r === undefined && /^[a-z]/.test(core)) r = dict.get(core[0].toUpperCase() + core.slice(1));
  if (r !== undefined || depth > 3) return r;
  // compound text: translate the parts
  const tryParts = (parts, sep) => {
    const t = parts.map((x) => piece(x, depth + 1));
    return t.some((x, i) => x !== parts[i]) ? t.join(sep) : undefined;
  };
  if (core.includes(' · ')) return tryParts(core.split(' · '), ' · ');
  // a list of names or amounts: every item must be known as it is
  if (core.includes(', ')) {
    const t = core.split(', ').map((x) => lookup(x.trim(), 4));
    if (t.every((x) => x !== undefined)) return t.join(dict.get('__comma') || ', ');
  }
  // sentences (no look-behind: older Safari can't parse it)
  const sentences = [];
  const re = /[.!?]\s+(?=[A-Z0-9])/g;
  let start = 0, mm;
  while ((mm = re.exec(core))) { sentences.push(core.slice(start, mm.index + 1)); start = re.lastIndex; }
  sentences.push(core.slice(start));
  if (sentences.length > 1) {
    const t = sentences.map((x) => lookup(x.trim(), depth + 1));
    if (t.every((x) => x !== undefined)) return t.join(' ');
  }
  const c = core.indexOf(': ');
  if (c > 0 && c < core.length - 2) {
    const a = core.slice(0, c), b = core.slice(c + 2);
    const ta = piece(a, depth + 1), tb = piece(b, depth + 1);
    if (ta !== a || tb !== b) return `${ta}: ${tb}`;
  }
  if (sentences.length > 1) return tryParts(sentences, ' ');
  return undefined;
}

function piece(s, depth) {
  const r = lookup(s.trim(), depth);
  return r === undefined ? s : r;
}

function translate(src) {
  if (!dict) return src;
  const hit = cache.get(src);
  if (hit !== undefined) return hit;
  let out = src;
  const lead = src.match(/^\s*/)[0], trail = src.match(/\s*$/)[0];
  const core = src.replace(/\s+/g, ' ').trim();
  if (core && /[A-Za-z]/.test(core)) {
    const r = lookup(core);
    if (r !== undefined) out = lead + r + trail;
  }
  if (cache.size > 20000) cache = new Map();
  cache.set(src, out);
  if (out !== src) { produced.add(out); if (produced.size > 20000) produced = new Set(); }
  return out;
}

// The English we replaced, so another language (or English again) can start
// from it: text nodes, labels, and paragraphs translated whole.
let origText = new WeakMap(), origAttr = new WeakMap(), origBlock = new WeakMap();

// Text people wrote themselves (chat, nicknames) is marked translate="no".
const off = (el) => !!el?.closest?.('[translate="no"]');

function doText(node) {
  const v = node.nodeValue;
  if (!v || produced.has(v) || !/[A-Za-z]/.test(v)) return;
  const out = translate(v);
  if (out !== v) { origText.set(node, v); node.nodeValue = out; }
}

function doEl(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v || produced.has(v) || !/[A-Za-z]/.test(v)) continue;
    const out = translate(v);
    if (out !== v) {
      const o = origAttr.get(el) || {};
      o[a] = v;
      origAttr.set(el, o);
      el.setAttribute(a, out);
    }
  }
}

// A paragraph with bold words or icons, translated whole when the dictionary
// has it (the icons are dropped then; <b> in a translation is kept).
function doBlock(el) {
  if (!BLOCKS.has(el.nodeName) || !el.firstElementChild) return false;
  for (const c of el.querySelectorAll('*')) if (!INLINE.has(c.nodeName) && !c.matches('span.note') && !(c.closest('svg') && c.closest('svg') !== c)) return false;
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  if (!text || produced.has(text) || !/[A-Za-z]/.test(text)) return false;
  const core = text;
  let r = dict.get(core);
  if (r === undefined) {
    const nums = core.match(NUM) || [];
    const v = nums.length ? dict.get(core.replace(NUM, '{n}')) : undefined;
    if (v !== undefined) r = v.replace(/\{n\}/g, () => nums.shift() ?? '');
  }
  if (r === undefined) {
    // put together from sentences and patterns: only when nothing stays English
    r = lookup(core);
    if (r === undefined || [...names].reduce((t, x) => t.split(x).join(''), r).match(/[a-z]{3,}/)) return false;
  }
  origBlock.set(el, el.innerHTML);
  // only <b> is let through: a player's name inside the text must never become markup
  if (/<b>/.test(r)) el.innerHTML = r.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/&lt;(\/?b)>/g, '<$1>'); else el.textContent = r;
  produced.add(el.textContent);
  return true;
}

// Put the English back on everything still on screen.
function restore() {
  if (!document.body) return;
  const it = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const blocks = [];
  let n;
  while ((n = it.nextNode())) {
    if (n.nodeType === 3) {
      const o = origText.get(n);
      if (o !== undefined && produced.has(n.nodeValue)) n.nodeValue = o;
      continue;
    }
    const a = origAttr.get(n);
    if (a) for (const [k, v] of Object.entries(a)) if (produced.has(n.getAttribute(k))) n.setAttribute(k, v);
    if (origBlock.has(n)) blocks.push(n);
  }
  for (const el of blocks) if (produced.has(el.textContent)) el.innerHTML = origBlock.get(el);
  origText = new WeakMap(); origAttr = new WeakMap(); origBlock = new WeakMap();
}

// Labels on inputs and canvases are translated, but not their content.
const LABELLED = new Set(['INPUT', 'TEXTAREA', 'CANVAS']);

function walk(root) {
  if (root.nodeType === 3) { if (!SKIP.has(root.parentNode?.nodeName) && !off(root.parentNode)) doText(root); return; }
  if (root.nodeType !== 1) return;
  if (off(root)) return;
  if (SKIP.has(root.nodeName)) { if (LABELLED.has(root.nodeName)) doEl(root); return; }
  doEl(root);
  if (doBlock(root)) return;
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (n.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
      if (n.getAttribute('translate') === 'no') return NodeFilter.FILTER_REJECT;
      if (SKIP.has(n.nodeName)) { if (LABELLED.has(n.nodeName)) doEl(n); return NodeFilter.FILTER_REJECT; }
      if (doBlock(n)) { doEl(n); return NodeFilter.FILTER_REJECT; }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n;
  while ((n = it.nextNode())) {
    if (n.nodeType === 3) doText(n); else doEl(n);
  }
}

function watch() {
  observer?.disconnect();
  observer = null;
  if (lang === 'en' || !dict) return;
  walk(document.body);
  observer = new MutationObserver((list) => {
    for (const r of list) {
      if (r.type === 'characterData') { if (!SKIP.has(r.target.parentNode?.nodeName) && !off(r.target.parentNode)) doText(r.target); } else if (r.type === 'attributes') doEl(r.target);
      else for (const n of r.addedNodes) walk(n);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

// Switch the interface language: put the English back, then translate
// everything on screen into the new language.
export async function setLang(id, { save = true } = {}) {
  const info = langInfo(id);
  const mod = info.id !== 'en' ? await import(`./lang/${info.id}.js`) : null;
  observer?.disconnect();
  observer = null;
  restore();
  if (mod) compile(mod.default);
  else { dict = null; patterns = []; }
  lang = info.id;
  cache = new Map();
  produced = new Set();
  document.documentElement.lang = info.id;
  document.documentElement.dir = info.dir;
  document.documentElement.classList.toggle('rtl', info.dir === 'rtl');
  if (save) { try { localStorage.setItem(KEY, info.id); } catch { /* storage unavailable */ } }
  watch();
  for (const fn of listeners) fn(info.id);
  return info.id;
}

// At start-up: the language picked on this device, if any.
export function initLang() {
  const id = stored();
  if (id && id !== 'en' && LANGS.some((l) => l.id === id)) return setLang(id, { save: false }).catch(() => 'en');
  return Promise.resolve('en');
}
