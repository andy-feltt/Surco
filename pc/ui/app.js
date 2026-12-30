'use strict';
const $=id=>document.getElementById(id);
const all=selector=>document.querySelectorAll(selector);
const safe=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const send=(op,fields={})=>window.Surco.send(JSON.stringify({op,...fields}));
const nSongs=n=>n+(n===1?' canción':' canciones');
const store=(key,val)=>localStorage.setItem(key,JSON.stringify(val));
function read(key,fallback){try{const val=localStorage.getItem(key);return val===null?fallback:JSON.parse(val)}catch(e){return fallback}}
let state={tracks:[],order:[],queue:[],repeat:0},current,lookup=new Map(),view='library',from='library';
let seeking=false, motion=read('motion',!matchMedia('(prefers-reduced-motion: reduce)').matches), toastTimer, filterTimer;
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3700);
}
// El panel y la pantalla completa son independientes. Solo se guarda la
// preferencia de biblioteca. Las vistas temporales vuelven al mismo espacio.
let libraryView=read('hideLibrary',false)?'solo':'library',fullscreen=false;
icons.panelHide='<rect x="2" y="3" width="20" height="18" rx="3"/><path d="M15 3v18m-8-12 3 3-3 3"/>';
icons.panelShow='<rect x="2" y="3" width="20" height="18" rx="3"/><path d="M15 3v18m-5-12-3 3 3 3"/>';
icons.expand='<path d="M9 3H3v6m12-6h6v6m0 6v6h-6M3 15v6h6"/>';
icons.shrink='<path d="M3 9h6V3m6 0v6h6m0 6h-6v6M3 15h6v6"/>';
function viewButton(button,graphic,label,key){
  button.innerHTML=icon(graphic);
  button.setAttribute('aria-label',label);
  button.title=label+' ('+key+')';
}
function layoutLyrics(){
  const immersive=fullscreen&&view==='solo'&&!$('lyrics').hidden;
  if(document.body.classList.contains('reading')===immersive)return;
  document.body.classList.toggle('reading',immersive);
  // Al ocultar la cabecera, las acciones de ventana acompañan a la letra.
  const tools=document.querySelector('.windowTools');
  if(immersive)$('lyricClose').before(tools);
  else document.querySelector('header nav').append(tools);
}
function showFullscreen(enabled){
  fullscreen=enabled;
  const button=$('fullscreenToggle');
  button.setAttribute('aria-pressed',String(enabled));
  viewButton(button,enabled?'shrink':'expand',enabled?'Salir de pantalla completa':'Pantalla completa','F11');
  layoutLyrics();
}
function toggleFullscreen(){send('fullscreen',{value:!fullscreen})}
function togglePanel(){
  const focused=document.activeElement===$('panelToggle');
  go(view==='solo'?'library':'solo');
  if(focused)$('panelToggle').focus({preventScroll:true});
}
$('panelToggle').onclick=togglePanel;
$('fullscreenToggle').onclick=toggleFullscreen;
showFullscreen(false);
function go(dest) {
  const solo=dest==='solo';
  if(view!==dest){
    if(dest==='settings')from=view;
    view=dest;
    if(document.activeElement!==$('search') || dest!=='library')document.activeElement.blur();
    if(!solo)$(dest).scrollTop=0;
  }
  if((solo||dest==='library')&&libraryView!==dest){
    libraryView=dest;store('hideLibrary',solo);
  }
  $('right').hidden=solo;
  const panel=$('panelToggle');
  panel.setAttribute('aria-expanded',String(!solo));
  const label=solo?'Mostrar biblioteca':dest==='library'?'Ocultar biblioteca':'Ocultar panel';
  viewButton(panel,solo?'panelShow':'panelHide',label,'B');
  document.body.dataset.view=view;
  layoutLyrics();
  if(view!=='settings'){showCode=false;drawCode()}
  else send('syncStatus');
  all('#right section.screen').forEach(el=>el.hidden=el.id!==view);
  $('mini').hidden=view==='settings';
  all('nav [data-go], #mini [data-go]').forEach(el=>el.classList.toggle('active',el.dataset.go===view));
  if(view==='library')library();
  if(view==='queueList')queueList();
  if(view==='settings'||view==='downloads'){
    connection();
    if(Date.now()-lastCheck>12000)connect();
  }
}
function closeSheet(){$('modal').hidden=true}
window.onBack=()=>{
  if(!$('modal').hidden){closeSheet();return true}
  if(fullscreen){toggleFullscreen();return true}
  if(document.activeElement.tagName==='INPUT'){document.activeElement.blur();return true}
  if(view==='settings'){go(from);return true}
  if(view==='downloads'||view==='queueList'){go(libraryView);return true}
  if(lyrics.back())return true;
  if(view==='library'&&$('search').value){reset();return true}
  if(view==='solo'){go('library');return true}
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
    $('title').title=current?current.title:'';
    $('artist').title=current?current.artist:'';
    lyrics.trackChanged();
  }
  if(next.action==='seek')lyrics.resume();
  $('ordinal').textContent=(state.queue.indexOf(state.current)+1)+' / '+state.queue.length;
  $('like').classList.toggle('liked',!!(current&&current.favorite));
  $('like').setAttribute('aria-pressed',!!(current&&current.favorite));
  $('like').disabled=!current;
  $('like').title=current?.favorite?'Quitar de favoritas':'Añadir a favoritas';
  $('like').setAttribute('aria-label',$('like').title);
  document.body.classList.toggle('playing',state.playing);
  $('shuffle').setAttribute('aria-pressed',state.shuffle);
  all('[data-act=toggle]').forEach(el=>{
    if(el.id!=='deck')el.innerHTML=icon(state.playing?'pause':'play');
    el.setAttribute('aria-label',state.playing?'Pausar':'Reproducir');
  });
  $('repeat').textContent=['No','Todas','Una'][state.repeat];
  if(!movingFade)showFade(state.crossfade||0);
  $('cycle').setAttribute('aria-pressed',state.repeat!==0);
  $('cycle').classList.toggle('single',state.repeat===2);
  $('cycle').title='Repetir · '+$('repeat').textContent;
  $('cycle').setAttribute('aria-label',$('cycle').title);
  for(const btn of all('[data-act=toggle]'))btn.title=(state.playing?'Pausar':'Reproducir')+' (Espacio)';
  $('stats').textContent=nSongs(state.tracks.length)+' · '+(state.tracks.reduce((sum,t)=>sum+t.bytes,0)/1048576).toFixed(1)+' MB';
  if(!seeking)clock(state.position,current?current.duration:0);
  if(document.activeElement!==$('search'))$('search').value=state.query||'';
  if(view==='library')library();
  if(view==='queueList')queueList();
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
  lyrics.time(ms);
}

