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
const validWave = wave => Array.isArray(wave) && wave.length===34 &&
  wave.every(level=>Number.isInteger(level) && level>=10 && level<=100);
const covers = new Map();
let coverRequest = null;
const art = id => demo(id) ? id+'.jpg' : covers.get(id) || 'disc.svg';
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
const listening=createHistory(read,save);
const localFav = read('demo.favs',{});
const samples = () => demos.map(d => Object.assign({},d,{favorite:!!localFav[d.id],version:0}));
let songs = samples(), current = songs[0], queue = [], page = 0, sort = 0, favorites = false;
let visible = [], manualIds = null, panel='player', queueStart=0, moving=null, drag=null, resumeId='';
const queueWindow=5;
const panels={playerTab:'player',libraryTab:'library',queueTab:'queueView',styleTab:'styleView',statsTab:'statsView',connectView:'settings'};
const tabs=Object.keys(panels);
const styles=window.SurcoStyle;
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
// Comprueba el identificador persistente antes de enviar una clave guardada.
// El televisor puede resolver el nombre .local de la PC cuando cambia su IPv4.
// Nunca se prueban direcciones sucesivas de la subred.
const verified=new WeakMap();
const validServer=id=>typeof id==='string' && /^[0-9a-f]{32}$/.test(id);
const localName=name=>typeof name==='string' &&
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i.test(name) ? name.toLowerCase() : '';
async function jsonRequest(host,path,body,method,key,timeout=12000) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try {
    const headers={};
    if (key) headers['X-Surco-Key']=key;
    if (body) headers['Content-Type']='application/json';
    const r=await fetch(host+path,{method:method || (body?'POST':'GET'),headers,
      redirect:'error',credentials:'omit',cache:'no-store',signal:controller.signal,
      body:body ? JSON.stringify(body) : undefined});
    if (r.status===401 || r.status===403) throw Error('Revisa la clave de conexión.');
    if (!r.ok) throw Error('No se pudo completar la solicitud en la PC.');
    return await r.json();
  } catch (e) {
    if (e.name==='Error') throw e;
    throw Error('Sin conexión. Revisa la dirección y la red de la PC.');
  } finally { clearTimeout(timer); }
}
async function locate(peer) {
  const probe=async host=>{
    try {
      // Si webOS ofrece Web Crypto, exige también una prueba nueva de la clave.
      // Sin esta API solo permite la misma dirección introducida por el usuario.
      const nonce=crypto.subtle ? Array.from(crypto.getRandomValues(new Uint8Array(16)),
        n=>n.toString(16).padStart(2,'0')).join('') : '';
      if (!nonce && host!==peer.host) return null;
      const info=await jsonRequest(host,'/discover'+(nonce?'?nonce='+nonce:''),null,'GET',null,2500);
      if (!info || info.name!=='Surco' || info.serverId!==peer.serverId) return null;
      if (nonce) {
        if (info.nonce!==nonce || !/^[0-9a-f]{64}$/.test(info.proof)) return null;
        const encoder=new TextEncoder();
        const key=await crypto.subtle.importKey('raw',encoder.encode(peer.code),
          {name:'HMAC',hash:'SHA-256'},false,['verify']);
        const bytes=Uint8Array.from(info.proof.match(/../g),part=>parseInt(part,16));
        const msg=encoder.encode('SURCO/1 '+nonce+' '+info.ip+' '+info.port);
        if (!await crypto.subtle.verify('HMAC',key,bytes,msg)) return null;
        const reported=endpoint(String(info.ip)+':'+info.port);
        if (!reported || (endpoint(host) && reported!==host)) return null;
      }
      return info;
    } catch (_) { /* La IP anterior puede estar en uso o ya no responder. */ }
    return null;
  };
  if (await probe(peer.host)) return;
  const name=localName(peer.hostname);
  if (name && crypto.subtle) {
    const port=peer.host.split(':').pop();
    const match=await probe('http://'+name+':'+port);
    if (match) {
      const host=endpoint(String(match.ip)+':'+port);
      if (host && await probe(host)) {
        peer.host=host;
        if (peer===account) {
          $('address').value=host;
          save('pc',peer);
        }
        return;
      }
    }
  }
  throw Error('No se encontró tu PC. Revisa la red o escribe su nueva IP.');
}
async function verifyPeer(peer) {
  if (!validServer(peer.serverId)) return;
  const last=verified.get(peer);
  if (last && last.check) return last.check;
  if (last && performance.now()-last.at<2500) return;
  const check=locate(peer);
  verified.set(peer,{check});
  try {
    await check;
    verified.set(peer,{at:performance.now()});
  } catch (e) {
    verified.delete(peer);
    throw e;
  }
}
async function request(peer,path,body,method) {
  const token=epoch;
  await verifyPeer(peer);
  if (token!==epoch) throw Error('La conexión cambió.');
  return jsonRequest(peer.host,path,body,method,peer.code);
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
  const next = Object.keys(data.tracks).filter(id=>/^[a-z0-9_-]{1,100}$/i.test(id) && id!=='__proto__').map(id => {
    const d = demo(id) || {}, t = data.tracks[id];
    return {id,name:t.name || d.name || id,artist:t.artist || d.artist || '',genre:t.genre || '',
      version:t.version,favorite:t.favorite,wave:validWave(t.wave)?t.wave:undefined};
  });
  const before = JSON.stringify(songs);
  if (JSON.stringify(next)!==before) songs = next.length ? next : samples();
  const old = stamps[current.id];
  stamps = data.lyrics || {};
  if (resumeId && byId(resumeId) && audio.paused && !audio.waiting && !audio.currentTime) {
    const next=byId(resumeId);
    resumeId='';
    select(next,false);
  } else if (!byId(current.id)) select(songs[0],false);
  else {
    current = byId(current.id);
    if (JSON.stringify(old)!==JSON.stringify(stamps[current.id]) ||
        (!sheet && stamps[current.id])) loadLyrics();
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
  if (account && account.code===code && validServer(account.serverId)) {
    peer.serverId=account.serverId;
    peer.hostname=localName(account.hostname);
  }
  $('connect').setAttribute('aria-busy','true');
  connection('busy','Conectando con Surco…');
  try {
    const health = await request(peer,'/health');
    if (ticket!==epoch) return;
    if (health.tv!==1 || health.name!=='Surco') throw Error('Abre Surco 1.6 o posterior en la PC.');
    if (peer.serverId && peer.serverId!==health.serverId) throw Error('Se encontró otra PC. Revisa la vinculación.');
    if (validServer(health.serverId)) {
      peer.serverId=health.serverId;
      peer.hostname=localName(health.hostname);
      peer.stats=health.stats===1;
      verified.set(peer,{at:performance.now()});
    }
    const data = await request(peer,'/sync',{tracks:{},waves:true});
    if (ticket!==epoch) return;
    const changed = account && (code!==account.code ||
      (peer.host!==account.host && (!peer.serverId || peer.serverId!==account.serverId)));
    peer.stream = health.tvStream===1;
    peer.covers = health.tvCover===1;
    if (changed || !account) { clearCovers(); clearQueue(); }
    account = peer;
    save('pc',peer);
    $('address').value=peer.host;
    listening.linked(peer);
    listening.sync(peer,request);
    if (changed) { stamps = {}; select(samples()[0],false); }
    connection('online','PC conectada');
    applyCatalog(data);
    updateCover();
    if (panel==='settings') showPanel('library');
    toast('Biblioteca sincronizada');
  } catch (e) {
    if (ticket===epoch) { connection('',e.message); listening.offline(); }
  } finally { if (ticket===epoch) $('connect').removeAttribute('aria-busy'); }
}
async function refresh() {
  if (!account || polling || pending || moving || drag || !$('versions').hidden || document.hidden || panel==='settings' || $('connect').hasAttribute('aria-busy')) return;
  const ticket = epoch, before=generation;
  polling = true;
  try {
    const data = await request(account,'/sync',{tracks:{},waves:true});
    if (ticket!==epoch || before!==generation || pending || moving || drag || !$('versions').hidden) return;
    connection('online','PC conectada');
    applyCatalog(data);
    listening.sync(account,request);
  } catch (e) {
    if (ticket===epoch) { connection('',e.message); listening.offline(); }
  }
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
function showPanel(next) {
  finishMove(true);
  cancelDrag();
  panel=next;
  screen.dataset.view=panel;
  for (const id of Object.keys(panels)) {
    const selected=panels[id]===panel;
    $(panels[id]).hidden=id==='playerTab'?panel==='statsView':!selected;
    pressed(id,selected);
  }
  if (next==='player') focus('play');
  else if (next==='settings') focus(account?'connect':'address');
  else if (next==='statsView') {
    listening.render(); focus('statsScope'); refresh();
  }
  else if (next==='queueView') revealQueue(queue.indexOf(current));
  else if (next==='styleView') { renderStyles(); $('styleOptions').firstElementChild.focus(); }
  else focus('libraryTab');
}
for (const id of Object.keys(panels)) $(id).onclick=()=>{
  showPanel(panels[id]);
  if (id==='libraryTab') focus('all');
};
$('nowPanel').onclick=$('toPlayer').onclick=()=>{
  if (reading) lyrics(false);
  showPanel('player');
};
$('openQueue').onclick=()=>showPanel('queueView');
$('statsScope').onclick=e=>listening.cycle(e.target===$('statsScope').firstElementChild?-1:1);
$('connect').onclick = pair;
$('forget').onclick = () => {
  epoch++;
  account = null;
  listening.linked(null);
  save('pc',null);
  $('address').value = $('code').value = '';
  $('connect').removeAttribute('aria-busy');
  connection('','PC desvinculada');
  clearCovers(); clearQueue();
  stamps = {}; songs = samples();
  select(songs[0],false); focus('address');
};
// Una página tiene cinco filas. La búsqueda usa una fila para el teclado.
function normalize(value) { return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
function pageSize() { return $('query').hidden ? 5 : 4; }
function ordinal() {
  const list = queue.includes(current) ? queue : songs;
  text('ordinal',(list.indexOf(current)+1)+' / '+list.length);
  // En aleatorio no se anuncia una pista distinta de la que se elegirá al saltar.
  const same=repeat || list.length===1;
  const random=shuffle && !same;
  const t=same?current:list[(list.indexOf(current)+1)%list.length];
  text('nextLabel',same?'Repetir canción':'A continuación');
  text('nextTitle',random?'Aleatorio':t.name);
  const image=$('nextImage'), url=art(t.id);
  image.hidden=random;
  $('nextUp').querySelector('i').hidden=!random;
  if (!random && image.getAttribute('src')!==url) image.src=url;
}
function renderList() {
  const active = document.activeElement, saved = active.dataset.id;
  const term = normalize($('query').value.trim());
  visible = songs.filter(t => (!favorites || t.favorite) && normalize(t.name+' '+t.artist).includes(term));
  visible.sort((a,b) => (sort ? a.artist.localeCompare(b.artist,'es') : 0) || a.name.localeCompare(b.name,'es'));
  // Al editar la cola, su orden deja de depender de las búsquedas y de las favoritas.
  if (manualIds) {
    const available=new Map(songs.map(t=>[t.id,t]));
    queue=manualIds.map(id=>available.get(id)).filter(Boolean);
  } else queue=(visible.length?visible:songs).slice();
  if (!queue.includes(current)) queue.unshift(current);
  if (panel==='queueView' && !drag && !moving) renderQueue();
  ordinal();
  const n = pageSize(), count = Math.max(1,Math.ceil(visible.length/n));
  page = clamp(page,0,count-1);
  text('page',(page+1)+' / '+count);
  text('total',visible.length+' '+(visible.length===1?'pista':'pistas'));
  $('noTracks').hidden = !!visible.length;
  $('pages').hidden = count<=1;
  $('library').classList.toggle('paged',count>1);
  $('before').disabled = !page;
  $('after').disabled = page===count-1;
  const list = $('tracks');
  list.textContent = '';
  for (const t of visible.slice(page*n,page*n+n)) {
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

// La TV persiste solo los identificadores. El catálogo de la PC y los
// archivos de la biblioteca no se modifican al quitar pistas de la cola.
const queueRows=$('queueRows');
const queuePage=i=>Math.floor(Math.max(i,0)/queueWindow)*queueWindow;
function clearQueue() {
  manualIds=null;
  resumeId='';
  queueStart=0;
  save('queue',null);
  save('queueCurrent',null);
}
function commitQueue() {
  manualIds=queue.map(t=>t.id);
  save('queue',manualIds);
  save('queueCurrent',current.id);
  ordinal();
}
function queueFocus(index,col=0) {
  const row=queueRows.children[index-queueStart];
  if (!row) return;
  const btn=row.children[col];
  (btn && !btn.disabled ? btn : row.firstElementChild).focus({preventScroll:true});
}
function renderQueue(index,column) {
  const active=document.activeElement;
  const prior=active.closest('.qRow');
  if (prior && index===undefined && !drag) {
    index=queue.findIndex(t=>t.id===prior.dataset.track);
    column=Array.from(prior.children).indexOf(active);
  }
  const last=Math.max(0,queue.length-1);
  if (index!==undefined) {
    index=clamp(index,0,last);
    queueStart=queuePage(index);
  } else queueStart=Math.min(queueStart,queuePage(last));
  queueRows.textContent='';
  text('queueHelp',moving?'↑ ↓ para mover · OK para guardar · Atrás para cancelar':
    'Mueve con ☰ o arrastra. Desliza a un lado para quitar.');
  for (const [i,t] of queue.slice(queueStart,queueStart+queueWindow).entries()) {
    const row=document.createElement('div');
    const selected=t.id===current.id;
    const picked=!!moving && t.id===moving.id;
    row.className='qRow'+(picked?' moving':'');
    row.dataset.track=t.id;
    row.innerHTML='<button class="track"><img alt=""><div><b></b><span></span></div></button>'+
      '<button class="qHandle"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'+
      '<path d="M5 8h14M5 12h14M5 16h14"/></svg></button><button class="qDelete">'+icon('close')+'</button>';
    const [song,handle,remove]=row.children;
    song.classList.toggle('selected',selected);
    song.setAttribute('aria-current',String(selected));
    song.querySelector('img').src=art(t.id);
    song.querySelector('b').textContent=t.name;
    song.querySelector('span').textContent=(queueStart+i+1)+' · '+(selected?'Pista actual':t.artist || 'Sin artista');
    handle.setAttribute('aria-label',(picked?'Guardar posición de ':'Mover ')+t.name);
    handle.setAttribute('aria-pressed',String(picked));
    remove.setAttribute('aria-label','Quitar de la cola '+t.name);
    remove.disabled=selected;
    song.onclick=()=>select(t,true);
    handle.onclick=()=>{
      if (moving) return finishMove(moving.id!==t.id);
      moving={id:t.id,original:queue.slice()};
      renderQueue(queue.indexOf(t),1);
    };
    remove.onclick=()=>removeFromQueue(t.id);
    queueRows.appendChild(row);
  }
  const end=Math.min(queue.length,queueStart+queueWindow);
  text('queueCount',(queueStart+1)+' – '+end+' de '+queue.length);
  $('qBefore').disabled=queueStart===0 || !!moving;
  $('qAfter').disabled=end>=queue.length || !!moving;
  $('qBefore').hidden=$('qAfter').hidden=queue.length<=queueWindow;
  if (index!==undefined) queueFocus(index,column);
}
function revealQueue(index) {
  renderQueue(clamp(index,0,queue.length-1),0);
}
function finishMove(cancel) {
  if (!moving) return;
  const {id,original}=moving;
  moving=null;
  if (cancel) queue=original;
  else commitQueue();
  renderQueue(queue.findIndex(t=>t.id===id),1);
}
function moveInQueue(from,to) {
  if (from<0 || to<0 || to>=queue.length || from===to) return;
  queue.splice(to,0,queue.splice(from,1)[0]);
  if (!moving) commitQueue();
  renderQueue(to,1);
}
function removeFromQueue(id) {
  finishMove(true);
  const index=queue.findIndex(t=>t.id===id);
  if (index<0) return;
  if (id===current.id) return toast('Cambia de canción para quitar la pista actual.');
  queue.splice(index,1);
  commitQueue();
  renderQueue(Math.min(index,queue.length-1),0);
  toast('Pista quitada de la cola');
}
$('qBefore').onclick=()=>revealQueue(queueStart-queueWindow);
$('qAfter').onclick=()=>revealQueue(queueStart+queueWindow);
$('queueReset').onclick=()=>{
  finishMove(true);
  clearQueue(); renderList(); revealQueue(queue.indexOf(current));
  toast('Cola restablecida según la biblioteca');
};

// Captura en el contenedor: los botones pueden cambiar de página durante
// el arrastre. El catálogo se aplaza hasta confirmar o cancelar el gesto.
function clearDragMarks() {
  for (const row of queueRows.children) {
    delete row.dataset.target;
    row.classList.remove('lifted','swiping');
    row.style.transform='';
  }
}
function cancelDrag() {
  if (!drag) return;
  clearTimeout(drag.timer);
  const restore=drag.start;
  drag=null;
  clearDragMarks();
  if (queueStart!==restore) { queueStart=restore; renderQueue(); }
}
function markDrag() {
  const row=queueRows.children[drag.from-queueStart];
  if (row) row.classList.add('lifted');
  for (const [i,btn] of Array.from(queueRows.children).entries()) {
    if (drag.to===queueStart+i && drag.to!==drag.from)
      btn.dataset.target=drag.to<drag.from?'up':'down';
    else delete btn.dataset.target;
  }
}
function edgeScroll(delta) {
  if (drag.edge===delta) return;
  clearTimeout(drag.timer);
  drag.edge=delta;
  if (!delta) return;
  const currentDrag=drag;
  const scroll=()=>{
    if (drag!==currentDrag) return;
    const next=queueStart+delta*queueWindow;
    if (next<0 || next>=queue.length) return;
    queueStart=next;
    renderQueue();
    drag.to=delta<0 ? next : Math.min(next+queueWindow,queue.length)-1;
    markDrag();
    drag.timer=setTimeout(scroll,680);
  };
  drag.timer=setTimeout(scroll,600);
}
let suppressQueueClick=false;
queueRows.addEventListener('click',e=>{
  if (!suppressQueueClick || !e.detail) return;
  e.preventDefault(); e.stopPropagation();
},true);
queueRows.ondragstart=queueRows.oncontextmenu=e=>e.preventDefault();
queueRows.onpointerdown=e=>{
  const row=e.target.closest('.qRow');
  if (drag || moving || !row || e.button!==0 || e.target.closest('.qDelete')) return;
  const from=queue.findIndex(t=>t.id===row.dataset.track);
  drag={id:e.pointerId,from,to:from,start:queueStart,x:e.clientX,y:e.clientY};
  suppressQueueClick=false;
};
queueRows.onpointermove=e=>{
  if (!drag || drag.id!==e.pointerId) return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  const rect=queueRows.getBoundingClientRect();
  const scale=screen.getBoundingClientRect().width/1920;
  if (!drag.axis) {
    if (Math.hypot(dx,dy)<12*scale) return;
    drag.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';
    queueRows.setPointerCapture(e.pointerId);
  }
  if (drag.axis==='x') {
    const row=queueRows.children[drag.from-queueStart];
    row.style.transform='translateX('+clamp(dx/scale,-100,100)+'px)';
    row.classList.toggle('swiping',Math.abs(dx)>100*scale);
  } else {
    const count=queueRows.children.length;
    const pos=clamp(Math.floor((e.clientY-rect.top)*count/rect.height),0,count-1);
    drag.to=queueStart+pos;
    markDrag();
    edgeScroll(e.clientY<rect.top+20*scale?-1:e.clientY>rect.bottom-20*scale?1:0);
  }
};
window.addEventListener('pointerup',e=>{
  if (!drag || drag.id!==e.pointerId) return;
  const {axis,x,from,to}=drag;
  clearTimeout(drag.timer);
  drag=null;
  if (!axis) return;
  suppressQueueClick=true;
  setTimeout(()=>{suppressQueueClick=false;},0);
  clearDragMarks();
  if (axis==='x' && Math.abs(e.clientX-x)>100*screen.getBoundingClientRect().width/1920) {
    removeFromQueue(queue[from].id);
  } else if (axis==='y') moveInQueue(from,to);
});
window.addEventListener('pointercancel',cancelDrag);
queueRows.onlostpointercapture=e=>{
  if (e.target===queueRows && drag && e.pointerId===drag.id) cancelDrag();
};
window.addEventListener('blur',cancelDrag);

// La portada se recibe con la misma clave que el catálogo. La URL local que
// se comparte con el tocadiscos no contiene ni la clave ni la IP del usuario.
function clearCovers() {
  if (coverRequest) coverRequest.abort();
  coverRequest=null;
  for (const url of covers.values()) if (url) URL.revokeObjectURL(url);
  covers.clear();
}
function paintCover() {
  const cover=art(current.id);
  if ($('cover').getAttribute('src')!==cover) $('cover').src=cover;
  if ($('featureCover').getAttribute('src')!==cover) $('featureCover').src=cover;
  styles.update({cover,playing:!audio.paused});
  for (const img of document.querySelectorAll('[data-id] img,[data-track] img')) {
    const row=img.closest('[data-id],[data-track]');
    const url=art(row.dataset.id || row.dataset.track);
    if (url!==img.getAttribute('src')) img.src=url;
  }
}
async function updateCover() {
  const id=current.id;
  paintCover();
  if (coverRequest && coverRequest.track===id) return;
  if (coverRequest) { coverRequest.abort(); coverRequest=null; }
  if (demo(id) || !account || !account.covers || !online || covers.has(id)) return;
  const peer=account;
  try { await verifyPeer(peer); } catch (_) { return; }
  if (peer!==account || id!==current.id || coverRequest || covers.has(id)) return;
  const xhr=coverRequest=new XMLHttpRequest();
  xhr.track=id;
  xhr.open('GET',account.host+'/tv/cover/'+encodeURIComponent(id));
  xhr.setRequestHeader('X-Surco-Key',account.code);
  xhr.responseType='blob';
  xhr.timeout=12000;
  xhr.onprogress=e=>{ if (e.loaded>4*1024*1024) xhr.abort(); };
  xhr.onloadend=()=>{
    if (coverRequest!==xhr) return;
    coverRequest=null;
    if (current.id!==id) return;
    const img=xhr.response;
    if (xhr.status===200 && img && img.size && img.size<=4*1024*1024 && /^(image\/jpeg|image\/png)$/.test(img.type)) {
      try { covers.set(id,URL.createObjectURL(img)); }
      catch (_) { covers.set(id,null); }
    } else if (xhr.status===404) covers.set(id,null);
    if (covers.size>5) {
      const first=covers.keys().next().value;
      if (covers.get(first)) URL.revokeObjectURL(covers.get(first));
      covers.delete(first);
    }
    paintCover();
  };
  xhr.send();
}

// El mismo panel sirve para el puntero, las flechas del mando y la pulsación larga.
function renderStyles() {
  const prefs=styles.settings();
  for (const button of $('styleOptions').children) {
    const key=button.dataset.style, choices=styles.catalog[key];
    const field=button.querySelector('strong');
    button.disabled=prefs.player!=='turntable' && ['base','vinyl','label'].includes(key);
    if (choices) {
      const value=choices.find(pair=>pair[0]===prefs[key]) || choices[0];
      field.querySelector('span').textContent=value[1];
    } else button.setAttribute('aria-checked',String(prefs[key]));
  }
}
function changeStyle(button,direction) {
  const key=button.dataset.style, value=styles.settings()[key], choices=styles.catalog[key];
  if (choices) {
    const i=choices.findIndex(pair=>pair[0]===value);
    styles.set({[key]:choices[(i+direction+choices.length)%choices.length][0]});
  } else styles.set({[key]:!value});
  renderStyles();
}
for (const button of $('styleOptions').children) {
  const field=document.createElement('strong');
  if (styles.catalog[button.dataset.style]) {
    field.innerHTML='<em aria-hidden="true">‹</em><span></span><em aria-hidden="true">›</em>';
  }
  button.appendChild(field);
  button.onclick=e=>changeStyle(button,e.target===field.firstChild?-1:1);
}
$('styleReset').onclick=()=>{ styles.reset(); renderStyles(); };

function deckGestures() {
  const deck=$('deck');
  let pointer=null, timer;
  function clear() { clearTimeout(timer); pointer=null; }
  deck.oncontextmenu=e=>e.preventDefault();
  deck.ondragstart=e=>e.preventDefault();
  deck.onpointerdown=e=>{
    if (e.button!==0 || pointer) return;
    e.preventDefault();
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY};
    deck.setPointerCapture(e.pointerId);
    timer=setTimeout(()=>{
      clear();
      if (!reading) showPanel('styleView');
    },550);
  };
  deck.onpointermove=e=>{
    if (!pointer || pointer.id!==e.pointerId) return;
    if (Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>12) clearTimeout(timer);
  };
  deck.onpointerup=e=>{
    if (!pointer || pointer.id!==e.pointerId) return;
    const dx=e.clientX-pointer.x, dy=e.clientY-pointer.y;
    clear();
    if (Math.abs(dx)>deck.getBoundingClientRect().width*.14 && Math.abs(dx)>1.5*Math.abs(dy)) step(dx<0?1:-1);
  };
  deck.onpointercancel=deck.onlostpointercapture=clear;
  window.addEventListener('blur',clear);
}
deckGestures();

// El servidor anterior no enviaba amplitudes. Conservar el perfil original de
// Surco TV en ese caso, sin descargar el audio dos veces para dibujar la onda.
const legacyWave=[14,22,18,34,19,40,27,26,48,22,36,30,19,28,25,36,28,22,42,19,25,17,33,20,15];
const fallbackWave=Array.from({length:34},(_,i)=>legacyWave[Math.round(i*24/33)]*2);
const wave=$('wave');
let decodedWave=null;
const bars=Array.from({length:34},(_,i)=>{
  const bar=document.createElement('i');
  bar.style.setProperty('--index',i);
  wave.appendChild(bar);
  return bar;
});
function drawWave() {
  const levels=current.wave || (demo(current.id) && sampleWaves[current.id]) || decodedWave || fallbackWave;
  bars.forEach((bar,i)=>{bar.style.height=levels[i]+'%';});
}
function metadata() {
  text('title',current.name); text('nowTitle',current.name);
  $('title').classList.toggle('compact',current.name.length>9);
  $('title').classList.toggle('long',current.name.length>15);
  text('artist',current.artist); text('nowArtist',current.artist);
  $('artist').hidden = !current.artist;
  drawWave();
  updateCover();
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
    if (t.genre) tracks[t.id].genre=t.genre;
    publish(peer => request(peer,'/sync',{tracks}), () => {
      if (t.version===version) { t.favorite=was; metadata(); renderList(); }
    });
  }
};
const audio=createPlayback($('music'),{
  peer:()=>account,verifyPeer,toast,dismiss:()=>{ $('toast').hidden=true; },
  decoded:buffer=>{
    if (current.wave || demo(current.id) || !buffer.copyFromChannel) return;
    // No duplicar todo el PCM en televisores con poca memoria.
    decodedWave=measureWave(buffer.length,buffer.sampleRate,(samples,start)=>buffer.copyFromChannel(samples,0,start));
    drawWave();
  },
  progress,state:playState,
  ended:()=>{
    if (repeat) { listening.finish(current,audio,false); seek(0); play(); }
    else step(1,true);
  }
});
const {play,pause}=audio;
function seek(position) {
  listening.sample(current,audio);
  listening.discontinuity();
  audio.seek(position);
}
function clock(t) {
  t=Math.floor(t || 0);
  return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
}
function progress() {
  listening.sample(current,audio);
  const dur = Number.isFinite(audio.duration)?audio.duration:0;
  const at = audio.currentTime || 0, pct = dur ? at/dur : 0;
  text('elapsed',clock(at)); text('duration',clock(dur));
  $('seek').setAttribute('aria-valuenow',Math.floor(at));
  $('seek').setAttribute('aria-valuemax',Math.floor(dur));
  $('seek').setAttribute('aria-valuetext',clock(at)+' de '+clock(dur));
  wave.style.setProperty('--played',clamp(pct,0,1)*bars.length);
  const arm=$('arm');
  if (arm) arm.style.transform = 'rotate('+(pct*19)+'deg)';
  follow();
}
function playState() {
  listening.sample(current,audio);
  const on = !audio.paused || audio.waiting;
  screen.classList.toggle('playing',!audio.paused);
  styles.update({cover:art(current.id),playing:!audio.paused});
  $('play').innerHTML = icon(on?'pause':'play');
  $('play').setAttribute('aria-label',audio.waiting?'Cancelar carga':on?'Pausar':'Reproducir');
}
function select(t,start,natural=false) {
  listening.finish(current,audio,!!start && !natural && current.id!==t.id);
  finishMove(true);
  cancelDrag();
  if (start && manualIds && !manualIds.includes(t.id)) {
    const after=manualIds.indexOf(current.id);
    manualIds.splice(after<0 ? manualIds.length : after+1,0,t.id);
    save('queue',manualIds);
  }
  if (start) {
    resumeId='';
    if (manualIds) save('queueCurrent',t.id);
  }
  current=t;
  decodedWave=null;
  audio.select(t.id,!!demo(t.id));
  metadata(); renderList(); loadLyrics();
  if (start) play();
}
function step(delta,natural=false) {
  const list = queue.length ? queue : songs;
  const index = list.indexOf(current);
  if (shuffle && delta>0 && list.length>1) delta=1+Math.floor(Math.random()*(list.length-1));
  const i = index<0 ? 0 : (index+delta+list.length)%list.length;
  const row=visible.indexOf(list[i]);
  if (row>=0) page = Math.floor(row/pageSize());
  select(list[i],true,natural);
}
$('play').onclick = () => audio.paused && !audio.waiting ? play() : pause();
$('next').onclick = () => step(1);
$('nextUp').onclick = () => {
  if (!repeat && queue.length>1) return step(1);
  seek(0); play();
};
$('prev').onclick = () => audio.currentTime>4 ? seek(0) : step(-1);
$('shuffle').onclick = () => { shuffle=!shuffle; pressed('shuffle',shuffle); ordinal(); };
$('repeat').onclick = () => { repeat=!repeat; pressed('repeat',repeat); ordinal(); };
function scrub(on) {
  $('seek').classList.toggle('scrubbing',on);
  if (on) toast('←  10 segundos  →     ·     OK para terminar');
  else $('toast').hidden=true;
}
$('seek').onblur = () => { if ($('seek').classList.contains('scrubbing')) scrub(false); };
$('seek').onclick = e => {
  if (!e.detail) return scrub(!$('seek').classList.contains('scrubbing'));
  const rect=wave.getBoundingClientRect();
  seek(clamp((e.clientX-rect.left)/rect.width,0,1)*audio.duration);
};
document.addEventListener('visibilitychange',() => {
  if (document.hidden) { pause(); listening.flush(); } else refresh();
});
window.addEventListener('pagehide',()=>{listening.sample(current,audio); listening.flush();});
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
  finishMove(true);
  cancelDrag();
  if (on && panel==='settings') showPanel('library');
  reading=on; editing=false;
  screen.dataset.view=on?'lyrics':panel;
  $('home').hidden=$('normalNav').hidden=on;
  $('lyricView').hidden=$('readingNav').hidden=!on;
  pressed('showLyrics',on);
  $('showLyrics').setAttribute('aria-label',on?'Ocultar letra':'Mostrar letra');
  if (on) { drawLyrics(); refresh(); } else { clearTimeout(resume); options(false); }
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
  const transport=['shuffle','prev','play','next','repeat'];
  const footer=['nowPanel',...transport,'seek','showLyrics'];
  const filters=['all','favorites','sort','find'];
  const idx=footer.indexOf(id);
  const topRow=() => {
    if (panel==='queueView') return revealQueue(queue.indexOf(current));
    if (panel==='styleView') return $('styleOptions').firstElementChild.focus();
    if (panel==='settings') return focus(account?'connect':'address');
    if (panel==='statsView') return focus('statsScope');
    const row=list.querySelector('.selected') || list.firstChild || $('all');
    row.focus();
  };
  if (drag) return;
  if (moving) {
    if (dy) {
      const i=queue.findIndex(t=>t.id===moving.id);
      moveInQueue(i,i+dy);
    }
    return;
  }
  // En Sonando los mismos controles del pie forman tres filas a la derecha
  // del disco. El mando recorre los botones de cada fila en su orden visual.
  if (!reading && panel==='player') {
    const dock=['showLyrics','nextUp','openQueue'];
    const horizontal=row=>focus(row[clamp(row.indexOf(id)+dx,0,row.length-1)]);
    if (transport.includes(id)) {
      if (dx) horizontal(transport);
      else if (dy<0) focus('seek');
      else focus(id==='shuffle'?'showLyrics':id==='repeat'?'openQueue':'nextUp');
    } else if (dock.includes(id)) {
      if (dx) horizontal(dock);
      else if (dy<0) focus('play');
    } else if (id==='seek') {
      if (dx && active.classList.contains('scrubbing')) seek(audio.currentTime+dx*10);
      else if (dy) focus(dy<0?'favorite':'play');
      else focus(dx<0?'showLyrics':'favorite');
    } else if (id==='favorite') {
      focus(dy>0?'seek':'playerTab');
    } else if (tabs.includes(id)) {
      if (dx) horizontal(tabs);
      else if (dy>0) focus('play');
    } else focus('play');
    return;
  }
  if (idx>=0) {
    if (id==='seek' && dx && active.classList.contains('scrubbing')) return seek(audio.currentTime+dx*10);
    if (dx) focus(footer[clamp(idx+dx,0,footer.length-1)]);
    else if (dy<0) {
      if (reading) {
        if (!$('versions').hidden) focus('changeLyric');
        else if (editing && isTimed()) focus('offset');
        else if (id==='showLyrics') focus(!$('tools').hidden?'tools':'closeLyrics');
        else focus('verses');
      } else if (panel==='statsView') focus('statsScope');
      else if (idx<2 && (panel==='styleView' || panel==='settings')) focus('favorite');
      else if (idx>4 && (panel==='library' || panel==='queueView')) focus('toPlayer');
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
  if (tabs.includes(id)) {
    if (dx) focus(tabs[clamp(tabs.indexOf(id)+dx,0,tabs.length-1)]);
    else if (dy>0) {
      if (panel==='library') focus(id==='libraryTab'?'all':'find');
      else topRow();
    }
  } else if (id==='favorite') {
    const card=panel==='library' || panel==='queueView';
    if (dy<0) focus(tabs.find(tab=>panels[tab]===panel));
    else if (dy>0) focus(card?'toPlayer':'shuffle');
    else topRow();
  } else if (id==='toPlayer') {
    if (dy) focus(dy<0?'favorite':'showLyrics');
    else topRow();
  } else if (panel==='statsView') {
    if (dx) listening.cycle(dx);
    else focus(dy<0?'statsTab':'play');
  } else if (panel==='styleView') {
    const controls=[$('styleReset'),...Array.from($('styleOptions').children).filter(b=>!b.disabled)];
    const i=controls.indexOf(active);
    if (dx && active.dataset.style) changeStyle(active,dx);
    else if (dy) {
      if (i+dy<0) focus('styleTab');
      else if (i+dy>=controls.length) focus('showLyrics');
      else pick(controls,i+dy);
    }
  } else if (panel==='queueView') {
    const row=active.closest('.qRow');
    if (id==='queueReset') {
      if (dy<0) focus('queueTab');
      else if (dy>0) queueFocus(queueStart);
    } else if (row) {
      const i=queue.findIndex(t=>t.id===row.dataset.track);
      const column=Array.from(row.children).indexOf(active);
      if (dx) {
        if (dx>0 && (column===2 || (column===1 && row.children[2].disabled))) focus('favorite');
        else pick(row.children,column+dx);
      } else if (i+dy<0) focus('queueReset');
      else if (i+dy>=queue.length) focus($('qBefore').hidden?'showLyrics':'qBefore');
      else if (queuePage(i+dy)!==queueStart) renderQueue(i+dy,column);
      else queueFocus(i+dy,column);
    } else if (id==='qBefore'||id==='qAfter') {
      if (dx) pick([$('qBefore'),$('qAfter')],dx>0?1:0);
      else if (dy<0) queueFocus(Math.min(queueStart+queueWindow,queue.length)-1);
      else focus('showLyrics');
    } else topRow();
  } else if (settingsOpen) {
    if (id==='connect'||id==='forget') {
      if (dy) focus(dy<0?'code':'showLyrics');
      else focus(dx>0 && account?'forget':id==='connect' && dx<0?'favorite':'connect');
    } else if (dy) focus(id==='address'?(dy>0?'code':'connectView'):(dy>0?'connect':'address'));
  } else if (filters.includes(id)) {
    const i=filters.indexOf(id);
    if (dx) focus(i+dx>3?'favorite':filters[Math.max(i+dx,0)]);
    else if (dy<0) focus(i<2?'libraryTab':'connectView');
    else if (!$('query').hidden) focus('query');
    else if (rows.length) pick(rows,0); else focus('play');
  } else if (id==='query') {
    if (dy<0) focus('find'); else if (dy>0 && rows.length) pick(rows,0);
  } else if (active.dataset.id) {
    const i=rows.indexOf(active);
    if (dx<0 && !$('before').disabled) turn(-1);
    else if (dx>0) focus('favorite');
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
  else if (moving) finishMove(true);
  else if (drag) cancelDrag();
  else if (panel==='player') { showPanel('library'); focus('playerTab'); }
  else if (panel!=='library') {
    const button=tabs.find(id=>panels[id]===panel);
    showPanel('library'); focus(button);
  }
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
      if (moving) finishMove(false);
      else if (el.id==='verses') jump(cursor<0?line:cursor);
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
const restoredQueue=read('queue',null);
if (Array.isArray(restoredQueue)) {
  const ids=Array.from(new Set(restoredQueue.filter(id=>typeof id==='string' && /^[a-z0-9_-]+$/i.test(id))));
  if (ids.length) {
    manualIds=ids;
    const last=read('queueCurrent','');
    resumeId=ids.includes(last)?last:ids[0];
    if (byId(resumeId)) { current=byId(resumeId); resumeId=''; }
  }
}
pressed('shuffle',false); pressed('repeat',false);
select(current,false);
focus('play');
const saved=read('pc',null);
if (saved && typeof saved.host==='string' && endpoint(saved.host)===saved.host && /^[0-9a-f]{12}$/.test(saved.code)) {
  account=saved;
  listening.linked(saved);
  $('address').value=saved.host; $('code').value=saved.code;
  pair();
}
setInterval(refresh,15000);
}());
