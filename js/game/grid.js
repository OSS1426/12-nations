// The size of the battlefield and of its path-finding grid, in one place.
// Every map picks its own size (see mapgen.js); a cell is always 5 m wide.
// These are live values: importing modules see the size of the current map.
export const CELL = 5;
export const TILE = 160; // the ground is drawn in tiles of this width

export let WORLD_SIZE = 640;
export let HALF = 320;
export let GRID = 128; // path-finding / fog grid
export let VERTS = 257; // terrain mesh resolution (2.5 m between vertices)

// `size`: a multiple of TILE
export function setWorldSize(size) {
  WORLD_SIZE = size;
  HALF = size / 2;
  GRID = Math.round(size / CELL);
  VERTS = Math.round(size / 2.5) + 1;
}