// La posición viene del reproductor, también durante la pausa y al arrastrar la onda.
const lyrics=(()=>{
  const panel=$('lyrics'),toggle=$('lyricToggle'),lines=$('lyricLines'),stage=$('stage');
  const edit=$('lyricEdit'),change=$('lyricChange');
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let requested=false,editing=false,fade;
  let sheet=null,selected=-1,offset=0,followTimer=0,serial=0,pending=null;
  const synced=()=>sheet?.kind==='synced';
  const position=()=>seeking?Number($('seek').value):state.position;
  function center(animate=false){
    if(lines.hidden||followTimer||!synced())return;
    const line=lines.children[Math.max(0,selected)];
    if(!line)return;
    const top=line.offsetTop-Math.max(6,(lines.clientHeight-line.offsetHeight)/2);
    lines.scrollTo({top,behavior:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
  }
  function time(ms){
    if(lines.hidden||!synced())return;
    const cues=sheet.lines;
    let lo=0,hi=cues.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(cues[mid].ms+offset<=ms)lo=mid+1;else hi=mid;
    }
    const index=lo-1;
    if(selected===index)return;
    const smooth=!seeking&&Math.abs(index-selected)===1;
    lines.children[selected]?.removeAttribute('aria-current');
    selected=index;
    lines.children[index]?.setAttribute('aria-current','true');
    center(smooth);
  }
  function tools(){
    const reading=!!sheet&&!lines.hidden;
    const expanded=reading&&editing;
    const browsing=reading&&synced()&&!!followTimer;
    edit.hidden=!reading;
    edit.setAttribute('aria-expanded',String(expanded));
    edit.title=expanded?'Ocultar ajustes de letra':'Ajustes de letra';
    edit.setAttribute('aria-label',edit.title);
    $('lyricSource').hidden=!expanded||browsing;
    $('lyricFollow').hidden=!browsing;
    $('lyricTiming').hidden=!expanded||!synced();
    change.hidden=reading?!expanded:!sheet||$('lyricChoices').hidden;
  }
  function resume(){
    clearTimeout(followTimer);followTimer=0;
    tools();
    center();
  }
  function browse(){
    if(!synced())return;
    clearTimeout(followTimer);
    followTimer=setTimeout(resume,4500);
    tools();
  }
  function controls(){
    const seconds=(offset/1000).toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:3});
    $('lyricOffset').textContent=(offset>0?'+':'')+seconds+' s';
    $('lyricEarlier').disabled=offset<=-30000;
    $('lyricLater').disabled=offset>=30000;
  }
  function showSheet(){
    const timed=synced();
    const source=$('lyricSource');
    source.textContent=timed?'Sincronizada':'Sin tiempos';
    if(sheet.source){
      const separator=document.createElement('span');
      separator.className='separator';
      separator.textContent=' · ';
      const origin=document.createElement('span');
      origin.textContent=sheet.source;
      source.append(separator,origin);
    }
    source.title=source.textContent;
    $('lyricOptions').hidden=true;
    change.textContent='Cambiar';
    lines.hidden=false;
    lines.classList.toggle('synced',timed);
    offset=sheet.offset||0;
    controls();time(position());resume();
  }
  function options(title,busy=false){
    lines.hidden=true;
    change.textContent='Volver';
    $('lyricOptions').hidden=false;
    $('lyricStatus').textContent=title;
    $('lyricChoices').hidden=busy;
    $('lyricPrivacy').hidden=$('lyricSearch').hidden=/^demo[123]$/.test(current.id);
    tools();
  }
  function request(op){
    pending={op,id:current.id,req:++serial};
    if(op==='lyrics_offset')pending.offset=offset;
    else options(({lyrics:'Leyendo letra…',lyrics_pick:'Abriendo archivo…',lyrics_search:'Buscando en LRCLIB…'})[op],true);
    send(op,pending);
  }
  let refreshAfter=false;
  function changed(id){
    if(panel.hidden||id!==current?.id)return;
    if(pending)refreshAfter=true;
    else request('lyrics');
  }
  function receive(event){
    if(!pending||event.id!==current?.id||event.req!==pending.req||panel.hidden)return;
    const {op}=pending;
    pending=null;
    if(refreshAfter){refreshAfter=false;request('lyrics');return}
    if(event.kind==='error'||!event.lines?.length){
      // A successful refresh may have replaced the open document with an
      // instrumental marker. Only a failed replacement keeps the old lines.
      if(op==='lyrics'&&event.kind!=='error'){
        sheet=null;selected=-1;offset=0;
        lines.replaceChildren();
      }
      if(sheet){
        showSheet();
        if(event.message||event.kind==='error'||op==='lyrics_search')toast(event.message||'No se pudo cambiar la letra.');
        return;
      }
      if(event.kind==='error'&&event.message)toast(event.message);
      options(event.kind==='instrumental'?'Pista instrumental':event.kind==='error'?'No se pudo cargar la letra':
        op==='lyrics_search'?'Sin coincidencias':'Añade la letra');
      return;
    }
    if(op==='lyrics_offset'&&sheet){
      sheet.offset=offset=event.offset||0;
      controls();time(position());
    }else{
      if(op==='lyrics_pick'||op==='lyrics_search')editing=false;
      sheet=event;
      selected=-1;
      const timed=synced(),fragment=document.createDocumentFragment();
      for(const [i,line] of sheet.lines.entries()){
        const verse=document.createElement(timed?'button':'p');
        verse.className='verse';
        verse.textContent=line.text||(timed?'♪':'\u00a0');
        if(timed){
          verse.dataset.index=i;
          verse.tabIndex=-1;
        }
        fragment.append(verse);
      }
      lines.replaceChildren(fragment);
      lines.tabIndex=0;
      lines.setAttribute('aria-label',timed?'Letra sincronizada. Elige un verso para saltar a ese momento.':'Letra sin tiempos');
      lines.scrollTop=0;
      showSheet();
    }
    if(event.message)toast(event.message);
  }
  function trackChanged(){
    refreshAfter=false;
    editing=false;
    pending=sheet=null;selected=-1;offset=0;
    lines.replaceChildren();lines.hidden=true;
    resume();
    toggle.disabled=!current;
    if(!current&&requested)open(false);
    else if(current&&!panel.hidden)request('lyrics');
  }
  function open(on){
    if(on&&!current)return;
    requested=on;
    toggle.setAttribute('aria-pressed',String(on));
    const label=on?'Volver al vinilo':'Mostrar letra';
    toggle.setAttribute('aria-label',label);
    toggle.title=label+' (L)';
    if(!on&&current)toggle.focus({preventScroll:true});
    // Solo se anima el área de la canción. Otro clic puede invertir el
    // fundido en curso sin reiniciar la reproducción ni abrir un diálogo.
    const opacity=Number(getComputedStyle(stage).opacity);
    if(fade){fade.onfinish=null;fade.cancel();fade=null}
    const swap=()=>{
      panel.hidden=!on;
      $('deck').hidden=on;
      layoutLyrics();
      trackChanged();
    };
    if(reduceMotion.matches||!current){
      if(on===panel.hidden)swap();
      return;
    }
    const reveal=from=>{
      fade=stage.animate([{opacity:from},{opacity:1}],{duration:165,easing:'ease-out'});
    };
    if(on!==panel.hidden){reveal(opacity);return}
    fade=stage.animate([{opacity},{opacity:0}],{duration:105,easing:'ease-in',fill:'forwards'});
    fade.onfinish=()=>{
      fade.cancel();
      swap();
      reveal(0);
    };
  }
  function back(){
    if(!requested)return false;
    if(sheet&&lines.hidden&&!pending)showSheet();
    else if(editing&&!lines.hidden){editing=false;tools();edit.focus({preventScroll:true})}
    else open(false);
    return true;
  }
  function adjust(value){
    offset=Math.max(-30000,Math.min(30000,value));
    controls();time(position());resume();
    request('lyrics_offset');
  }
  toggle.onclick=()=>open(!requested);
  $('lyricClose').onclick=()=>open(false);
  edit.onclick=()=>{editing=!editing;tools()};
  change.onclick=()=>lines.hidden?showSheet():options('Cambiar la letra');
  $('lyricSearch').onclick=()=>request('lyrics_search');
  $('lyricPick').onclick=()=>request('lyrics_pick');
  $('lyricEarlier').onclick=()=>adjust(offset-500);
  $('lyricLater').onclick=()=>adjust(offset+500);
  $('lyricOffset').onclick=()=>adjust(0);
  $('lyricFollow').onclick=resume;
  lines.onclick=e=>{
    const cue=sheet?.lines[e.target.dataset.index];
    if(!cue||!synced())return;
    resume();
    send('seek',{position:Math.max(0,cue.ms+offset)});
  };
  lines.addEventListener('wheel',browse,{passive:true});
  lines.addEventListener('touchmove',browse,{passive:true});
  lines.addEventListener('pointerdown',e=>{if(e.target===lines)browse()});
  lines.onkeydown=e=>{
    if(e.key==='PageUp'||e.key==='PageDown'||e.key==='Home'||e.key==='End')browse();
    if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
    e.stopPropagation();
    if(!synced())return;
    e.preventDefault();browse();
    const start=e.target===lines?Math.max(0,selected):Number(e.target.dataset.index);
    const i=Math.max(0,Math.min(sheet.lines.length-1,start+(e.key==='ArrowUp'?-1:1)));
    lines.children[i].focus();
  };
  new ResizeObserver(()=>center()).observe(lines);
  document.fonts.ready.then(()=>center());
  return {trackChanged,receive,back,time,resume,changed};
})();
function library(){
  all('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',state.filter===b.dataset.filter));$('sort').value=state.sort||'recent';
  const sum=state.order.reduce((n,id)=>n+lookup.get(id).duration,0);
  $('count').textContent=nSongs(state.order.length)+(sum?'  ·  '+fmt(sum):'');
  $('playAll').disabled=!state.order.length;
  $('songs').innerHTML=state.order.map((id,i)=>row(id,i,false)).join('');
  $('empty').hidden=state.order.length>0;
  const filtered=state.filter!=='all'||state.query;
  $('emptyHint').textContent=filtered?'No hay resultados para estos filtros.':'Importa un archivo Opus o descarga música desde un enlace.';
  $('emptyAction').textContent=filtered?'Ver todas':'Añadir música';
  $('emptyAction').dataset.act=filtered?'reset':'add';
}
function row(id,i,inQueue){
  const t=lookup.get(id),on=state.current===id,active=on&&state.playing;
  const favorite=t.favorite?'Quitar de favoritas':'Añadir a favoritas';
  return '<div class="row'+(on?' now':'')+'">'+
    '<button class="choose" title="'+safe(t.title)+' · '+safe(t.artist)+'" data-id="'+safe(id)+'" data-act="'+(inQueue?'queueSelect':'select')+'">'+
    '<b class="num">'+(active?icon('levels'):String(i+1).padStart(2,'0'))+'</b>'+
    '<img alt="" loading="lazy" src="'+safe(art(t))+'"><span><strong>'+safe(t.title)+'</strong><small>'+safe(t.artist)+'</small></span></button>'+
    '<button data-act="favorite" class="icon rowHeart'+(t.favorite?' liked':'')+'" data-id="'+safe(id)+'" title="'+favorite+'" aria-label="'+favorite+'">'+icon('heart')+'</button>'+
    '<time>'+fmt(t.duration)+'</time>'+
    '<button class="icon" data-act="details" data-id="'+safe(id)+'" aria-label="Opciones de '+safe(t.title)+'" title="Opciones">'+icon('more')+'</button></div>';
}
function queueList(){
  $('queueSongs').innerHTML=state.queue.map((id,i)=>row(id,i,true)).join('')||'<p class="hint">Elige una canción en la biblioteca.</p>';
}
function details(id,confirm){
  const t=lookup.get(id);
  if(!t)return;
  const action=(op,txt,ico,cls='')=>'<button class="btn '+cls+'" data-act="'+op+'" data-id="'+safe(id)+'">'+icon(ico)+txt+'</button>';
  $('sheet').innerHTML='<div class="line"><h2>'+safe(t.title)+'</h2><button aria-label="Cerrar" class="icon" data-act="close">'+icon('close')+'</button></div>'+
    (confirm?'<p class="detail">Se quitará la copia de esta PC. El archivo original y las copias en otros dispositivos se conservarán. Esta canción no volverá a bajarse al sincronizar.</p>'+action('remove','Quitar de Surco','trash','danger')+action('close','Cancelar','close'):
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
$('sort').onchange=()=>{send('filter',{sort:$('sort').value});$('listing').scrollTop=0};
all('[data-filter]').forEach(btn=>btn.onclick=()=>{send('filter',{filter:btn.dataset.filter});$('listing').scrollTop=0});
$('seek').oninput=e=>{if(!seeking)lyrics.resume();seeking=true;clock(Number(e.target.value),Number(e.target.max))};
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
    case 'playAll':case 'select':closeSheet();send('select',{id:id||state.order[0]});break;
    case 'info':details(state.current);break;
    case 'mute':mute();break;
    case 'queueSelect':send('select',{id,keep_queue:true});break;
    case 'favorite':closeSheet();send('favorite',{id:id||state.current});break;
    case 'repeat':case 'shuffle':case 'pick':case 'openLibrary':send(act);break;
    case 'details':case 'confirm':details(id,act==='confirm');break;
    case 'remove':closeSheet();send('remove',{id});break;
    case 'back':go(from);break;
    case 'closePanel':go(libraryView);break;
    case 'reset':reset();break;
    case 'add':go('downloads');break;
    case 'downloaded':clearTimeout(filterTimer);$('search').value='';send('filter',{filter:'downloads',query:''});go('library');break;
    case 'session':if(job&&job.done.length){send('session',{ids:job.done});go('library')}break;
    case 'motion':motion=!motion;store('motion',motion);animate();break;
    case 'connect':connect(true);break;
    case 'linkToggle':{
      const enabled=!share.enabled;
      renderSync({enabled,status:enabled?'busy':'off',message:'Iniciando el servidor…'});
      send('syncSet',{enabled});
      break;
    }
    case 'syncNow':
      $('syncNow').disabled=true;
      $('syncState').textContent='Comprobando cambios…';
      send('syncNow');break;
    case 'revealCode':showCode=!showCode;drawCode();break;
    case 'download':download();break;
    case 'cancelJob':
      if(working || job?.paused){
        clearJob();
        network='busy';connection();
        net('/cancel').then(()=>connect()).catch(e=>{network='off';reason=e.message;connection()});
      }else clearJob();
      break;
    case 'resume':resume();break;
    case 'retryJob':$('url').value=job.url;clearJob();download();break;
    case 'close':closeSheet();break;
  }
});

