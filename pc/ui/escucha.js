'use strict';

// No hay peticiones web ni URL con secretos. Rust devuelve sólo los módulos
// del QR de la conexión activa. El lienzo se borra al ocultar el diálogo.
function createPairingDialog(){
  const dialog=$('pairDialog'),canvas=$('pairCanvas'),message=$('pairLoading');
  let req=0,timer;
  function clear(){
    clearTimeout(timer);
    ++req;
    canvas.width=canvas.height=0;
    canvas.hidden=true;
  }
  function close(){
    if(dialog.open){clear();dialog.close()}
  }
  $('pairShow').onclick=()=>{
    if(!share.enabled||!share.address||!share.code||view!=='settings')return;
    showCode=false;
    drawCode();
    message.hidden=false;
    message.textContent='Preparando código…';
    dialog.showModal();
    timer=setTimeout(close,120000);
    send('pairQR',{req:++req});
  };
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)close();
  };
  $('pairClose').onclick=close;
  function receive(event){
    if(!dialog.open||view!=='settings'||event.req!==req||!share.enabled)return;
    const a=event.matrix,n=a?.length;
    if(!Array.isArray(a)||n<21||n>177||a.some(row=>typeof row!=='string'||row.length!==n||/[^01]/.test(row))){
      message.textContent='No se pudo generar el código. Comprueba la conexión y vuelve a intentarlo.';
      return;
    }
    const unit=Math.max(1,Math.floor(Math.min(290,innerHeight*.44)/(n+8)));
    canvas.width=canvas.height=(n+8)*unit;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#000';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      if(a[y][x]==='1')ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
    }
    message.hidden=true;canvas.hidden=false;
  }
  return {receive,close};
}

