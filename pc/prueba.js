// Prueba interna del ejecutable. Solo se habilita con --prueba en una biblioteca temporal.
window.addEventListener('DOMContentLoaded',async()=>{
 const result=msg=>window.Surco.send(JSON.stringify({op:'test',result:msg}));
 let lastError='';
 window.addEventListener('error',e=>{lastError=e.message});
 try {
   const sel=q=>document.querySelector(q);
   const click=q=>sel(q).click();
   const until=async(check,name,attempts=450)=>{
     for(let i=0;i<attempts;i++){
       if(check())return;
       await new Promise(resolve=>setTimeout(resolve,50));
     }
     throw Error(name+' · '+sel('#toast').textContent+' '+lastError);
   };
   await until(()=>document.querySelectorAll('#songs .row').length===3,'biblioteca');
   const transport=['#cycle','[data-act=prev]','[data-act=toggle]:not(#deck)','[data-act=next]','#shuffle','#lyricToggle'];
   if(!transport.every(q=>document.querySelectorAll(q).length===1&&sel('#mini '+q)?.offsetWidth))
     throw Error('controles inferiores');
   const vinyl=()=>until(()=>sel('#deck').offsetWidth&&!sel('#lyrics').offsetWidth,'volver al vinilo');
   await document.fonts.ready;
   if(!sel('#miniArt').naturalWidth) await until(()=>sel('#miniArt').naturalWidth>0,'portada');
   click('#like');
   await until(()=>sel('#like').classList.contains('liked'),'favorita');
   click('[data-filter="favorites"]');
   await until(()=>document.querySelectorAll('#songs .row').length===1,'filtro');
   click('[data-filter="all"]');
   click('#deck');
   await until(()=>Number(sel('#seek').value)>100,'audio');
   sel('#seek').value=34000;sel('#seek').dispatchEvent(new Event('change'));
   await until(()=>Number(sel('#seek').value)>34100,'búsqueda de audio');
   click('footer [data-act="toggle"]');
   await until(()=>!document.body.classList.contains('playing'),'pausa');
   click('#lyricToggle');
   const cue=i=>sel('#lyricLines [aria-current=true]')?.dataset.index===String(i);
   await until(()=>cue(6)&&sel('#lyrics').offsetHeight&&!sel('#deck').offsetHeight,'letra sincronizada');
   const clean=()=>sel('#lyricEdit').offsetWidth&&!sel('#lyricTiming').offsetWidth&&
     !sel('#lyricChange').offsetWidth&&!sel('#lyricSource').offsetWidth;
   if(!clean())throw Error('lectura sin ajustes');
   click('#panelToggle');
   if(!sel('#right').hidden||sel('#lyrics').offsetWidth<innerWidth*.85)throw Error('ampliar letra');
   const original=[innerWidth,innerHeight];
   click('#fullscreenToggle');
   await until(()=>sel('#fullscreenToggle').getAttribute('aria-pressed')==='true'&&
     sel('#lyrics').offsetHeight>sel('#player').offsetHeight*.72&&sel('#lyricToggle').offsetWidth&&cue(6),'pantalla completa nativa');
   click('#fullscreenToggle');
   await until(()=>sel('#fullscreenToggle').getAttribute('aria-pressed')==='false'&&
     Math.abs(innerWidth-original[0])<=1&&Math.abs(innerHeight-original[1])<=1&&cue(6),'restaurar ventana');
   click('#panelToggle');
   if(sel('#right').hidden)throw Error('recuperar biblioteca');
   click('#lyricEdit');
   if(!sel('#lyricChange').offsetWidth||!sel('#lyricLater').offsetWidth)throw Error('ajustes de letra');
   click('#lyricLater');
   click('#lyricLines [data-index="2"]');
   await until(()=>cue(2)&&sel('#seek').value==='11410','salto al verso con ajuste');
   click('#lyricClose');
   await vinyl();
   click('#lyricToggle');
   await until(()=>cue(2)&&sel('#lyricOffset').textContent==='+0,5 s','ajuste persistente de letra');
   if(!clean())throw Error('lectura al volver a abrir la letra');
   click('#lyricEdit');
   click('#lyricOffset');
   await until(()=>sel('#lyricOffset').textContent==='0,0 s','reinicio de ajuste');
   click('#lyricToggle');
   await vinyl();
   window.Surco.send(JSON.stringify({op:'testImport'}));
   await until(()=>document.querySelectorAll('#songs .row').length===4,'importación');
   click('nav [data-go="settings"]');
   if(!sel('#mini').hidden)throw Error('barra en ajustes');
   await until(()=>sel('#settings .light.on'),'servicio local '+sel('#settings .connection').textContent);
   const fade=sel('#crossfade');
   if(!fade||fade.value!=='0'||fade.min!=='0'||fade.max!=='12')throw Error('rango de crossfade');
   for(const seconds of [5,0]){
     fade.value=seconds;
     fade.dispatchEvent(new Event('change'));
     await until(()=>sel('#fadeValue').value===(seconds?'5 s':'Desactivado'),'guardar crossfade');
   }
   if(!document.documentElement.classList.contains('dark'))throw Error('tema inicial');
   click('[data-theme="light"]');
   if(document.documentElement.classList.contains('dark'))throw Error('tema claro');
   click('[data-theme="dark"]');
   click('#linkToggle');
   await until(()=>sel('#syncLight').classList.contains('on')&&sel('#syncAddress').textContent.startsWith('http://127.0.0.1:'),'vincular');
   click('[data-act="revealCode"]');
   if(!/^[a-f0-9]{12}$/.test(sel('#syncCode').textContent))throw Error('código de enlace');
   click('#syncNow');
   await until(()=>!sel('#syncNow').disabled,'reintento de sincronización');
   click('#linkToggle');
   await until(()=>sel('#sharing').hidden,'desactivar sincronización');
   click('nav [data-go="downloads"]');
   await until(()=>sel('#downloads .light.on'),'descargas');
   {
     sel('#url').value=window.pruebaEnlace;
     click('#download');
     await until(()=>sel('#job h2')?.textContent==='Descarga completa'||sel('#job h2')?.textContent==='Con incidencias','descargar',450);
     if(!sel('#job [data-act=downloaded]'))throw Error(sel('#job').textContent);
     click('#job [data-act=downloaded]');
     await until(()=>sel('#songs .choose')?.dataset.id?.startsWith('yt')||sel('#songs .choose')?.dataset.id?.startsWith('sp'),'canción importada');
     click('#songs .choose');
     await until(()=>document.body.classList.contains('playing')&&Number(sel('#seek').value)>150&&sel('#miniArt').naturalWidth>0,'audio descargado');
     click('#deck');
     if(sel('#title').textContent!=='Luz de paso')throw Error('Archivo de prueba incorrecto');
   }
   result('OK · WebView2, portada, biblioteca, favoritas, filtro, audio Opus silenciado, avance, pausa, letra sincronizada, panel lateral, pantalla completa nativa, restaurar ventana, salto por verso, ajuste persistente, crossfade, importación, temas, vínculo local, ajustes, transferencia local y reproducción de la pista transferida.');
 }catch(e){result('ERROR · '+e.message)}
});
