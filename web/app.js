'use strict';
const $=id=>document.getElementById(id);
const all=selector=>document.querySelectorAll(selector);
const safe=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const send=(op,fields={})=>window.Surco.send(JSON.stringify({op,...fields}));
const nSongs=n=>n+(n===1?' canción':' canciones');
const store=(key,val)=>localStorage.setItem(key,JSON.stringify(val));
function read(key,fallback){try{const val=localStorage.getItem(key);return val===null?fallback:JSON.parse(val)}catch(e){return fallback}}
let state={tracks:[],order:[],queue:[],repeat:0},current,lookup=new Map(),view='player',from='player';
let seeking=false, motion=read('motion',!matchMedia('(prefers-reduced-motion: reduce)').matches), toastTimer, filterTimer;
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3700);
}
function go(dest) {
  if(view!==dest){
    if(dest==='settings')from=view;
    view=dest;
    if(document.activeElement!==$('search') || dest!=='library')document.activeElement.blur();
    $(dest).scrollTop=0;
  }
  document.body.dataset.view=view;
  all('section.screen').forEach(el=>el.hidden=el.id!==view);
  $('mini').hidden=view==='settings';
  all('#mini [data-go]').forEach(el=>el.classList.toggle('active',el.dataset.go===view));
  if(view==='library')library();
  if(view==='settings'||view==='downloads'){
    connection();
    if(configured()&&Date.now()-lastCheck>12000)connect();
  }
}
function closeSheet(){$('modal').hidden=true}
window.onBack=()=>{
  if(!$('modal').hidden){closeSheet();return true}
  if(document.activeElement.tagName==='INPUT'){document.activeElement.blur();return true}
  if(view==='settings'){go(from);return true}
  if(view==='library'&&$('search').value){reset();return true}
  if(view!=='player'){go(view==='downloads'?'library':'player');return true}
  return false;
};
function art(track) {
  if(track&&/^demo[123]$/.test(track.id))return 'covers/'+track.id+'.jpg';
  if(track&&track.cover)return 'art/'+track.id+'.jpg';
  return 'disc.svg';
}
function render(next){
  const old=current;
  if(next.action==='none'&&next.current===state.current&&state.playing)next.position=state.position;
  state=next;
  lookup=new Map(state.tracks.map(t=>[t.id,t]));current=lookup.get(state.current);
  const changed=!old||!current||old.id!==current.id;
  if(changed){
    seeking=false;
    $('miniArt').src=art(current);
    $('miniTitle').textContent=$('title').textContent=current?current.title:'Sin canciones';
    $('artist').textContent=current?current.artist:'Añade música';
    $('miniArtist').textContent=current?current.artist:'Abre Descargas';
    const wave=current?current.wave:Array(34).fill(12);
    $('bars').innerHTML=wave.map(v=>'<span style="height:'+v+'%"></span>').join('');
    $('title').style.fontSize=current&&current.title.length>17?'clamp(28px,8vw,40px)':'';
  }
  $('ordinal').textContent=(state.queue.indexOf(state.current)+1)+' / '+state.queue.length;
  $('like').classList.toggle('liked',!!(current&&current.favorite));
  $('like').setAttribute('aria-pressed',!!(current&&current.favorite));
  $('like').disabled=!current;
  document.body.classList.toggle('playing',state.playing);
  $('shuffle').classList.toggle('active',state.shuffle);
  $('shuffle').setAttribute('aria-pressed',state.shuffle);
  all('[data-act=toggle]').forEach(el=>{
    if(el.id!=='deck')el.innerHTML=icon(state.playing?'pause':'play');
    el.setAttribute('aria-label',state.playing?'Pausar':'Reproducir');
  });
  $('repeat').textContent=['No','Todas','Una'][state.repeat];
  $('stats').textContent=nSongs(state.tracks.length)+' · '+(state.tracks.reduce((sum,t)=>sum+t.bytes,0)/1048576).toFixed(1)+' MB';
  if(!seeking)clock(state.position,current?current.duration:0);
  if(document.activeElement!==$('search'))$('search').value=state.query||'';
  if(view==='library')library();
  if(next.warning)toast(next.warning);
}
function clock(ms,duration) {
  let ratio=duration?Math.min(ms/duration,1):0;
  $('duration').textContent=fmt(duration);
  $('elapsed').textContent=fmt(ms);
  $('progress').style.width=(100*ratio)+'%';
  if(!seeking){$('seek').max=duration||1;$('seek').value=ms}
  $('seek').setAttribute('aria-valuetext',fmt(ms)+' de '+fmt(duration));
  const bars=$('bars').children;
  for(let i=0;i<bars.length;i++)bars[i].classList.toggle('elapsed',i<bars.length*ratio);
  $('arm').style.transform='rotate('+(ratio*19)+'deg)';
}
function library(){
  $('filter').value=state.filter||'all';$('sort').value=state.sort||'recent';
  $('count').textContent=nSongs(state.order.length);
  $('playAll').disabled=!state.order.length;
  $('songs').innerHTML=state.order.map(id=>{
    const t=lookup.get(id);
    return '<div class="row"><button class="choose" data-id="'+id+'" data-act="select"><img alt="" loading="lazy" src="'+art(t)+'"><span><strong>'+safe(t.title)+'</strong><small>'+safe(t.artist)+'</small></span></button>'+
      (t.favorite?'<i class="mark">'+icon('heart')+'</i>':'')+
      (state.current===id&&state.playing?'<i class="equal">'+icon('levels')+'</i>':'<time>'+fmt(t.duration)+'</time>')+
      '<button class="icon" data-act="details" data-id="'+id+'" aria-label="Opciones de '+safe(t.title)+'">'+icon('more')+'</button></div>';
  }).join('');
  $('empty').hidden=state.order.length>0;
  const filtered=state.filter!=='all'||state.query;
  $('emptyHint').textContent=filtered?'No hay resultados para estos filtros.':'Importa un archivo Opus o descarga música desde tu PC.';
  $('emptyAction').textContent=filtered?'Ver todas':'Añadir música';
  $('emptyAction').dataset.act=filtered?'reset':'add';
}
function details(id,confirm){
  const t=lookup.get(id);
  if(!t)return;
  const action=(op,txt,ico,cls='')=>'<button class="btn '+cls+'" data-act="'+op+'" data-id="'+id+'">'+icon(ico)+txt+'</button>';
  $('sheet').innerHTML='<div class="line"><h2>'+safe(t.title)+'</h2><button aria-label="Cerrar" class="icon" data-act="close">'+icon('close')+'</button></div>'+
    (confirm?'<p class="detail">Se borrará la copia de Surco en este teléfono. El archivo original no cambia.</p>'+action('remove','Quitar de Surco','trash','danger')+action('close','Cancelar','close'):
      '<p class="detail">'+safe(t.artist)+(t.album?' · '+safe(t.album):'')+'<br>Ogg Opus · '+fmt(t.duration)+' · '+(t.bytes/1048576).toFixed(1)+' MB</p>'+
      action('select','Reproducir','play','primary')+action('favorite',t.favorite?'Quitar de favoritas':'Añadir a favoritas','heart')+action('confirm','Quitar de la biblioteca','trash'));
  $('modal').hidden=false;
}
function reset(){
  clearTimeout(filterTimer);
  $('search').value='';send('filter',{query:'',filter:'all'});
}
function animate(){
  $('motion').textContent=motion?'Sí':'No';
  document.body.classList.toggle('still',!motion);
}
$('search').onfocus=()=>go('library');
$('search').onclick=()=>go('library');
$('search').oninput=()=>{
  clearTimeout(filterTimer);
  filterTimer=setTimeout(()=>send('filter',{query:$('search').value}),140);
};
$('search').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
for(const k of ['sort','filter'])$(k).onchange=()=>{send('filter',{[k]:$(k).value});$('library').scrollTop=0};
$('seek').oninput=e=>{seeking=true;clock(Number(e.target.value),Number(e.target.max))};
$('seek').onchange=e=>{seeking=false;send('seek',{position:Number(e.target.value)})};
$('seek').onpointercancel=()=>{seeking=false};
$('title').onclick=()=>details(state.current);
$('modal').onclick=e=>{if(e.target===$('modal'))closeSheet()};
document.addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  const {act,go:dest,id}=btn.dataset;
  if(dest){go(dest);return}
  switch(act){
    case 'toggle':case 'prev':case 'next':if(!current){go('downloads');break}send(act);break;
    case 'playAll':case 'select':closeSheet();send('select',{id:id||state.order[0]});go('player');break;
    case 'favorite':closeSheet();send('favorite',{id:id||state.current});break;
    case 'repeat':case 'shuffle':case 'pick':send(act);break;
    case 'details':case 'confirm':details(id,act==='confirm');break;
    case 'remove':closeSheet();send('remove',{id});break;
    case 'back':go(from);break;
    case 'reset':reset();break;
    case 'add':go('downloads');break;
    case 'downloaded':clearTimeout(filterTimer);$('search').value='';send('filter',{filter:'downloads',query:''});go('library');break;
    case 'session':if(job&&job.done.length){send('session',{ids:job.done});go('player')}break;
    case 'motion':motion=!motion;store('motion',motion);animate();break;
    case 'eye':$('key').type=$('key').type==='password'?'text':'password';break;
    case 'connect':connect(true);break;
    case 'download':download();break;
    case 'cancelJob':clearJob();break;
    case 'resume':resume();break;
    case 'retryJob':$('url').value=job.url;clearJob();download();break;
    case 'close':closeSheet();break;
  }
});

