'use strict';
// El contador avanza con el reloj de audio, tanto en reproducción nativa como
// en Web Audio. Cada TV envía la última instantánea de su propio dispositivo.
function createHistory(read,save) {
  const clean=value=>Array.from(String(value || '').replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim()).slice(0,280).join('');
  const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
  const valid=d=>d && /^[0-9a-f]{32}$/.test(d.id) && d.tracks && d.months &&
    Number.isSafeInteger(d.version) && Array.isArray(d.hours) && d.hours.length===24;
  let local=read('history',null);
  if (!valid(local)) {
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    local={id:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),label:'LG webOS',
      version:1,tracks:{},hours:Array(24).fill(0),months:{}};
    save('history',local);
  }
  let others=[], selected='', status='', syncing=false, generation=0, peerId='';
  let changed=false, savedAt=0, heard=0, played=false, anchor=null, dayKey='';
  let lastRender=0;
  const $=id=>document.getElementById(id);
  const text=(id,txt)=>{$(id).textContent=txt;};
  function flush() {
    if (!changed) return;
    save('history',local);
    savedAt=performance.now();
    changed=false;
  }
  function touch() {
    local.version++;
    changed=true;
    if (performance.now()-savedAt>=10000) flush();
  }
  function credit(track,duration,ms) {
    if (!ms || !track || !track.id || !Number.isFinite(duration) || duration<=0) return;
    const now=new Date(), hour=now.getHours();
    const key=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
    const id=track.id;
    if (!own(local.tracks,id)) {
      local.tracks[id]={title:clean(track.name),artist:clean(track.artist),
        genre:clean(track.genre),ms:0,plays:0,skips:0};
    }
    const t=local.tracks[id];
    if (!local.months[key]) {
      local.months[key]={};
      const keys=Object.keys(local.months).sort();
      if (keys.length>24) delete local.months[keys.find(k=>k!==key)];
    }
    const month=local.months[key];
    if (!own(month,id)) month[id]={ms:0,plays:0};
    if (dayKey!==key) {
      dayKey=key;
      if (track.name) t.title=clean(track.name);
      if (track.artist) t.artist=clean(track.artist);
      if (track.genre) t.genre=clean(track.genre);
    }
    heard+=ms;
    t.ms+=ms;
    local.hours[hour]+=ms;
    month[id].ms+=ms;
    if (!played && heard>=Math.min(30000,duration*500)) {
      played=true;
      t.plays++;
      month[id].plays++;
    }
    touch();
  }
  function sample(track,audio) {
    const now=performance.now(), pos=audio.currentTime*1000;
    if (anchor && anchor.id===track.id) {
      const wall=now-anchor.at, moved=pos-anchor.pos;
      // Solo se contabiliza el avance real. Ignora saltos externos al mando,
      // cambios de fuente y las discontinuidades del decodificador.
      if (moved>0 && moved<=wall+180 && wall>0 && wall<10000) {
        credit(track,audio.duration,Math.round(Math.min(wall+120,moved)));
      }
    }
    anchor=audio.paused || audio.waiting ? null : {id:track.id,at:now,pos};
    if (!anchor) flush();
    if (!$('statsView').hidden && now-lastRender>=3000) render();
  }
  function discontinuity() { anchor=null; }
  function finish(track,audio,manual) {
    sample(track,audio);
    if (manual && heard>0 && audio.duration>0 && audio.currentTime<audio.duration*.9 &&
        own(local.tracks,track.id)) {
      local.tracks[track.id].skips++;
      touch();
    }
    anchor=null; heard=0; played=false; dayKey='';
    flush();
  }
  function linked(peer) {
    const next=peer && peer.stats && peer.serverId || '';
    if (next===peerId && peer) return;
    generation++; syncing=false; peerId=next;
    selected=''; status='';
    const cache=read('history.peers',null);
    others=next && cache && cache.serverId===next && Array.isArray(cache.devices)
      ? cache.devices.filter(d=>valid(d) && d.id!==local.id) : [];
    if (!peer || (cache && cache.serverId!==next)) save('history.peers',null);
  }
  async function sync(peer,request) {
    if (!peer || !peer.stats || !peerId || syncing) return;
    syncing=true;
    const token=generation;
    flush();
    try {
      const data=await request(peer,'/sync/stats',local);
      if (token!==generation) return;
      if (!Array.isArray(data.devices)) throw Error();
      const seen=new Set([local.id]);
      others=data.devices.filter(d=>{
        if (!valid(d) || seen.has(d.id)) return false;
        seen.add(d.id);
        return true;
      });
      // Se puede consultar la última copia de los demás incluso sin la PC.
      // Da prioridad al registro de esta TV si queda poco almacenamiento.
      const snapshot={serverId:peerId,devices:others};
      if (JSON.stringify(snapshot).length<600000) save('history.peers',snapshot);
      else save('history.peers',null);
      status='Sincronizado';
    } catch (_) {
      if (token===generation) status='Sin sincronizar';
    } finally {
      if (token===generation) {
        syncing=false;
        if (!$('statsView').hidden) render();
      }
    }
  }
  function devices() { return [local].concat(others); }
  function cycle(delta) {
    const choices=[''].concat(devices().map(d=>d.id));
    selected=choices[(choices.indexOf(selected)+delta+choices.length)%choices.length];
    render();
  }
  function summarize(group) {
    const tracks=new Map(), artists=new Map(), genres=new Map(), months=new Map();
    const hours=Array(24).fill(0);
    const add=(map,k,n)=>{
      if (!k) return;
      const name=k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      const row=map.get(name) || {label:k,ms:0};
      row.ms+=n; map.set(name,row);
    };
    let ms=0,plays=0,skips=0;
    for (const d of group) {
      d.hours.forEach((n,i)=>{hours[i]+=n;});
      for (const id of Object.keys(d.tracks)) {
        const t=d.tracks[id];
        if (!t.ms) continue;
        if (!tracks.has(id)) tracks.set(id,{name:t.title || id,plays:0,skips:0,ms:0});
        const row=tracks.get(id);
        row.plays+=t.plays; row.skips+=t.skips; row.ms+=t.ms;
        ms+=t.ms; plays+=t.plays; skips+=t.skips;
        if (t.artist!=='Artista desconocido') add(artists,t.artist,t.ms);
        add(genres,t.genre,t.ms);
      }
      for (const [key,entries] of Object.entries(d.months)) {
        if (!months.has(key)) months.set(key,{artists:new Map(),genres:new Map()});
        const month=months.get(key);
        for (const [id,stat] of Object.entries(entries)) {
          if (!own(d.tracks,id)) continue;
          const t=d.tracks[id];
          if (t.artist!=='Artista desconocido') add(month.artists,t.artist,stat.ms);
          add(month.genres,t.genre,stat.ms);
        }
      }
    }
    return {ms,plays,skips,tracks,artists,genres,months,hours};
  }
  function time(ms) {
    const mins=Math.floor(ms/60000);
    if (!mins) return Math.floor(ms/1000)+' s';
    return mins<60 ? mins+' min' : Math.floor(mins/60)+' h '+mins%60+' min';
  }
  function render() {
    lastRender=performance.now();
    const all=devices();
    const index=all.findIndex(d=>d.id===selected);
    if (index<0) selected='';
    const label=index<0 ? 'Todos los dispositivos' : index===0 ? 'Esta TV' :
      all[index].label+(all.filter(d=>d.label===all[index].label).length>1?' · '+all[index].id.slice(-4):'');
    text('statsDevice',label);
    $('statsScope').setAttribute('aria-label',label+'. Usa las flechas para cambiar de dispositivo.');
    text('statsStatus', (peerId ? (status || 'Última copia') : 'En esta TV')+' · '+all.length+(all.length===1?' equipo':' equipos'));
    const summary=summarize(index<0 ? all : [all[index]]);
    const {ms,plays,skips,tracks,artists,genres,months,hours}=summary;
    text('statsTime',time(ms));
    text('statsMinutes',ms>=3600000 ? Math.floor(ms/60000)+' min de escucha' : 'de escucha');
    text('statsPlays',plays);
    text('statsTracks',tracks.size);
    text('statsSkips',skips);
    const top=map=>Array.from(map.values(),r=>[r.label,r.ms]).sort((a,b)=>b[1]-a[1]).slice(0,3);
    function rows(id,items,empty) {
      const list=$(id);
      list.textContent='';
      if (!items.length) {
        const note=document.createElement('li');
        note.className='statEmpty'; note.textContent=empty; list.appendChild(note);
      }
      for (const [name,value] of items) {
        const item=document.createElement('li');
        const title=document.createElement('span'),number=document.createElement('b');
        title.textContent=name; number.textContent=value;
        item.appendChild(title); item.appendChild(number); list.appendChild(item);
      }
    }
    const songs=field=>Array.from(tracks.values()).filter(t=>t[field])
      .sort((a,b)=>b[field]-a[field] || b.ms-a.ms).slice(0,3).map(t=>[t.name,t[field]]);
    const times=map=>top(map).map(([k,v])=>[k,time(v)]);
    rows('statsSongs',songs('plays'),'Escucha una canción para empezar.');
    rows('statsSkipped',songs('skips'),'Todavía no has saltado canciones.');
    rows('statsArtists',times(artists),'Sin datos de artistas.');
    rows('statsGenres',times(genres),'Escucha pistas que incluyan el género en sus etiquetas.');
    const names='Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic'.split(' ');
    const trend=Array.from(months.keys()).sort().reverse().slice(0,3).map(key=>{
      const {artists,genres}=months.get(key);
      const title=[top(artists)[0],top(genres)[0]].filter(Boolean).map(row=>row[0]).join(' · ');
      return [title || 'Sin etiquetas',names[Number(key.slice(-2))-1]+' '+key.slice(0,4)];
    });
    rows('statsTrend',trend,'Aquí aparecerán tus artistas y géneros de cada mes.');
    const graph=$('statsHours'), max=Math.max(...hours);
    graph.textContent='';
    hours.forEach((n,i)=>{
      const bar=document.createElement('span');
      bar.style.height=(n ? Math.max(8,100*n/max) : 4)+'%';
      if (n && n===max) bar.className='peak';
      bar.setAttribute('aria-label',i+' h, '+time(n)); graph.appendChild(bar);
    });
    const peak=hours.indexOf(max), hh=n=>String(n%24).padStart(2,'0')+':00';
    text('statsPeak',max ? 'Más activo de '+hh(peak)+' a '+hh(peak+1) : 'Sin horas registradas');
  }
  return {sample,finish,flush,discontinuity,linked,sync,cycle,render,
    offline:()=>{status='Sin conexión'; if (!$('statsView').hidden) render();}};
}
