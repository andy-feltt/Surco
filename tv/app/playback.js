'use strict';
// 20 ms en el centro de cada tramo, normalizados como en el núcleo de Surco.
// Se usa al empaquetar las demos y cuando Web Audio ya ha decodificado la pista.
function measureWave(length,rate,read) {
  const window=new Float32Array(Math.min(Math.round(rate*.02),Math.floor(length/34)));
  const levels=Array.from({length:34},(_,i)=>{
    read(window,Math.floor((i+.5)*length/34-window.length/2));
    let sum=0;
    for (const sample of window) sum+=sample*sample;
    return Math.sqrt(sum/Math.max(1,window.length));
  });
  const peak=Math.max(...levels,1e-8);
  return levels.map(v=>Math.floor(10+90*(v/peak)**.7));
}
if (typeof module!=='undefined' && module.exports) module.exports={measureWave};

// webOS solo tiene un decodificador multimedia para la aplicación. Los intentos
// comparten un elemento y nunca mezclan la salida nativa con la de Web Audio.
function createPlayback(el, hooks) {
  let track, local, serial=0, abort=null, url='', route='', pending=false;
  let clock=0, startAt=0, timer=0, audioCtx=null, buffer=null, source=null;
  let trying=false, wanted=false, bytes=null, onFailure=null;
  const duration=()=>buffer ? buffer.duration : Number.isFinite(el.duration)?el.duration:0;
  const currentTime=()=>buffer ? (source ? Math.min(buffer.duration,clock+audioCtx.currentTime-startAt) : clock) : el.currentTime || 0;
  const paused=()=>buffer ? !source : el.paused;
  const active=ticket=>ticket===serial && !document.hidden;
  const report=()=>{hooks.state(); hooks.progress();};
  function stopSource() {
    clearInterval(timer);
    if (!source) return;
    clock=currentTime();
    source.onended=null;
    source.stop();
    source.disconnect();
    source=null;
  }
  function releaseElement() {
    if (onFailure) onFailure(new Error('Reproducción cancelada.'));
    if (el.getAttribute('src')) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (url) URL.revokeObjectURL(url);
    url='';
  }
  function clear() {
    serial++;
    wanted=pending=trying=false;
    if (abort) abort();
    abort=null;
    route='';
    stopSource();
    releaseElement();
    if (audioCtx) audioCtx.close().catch(()=>{});
    audioCtx=buffer=bytes=null;
    clock=0;
  }
  function select(id,isLocal) {
    clear();
    track=id; local=isLocal;
    if (local) {
      route='file';
      el.src=id+'.mp3';
    }
    report();
  }
  async function get(path,post) {
    const pc=hooks.peer(), ticket=serial;
    if (!pc) throw Error('Vincula la PC para reproducir esta canción.');
    await hooks.verifyPeer(pc);
    if (!active(ticket) || pc!==hooks.peer()) throw Error('La conexión cambió.');
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open(post?'POST':'GET',pc.host+path);
      xhr.responseType=post?'json':'arraybuffer';
      xhr.timeout=120000;
      xhr.setRequestHeader('X-Surco-Key',pc.code);
      abort=()=>xhr.abort();
      xhr.onload=()=>{
        if (xhr.status===200 && xhr.response) return resolve(xhr.response);
        const reason={
          401:'Revisa la clave de conexión de la PC.',
          403:'Revisa la red privada y la clave de la PC.',
          404:'La pista todavía no está en la PC. Sincroniza la biblioteca.',
          413:'El MP3 supera los 64 MiB admitidos por la TV.',
          422:'Revisa la pista y FFmpeg con libmp3lame en la PC.',
          503:'La PC está preparando otras canciones. Reintenta en unos segundos.',
          504:'La PC tardó demasiado en convertir la pista.'
        };
        const err=Error(reason[xhr.status] || 'La PC no pudo enviar el audio. HTTP '+xhr.status+'.');
        err.status=xhr.status;
        reject(err);
      };
      xhr.onerror=xhr.ontimeout=xhr.onabort=()=>reject(Error('Sin respuesta de Surco. Comprueba la PC y la red.'));
      xhr.send();
    });
  }
  // Algunas versiones de webOS permiten scripts locales pero no XHR a file://.
  // Cargar el respaldo de la muestra solo cuando el decodificador lo requiere.
  function sampleBytes(id) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const fail=()=>reject(Error('Falta el audio de muestra. Reinstala Surco en la TV.'));
      script.src=id+'.audio.js';
      script.onload=()=>{
        script.remove();
        const encoded=window[id+'Mp3'];
        delete window[id+'Mp3'];
        if (!encoded) return fail();
        const bin=atob(encoded), data=new Uint8Array(bin.length);
        for (let i=0;i<bin.length;i++) data[i]=bin.charCodeAt(i);
        resolve(data.buffer);
      };
      script.onerror=()=>{script.remove(); fail();};
      document.head.appendChild(script);
    });
  }
  function nativePlay(from) {
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>finish(Error('La TV no inició la reproducción.')),16000);
      function finish(error) {
        if (onFailure!==finish) return;
        clearTimeout(timeout);
        onFailure=null;
        el.removeEventListener('playing',started);
        el.removeEventListener('loadedmetadata',position);
        if (error) reject(error); else resolve();
      }
      function position() {
        if (from>0 && el.duration>from) {
          try {el.currentTime=from;} catch (_) { /* La pista aún no permite desplazamiento. */ }
        }
      }
      function started() { if (!el.paused) finish(); }
      onFailure=finish;
      el.addEventListener('playing',started);
      if (el.readyState>=1) position(); else el.addEventListener('loadedmetadata',position);
      try {
        const result=el.play();
        if (result && result.then) result.then(started,finish);
      } catch (e) { finish(e); }
    });
  }
  function startSource() {
    if (clock>=buffer.duration) clock=0;
    source=audioCtx.createBufferSource();
    source.buffer=buffer;
    source.connect(audioCtx.destination);
    source.onended=()=>{
      stopSource(); clock=0; wanted=false; report(); hooks.ended();
    };
    startAt=audioCtx.currentTime;
    source.start(0,clock);
    timer=setInterval(hooks.progress,200);
  }
  async function webAudio(ticket,from) {
    if (!buffer) {
      const Ctx=window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw Error('Este modelo no ofrece Web Audio. Actualiza también Surco para Windows.');
      // PCM estéreo usa mucha más memoria que MP3. Evita agotar la RAM de la TV.
      if (!bytes || bytes.byteLength>12*1024*1024) throw Error('Pista larga. Usa Surco 1.6.1 en la PC y vuelve a vincular.');
      if (!audioCtx) audioCtx=new Ctx();
      const ctx=audioCtx;
      const decoded=await new Promise((resolve,reject)=>{
        ctx.decodeAudioData(bytes,resolve,()=>reject(Error('La TV no pudo decodificar el MP3. Actualiza la PC y prueba otra canción.')));
      });
      if (!active(ticket)) return;
      bytes=null;
      buffer=decoded;
      hooks.decoded(decoded);
      clock=from;
    }
    if (audioCtx.state==='suspended') {
      // Si el televisor solicita un gesto, conservar el audio y reintentar por OK.
      await Promise.race([audioCtx.resume(),new Promise(resolve=>setTimeout(resolve,1200))]);
    }
    if (!active(ticket)) return;
    if (audioCtx.state!=='running') throw new DOMException('Pulsa OK para continuar.','NotAllowedError');
    startSource();
  }
  async function run(recover,from) {
    if (pending || document.hidden) return;
    const ticket=serial, id=encodeURIComponent(track), pc=hooks.peer();
    wanted=pending=trying=true;
    report();
    try {
      if (!local && !route && pc && pc.stream) {
        hooks.toast('Preparando audio en la PC…');
        try {
          const data=await get('/tv/play/'+id,true);
          if (!active(ticket)) return;
          if (!data || !/^\/tv\/stream\/[a-f0-9]{32}\.mp3$/.test(data.path)) throw Error('Respuesta de audio no válida de la PC.');
          route='http';
          el.src=pc.host+data.path;
        } catch (e) {
          if (!active(ticket)) return;
          if (e.status!==404 && e.status!==405 && e.status) throw e;
          // El servidor pudo cambiar tras vincular la TV. El GET antiguo sigue autenticado.
        }
      }
      for (;;) {
        if (!active(ticket)) return;
        if (!route) {
          if (!local && !pc) throw Error('Vincula la PC para reproducir esta canción.');
          const data=local ? await sampleBytes(track) : await get('/tv/audio/'+id,false);
          if (!active(ticket)) return;
          bytes=data;
          if (!local) {
            try {
              url=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));
              route='blob';
              el.src=url;
            } catch (_) { route='web'; }
          } else route='web';
        }
        if (route==='web') {
          await webAudio(ticket,from);
          break;
        }
        if (!recover) {
          try {
            await nativePlay(from);
            break;
          } catch (e) {
            if (!active(ticket)) return;
            if (e.name==='NotAllowedError') throw e;
          }
        }
        recover=false;
        releaseElement();
        route=route==='blob'?'web':'';
        hooks.toast('Probando otra vía de reproducción…');
      }
      if (active(ticket)) hooks.dismiss();
    } catch (e) {
      if (!active(ticket)) return;
      wanted=false;
      if (e.name==='NotAllowedError') hooks.toast('Pulsa OK en Reproducir para autorizar el sonido.');
      else {
        clear();
        if (local) {route='file'; el.src=track+'.mp3';}
        hooks.toast(e.message || 'Error de audio. Revisa la conexión de la PC.');
      }
    } finally {
      if (ticket===serial) {pending=trying=false; abort=null;}
      report();
    }
  }
  function play() {
    if (pending || source || (!el.paused && !el.error)) return;
    return run(false,currentTime());
  }
  function pause() {
    wanted=false;
    if (pending) {
      select(track,local);
      hooks.dismiss();
    } else if (source) stopSource();
    else el.pause();
    report();
  }
  function seek(value) {
    if (!Number.isFinite(value) || !duration()) return;
    const pos=Math.min(duration(),Math.max(0,value));
    if (buffer) {
      const wasPlaying=!!source;
      stopSource();
      clock=pos;
      if (wasPlaying) startSource();
    } else {
      try { el.currentTime=pos; } catch (_) { hooks.toast('Espera a que cargue la canción.'); }
    }
    hooks.progress();
  }
  el.onended=()=>{ if (!source && wanted && !pending) {wanted=false; hooks.ended();} };
  el.ontimeupdate=el.onloadedmetadata=el.onseeked=hooks.progress;
  el.onplay=el.onpause=hooks.state;
  el.onerror=()=>{
    if (!el.error || !el.getAttribute('src') || route==='web') return;
    if (onFailure) onFailure(Error('Audio nativo no disponible.'));
    else if (wanted && !trying) run(true,currentTime());
  };
  return {select,play,pause,seek,get currentTime(){return currentTime();},get duration(){return duration();},
    get paused(){return paused();},get waiting(){return pending;}};
}
