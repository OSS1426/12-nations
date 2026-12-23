// The Graphics picker shown in the battle menu and on the start screen.

import { GFX, LEVELS, LEVEL_NAMES, LEVEL_NOTES } from '../game/gfx.js';
import { icon } from './icons.js';

// Graphics quality: Auto, Low, Medium, High, Ultra. attr is the data
// attribute the screen listens to (data-act in battle, data-go in menus).
export function gfxPicker(attr) {
  const opts = ['auto', ...LEVELS];
  return `<div class="gfx-pick">
    <span class="gfx-label">${icon('graphics')} Graphics</span>
    <div class="seg" role="group" aria-label="Graphics">${opts.map((l) => `<button class="${GFX.choice === l ? 'on' : ''}" data-${attr}="gfx" data-v="${l}" aria-pressed="${GFX.choice === l}">${LEVEL_NAMES[l]}</button>`).join('')}</div>
    <p class="note">${GFX.choice === 'auto' ? `${LEVEL_NOTES.auto} Now: <b>${LEVEL_NAMES[GFX.level]}</b>.` : LEVEL_NOTES[GFX.choice]}</p>
  </div>`;
}