function createListeningReport(){
  const scope=$('listenScope'),report=$('listenReport'),wait=$('listenWait');
  const num=n=>Number(n||0).toLocaleString('es-ES');
  const hour=n=>String(n%24).padStart(2,'0');
  const period=n=>hour(n)+':00 – '+hour(n+1)+':00';
  const empty=text=>'<p class="listenEmpty">'+text+'</p>';
  const duration=ms=>{
    const m=Math.floor(ms/60000);
    return m>=60?Math.floor(m/60)+' h '+m%60+' min':m?m+' min':Math.floor(ms/1000)+' s';
  };
  const deviceLabel=(devices,i)=>{
    const d=devices[i],duplicates=devices.filter(v=>v.label===d.label);
    return d.label+(duplicates.length>1?' '+(duplicates.indexOf(d)+1):'')+(d.local?' · Esta PC':'');
  };
  const counts=d=>num(d.plays)+(d.plays===1?' reproducción':' reproducciones')+' · '+num(d.skips)+(d.skips===1?' salto':' saltos');
  const meter=(ms,max)=>'<span class="listenMeter"><i style="width:'+Math.min(100,ms/Math.max(max,1)*100)+'%"></i></span>';
  const line=(label,detail,value,ms,max)=>
    '<span class="listenName"><strong title="'+safe(label)+'">'+safe(label)+'</strong>'+
    (detail?'<small title="'+safe(detail)+'">'+safe(detail)+'</small>':'')+'</span>'+
    '<b>'+safe(value)+'</b>'+meter(ms,max);
  let req=0,device='',last=null,expanded=new Set();
  function request(){
    if(view!=='listening')return;
    if(report.hidden){wait.hidden=false;wait.textContent='Cargando historial…'}
    send('stats',{req:++req,deviceId:device});
  }
  function sync(){
    $('listenSync').textContent=!share.enabled?'Historial local. Activa la sincronización en Ajustes para reunir tus equipos.':
      share.stats==='unsupported'?'Actualiza el servidor para compartir las estadísticas.':
      share.stats==='ok'?'El historial se comparte con los equipos de tu biblioteca.':
      'Tus escuchas de esta PC se guardan aquí mientras se actualizan los demás equipos.';
  }
  function error(event){
    if(event.req!==req)return;
    wait.hidden=false;
    wait.textContent=event.message||'No se pudo leer el historial. Vuelve a intentarlo.';
  }
  function hours(data){
    const max=Math.max(...data,0);
    $('listenPeak').textContent=max?period(data.indexOf(max)):'';
    $('listenHours').innerHTML=data.map((ms,i)=>{
      const label=period(i)+' · '+duration(ms);
      return '<span title="'+label+'" role="img" aria-label="'+label+'"><i class="'+(ms&&ms===max?'peak':'')+
        '" style="height:'+(ms?Math.max(6,ms/max*100):0)+'%"></i></span>';
    }).join('');
  }
  function ranking(id,rows,render,placeholder){
    const more=expanded.has(id),max=Math.max(1,...rows.map(d=>d.ms));
    const html=rows.length?rows.slice(0,more?rows.length:5).map((d,i)=>render(d,i,max)).join('')+
      (rows.length>5?'<button class="listenMore" aria-expanded="'+more+'" data-more="'+id+'">'+
        (more?'Ver menos':'Ver '+rows.length)+'</button>':''):empty(placeholder);
    const node=$(id),focus=node.contains(document.activeElement)?document.activeElement:null;
    const selected=focus?[...node.querySelectorAll('button')].indexOf(focus):-1;
    if(node.innerHTML===html)return;
    node.innerHTML=html;
    if(focus)(focus.dataset.more?node.querySelector('.listenMore'):node.querySelectorAll('button')[selected])?.focus({preventScroll:true});
  }
  function tracks(skips){
    return (d,i)=>{
      const t=lookup.get(d.id),count=skips?d.skips:d.plays;
      const action=t?'button':'div';
      return '<'+action+' class="listenTrack" '+(t?'data-act="select" data-id="'+safe(t.id)+'" title="Reproducir '+safe(d.title)+'"':'')+'>'+
        '<span>'+String(i+1).padStart(2,'0')+'</span><img alt="" src="'+safe(art(t))+'"><span class="listenName">'+
        '<strong>'+safe(d.title)+'</strong><small>'+safe(d.artist)+'</small></span><b>'+num(count)+'</b><span class="srQueue">'+(skips?' saltos':' reproducciones')+'</span>'+
        '</'+action+'>';
    };
  }
  function overview(data){
    ranking('listenArtists',data.artists,(d,i,max)=>
      '<div class="listenEntry">'+line(d.name,'',duration(d.ms),d.ms,max)+'</div>','Reproduce música para ver tus artistas favoritos.');
    ranking('listenTracks',data.tracks.filter(d=>d.plays>0),tracks(false),'Aún no has completado una reproducción.');
    ranking('listenGenres',data.genres,(d,i,max)=>
      '<div class="listenEntry">'+line(d.name,'',duration(d.ms),d.ms,max)+'</div>','Aquí aparecerán los géneros de las canciones que tengan esa etiqueta.');
    ranking('listenSkipped',data.skipped.filter(d=>d.skips>0),tracks(true),'Todavía no has saltado ninguna canción.');
    ranking('listenMonths',[...data.months].reverse(),(d,i,max)=>{
      const [yr,mo]=d.month.split('-').map(Number);
      const month=new Date(yr,mo-1,1).toLocaleDateString('es-ES',{month:'long',year:'numeric'});
      const label=month[0].toUpperCase()+month.slice(1);
      return '<div class="listenEntry">'+line(label,[d.artist,d.genre].filter(Boolean).join(' · '),duration(d.ms),d.ms,max)+'</div>';
    },'Con el tiempo verás el artista y el género que más escuchas cada mes.');
    ranking('listenDevices',data.devices,(d,i,max)=>
      '<button class="listenEntry" data-scope="'+safe(d.id)+'" aria-pressed="'+(d.id===device)+'">'+
      line(deviceLabel(data.devices,i),counts(d),duration(d.ms),d.ms,max)+'</button>','Aún no hay dispositivos con escuchas.');
  }
  function receive(data){
    if(data.req!==req||view!=='listening')return;
    if(!Array.isArray(data.devices)||!Array.isArray(data.hours)||data.hours.length!==24)return error(data);
    if(device&&!data.devices.some(d=>d.id===device)){device='';request();return}
    if(!last||data.devices.map((d,i)=>d.id+deviceLabel(data.devices,i)).join('|')!==
        last.devices.map((d,i)=>d.id+deviceLabel(last.devices,i)).join('|')){
      scope.replaceChildren(new Option('Todos los equipos',''),...data.devices.map((d,i)=>new Option(deviceLabel(data.devices,i),d.id)));
    }
    scope.value=device;
    last=data;
    wait.hidden=true;report.hidden=false;
    const m=Math.floor(data.totalMs/60000),h=Math.floor(m/60);
    $('listenTotal').innerHTML=num(h)+' <small>h</small> '+String(m%60).padStart(2,'0')+' <small>min</small>'+
      (m===0?' '+Math.floor(data.totalMs/1000)+' <small>s</small>':'');
    $('listenTotal').title=num(m)+' min';
    $('listenPlays').textContent=num(data.plays)+(data.plays===1?' reproducción':' reproducciones');
    $('listenSkips').textContent=num(data.skips)+(data.skips===1?' salto':' saltos');
    hours(data.hours);
    overview(data);
    sync();
  }
  function choose(id){
    device=id;scope.value=id;$('listening').scrollTop=0;
    expanded.clear();report.hidden=true;request();
  }
  scope.onchange=()=>choose(scope.value);
  $('listenRefresh').onclick=request;
  report.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-scope')){
      choose(device===b.dataset.scope?'':b.dataset.scope);
      scope.focus({preventScroll:true});
    }
    if(b.hasAttribute('data-more')&&last){
      const id=b.dataset.more;
      if(expanded.has(id))expanded.delete(id);else expanded.add(id);
      overview(last);
    }
  });
  return {request,receive,error,sync};
}
