// The field guide: how to play, and a page for every unit and building with a
// turning 3D model, advice, strengths and weaknesses, numbers and a practice
// drill. The start menu shows it under TUTORIAL; in battle it is the field guide.

import { icon, esc } from './icons.js';
import { UNITS, weaponsOf, abilitiesOf } from '../data/units.js';
import { BUILDINGS, RESEARCH } from '../data/buildings.js';
import { STOCKS, formatCost } from '../data/resources.js';
import { GUIDE, TOPICS } from '../data/guide.js';
import { NATIONS } from '../data/nations.js';
import { superOf } from '../data/supers.js';
import { LESSONS, drillsDone } from '../game/drills.js';
import { SHORT, fmtTime } from './labels.js';

const TABS = { train: ['play', 'Practice'], units: ['units', 'Units'], buildings: ['build', 'Buildings'], play: ['book', 'How to play'] };
const HITS = { g: 'Ground', s: 'Ships', a: 'Aircraft', m: 'Cruise missiles', b: 'Ballistic missiles' };
const DOMAIN = { ground: 'Land', sea: 'Sea', air: 'Air' };
const defOf = (id) => UNITS[id] || BUILDINGS[id];
const count = (k) => Object.keys(k).length;

export class GuideView {
  // onPractice(drill): starts a drill (only from the start menu)
  constructor({ el, at = {}, stage = null, team, biome, onPractice = null, onMove = null, close = '', sound = null }) {
    Object.assign(this, { el, stage, team, biome, onPractice, onMove, close, sound });
    this.tab = TABS[at.tab] && (at.tab !== 'train' || onPractice) ? at.tab : onPractice ? 'train' : 'play';
    this.id = at.id || null;
    this._click = (e) => { const b = e.target.closest('[data-g]'); if (b && !b.disabled) this.act(b.dataset); };
    el.addEventListener('click', this._click);
    this.render();
  }

  dispose() { this.stage?.hide(); this.el.removeEventListener('click', this._click); }

  act(d) {
    if (d.g === 'tab') { this.tab = d.v; this.id = null; }
    if (d.g === 'open') { this.id = d.v; this.tab = UNITS[d.v] ? 'units' : BUILDINGS[d.v] ? 'buildings' : this.tab; }
    if (d.g === 'step') { const l = this.list(); this.id = l[(l.indexOf(this.id) + +d.v + l.length) % l.length]; }
    if (d.g === 'practice') { this.stage?.hide(); this.onPractice?.(d.v); return; }
    this.sound?.ui?.('select');
    this.render();
  }

  list() { return this.groups().flatMap(([, ids]) => ids); }
  groups() {
    const src = this.tab === 'units' ? UNITS : BUILDINGS, by = new Map();
    for (const [id, d] of Object.entries(src)) { const c = d.cat; if (!by.has(c)) by.set(c, []); by.get(c).push(id); }
    return [...by];
  }