// Rust arranca una instancia privada del servidor de descargas bajo demanda.
let network='off',reason='',lastCheck=0,checkId=0;
let requestId=Date.now(),requests=new Map();
function net(path,url=''){
  return new Promise((resolve,reject)=>{
    const req=++requestId;
    const timer=setTimeout(()=>{requests.delete(req);reject(Error('Se agotó el tiempo de espera. Reintenta la conexión.'))},path.startsWith('/audio/')?180000:23000);
    requests.set(req,{resolve,reject,timer});
    send('net',{req,path,url});
  });
}
function connection(){
  const desc={off:'Sin conexión',busy:'Conectando…',on:'Servicio conectado'}[network];
  all('.connection').forEach(node=>{
    node.innerHTML='<div class="line"><i class="light '+network+'"></i><h3>'+desc+'</h3>'+
      '<button data-act="connect" '+(network==='busy'?'disabled':'')+'>'+icon('retry')+'Reintentar conexión</button></div>'+
      (reason?'<p>'+safe(reason)+'</p>':'');
  });
}
let connecting;
function connect(manual=false){
  if(connecting)return connecting;
  connecting=testConnection().finally(()=>{connecting=null});
  if(manual)connecting.then(ok=>{if(ok&&job?.paused)resume()});
  return connecting;
}
async function testConnection(){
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

  return network==='on';
}
let job=read('job',null),generation=0,working=false,summary=null;
function clearJob(){
  generation++;job=null;summary=null;working=false;store('job',null);jobView();
}
function jobView(){
  $('busy').hidden=!working;
  $('job').hidden=!job;
  $('savedSongs').hidden=!!job;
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
    btn('cancelJob',complete?'Cerrar resumen':'Cancelar descarga')+
    items.map(t=>'<div class="song-job"><span>'+safe(t.title||'Pista')+'<small>'+safe(job.fail[t.id]||t.message||t.artist||'')+'</small></span>'+
       icon(done.has(t.id)?'check':(job.fail[t.id]||t.status==='error'?'close':'disc'))+'</div>').join('');
}
async function download(){
  const url=$('url').value.trim();
  if(!url){toast('Pega un enlace de YouTube o Spotify.');$('url').focus();return}
  if(working||job?.paused)return;
  clearJob();
  job={url,done:[],fail:{},id:'',paused:false,complete:false};
  store('job',job);
  await resume();
}
async function resume(){
  if(working||!job)return;
  const g=++generation;
  working=true;job.paused=false;job.message='Comprobando la conexión…';job.fail={};jobView();
  try{
    if(network!=='on'&&!(await connect()))throw Error(reason||'Comprueba tu conexión.');
    if(g!==generation)return;
    if(!job.id){
      const data=await net('/jobs',job.url);
      if(g!==generation)return;
      if(!data.id)throw Error('La PC no devolvió un identificador.');
      job.id=data.id;store('job',job);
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
        jobView();toast(job.errors?'Revisa el resumen de descargas.':'Música guardada en la biblioteca.');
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
    case 'fullscreen':showFullscreen(event.value===true);break;
    case 'lyrics':lyrics.receive(event);break;
    case 'lyrics_changed':lyrics.changed(event.id);break;
    case 'sync':renderSync(event);break;
    case 'state':render(event);break;
    case 'time':if(!seeking){state.position=event.position;clock(event.position,current?.duration||0)}break;
    case 'error':toast(event.message);break;
    case 'drag': $('drag').hidden=!event.over;break;
    case 'importing':toast('Importando '+event.index+' de '+event.total+'…');break;
    case 'picked':
      toast([event.count?nSongs(event.count)+' en la biblioteca':'',event.duplicates?event.duplicates+(event.duplicates===1?' ya existente':' ya existentes'):'',
        event.errors?event.errors+' sin importar. Elige Ogg Opus mono o estéreo.':''].filter(Boolean).join(' · '));
      if(event.count){reset();go('library')}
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
  if(!document.hidden){send('init');if(['downloads','settings'].includes(view))connect()}
});
setInterval(()=>{
  if(!document.hidden&&(view==='downloads'||view==='settings')&&!working&&network==='on'&&Date.now()-lastCheck>25000)connect();
},10000);
icons.volume='<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>';
icons.silent='<path d="M3 9h4l5-5v16l-5-5H3zM16 10l5 5M21 10l-5 5"/>';
let volume=read('volume',65),beforeMute=volume||65;
function setVolume(value){
  volume=Math.min(100,Math.max(0,value));
  $('volume').value=volume;
  $('volume').style.setProperty('--vol',volume+'%');
  $('volPct').textContent=volume+'%';
  $('mute').innerHTML=icon(volume?'volume':'silent');
  $('mute').title=volume?'Silenciar (M)':'Activar sonido (M)';
  $('mute').setAttribute('aria-label',$('mute').title);
  store('volume',volume);send('volume',{value:volume/100});
}
function mute(){if(volume){beforeMute=volume;setVolume(0)}else setVolume(beforeMute)}
$('volume').oninput=()=>setVolume(Number($('volume').value));
let movingFade=false;
function showFade(seconds){
  const slider=$('crossfade'),text=seconds?seconds+' s':'Desactivado';
  slider.value=seconds;
  $('fadeValue').value=text;
  slider.setAttribute('aria-valuetext',text);
  slider.style.setProperty('--fill',seconds/12*100+'%');
}
$('crossfade').oninput=e=>{movingFade=true;showFade(Number(e.target.value))};
$('crossfade').onchange=e=>{
  movingFade=false;
  send('crossfade',{seconds:Number(e.target.value)});
};
$('crossfade').onpointercancel=()=>{movingFade=false;showFade(state.crossfade||0)};
$('crossfade').onblur=()=>{movingFade=false};
$('url').onkeydown=e=>{if(e.key==='Enter')$('download').click()};
let tabNavigation=false;
document.addEventListener('pointerdown',()=>{tabNavigation=false});
document.addEventListener('keydown',e=>{
  if(e.key==='Tab')tabNavigation=true;
  if(e.altKey||e.metaKey)return;
  if(e.key==='Escape'){e.preventDefault();if(!e.repeat)onBack();return}
  if(e.key==='F11'){e.preventDefault();if(!e.repeat)toggleFullscreen();return}
  if(!$('modal').hidden)return;
  const k=e.key.toLowerCase();
  if(e.ctrlKey&&(k==='f'||k==='o')){
    e.preventDefault();
    if(k==='f'){go('library');$('search').focus();$('search').select()}else send('pick');
    return
  }
  if(e.target.matches('input:not([type=range]),select,textarea'))return;
  if(e.target.id==='crossfade'&&k.startsWith('arrow'))return;
  if(e.target.matches('input[type=range]')&&tabNavigation&&k.startsWith('arrow'))return;
  if(e.ctrlKey&&!['arrowleft','arrowright'].includes(k))return;
  if(k===' '&&e.target.matches('button:focus-visible')&&tabNavigation)return;
  switch(k){
    case ' ':case 'mediaplaypause':if(!e.repeat)send('toggle');break;
    case 'm':if(!e.repeat)mute();break;
    case 'l':if(!e.repeat)$('lyricToggle').click();break;
    case 'b':if(!e.repeat)togglePanel();break;
    case 'arrowup':setVolume(volume+5);break;
    case 'arrowdown':setVolume(volume-5);break;
    case 'mediatracknext':send('next');break;
    case 'mediatrackprevious':send('prev');break;
    case 'arrowleft':case 'arrowright':
      if(e.ctrlKey)send(k==='arrowleft'?'prev':'next');
      else send('seek',{position:Math.max(0,state.position+(k==='arrowleft'?-5000:5000))});break;
    default:return
  }
  e.preventDefault();
});
document.addEventListener('contextmenu',e=>{if(!e.target.matches('input'))e.preventDefault()});
all('button[aria-label]').forEach(b=>{if(!b.title)b.title=b.getAttribute('aria-label')});
let share={enabled:false},showCode=false;
function drawCode(){
  $('syncCode').textContent=showCode?(share.code||''):'••••••••••••';
}
function renderSync(event){
  share=event;
  if(!event.enabled)showCode=false;
  $('linkToggle').setAttribute('aria-checked',String(event.enabled));
  $('switchState').textContent=event.enabled?'Sí':'No';
  $('sharing').hidden=!event.enabled;
  $('syncState').textContent=event.message||'Comprobando cambios…';
  $('syncLight').className='light '+(event.status==='ok'?'on':event.status);
  $('syncNow').disabled=event.status==='busy';
  $('pair').hidden=!event.address;
  $('syncAddress').textContent=event.address||'';
  $('external').hidden=!event.external;
  drawCode();
}
const systemDark=matchMedia('(prefers-color-scheme: dark)');
let theme=read('theme','dark');
function applyTheme(){
  const dark=theme==='dark'||(theme==='system'&&systemDark.matches);
  document.documentElement.classList.toggle('dark',dark);
  all('[data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===theme)));
  send('theme',{dark});
}
all('[data-theme]').forEach(b=>b.onclick=()=>{theme=b.dataset.theme;store('theme',theme);applyTheme()});
systemDark.addEventListener('change',applyTheme);
applyTheme();setVolume(volume);animate();go(libraryView);connection();send('init');send('syncStatus');
if(job){job.id='';$('url').value=job.url;go('downloads');jobView();resume()}