// All HTTP requests go through the restricted native LAN client. Persist an
// active job so that a WebView restart can resume the outstanding transfers.
let base=read('base',''),key=read('key',''),network='off',reason='',lastCheck=0,checkId=0;
let requestId=Date.now(),requests=new Map();
function net(path,url=''){
  return new Promise((resolve,reject)=>{
    const req=++requestId;
    const timer=setTimeout(()=>{requests.delete(req);reject(Error('Se agotó el tiempo de espera. Reintenta la conexión.'))},path.startsWith('/audio/')?180000:23000);
    requests.set(req,{resolve,reject,timer});
    send('net',{req,base,key,path,url});
  });
}
function configured(){return !!(base&&key)}
function normalize(s){
  s=s.trim().replace(/\/+$/,'');
  if(!s)return '';
  if(!s.includes('://'))s='http://'+s;
  if(!/:\d+$/.test(s))s+=':8787';
  return s;
}
$('base').value=base;$('key').value=key;
function changedConfig(){
  checkId++;lastCheck=0;network='off';reason='';
  base=normalize($('base').value);key=$('key').value.trim();
  store('base',base);store('key',key);
  connection();
}
$('base').oninput=$('key').oninput=changedConfig;
function connection(){
  const desc={off:'Sin conexión',busy:'Conectando…',on:'PC conectada'}[network];
  all('.connection').forEach(node=>{
    const settings=node.parentNode.id==='settings';
    const info=reason||(!configured()?(settings?'Escribe los dos datos para conectar.':'Configura la dirección y la clave de la PC en Ajustes.'):base);
    node.innerHTML='<div class="line"><i class="light '+network+'"></i><h3>'+desc+'</h3></div><p>'+safe(info)+'</p>'+
      '<div class="actions"><button data-act="connect" '+(network==='busy'?'disabled':'')+'>'+icon('retry')+
      (settings&&!lastCheck?'Conectar':'Reintentar conexión')+'</button>'+(settings?'':'<button data-go="settings">Ajustes</button>')+'</div>';
  });
}
async function connect(manual=false){
  if(!configured()){
    if(manual){
      go('settings');toast('Escribe la dirección y la clave de la PC.');
      (base?$('key'):$('base')).focus();
    }
    return false;
  }
  const check=++checkId;
  network='busy';reason='';connection();
  try{
    const r=await net('/health');
    if(check!==checkId)return false;
    if(!r.ok||r.name!=='Surco')throw Error('Servidor incompatible.');
    network='on';
  }catch(e){
    if(check!==checkId)return false;
    network='off';reason=e.message;
  }
  lastCheck=Date.now();connection();
  if(network==='on'&&manual&&job&&job.paused)resume();
  return network==='on';
}
let job=read('job',null),generation=0,working=false,summary=null;
function clearJob(){
  generation++;job=null;summary=null;working=false;store('job',null);jobView();
}
function jobView(){
  $('job').hidden=!job;
  $('download').disabled=working||!!(job&&job.paused);
  if(!job)return;
  const items=summary&&summary.items||[],count=job.done.length;
  const total=Math.max(count,summary&&summary.total||items.length);
  const complete=job.complete,done=new Set(job.done);
  const status=job.paused?'Descarga en pausa':complete?(job.errors?'Con incidencias':'Descarga completa'):'Descargando';
  const btn=(action,text)=>'<button class="btn" data-act="'+action+'">'+text+'</button>';
  $('job').innerHTML='<div class="line"><h2 style="margin:0">'+status+'</h2><b>'+count+' / '+(total||'…')+'</b></div>'+
    '<progress '+(total?'max="'+Number(total)+'" value="'+count+'"':'')+'></progress><p class="job-text">'+safe(job.message||'Leyendo el enlace…')+'</p>'+
    (job.paused?btn('resume','Reanudar descarga'):'')+(complete&&job.errors?btn('retryJob','Reintentar playlist o canción'):'')+
    (complete&&count>1?btn('session','Reproducir en orden de la lista'):'')+
    (complete&&count?btn('downloaded','Ver canciones descargadas'):'')+
    btn('cancelJob',complete?'Cerrar resumen':'Detener transferencias al móvil')+
    items.map(t=>'<div class="song-job"><span>'+safe(t.title||'Pista')+'<small>'+safe(job.fail[t.id]||t.message||t.artist||'')+'</small></span>'+
       icon(done.has(t.id)?'check':(job.fail[t.id]||t.status==='error'?'close':'disc'))+'</div>').join('');
}
async function download(){
  const url=$('url').value.trim();
  if(!url){toast('Pega un enlace de YouTube o Spotify.');$('url').focus();return}
  if(!configured()){go('settings');toast('Conecta la PC para descargar música.');return}
  if(working)return;
  clearJob();
  job={url,done:[],fail:{},base,id:'',paused:false,complete:false};
  await resume();
}
async function resume(){
  if(working||!job)return;
  if(!configured()){go('settings');return}
  const g=++generation;
  working=true;job.paused=false;job.message='Comprobando la conexión…';job.fail={};jobView();
  try{
    if(network!=='on'&&!(await connect()))throw Error(reason||'Comprueba tu conexión.');
    if(g!==generation)return;
    if(!job.id||job.base!==base){
      const data=await net('/jobs',job.url);
      if(g!==generation)return;
      if(!data.id)throw Error('La PC no devolvió un identificador.');
      job.id=data.id;job.base=base;store('job',job);
    }
    while(g===generation){
      const response=await net('/jobs/'+job.id);
      if(g!==generation)return;
      summary=response;
      job.message=summary.message;
      const items=summary.items||[];
      jobView();
      for(const item of items){
        if(g!==generation)return;
        if(item.status!=='ready'||job.done.includes(item.id)||job.fail[item.id])continue;
        try{
          if(!lookup.has(item.id))await net('/audio/'+item.id);
          if(g!==generation)return;
          job.done.push(item.id);
        }catch(e){
          if(g!==generation)return;
          if(!await connect())throw Error(reason||e.message);
          if(g!==generation)return;
          job.fail[item.id]=e.message;
        }
        store('job',job);jobView();
      }
      if(summary.status==='done'||summary.status==='error'){
        job.errors=summary.status==='error'||items.some(t=>t.status==='error')||Object.keys(job.fail).length>0||!job.done.length;
        job.complete=true;working=false;store('job',null);
        job.message=(job.done.length?nSongs(job.done.length)+' en la biblioteca. ':'')+(summary.message||'');
        jobView();toast(job.errors?'Revisa el resumen de descargas.':'Música guardada en el teléfono.');
        return;
      }
      await new Promise(r=>setTimeout(r,1700));
    }
  }catch(e){
    if(g!==generation)return;
    working=false;job.paused=true;job.message=e.message;
    if(/no (se )?encontr|no existe|caduc|404|inválid|enlace|url/i.test(e.message)){
      job.id='';job.complete=true;job.errors=true;job.paused=false;
    }else{network='off';reason=e.message;connection()}
    store('job',job.complete?null:job);jobView();
  }
}
window.onSurco=event=>{
  switch(event.type){
    case 'state':render(event);break;
    case 'time':if(!seeking){state.position=event.position;clock(event.position,event.duration||0)}break;
    case 'error':toast(event.message);break;
    case 'picked':
      if(event.count||event.errors){
        toast(event.count+' importadas'+(event.errors?' · '+event.errors+' sin importar':''));
        if(event.count){reset();go('library')}
      }
      break;
    case 'net':{
      const pending=requests.get(event.req);if(!pending)return;
      clearTimeout(pending.timer);requests.delete(event.req);
      if(event.error)pending.reject(Error(event.error));else pending.resolve(event.data);
      break;
    }
  }
};
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){send('init');if(configured()&&view!=='player')connect()}
});
setInterval(()=>{
  if(!document.hidden&&configured()&&(view==='downloads'||view==='settings')&&!working&&network==='on'&&Date.now()-lastCheck>25000)connect();
},10000);
animate();go('player');connection();send('init');
if(job){$('url').value=job.url;jobView();resume()}