  render() {
    const wide = this.tab === 'units' || this.tab === 'buildings';
    if (wide && !defOf(this.id)) this.id = this.list()[0];
    this.onMove?.({ tab: this.tab, id: this.id });
    const top = this.el.querySelector('.g-list')?.scrollTop || 0;
    this.el.innerHTML = `<div class="guide">
      <div class="seg g-tabs">${Object.entries(TABS).filter(([k]) => k !== 'train' || this.onPractice).map(([k, [ic, name]]) => `<button class="${this.tab === k ? 'on' : ''}" data-g="tab" data-v="${k}">${icon(ic)} ${name}</button>`).join('')}</div>
      ${wide ? this.pages() : this.tab === 'train' ? this.training() : this.play()}
      ${this.close ? `<div class="row g-close">${this.close}</div>` : ''}
    </div>`;
    const list = this.el.querySelector('.g-list');
    if (list) {
      list.scrollTop = top;
      const on = list.querySelector('.on');
      if (on) { const a = on.offsetTop - list.offsetTop; if (a < list.scrollTop || a + on.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = a - 40; }
    }
    const c = this.el.querySelector('.g-stage canvas');
    if (c && this.stage) this.stage.show(c, this.id, { team: this.team, biome: this.biome }); else this.stage?.hide();
  }

  training() {
    const done = drillsDone(), all = count(UNITS) + count(BUILDINGS);
    const own = [...done].filter((x) => x.includes(':')).length;
    return `<p class="note">Learn by doing: quiet battlefields where nobody attacks you and your stockpiles never run out.</p>
      <div class="g-lessons">${LESSONS.map((l, i) => `<button class="who" data-g="practice" data-v="${l.id}">${icon(l.icon)}<div><b>${i + 1}. ${l.title}</b><small>${l.text}</small></div>${done.has(l.id) ? icon('check') : ''}</button>`).join('')}</div>
      <h4 class="sub">A drill for every unit and building <small>${own}/${all}</small></h4>
      <div class="g-drills">${[...Object.keys(UNITS).map((id) => ['u', id]), ...Object.keys(BUILDINGS).map((id) => ['b', id])].map(([k, id]) => `<button class="tile ${done.has(`${k}:${id}`) ? 'done' : ''}" data-g="open" data-v="${id}" title="${esc(defOf(id).name)}">${icon(id)}<b>${esc(SHORT[id] || defOf(id).name)}</b></button>`).join('')}</div>`;
  }

  play() {
    return `<div class="g-play">${TOPICS.map((t) => `<section><h3>${icon(t.icon)} ${t.title}</h3><ul class="manual">${t.items.map((x) => `<li>${x}</li>`).join('')}</ul>${t.supers ? NATIONS.map((n) => { const d = superOf(n.id); return `<div class="g-super" style="--sc:${d.color}">${icon('super')}<div><b>${esc(d.name)}</b><small>${esc(n.name)}</small><p>${esc(d.text)}</p></div></div>`; }).join('') : ''}</section>`).join('')}</div>`;
  }

  pages() {
    return `<div class="g-cols"><div class="g-list">${this.groups().map(([cat, ids]) => `<h4 class="sub">${cat}</h4>${ids.map((id) => `<button class="g-item ${id === this.id ? 'on' : ''}" data-g="open" data-v="${id}">${icon(id)}<span>${esc(defOf(id).name)}</span></button>`).join('')}`).join('')}</div>
      <article class="g-page">${this.page(this.id)}</article></div>`;
  }

  chips(title, ids, cls) {
    return ids?.length ? `<div class="g-rel ${cls}"><b>${title}</b><div class="chips">${ids.map((id) => `<button class="chip" data-g="open" data-v="${id}">${icon(id)} ${esc(defOf(id).name)}</button>`).join('')}</div></div>` : '';
  }

  page(id) {
    const d = defOf(id), g = GUIDE[id] || { how: [] }, unit = !!UNITS[id];
    const drill = `${unit ? 'u' : 'b'}:${id}`;
    const row = (k, v) => (v || v === 0 ? `<tr><th>${k}</th><td>${v}</td></tr>` : '');
    const w = weaponsOf(d);
    const hits = [...new Set(w.flatMap((x) => [...x.targets]))].map((x) => HITS[x]).join(' · ');
    const abs = [...abilitiesOf(d), ...(d.nuclear ? [d.nuclear] : []), ...(d.bombs || [])];
    const from = unit ? d.from.map((x) => esc(defOf(x).name)).join(' · ') : '';
    return `<div class="g-top"><div class="g-stage"><canvas></canvas><button class="ibtn prev" data-g="step" data-v="-1" aria-label="Previous">${icon('back')}</button><button class="ibtn next" data-g="step" data-v="1" aria-label="Next">${icon('back')}</button></div>
      <div class="g-intro"><h2>${esc(d.name)}</h2><p>${esc(d.role)}</p>
      ${this.onPractice ? `<button class="btn primary" data-g="practice" data-v="${drill}">${icon('play')} Practise with it${drillsDone().has(drill) ? ` ${icon('check')}` : ''}</button>` : ''}</div></div>
      <h3>How to use it</h3><ul class="g-how">${g.how.map((x) => `<li>${x}</li>`).join('')}</ul>
      ${this.chips('Strong against', g.good, 'good')}${this.chips('Watch out for', g.bad, 'bad')}${this.chips('Works well with', g.with, 'with')}
      <h3>Numbers</h3><table class="g-num"><tbody>
        ${row('Price', esc(formatCost(d.cost)))}${row('Build time', fmtTime(d.build))}${row('Made in', from)}
        ${row('Area', unit ? DOMAIN[d.domain] : '')}
        ${row('Health', d.hp.toLocaleString('en-US'))}${row('Armour', d.armor ? `${Math.round(d.armor * 100)}%` : '')}
        ${row('Speed', d.speed)}${row('Vision', d.vision)}${row('Radar', d.radar)}
        ${w.length ? row('Weapon range', Math.max(...w.map((x) => x.range))) + row('Hits', hits) : ''}
        ${row('Fuel', d.fuel ? `${d.fuel} s` : '')}${row('Cargo', d.cargo)}${row('Homes', d.housing)}
        ${row('Electricity', d.power ? `${d.power > 0 ? '+' : ''}${d.power} MW` : '')}
        ${row('Produces', d.produce ? Object.entries(d.produce).map(([k, v]) => `+${v}/s ${STOCKS.find((s) => s.id === k).name}`).join(' · ') : '')}
        ${row('Trains', !unit && d.produces ? d.produces.map((x) => esc(UNITS[x].name)).join(' · ') : '')}
        ${row('Research', d.research ? d.research.map((r) => RESEARCH[r].name).join(' · ') : '')}
        ${row('Limit', d.unique ? 1 : d.max || d.limit || '')}
      </tbody></table>
      ${abs.length ? `<h3>Special actions</h3><ul class="g-abs">${abs.map((a) => `<li>${icon({ nuclear: 'nuke', slbm_refit: 'research', airdrop: 'deploy', slbm: 'ballistic', bm_salvo: 'salvo' }[a.id] || a.id)}<div><b>${esc(a.name)}</b>${a.desc ? `<p>${esc(a.desc)}</p>` : ''}<small>${[Object.keys(a.cost || {}).length ? esc(formatCost(a.cost)) : '', a.range && a.range < 900 ? `Range ${a.range}` : a.range ? 'Reaches the whole map' : '', a.cooldown >= 60 ? `Reload ${fmtTime(a.cooldown)}` : ''].filter(Boolean).join(' · ')}</small></div></li>`).join('')}</ul>` : ''}`;
  }
}
