// Small stroke icons used across the interface.
const P = {
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  build: '<path d="M3 21h18M6 21V10l6-5 6 5v11M10 21v-6h4v6"/>',
  plan: '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z M9 4v13.5 M15 6.5V20"/>',
  hotspot: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>',
  army: '<path d="M5 9.5l7-5 7 5M5 15l7-5 7 5M5 20.5l7-5 7 5"/>',
  home: '<path d="M3 11l9-7 9 7M6 9.5V20h12V9.5"/>',
  nation: '<path d="M5 21V3.5M5 4h12l-2.5 4L17 12H5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  missile: '<path d="M14.5 3.5H20.5V9.5L11 19l-6-6z M7 17l-3.5 3.5 M9 15l-2 2"/>',
  nuke: '<circle cx="12" cy="12" r="2"/><path d="M12 10V3a9 9 0 00-7.8 4.5L10.3 11M13.7 11l6.1-3.5A9 9 0 0012 3 M10.3 13l-6.1 3.5A9 9 0 0012 21a9 9 0 007.8-4.5L13.7 13"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  treasury: '<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5v11M15 9h-4.2a1.8 1.8 0 000 3.6h2.4a1.8 1.8 0 010 3.6H9"/>',
  water: '<path d="M12 3s6.5 7.2 6.5 11.2a6.5 6.5 0 01-13 0C5.5 10.2 12 3 12 3z"/>',
  food: '<path d="M12 21V9M12 9c-3 0-4.5-2.5-4.5-5 3 0 4.5 2 4.5 5zm0 0c3 0 4.5-2.5 4.5-5-3 0-4.5 2-4.5 5zM12 15c-3 0-4.5-2.5-4.5-5 3 0 4.5 2 4.5 5zm0 0c3 0 4.5-2.5 4.5-5-3 0-4.5 2-4.5 5z"/>',
  oil: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 9h12M6 15h12"/>',
  minerals: '<path d="M6.5 4h11l3.5 5-9 11L3 9z M3 9h18M9.5 4L12 20l2.5-16"/>',
  power: '<path d="M13 2L4.5 13.5H11L10 22l9-12.5h-6.5z"/>',
  stability: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2.5h6"/>',
  repair: '<path d="M14.5 6.5a4 4 0 00-5.3 5L3.5 17.2l3.3 3.3 5.7-5.7a4 4 0 005-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  deploy: '<circle cx="12" cy="6" r="2.5"/><path d="M12 8.5V15M8 11h8M9 21l3-6 3 6"/>',
  flag: '<path d="M5 21V3.5M5 4h12l-2.5 4L17 12H5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  chat: '<path d="M4 20l1.3-3.9A8 8 0 1112 20a8 8 0 01-3.9-1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.2"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>',
  move: '<path d="M12 21s-6.5-6.2-6.5-11A6.5 6.5 0 0118.5 10c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  attack: '<path d="M4 20l6.5-6.5M14 4h6v6L9.5 20.5l-6-6z"/><path d="M15 9l-2 2"/>',
  patrol: '<path d="M4 9h13l-3-3M20 15H7l3 3"/>',
  all: '<circle cx="7" cy="8" r="2.5"/><circle cx="17" cy="8" r="2.5"/><circle cx="12" cy="15.5" r="2.5"/><path d="M3 21c.5-2 2-3 4-3M21 21c-.5-2-2-3-4-3"/>',
  research: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 001.8 3h10.4a2 2 0 001.8-3l-5-9V3M7.5 14h9"/>',
  cargo: '<path d="M3 16h18l-2 4H5zM6 16V9h5v7M13 16v-5h5v5"/>',
  dive: '<path d="M2 9c3-2 5 2 8 0s5-2 8 0 4 0 4 0M12 12v8M8.5 16.5L12 20l3.5-3.5"/>',
  flare: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  sound: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/>',
  mute: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
  music: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  book: '<path d="M4 4.5h6a2 2 0 012 2V20a2 2 0 00-2-2H4zM20 4.5h-6a2 2 0 00-2 2V20a2 2 0 012-2h6z"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
};

export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
}

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function fmt(n) {
  const a = Math.abs(n);
  if (a >= 100000) return `${Math.round(n / 1000)}k`;
  if (a >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return Math.round(n).toLocaleString('en-US');
}
