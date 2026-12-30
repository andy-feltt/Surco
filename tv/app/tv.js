'use strict';
// Sin módulos ni APIs posteriores a Chromium 79. Las claves nunca se ponen en la URL.
(function () {
const $ = id => document.getElementById(id);
const screen = $('screen');
const demos = [
  {id:'demo1',name:'Marea baja',artist:'Isla Norte'},
  {id:'demo2',name:'Órbita',artist:'Vega Solar'},
  {id:'demo3',name:'Luz de paso',artist:'Costa Azul'}
];
const byId = id => songs.find(s => s.id === id);
const demo = id => demos.find(s => s.id === id);
const art = id => demo(id) ? id+'.jpg' : 'disc.svg';
const text = (id, value) => { $(id).textContent = value; };
const pressed = (id,yes) => $(id).setAttribute('aria-pressed',String(!!yes));
const focus = id => $(id).focus({preventScroll:true});
const clamp = (n,low,high) => Math.max(low,Math.min(n,high));
function fit() {
  const s = Math.min(innerWidth/1920,innerHeight/1080);
  screen.style.transform = 'scale('+s+')';
  screen.style.left = ((innerWidth-1920*s)/2)+'px';
  screen.style.top = ((innerHeight-1080*s)/2)+'px';
}
window.addEventListener('resize',fit);
fit();
let notice;
function toast(msg) {
  clearTimeout(notice);
  text('toast',msg);
  $('toast').hidden = false;
  notice = setTimeout(() => { $('toast').hidden = true; },3300);
}
function read(key,fallback) {
  try { return JSON.parse(localStorage.getItem('surco.'+key)) || fallback; }
  catch (_) { return fallback; }
}
function save(key,value) {
  try {
    if (value === null) localStorage.removeItem('surco.'+key);
    else localStorage.setItem('surco.'+key,JSON.stringify(value));
  } catch (_) { toast('La TV no pudo guardar tus preferencias.'); }
}
const localFav = read('demo.favs',{});
const samples = () => demos.map(d => Object.assign({},d,{favorite:!!localFav[d.id],version:0}));
let songs = samples(), current = songs[0], queue = [], page = 0, sort = 0, favorites = false;
let repeat = false, shuffle = false, reading = false;
let generation = 0, account = null, online = false, epoch = 0, polling = false, stamps = {};
let sheet = null, line = -1, cursor = -1, resume, editing = false, lyricToken = 0;
let writes = Promise.resolve(), pending = 0;
function endpoint(raw) {
  const match = raw.trim().match(/^(?:http:\/\/)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?\/?$/i);
  if (!match) return '';
  const ip = match.slice(1,5).map(Number), port = Number(match[5] || 8787);
  const a = ip[0], b = ip[1];
  if (ip.some(n => n>255) || port<1 || port>65535 ||
      !(a===10 || a===127 || (a===172 && b>=16 && b<=31) || (a===192 && b===168))) return '';
  return 'http://'+ip.join('.')+':'+port;
}
function request(peer,path,body,method) {
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method || (body?'POST':'GET'),peer.host+path);
    xhr.responseType = 'json';
    xhr.timeout = 12000;
    xhr.setRequestHeader('X-Surco-Key', peer.code);
    if (body) xhr.setRequestHeader('Content-Type','application/json');
    xhr.onload = () => {
      if (xhr.status>=200 && xhr.status<300 && xhr.response) resolve(xhr.response);
      else reject(Error(xhr.status===401 || xhr.status===403 ? 'Revisa la clave de conexión.' :
        'No se pudo completar la solicitud en la PC.'));
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(Error('Sin conexión. Revisa la dirección y la red de la PC.'));
    xhr.send(body ? JSON.stringify(body) : null);
  });
}
function connection(state,message) {
  online = state==='online';
  $('light').className = state;
  text('linkLabel', online?'PC conectada':state==='busy'?'Conectando…':account?'Reconectar':'Vincular PC');
  text('syncStatus',message);
  text('connect',account?'Reconectar':'Conectar');
  $('forget').hidden = !account;
}
function applyCatalog(data) {
  const next = Object.keys(data.tracks).filter(id=>/^[a-z0-9_-]+$/i.test(id)).map(id => {
    const d = demo(id) || {}, t = data.tracks[id];
    return {id,name:t.name || d.name || id,artist:t.artist || d.artist || '',version:t.version,favorite:t.favorite};
  });
  const before = JSON.stringify(songs);
  if (JSON.stringify(next)!==before) songs = next.length ? next : samples();
  const old = stamps[current.id];
  stamps = data.lyrics || {};
  if (!byId(current.id)) select(songs[0],false);
  else {
    current = byId(current.id);
    if (JSON.stringify(old)!==JSON.stringify(stamps[current.id])) loadLyrics();
  }
  if (JSON.stringify(songs)!==before) { metadata(); renderList(); }

}
async function pair() {
  if ($('connect').getAttribute('aria-busy')==='true') return;
  if (pending) return toast('Espera a que se guarden los cambios.');
  const host = endpoint($('address').value);
  const code = $('code').value.trim().toLowerCase();
  if (!host) { text('syncStatus','Escribe una dirección IP de la red privada.'); focus('address'); return; }
  if (!/^[0-9a-f]{12}$/.test(code)) { text('syncStatus','La clave tiene 12 caracteres del 0 al 9 y de la a a la f.'); focus('code'); return; }
  const peer = {host,code}, ticket = ++epoch;
  $('connect').setAttribute('aria-busy','true');
  connection('busy','Conectando con Surco…');
  try {
    const health = await request(peer,'/health');
    if (health.tv!==1 || health.name!=='Surco') throw Error('Abre Surco 1.6 o posterior en la PC.');
    const data = await request(peer,'/sync',{tracks:{}});
    if (ticket!==epoch) return;
    const changed = account && (host!==account.host || code!==account.code);
    peer.stream = health.tvStream===1;
    account = peer;
    save('pc',peer);
    if (changed) { stamps = {}; select(samples()[0],false); }
    connection('online','PC conectada');
    applyCatalog(data);
    if (!$('settings').hidden) { settings(false); focus('libraryTab'); }
    toast('Biblioteca sincronizada');
  } catch (e) {
    if (ticket===epoch) connection('',e.message);
  } finally { if (ticket===epoch) $('connect').removeAttribute('aria-busy'); }
}
async function refresh() {
  if (!account || polling || pending || !$('versions').hidden || document.hidden || !$('settings').hidden || $('connect').hasAttribute('aria-busy')) return;
  const ticket = epoch, before=generation;
  polling = true;
  try {
    const data = await request(account,'/sync',{tracks:{}});
    if (ticket!==epoch || before!==generation || pending || !$('versions').hidden) return;
    connection('online','PC conectada');
    applyCatalog(data);
    if (!sheet && stamps[current.id]) loadLyrics();
  } catch (e) { if (ticket===epoch) connection('',e.message); }
  finally { polling = false; }
}
function publish(send,undo) {
  // Ignora respuestas del catálogo iniciadas antes de una edición.
  ++generation;
  const peer = account, ticket = epoch;
  pending++;
  writes = writes.then(async function () {
    if (ticket===epoch) await send(peer);
  }).catch(e => {
    if (ticket!==epoch) return;
    undo();
    toast('No se guardó el cambio. '+e.message);
  }).then(() => { pending--; });
}
function settings(show) {
  $('library').hidden = show;
  $('settings').hidden = !show;
  pressed('libraryTab',!show);
  pressed('connectView',show);
  if (show) focus(account?'connect':'address');
  else focus('libraryTab');
}
$('connectView').onclick = () => settings($('settings').hidden);
$('libraryTab').onclick = () => { settings(false); focus('all'); };
$('connect').onclick = pair;
$('forget').onclick = () => {
  epoch++;
  account = null;
  save('pc',null);
  $('address').value = $('code').value = '';
  $('connect').removeAttribute('aria-busy');
  connection('','PC desvinculada');
  stamps = {}; songs = samples();
  select(songs[0],false); focus('address');
};
// Una página tiene cinco filas. La búsqueda usa una fila para el teclado.
function normalize(value) { return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
function pageSize() { return $('query').hidden ? 5 : 4; }
function ordinal() {
  const list = queue.includes(current) ? queue : songs;
  text('ordinal',(list.indexOf(current)+1)+' / '+list.length);
}
function renderList() {
  const active = document.activeElement, saved = active.dataset.id;
  const term = normalize($('query').value.trim());
  queue = songs.filter(t => (!favorites || t.favorite) && normalize(t.name+' '+t.artist).includes(term));
  queue.sort((a,b) => (sort ? a.artist.localeCompare(b.artist,'es') : 0) || a.name.localeCompare(b.name,'es'));
  ordinal();
  const n = pageSize(), count = Math.max(1,Math.ceil(queue.length/n));
  page = clamp(page,0,count-1);
  text('page',(page+1)+' / '+count);
  text('total',queue.length+' '+(queue.length===1?'pista':'pistas'));
  $('noTracks').hidden = !!queue.length;
  $('pages').hidden = count<=1;
  $('library').classList.toggle('paged',count>1);
  $('before').disabled = !page;
  $('after').disabled = page===count-1;
  const list = $('tracks');
  list.textContent = '';
  for (const t of queue.slice(page*n,page*n+n)) {
    const row = document.createElement('button');
    const selected = t.id===current.id;
    row.className = 'track'+(selected?' selected':'');
    row.dataset.id = t.id;
    row.setAttribute('aria-current',String(selected));
    row.innerHTML = '<img alt=""><div><b></b><span></span></div>'+
        (selected ? '<i>'+icon('levels')+'</i>' : '')+
        (t.favorite ? '<i class="liked">'+icon('heart')+'</i>' : '');
    row.querySelector('b').textContent = t.name;
    row.querySelector('span').textContent = t.artist;
    row.querySelector('img').src = art(t.id);
    row.onclick = () => select(t,true);
    list.appendChild(row);
  }
  if (saved || (active.disabled && (active.id==='before'||active.id==='after'))) {
    const row = Array.from(list.children).find(el=>el.dataset.id===saved) || list.firstChild;
    if (row) row.focus(); else focus('all');
  }
}
function filterFav(on) {
  favorites=on; pressed('all',!on); pressed('favorites',on);
  page=0; renderList();
}
$('all').onclick = () => filterFav(false);
$('favorites').onclick = () => filterFav(true);
$('sort').onclick = () => { sort = 1-sort; text('order',sort?'Artista':'Título'); page=0; renderList(); };
function search(on) {
  $('query').hidden = !on;
  if (!on) $('query').value = '';
  pressed('find',on);
  page=0; renderList(); focus(on?'query':'find');
}
$('find').onclick = () => search($('query').hidden);
$('query').oninput = () => { page=0; renderList(); };
function turn(delta) {
  const n = pageSize();
  page+=delta; renderList();
  const row = delta>0 ? $('tracks').firstChild : $('tracks').lastChild;
  if (row) row.focus();
}
$('before').onclick = () => turn(-1);
$('after').onclick = () => turn(1);
function metadata() {
  text('title',current.name); text('nowTitle',current.name);
  text('artist',current.artist); text('nowArtist',current.artist);
  $('artist').hidden = !current.artist;
  $('cover').src = art(current.id);
  ordinal();
  pressed('favorite',current.favorite);
}
$('favorite').onclick = () => {
  const t=current, was=t.favorite;
  if (account && !online) return toast('Reconecta la PC para guardar favoritas.');
  t.favorite = !was;
  metadata(); renderList();
  if (!account) {
    localFav[t.id] = t.favorite; save('demo.favs',localFav);
  } else {
    const tracks = {};
    const version = t.version = Math.max(Date.now(),t.version+1);
    tracks[t.id] = {favorite:t.favorite,version,name:t.name,artist:t.artist};
    publish(peer => request(peer,'/sync',{tracks}), () => {
      if (t.version===version) { t.favorite=was; metadata(); renderList(); }
    });
  }
};
const audio=createPlayback($('music'),{
  peer:()=>account,toast,dismiss:()=>{ $('toast').hidden=true; },
  progress,state:playState,
  ended:()=>{ if (repeat) { seek(0); play(); } else step(1); }
});
const {play,pause,seek}=audio;
function clock(t) {
  t=Math.floor(t || 0);
  return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
}
const bars = [14,22,18,34,19,40,27,26,48,22,36,30,19,28,25,36,28,22,42,19,25,17,33,20,15]
  .map(h => { const b=document.createElement('i'); b.style.height=h+'px'; $('wave').appendChild(b); return b; });
function progress() {
  const dur = Number.isFinite(audio.duration)?audio.duration:0;
  const at = audio.currentTime || 0, pct = dur ? at/dur : 0;
  text('elapsed',clock(at)); text('duration',clock(dur));
  $('seek').setAttribute('aria-valuenow',Math.floor(at));
  $('seek').setAttribute('aria-valuemax',Math.floor(dur));
  bars.forEach((bar,i)=>bar.classList.toggle('lit',i<=pct*bars.length));
  $('arm').style.transform = 'rotate('+(pct*19)+'deg)';
  follow();
}
function playState() {
  const on = !audio.paused || audio.waiting;
  screen.classList.toggle('playing',!audio.paused);
  $('play').innerHTML = icon(on?'pause':'play');
  $('play').setAttribute('aria-label',audio.waiting?'Cancelar carga':on?'Pausar':'Reproducir');
}
function select(t,start) {
  current=t;
  audio.select(t.id,!!demo(t.id));
  metadata(); renderList(); loadLyrics();
  if (start) play();
}
function step(delta) {
  const list = queue.length ? queue : songs;
  const index = list.indexOf(current);
  if (shuffle && delta>0 && list.length>1) delta=1+Math.floor(Math.random()*(list.length-1));
  const i = index<0 ? 0 : (index+delta+list.length)%list.length;
  page = Math.floor(i/pageSize());
  select(list[i],true);
}
$('play').onclick = () => audio.paused && !audio.waiting ? play() : pause();
$('next').onclick = () => step(1);
$('prev').onclick = () => audio.currentTime>4 ? seek(0) : step(-1);
$('shuffle').onclick = () => { shuffle=!shuffle; pressed('shuffle',shuffle); };
$('repeat').onclick = () => { repeat=!repeat; pressed('repeat',repeat); };
function scrub(on) {
  $('seek').classList.toggle('scrubbing',on);
  if (on) toast('←  10 segundos  →     ·     OK para terminar');
  else $('toast').hidden=true;
}
$('seek').onblur = () => { if ($('seek').classList.contains('scrubbing')) scrub(false); };
$('seek').onclick = e => {
  if (!e.detail) return scrub(!$('seek').classList.contains('scrubbing'));
  const rect=$('seek').getBoundingClientRect();
  seek((e.clientX-rect.left)/rect.width*audio.duration);
};
document.addEventListener('visibilitychange',() => {
  if (document.hidden) pause(); else refresh();
});
// La letra usa el mismo espacio que el vinilo. Los ajustes solo aparecen bajo demanda.
function isTimed() { return !!(sheet && sheet.lines.length && sheet.lines[0].ms>=0); }
// LRCLIB es opcional. Solo sale el título y el artista al pulsar Cambiar.
// Se usa otra petición para no compartir la clave de la PC con terceros.
let lookup = null;
function endLookup() {
  if (lookup) lookup.abort();
  lookup=null;
  $('versions').hidden=true;
  $('verses').hidden=false;
  $('matches').textContent='';
  text('changeLyric','Cambiar · LRCLIB');
}
function parseLyrics(result) {
  const clean=s=>s.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim();
  const lines=[];
  for (const raw of String(result.syncedLyrics || '').split('\n')) {
    const prefix=raw.match(/^(?:\s*\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\])+/);
    if (!prefix) continue;
    const verse=clean(raw.slice(prefix[0].length));
    if (!verse) continue;
    const stamp=/\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
    let m;
    while ((m=stamp.exec(prefix[0]))) {
      const ms=(Number(m[1])*60+Number(m[2]))*1000+Number((m[3] || '').padEnd(3,'0'));
      lines.push({ms,text:verse});
    }
  }
  if (!lines.length) {
    for (const raw of String(result.plainLyrics || '').split('\n')) {
      const text=clean(raw);
      if (text) lines.push({ms:-1,text});
    }
  }
  if (!lines.length || lines.length>1500 || new Blob(lines.map(l=>l.text)).size>262144) return null;
  return lines.sort((a,b) => a.ms-b.ms);
}
function chooseLyrics(lines) {
  if (!account || !online || lookup || pending) return toast('Espera a que termine la sincronización.');
  const id=current.id;
  const prior=sheet;
  const doc={source:'LRCLIB',offset:0,revision:0,instrumental:false,lines,
    version:Math.max(Date.now(),(prior?prior.version:0)+1)};
  lyricToken++;
  endLookup();
  editing=false; sheet=doc;
  drawLyrics(); focus('showLyrics');
  publish(async peer => {
    await request(peer,'/sync/lyrics/'+encodeURIComponent(id),doc,'PUT');
    if (peer===account) {
      stamps[id]={version:doc.version,revision:doc.revision};
      if (id===current.id) toast('Letra guardada en la PC');
    }
  },() => { if (sheet===doc) { sheet=prior; drawLyrics(); } });
}
function showMatches(data) {
  if (!Array.isArray(data)) { text('matchStatus','LRCLIB no está disponible. Inténtalo más tarde.'); return; }
  const distance=result => Math.abs(Number(result.duration || 0)-(audio.duration || 0));
  const candidates=data.filter(r=>r && typeof r.trackName==='string')
    .sort((a,b)=>Number(!!b.syncedLyrics)-Number(!!a.syncedLyrics)||distance(a)-distance(b));
  const box=$('matches');
  for (const result of candidates) {
    const lines=parseLyrics(result);
    if (!lines) continue;
    const button=document.createElement('button');
    button.innerHTML='<b></b><span></span>';
    button.querySelector('b').textContent=[result.trackName,result.artistName,result.albumName].filter(Boolean).join(' · ');
    button.querySelector('span').textContent=(lines[0].ms>=0?'Sincronizada':'Sin tiempos')+
      (result.duration?' · '+clock(Number(result.duration)):'');
    button.onclick=()=>chooseLyrics(lines);
    box.appendChild(button);
    if (box.children.length>=5) break;
  }
  text('matchStatus',box.firstChild?'Pulsa OK para guardar la versión elegida en todos los equipos vinculados.':
    'No hay resultados. Puedes importar un archivo LRC desde Windows o Android.');
  if (box.firstChild) box.firstChild.focus();
}
$('changeLyric').onclick=() => {
  if (!$('versions').hidden) { endLookup(); options(true); return; }
  if (!account || !online) return toast('Vincula la PC para cambiar la letra.');
  if (pending) return toast('Espera a que se guarden los cambios.');
  $('verses').hidden=$('timing').hidden=true;
  $('versions').hidden=false;
  text('changeLyric','Cancelar');
  text('matchStatus','Buscando versiones en LRCLIB…');
  const xhr=lookup=new XMLHttpRequest();
  xhr.open('GET','https://lrclib.net/api/search?track_name='+encodeURIComponent(current.name)+
    (current.artist?'&artist_name='+encodeURIComponent(current.artist):''));
  xhr.responseType='json';
  xhr.timeout=18000;
  xhr.onprogress=e=>{if(e.loaded>4194304) {xhr.abort(); lookup=null; showMatches(null);}};
  xhr.onload=xhr.onerror=xhr.ontimeout=() => {
    if (xhr!==lookup) return;
    lookup=null;
    showMatches(xhr.status===200?xhr.response:null);
  };
  xhr.send();
};
function options(show) {
  if (!show) endLookup();
  $('tools').hidden = !isTimed() && !account;
  editing = show && !$('tools').hidden;
  $('changeLyric').hidden = !editing || !account;
  $('tools').setAttribute('aria-expanded',String(editing));
  $('source').hidden = !editing || !sheet;
  $('timing').hidden = !editing || !isTimed() || !$('versions').hidden;
  if (editing && sheet) text('source',(isTimed()?'Sincronizada · ':'Sin tiempos · ')+sheet.source);
  if (editing && isTimed()) {
    text('offset',(sheet.offset>0?'+':'')+String(sheet.offset/1000).replace('.',',')+' s');
    $('earlier').disabled=sheet.offset<=-30000;
    $('later').disabled=sheet.offset>=30000;
    if (document.activeElement.disabled) focus('offset');
  }
  center();
}
function center() {
  if (!reading || !$('sheet')) return;
  const pos = cursor>=0?cursor:Math.max(0,line);
  const pane = $('sheet'), row = pane.children[pos];
  if (!row) return;
  const y = ($('verses').clientHeight-row.offsetHeight)/2-row.offsetTop;
  pane.style.transform = 'translateY('+Math.round(y)+'px)';
  Array.from(pane.children).forEach((p,i) => {
    p.classList.toggle('active',i===line || (!sheet && !i));
    p.classList.toggle('chosen',i===cursor);
    p.classList.toggle('off',Math.abs(i-pos)>2);
  });
}
function follow() {
  if (!reading || !isTimed()) return;
  const at = audio.currentTime*1000-sheet.offset;
  let lo=0,hi=sheet.lines.length;
  while (lo<hi) {
    const mid=(lo+hi)>>1;
    if (sheet.lines[mid].ms<=at) lo=mid+1; else hi=mid;
  }
  if (line!==lo-1) { line=lo-1; center(); }
}
function jump(i) {
  if (!isTimed() || i<0 || i>=sheet.lines.length) return;
  cursor=-1; clearTimeout(resume);
  seek((sheet.lines[i].ms+sheet.offset)/1000); center();
}
function browse(delta) {
  if (!sheet || !sheet.lines.length) return;
  cursor=clamp((cursor<0?Math.max(0,line):cursor)+delta,0,sheet.lines.length-1);
  center();
  clearTimeout(resume);
  if (isTimed()) resume=setTimeout(() => { cursor=-1; center(); },5000);
}
function drawLyrics(message) {
  clearTimeout(resume);
  cursor=-1; line=-1;
  if (!reading) return;
  const pane=document.createElement('div');
  pane.id='sheet';
  const lines = sheet && sheet.lines.length ? sheet.lines :
    [{text:message || (sheet && sheet.instrumental ? 'Instrumental' : account ?
      'Abre los ajustes de letra para buscar una versión en LRCLIB.' :
      'Vincula la PC para ver las letras de tu biblioteca.')}];
  lines.forEach((l,i) => {
    const p=document.createElement('div');
    p.className='verse'; p.textContent=l.text;
    p.onclick=() => isTimed()?jump(i):browse(i-(cursor<0?0:cursor));
    pane.appendChild(p);
  });
  $('verses').textContent='';
  $('verses').appendChild(pane);
  if (!isTimed()) line=0;
  options(editing); follow(); center();
  if (document.activeElement===document.body || !document.activeElement.getClientRects().length) focus('showLyrics');
}
async function loadLyrics() {
  endLookup();
  editing=false;
  const ticket = ++lyricToken, id=current.id;
  sheet=null;
  if (account && stamps[id]) {
    drawLyrics('Cargando letra…');
    try {
      const doc = await request(account,'/sync/lyrics/'+encodeURIComponent(id));
      if (ticket!==lyricToken) return;
      sheet=doc; drawLyrics();
    } catch (_) { if (ticket===lyricToken) drawLyrics('No se pudo leer la letra de la PC.'); }
  } else {
    if (id==='demo1') sheet={source:'Ejemplo',lines:sampleLines,offset:read('sampleOffset',0),version:0};
    drawLyrics();
  }
}
function adjust(delta) {
  if (!isTimed()) return;
  if (sheet.version && !online) return toast('Reconecta la PC para guardar el ajuste.');
  const id=current.id, prior=sheet;
  const offset=clamp(delta===0?0:sheet.offset+delta,-30000,30000);
  if (offset===sheet.offset) return;
  sheet=Object.assign({},sheet,{offset});
  options(true); follow();
  if (!sheet.version) return save('sampleOffset',offset);
  const doc=sheet;
  doc.version=Math.max(Date.now(),prior.version+1);
  publish(async peer => {
    await request(peer,'/sync/lyrics/'+encodeURIComponent(id),doc,'PUT');
    if (peer===account) stamps[id]={version:doc.version,revision:doc.revision};
  },() => {
    if (doc===sheet) { sheet=prior; options(editing); follow(); }
  });
}
function lyrics(on) {
  if (on && !$('settings').hidden) settings(false);
  reading=on; editing=false;
  $('home').hidden=$('normalNav').hidden=on;
  $('lyricView').hidden=$('readingNav').hidden=!on;
  pressed('showLyrics',on);
  $('showLyrics').setAttribute('aria-label',on?'Ocultar letra':'Mostrar letra');
  if (on) drawLyrics(); else { clearTimeout(resume); options(false); }
  focus('showLyrics');
}
$('tools').onclick=() => options(!editing);
$('earlier').onclick=() => adjust(-500);
$('later').onclick=() => adjust(500);
$('offset').onclick=() => adjust(0);
$('showLyrics').onclick=() => lyrics(!reading);
$('closeLyrics').onclick=() => lyrics(false);
$('verses').addEventListener('wheel',e => { e.preventDefault(); browse(Math.sign(e.deltaY)); },{passive:false});
// Rutas explícitas para el mando. También funcionan el puntero y los botones multimedia.
function move(key) {
  const active=document.activeElement, id=active.id;
  const dx=key===37?-1:key===39?1:0, dy=key===38?-1:key===40?1:0;
  const list=$('tracks'), rows=Array.from(list.children);
  const pick=(items,index) => {
    const el=items[index];
    if (el && !el.disabled) el.focus();
  };
  const footer=['repeat','prev','play','next','shuffle','seek','showLyrics'];
  const filters=['all','favorites','sort','find'];
  const idx=footer.indexOf(id);
  const topRow=() => {
    const row=list.querySelector('.selected') || list.firstChild || $('all');
    row.focus();
  };
  if (idx>=0) {
    if (id==='seek' && dx && active.classList.contains('scrubbing')) return seek(audio.currentTime+dx*10);
    if (dx) focus(footer[clamp(idx+dx,0,footer.length-1)]);
    else if (dy<0) {
      if (reading) {
        if (!$('versions').hidden) focus('changeLyric');
        else if (editing && isTimed()) focus('offset');
        else if (id==='showLyrics') focus(!$('tools').hidden?'tools':'closeLyrics');
        else focus('verses');
      } else if (idx<2) focus('favorite');
      else if (!$('settings').hidden) focus(account && idx>3?'forget':'connect');
      else topRow();
    }
    return;
  }
  if (reading) {
    const nav=['changeLyric','tools','closeLyrics'].filter(name=>!$(name).hidden);
    if (!$('versions').hidden) {
      const choices=Array.from($('matches').children);
      const i=choices.indexOf(active);
      if ((i<=0 && dy<0) || dx) focus('changeLyric');
      else if (dy && i+dy<choices.length) pick(choices,i+dy);
      return;
    }
    if (nav.includes(id)) {
      if (dx) pick(nav.map($),nav.indexOf(id)+dx);
      else if (dy>0) focus(editing && isTimed()?'offset':'verses');
    } else if (id==='verses') {
      const here=cursor<0?Math.max(0,line):cursor;
      if (dx) focus(dx>0 && !$('tools').hidden?'tools':'play');
      else if (dy<0 && !here) focus(!$('tools').hidden?'tools':'closeLyrics');
      else if (dy>0 && (!sheet || here>=sheet.lines.length-1)) focus(editing && isTimed()?'offset':'play');
      else browse(dy);
    } else {
      const buttons=['earlier','offset','later'];
      if (dx) pick(buttons.map($),buttons.indexOf(id)+dx);
      else focus(dy<0?'tools':'play');
    }
    return;
  }
  const settingsOpen=!$('settings').hidden;
  if (id==='libraryTab'||id==='connectView') {
    if (dx) focus(dx>0?'connectView':'libraryTab');
    else if (dy>0) focus(settingsOpen?'address':id==='libraryTab'?'all':'find');
  } else if (id==='favorite') {
    if (dy) focus(dy<0?'libraryTab':'repeat');
    else if (dx>0) { if (settingsOpen) focus('connect'); else topRow(); }
  } else if (settingsOpen) {
    if (id==='connect'||id==='forget') {
      if (dy) focus(dy<0?'code':'showLyrics');
      else focus(dx>0 && account?'forget':id==='connect' && dx<0?'favorite':'connect');
    } else if (dy) focus(id==='address'?(dy>0?'code':'connectView'):(dy>0?'connect':'address'));
  } else if (filters.includes(id)) {
    const i=filters.indexOf(id);
    if (dx) focus(i+dx<0?'favorite':filters[Math.min(i+dx,3)]);
    else if (dy<0) focus(i<2?'libraryTab':'connectView');
    else if (!$('query').hidden) focus('query');
    else if (rows.length) pick(rows,0); else focus('play');
  } else if (id==='query') {
    if (dy<0) focus('find'); else if (dy>0 && rows.length) pick(rows,0);
  } else if (active.dataset.id) {
    const i=rows.indexOf(active);
    if (dx<0) focus('favorite');
    else if (dx>0 && !$('after').disabled) turn(1);
    else if (i===0 && dy<0) focus($('query').hidden?'all':'query');
    else if (i===rows.length-1 && dy>0) focus($('pages').hidden?'showLyrics':$('after').disabled?'before':'after');
    else pick(rows,i+dy);
  } else if (id==='after'||id==='before') {
    if (dx) pick([$('before'),$('after')],dx>0?1:0);
    else if (dy<0) pick(rows,rows.length-1); else focus('showLyrics');
  } else focus('play');
}
let exitTime=0;
function back(fromRemote) {
  if ($('seek').classList.contains('scrubbing')) scrub(false);
  else if (!$('versions').hidden) { endLookup(); options(true); focus('changeLyric'); }
  else if (editing) { options(false); focus('tools'); }
  else if (reading) lyrics(false);
  else if (!$('settings').hidden) { settings(false); focus('connectView'); }
  else if (!$('query').hidden) search(false);
  else if (window.webOS && typeof window.webOS.platformBack==='function') window.webOS.platformBack();
  else if (fromRemote) {
    if (Date.now()-exitTime<3000) window.close();
    else { exitTime=Date.now(); toast('Pulsa Atrás otra vez para salir'); }
  }
  else focus('play');
}
document.addEventListener('keydown',e => {
  const key=e.keyCode, el=document.activeElement, input=el.tagName==='INPUT';
  if (key===461 || key===27) back(key===461);
  else if (input && (key===37 || key===39)) return;
  else if (key>=37 && key<=40) move(key);
  else if (key===13) {
    if (!e.repeat) {
      if (el.id==='verses') jump(cursor<0?line:cursor);
      else if (el.id==='query') { if ($('tracks').firstChild) $('tracks').firstChild.focus(); else focus('find'); }
      else if (el.id==='address') focus('code');
      else if (el.id==='code') focus('connect');
      else el.click();
    }
  } else if (input) return;
  else if (key===415) play();
  else if (key===19) pause();
  else if (key===413) { pause(); seek(0); }
  else if (key===412 || key===417) seek(audio.currentTime+(key===417?10:-10));
  else if (key===32 || key===179) $('play').click();
  else if (key===176 || key===177) step(key===176?1:-1);
  else return;
  e.preventDefault();
});
pressed('shuffle',false); pressed('repeat',false);
select(current,false);
focus('play');
const saved=read('pc',null);
if (saved && typeof saved.host==='string' && endpoint(saved.host)===saved.host && /^[0-9a-f]{12}$/.test(saved.code)) {
  account=saved;
  $('address').value=saved.host; $('code').value=saved.code;
  pair();
}
setInterval(refresh,15000);
}());
