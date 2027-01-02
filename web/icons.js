'use strict';
const icons = {
  surco:'<path stroke-width="2.8" d="M2 11C4 4 10 1 17 4m-10 16C14 23 20 20 22 13M3 16C9 18 11 7 21 9M5 11C10 11 11 5 18 5M6 19c7 0 8-7 13-7"/>',
  search:'<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5.5 5.5"/>',
  settings:'<path d="m10 2-.6 2.2L7 5.5l-2.1-.6-2.2 3.9 1.6 1.6v3.2l-1.6 1.6 2.2 3.9 2.1-.6 2.4 1.3.6 2.2h4l.6-2.2 2.4-1.3 2.1.6 2.2-3.9-1.6-1.6v-3.2l1.6-1.6-2.2-3.9-2.1.6-2.4-1.3L14 2Z"/><circle cx="12" cy="12" r="3.3"/>',
  play:'<path d="M6.7 4.5q0-2 1.8-1l12 7.6q1.3.9 0 1.8l-12 7.6q-1.8 1-1.8-1Z" fill="currentColor" stroke="none"/>',
  pause:'<path stroke-width="4" stroke-linecap="butt" d="M7.4 3v18M16.6 3v18"/>',
  next:'<path d="M4.5 3.5 18 12 4.5 20.5ZM19 3v18"/>',
  prev:'<path d="M19.5 3.5 6 12l13.5 8.5ZM5 3v18"/>',
  collapse:'<path d="m21 3-7.5 7.5V4M13.5 10.5H20M3 21l7.5-7.5V20M10.5 13.5H4"/>',
  shuffle:'<path d="M2 5h2c7 0 9 14 14 14h4m-3-3 3 3-3 3M2 19h2c2 0 4-2 6-5.1M14 9c1-2 3-4 5-4h3m-3-3 3 3-3 3"/>',
  heart:'<path d="M12 20.7 3.8 13C-2 7 5.9-.9 12 5.8 18.1-.9 26 7 20.2 13Z"/>',
  queue:'<path d="M2 4h19M2 11h13M2 18h9"/><path fill="currentColor" d="m17 15 5 3-5 3z"/>',
  library:'<path d="M3 3v18M8 3v18m5-17 3-1 5 17-3 1z"/>',
  download:'<path d="M12 2v13m-5-5 5 5 5-5M3 15v5h18v-5"/>',
  folder:'<path d="M2 20V5q0-1 1-1h6l2 3h10q1 0 1 1v12Z M12 10v7m-3.5-3.5h7"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  sort:'<path d="M3 5h13M3 11h9M3 17h5M18 10v11m-4-4 4 4 4-4"/>',
  disc:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><path d="M5 12a7 7 0 0 1 7-7m7 7a7 7 0 0 1-7 7"/>',
  close:'<path d="m5 5 14 14M5 19 19 5"/>',
  repeat:'<path d="M3 10V8a3 3 0 0 1 3-3h14l-3-3m3 3-3 3M21 14v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3"/>',
  eye:'<path d="M1 12q11-16 22 0-11 16-22 0Z"/><circle cx="12" cy="12" r="3"/>',
  storage:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M11 19h2"/>',
  more:'<path d="M12 5v.1m0 6.9v.1m0 6.9v.1" stroke-width="3.3"/>',
  trash:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  pc:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
  check:'<path d="m3 12 6 6L21 5"/>',
  retry:'<path d="M3 12a9 9 0 1 0 2.7-6.4L3 8m0-5v5h5"/>',
  levels:'<path stroke-width="3" d="M4 10v7M12 4v15M20 8v8"/>'
};
function icon(name){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+icons[name]+'</svg>'}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
document.getElementById('grooves').innerHTML=Array.from({length:36},(_,i)=>
  '<circle r="'+(57+i*2.67)+'" fill="none" stroke="'+(i%4?'#888':'#030303')+'" stroke-width="'+(i%4?'.52':'1.35')+'" opacity="'+(i%4?'.065':'.30')+'"/>').join('');
document.getElementById('ticks').innerHTML=Array.from({length:17},(_,i)=>'<path d="M7 '+(i*4.8-47)+'h'+(i%4?3:7)+'"/>').join('');
