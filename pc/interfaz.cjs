// Ejecutar desde surco/ con Node, Playwright, Microsoft Edge y el motor CLI de Rust compilado.
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),readline=require('readline');
const {spawn}=require('child_process'),assert=require('assert').strict;
const tmp=fs.mkdtempSync(path.resolve('pc','target','ui-'));
for(const name of fs.readdirSync('demo'))fs.copyFileSync('demo/'+name,tmp+'/'+name);
const child=spawn('target/release/surco.exe',[tmp],{windowsHide:true});
const lines=readline.createInterface({input:child.stdout});
let browser;
(async()=>{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1140,height:800}});
 const errors=[],submitted=[];
 let firstStatus=true,lyricsError=false,heldSearch,searches=0;
 const fixtures=['yt'+Buffer.from('SurcoTest02').toString('hex'),'yt'+Buffer.from('SurcoTest03').toString('hex')];
 page.on('pageerror',e=>{errors.push(e);console.error(e)});
 await page.route('http://surco.localhost/**',r=>{
   const name=new URL(r.request().url()).pathname.slice(1);
   if(!/^[a-z0-9./_-]+$/i.test(name)||name.includes('..'))return r.abort();
   const ui=path.join('pc','ui',name);
   const file=fs.existsSync(ui)?ui:path.join('web',name);
   if(!fs.existsSync(file))return r.abort();
   return r.fulfill({path:file});
 });
 await page.exposeFunction('testSend',text=>{
  let cmd=JSON.parse(text);
  if(cmd.op==='fullscreen'){
    assert.equal(typeof cmd.value,'boolean');
    return page.evaluate(value=>window.onSurco({type:'fullscreen',value}),cmd.value);
  }
  // El núcleo interpreta una letra real. Para las letras se simulan el selector y HTTPS.
  if(cmd.op==='lyrics_pick'){
    cmd.op='lyrics_import';
    cmd.text=cmd.id==='demo1'?fs.readFileSync('demo/Marea-baja.lrc','utf8'):'Primera línea\nTexto <sin tiempos>';
    return child.stdin.write(JSON.stringify(cmd)+'\n');
  }
  if(cmd.op==='lyrics_search'){
    searches++;
    if(lyricsError)return page.evaluate(event=>window.onSurco(event),{
      ...cmd,type:'lyrics',kind:'error',message:'No se pudo conectar con LRCLIB.'
    });
    if(searches===2){heldSearch=cmd;return}
    const results=[{trackName:'Órbita',artistName:'Vega Solar',duration:77,syncedLyrics:'[00:00.00]Estrellas\n[00:10.00]en órbita'}];
    return child.stdin.write(JSON.stringify({...cmd,op:'lyrics_result',revision:0,results})+'\n');
  }
  if(cmd.op==='net'){
    // Respuestas locales prefijadas para dos tipos de lista, con un corte de red.
    const response={type:'net',req:cmd.req,data:{ok:true,name:'Surco'}};
    if(cmd.path==='/jobs'){
      submitted.push(cmd.url);
      response.data={id:'0123456789abcdef'};
    }else if(cmd.path.startsWith('/jobs/')){
      if(firstStatus){response.error='Sin conexión';firstStatus=false}
      else response.data={status:'done',total:2,items:fixtures.map((id,i)=>({status:'ready',id,title:'Pista '+i}))};
    }else if(cmd.path.startsWith('/audio/')){
      const id=cmd.path.slice(7),index=fixtures.indexOf(id);
      assert.ok(index>=0);
      fs.copyFileSync('demo/demo'+(index+2)+'.opus',tmp+'/'+id+'.opus');
      child.stdin.write(JSON.stringify({op:'import',id,filename:id+'.opus'})+'\n');
    }
    return page.evaluate(event=>window.onSurco(event),response);
  }
  if(cmd.op==='syncSet'||cmd.op==='syncNow'){
    return page.evaluate(event=>window.onSurco(event),{type:'sync',enabled:cmd.enabled!==false,address:'http://192.168.1.25:8787',code:'abcdef123456',status:'ok',message:'PC sincronizada con el servidor'});
  }
  if(!['theme','volume','syncStatus'].includes(cmd.op))child.stdin.write(text+'\n');
 });
 lines.on('line',line=>page.evaluate(x=>window.onSurco(x),JSON.parse(line)).catch(()=>{}));
 await page.addInitScript(()=>{window.Surco={send:t=>window.testSend(t)}});
 await page.goto('http://surco.localhost/index.html');
 page.setDefaultTimeout(10000);
 await page.waitForFunction(()=>document.querySelector('#title').textContent==='Marea baja');
 await page.evaluate(()=>document.fonts.ready);
 const snap=async name=>page.screenshot({path:'pc/target/'+name+'.png',animations:'disabled',timeout:20000});
 const click=sel=>page.locator(sel).first().click();
 const transport=async()=>assert(await page.evaluate(()=>{
   const mini=document.querySelector('#mini'),bar=mini.getBoundingClientRect();
   const buttons=['[data-act=prev]','[data-act=toggle]:not(#deck)','[data-act=next]','#cycle','#shuffle','#lyricToggle'];
   if(!buttons.every(q=>document.querySelectorAll(q).length===1&&mini.querySelector(q)))return false;
   const controls=[...mini.querySelectorAll('button,input')].map(b=>b.getBoundingClientRect()).sort((a,b)=>a.left-b.left);
   return controls.every((r,i)=>r.width>0&&r.height>0&&r.top>=bar.top&&r.bottom<=bar.bottom&&
     r.left>=0&&r.right<=innerWidth&&(!i||controls[i-1].right<=r.left+1));
 }),'Controles únicos y visibles en la barra inferior a '+page.viewportSize().width+' px');
 const inlineLyrics=async()=>assert(await page.evaluate(()=>{
   const css=getComputedStyle(document.querySelector('#lyrics'));
   return css.backgroundColor==='rgba(0, 0, 0, 0)'&&css.backgroundImage==='none'&&css.boxShadow==='none'&&
     css.borderTopWidth==='0px'&&['#deck','.track-meta'].every(q=>!document.querySelector(q).offsetHeight);
 }),'Letra sin tarjeta en el mismo reproductor');
 const vinyl=async()=>{
   await page.waitForSelector('#lyrics',{state:'hidden'});
   await page.waitForSelector('#deck');
   await page.waitForSelector('#lyricToggle[aria-pressed=false]');
 };
 await transport();
 await snap('Inicio');
 const initialRepeat=await page.evaluate(()=>state.repeat);
 for(let i=1;i<=3;i++){
   await click('#mini #cycle');
   await page.waitForFunction(n=>state.repeat===n&&
     document.querySelector('#cycle').getAttribute('aria-pressed')===String(n!==0)&&
     document.querySelector('#cycle').classList.contains('single')===(n===2),(initialRepeat+i)%3);
 }
 for(const mode of [true,false]){
   await click('#mini #shuffle');
   await page.waitForSelector('#shuffle[aria-pressed="'+mode+'"]');
   await transport();
 }
 await click('.play');
 await page.waitForSelector('body.playing');
 await page.evaluate(()=>onSurco({type:'time',position:33604}));
 await page.waitForTimeout(1050);
 await snap('Reproductor');
 await click('#panelToggle');
 await page.setViewportSize({width:1906,height:1010});
 await page.mouse.move(1,1);await transport();await snap('Reproductor-Solo');
 await page.setViewportSize({width:1140,height:800});
 await click('#panelToggle');
 const cue=i=>page.waitForSelector('#lyricLines [data-index="'+i+'"][aria-current=true]');
 const lyricTools=async(expanded,timed=true)=>{
   await page.waitForSelector('#lyricEdit[aria-expanded="'+expanded+'"]');
   assert(await page.evaluate(([show,timed])=>{
     const visible=q=>!!document.querySelector(q).offsetWidth;
     return ['#lyricSource','#lyricChange'].every(q=>visible(q)===show)&&
       ['#lyricTiming','#lyricEarlier','#lyricOffset','#lyricLater'].every(q=>visible(q)===(show&&timed));
   },[expanded,timed]),'Ajustes de letra '+(expanded?'visibles':'ocultos'));
 };
 const tick=position=>page.evaluate(position=>onSurco({type:'time',position}),position);
 await page.keyboard.press('l');
 await page.waitForSelector('#lyricPick');
 assert(await page.locator('#lyricSearch').isHidden());
 assert(await page.locator('#lyricEdit').isHidden());
 await click('#lyricPick');
 await cue(6);
 await tick(40400);await cue(7);
 await page.mouse.move(705,50);
 await page.waitForTimeout(550);
 await inlineLyrics();
 await lyricTools(false);
 await snap('Letra');
 assert.equal((await page.locator('#lyricToggle').textContent()).trim(),'');
 assert(await page.locator('#lyricToggle svg').isVisible());
 assert(await page.evaluate(()=>document.querySelector('header').offsetHeight<72&&document.querySelector('footer').offsetHeight<80));
 const panel=async expanded=>{
   await page.waitForSelector('#panelToggle[aria-expanded="'+expanded+'"]');
   assert.equal(await page.locator('#right').isVisible(),expanded);
   assert.equal(await page.locator('#library').isVisible(),expanded);
 };
 const fullscreen=on=>page.waitForSelector('#fullscreenToggle[aria-pressed="'+on+'"]');
 await click('#fullscreenToggle');await fullscreen(true);
 await page.keyboard.press('Escape');await fullscreen(false);
 await cue(7);
 await page.keyboard.press('F11');await fullscreen(true);
 await click('#fullscreenToggle');await fullscreen(false);
 await page.keyboard.press('b');await panel(false);
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.locator('#lyricToggle').evaluate(b=>b.click());
 assert(await page.locator('#deck').isVisible());
 await page.locator('#lyricToggle').evaluate(b=>b.click());
 await cue(7);
 await page.emulateMedia({reducedMotion:'no-preference'});
 // Varios clics antes de que termine el fundido deben respetar el último pedido.
 assert(await page.locator('#lyricToggle').evaluate(b=>{
   b.click();b.click();b.click();
   return document.querySelector('#stage').getAnimations().some(a=>a.effect.getKeyframes().at(-1).opacity==='0');
 }));
 await vinyl();await panel(false);
 assert.equal(await page.locator('#seek').inputValue(),'40400');
 await click('#lyricToggle');await cue(7);await panel(false);
 await click('nav [data-go="downloads"]');await click('#downloads [data-act=closePanel]');await panel(false);
 await click('#mini [data-go=queueList]');await click('#queueList [data-act=closePanel]');await panel(false);
 await click('nav [data-go="settings"]');await click('#settings [data-act=back]');await panel(false);
 await cue(7);
 await click('nav [data-go="library"]');await panel(true);
 await page.keyboard.press('b');await panel(false);
 await click('#search');await panel(true);
 const centered=expanded=>page.waitForFunction(expanded=>{
   const rect=q=>document.querySelector(q).getBoundingClientRect();
   const a=rect('.verse[aria-current]'),b=rect('#lyricLines'),frame=rect('#lyrics');
   return b.height>0&&Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<3&&
     (!expanded||frame.width>innerWidth*.85);
 },expanded);
 for(const [width,height] of [[730,530],[848,611],[960,690],[1366,645],[1920,990],[1140,800]]){
   await page.setViewportSize({width,height});
   await centered(false);
   await transport();
   await lyricTools(false);
   if(width===730||width===1920)await snap('Letra'+width);
   await click('#lyricEdit');await lyricTools(true);await centered(false);
   assert(await page.evaluate(()=>['#lyrics','.lyricHead','#lyricTiming','.timeline'].every(q=>{
     const e=document.querySelector(q);
     return e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1;
   })&&document.querySelector('#lyricClose').getBoundingClientRect().right<document.querySelector('#lyrics').getBoundingClientRect().right),String(width));
   if(width===730||width===1140){await page.mouse.move(1,1);await snap('Letra-Ajustes'+(width===730?'730':''))}
   await click('#lyricEdit');await lyricTools(false);await centered(false);
   await click('#panelToggle');await panel(false);await centered(true);
   assert(await page.evaluate(()=>{
     const rect=q=>document.querySelector(q).getBoundingClientRect();
     const f=rect('#lyrics'),lines=document.querySelector('#lyricLines');
     return f.left>0&&f.right<innerWidth&&f.top>=rect('header').bottom&&f.bottom<=rect('footer').top&&
       lines.scrollWidth<=lines.clientWidth+1&&['#lyricClose','#lyricEdit','.verse[aria-current]'].every(q=>{
         const r=rect(q);
         return r.width>0&&r.top>=f.top&&r.bottom<=f.bottom&&r.left>=f.left&&r.right<=f.right;
       });
   }),'Letra ampliada en '+width);
   if(width===1140){await page.mouse.move(1,1);await snap('Letra-Ampliada')}
   await page.keyboard.press('F11');await fullscreen(true);await centered(true);
   assert(await page.evaluate(()=>{
     const rect=q=>document.querySelector(q).getBoundingClientRect();
     const f=rect('#lyrics');
     const player=rect('#player'),bar=rect('#mini');
     return f.height>player.height*.72 && f.top>=0 && f.bottom<=bar.top &&
       player.bottom===bar.top && player.width===innerWidth && !rect('header').height &&
       document.querySelector('#player').scrollHeight<=player.height+1 &&
       ['#panelToggle','#fullscreenToggle','#lyricClose','#lyricEdit'].every(q=>{
         const b=rect(q);return b.width>0 && b.top>f.top && b.right<f.right;
       });
   }),'Pantalla completa en '+width);
   await transport();
   if(width===1140)await snap('Letra-Completa');
   await click('#lyricEdit');await lyricTools(true);await centered(true);
   await click('#lyricEdit');await lyricTools(false);
   await page.keyboard.press('Escape');await fullscreen(false);await centered(true);
   await panel(false);await cue(7);
   await click('#panelToggle');await panel(true);await centered(false);
 }
 await tick(38179);await cue(6);
 await tick(38180);await cue(7);
 await tick(5450);await cue(1);
 await page.locator('#lyricLines').hover();
 await page.mouse.wheel(0,250);
 await page.waitForSelector('#lyricFollow');
 await lyricTools(false);
 await tick(10910);await cue(2);
 await click('#lyricFollow');
 await page.waitForSelector('#lyricFollow',{state:'hidden'});
 await click('#lyricEdit');await lyricTools(true);
 await click('#lyricLater');await cue(1);
 await click('#lyricClose');await vinyl();await click('#lyricToggle');await cue(1);
 await lyricTools(false);await click('#lyricEdit');await lyricTools(true);
 assert.equal(await page.locator('#lyricOffset').textContent(),'+0,5 s');
 await click('#lyricLines [data-index="2"]');await cue(2);
 await page.waitForFunction(()=>document.querySelector('#seek').value==='11410');
 await click('#lyricOffset');
 await page.waitForFunction(()=>document.querySelector('#lyricOffset').textContent==='0,0 s');
 await click('[data-act=next]');
 await page.waitForSelector('#lyricPick');
 assert.equal(await page.locator('.verse').count(),0);
 await click('#lyricPick');
 await page.waitForSelector('#lyricLines p.verse');
 await lyricTools(false,false);
 await click('#lyricEdit');await lyricTools(true,false);
 assert.equal(await page.locator('p.verse').last().textContent(),'Texto <sin tiempos>');
 await click('#lyricChange');await page.keyboard.press('Escape');
 await page.waitForSelector('#lyricLines p.verse');
 await page.keyboard.press('Escape');await lyricTools(false,false);
 await click('#lyricEdit');
 await click('#songs [data-id="demo1"]');await cue(0);
 await lyricTools(false);
 await click('nav [data-go="settings"]');
 await click('[data-theme=light]');await tick(33604);await cue(6);
 await click('nav [data-go="library"]');await inlineLyrics();await snap('Letra-Claro');
 await click('nav [data-go="settings"]');await click('[data-theme=dark]');
 await click('nav [data-go="library"]');
 // El motor lee la versión aceptada en disco después de emitir lyrics_changed.
 // Aplicar cambios en la canción actual debe conservar el tiempo y la reproducción.
 const version=Date.now()+2000;
 const publish=(id,revision,offset,lines)=>child.stdin.write(JSON.stringify({
   op:'sync_lyrics_apply',id,document:{version,revision,source:'LRCLIB',offset,lines,instrumental:!lines.length}
 })+'\n');
 const synced=[{ms:0,text:'Primera línea'},{ms:33500,text:'Segunda línea'}];
 publish('demo1',1,0,synced);
 await page.waitForFunction(()=>document.querySelector('.verse[aria-current]')?.textContent==='Segunda línea');
 publish('demo1',2,500,synced);
 await page.waitForFunction(()=>document.querySelector('#lyricOffset').textContent==='+0,5 s');
 await cue(0);
 assert.equal(await page.locator('#seek').inputValue(),'33604');
 assert(await page.locator('body.playing').count());
 publish('demo2',1,0,[]);
 publish('demo1',3,0,[]);
 await page.waitForFunction(()=>document.querySelector('#lyricStatus').textContent==='Pista instrumental');
 assert.equal(await page.locator('.verse').count(),0);
 assert(await page.locator('#lyricTiming').isHidden());
 await page.keyboard.press('Escape');
 await vinyl();
 for(const [width,height] of [[730,530],[848,611],[960,690],[1366,645],[1920,990],[1140,800]]){
   await page.setViewportSize({width,height});
   await transport();
   const dims=await page.evaluate(()=>{
     const dims=q=>{const e=document.querySelector(q);return [e.clientWidth,e.clientHeight,e.scrollWidth,e.scrollHeight]};
     return ['#app','#library','#stage','#deck','#turntable','#player','#songs','header','footer'].map(dims)
   });
   console.log(width,height,JSON.stringify(dims));
   if(width===730||width===1920||width===960)await snap('Ventana'+width);
 }
 await click('nav [data-go="downloads"]');
 await page.waitForSelector('#downloads .light.on');await snap('Descargas');
 await click('nav [data-go="settings"]');
 await page.waitForSelector('#settings .light.on');await snap('Ajustes');
 assert(await page.locator('#mini').isHidden());
 assert(await page.locator('html').evaluate(x=>x.classList.contains('dark')));
 const fade=page.locator('#crossfade');
 assert.equal(await fade.getAttribute('aria-valuetext'),'Desactivado');
 await fade.focus();
 await page.keyboard.press('End');
 await page.waitForFunction(()=>state.crossfade===12&&state.transition?.ms===12000);
 assert.equal(await fade.inputValue(),'12');
 await page.keyboard.press('Home');
 await page.waitForFunction(()=>state.crossfade===0&&state.transition===null);
 for(let seconds=1;seconds<=5;seconds++){
   await page.keyboard.press('ArrowRight');
   await page.waitForFunction(s=>state.crossfade===s,seconds);
 }
 assert.equal(await fade.getAttribute('aria-valuetext'),'5 s');
 assert.equal(await page.locator('#seek').inputValue(),'33604');
 await fade.evaluate(e=>{
   e.blur();
   const panel=document.querySelector('#settings');
   const sharing=document.querySelector('#linkToggle').previousElementSibling.previousElementSibling;
   panel.scrollTop+=sharing.getBoundingClientRect().top-panel.getBoundingClientRect().top-21;
 });
 await page.mouse.move(712,42);
 await snap('Crossfade');
 for(const [width,height] of [[730,530],[960,690],[1140,800]]){
   await page.setViewportSize({width,height});
   await fade.evaluate(e=>e.scrollIntoView({block:'center'}));
   assert(await page.evaluate(()=>['.fadeControl','.fadeControl label','#fadeHint','#crossfade','.fadeScale'].every(q=>{
     const e=document.querySelector(q),r=e.getBoundingClientRect();
     return r.top>=0&&r.bottom<=innerHeight&&e.scrollWidth<=e.clientWidth+1&&r.right<=innerWidth;
   })),String(width));
 }
 await page.locator('#settings').evaluate(e=>e.scrollTop=0);
 await click('[data-theme=light]');await snap('Ajustes-Claro');
 assert(await page.locator('html').evaluate(x=>!x.classList.contains('dark')));
 await page.emulateMedia({colorScheme:'dark'});await click('[data-theme=system]');
 assert(await page.locator('html').evaluate(x=>x.classList.contains('dark')));
 await click('[data-theme=dark]');await click('#linkToggle');
 await page.waitForSelector('#pair');await snap('Vincular');
 await click('[data-act=revealCode]');assert.equal(await page.locator('#syncCode').textContent(),'abcdef123456');
 await click('#syncNow');await click('#linkToggle');
 await page.waitForSelector('#sharing',{state:'hidden'});
 await page.keyboard.press('Control+f');
 await page.keyboard.type('orbita');
 await page.waitForFunction(()=>document.querySelectorAll('#songs .row').length===1);
 await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 await page.waitForFunction(()=>document.querySelectorAll('#songs .row').length===3);
 await click('.rowHeart');await click('[data-filter="favorites"]');
 await page.waitForFunction(()=>document.querySelectorAll('#songs .row').length===1);
 await click('[data-filter="all"]');await page.selectOption('#sort','short');
 await click('#queue');await page.waitForSelector('#queueList .row');
 await click('#queueList .row .choose');await click('nav [data-go="library"]');
 await click('.row [data-act="details"]');await click('#sheet [data-act="confirm"]');await click('#sheet [data-act="remove"]');
 await page.waitForFunction(()=>document.querySelectorAll('#songs .row').length===2);
 await page.keyboard.press('m');
 assert.equal(await page.locator('#volume').inputValue(),'0');
 const links=['https://www.youtube.com/watch?v=SurcoTest02&list=PL_MUESTRA_LOCAL','https://open.spotify.com/playlist/ABCDEFGHIJ123456789012'];
 await click('nav [data-go="downloads"]');
 for(const link of links){
   await page.fill('#url',link);await click('#download');
   if(link===links[0]){
     await page.waitForSelector('#job [data-act="resume"]');await click('#downloads [data-act="connect"]');
   }
   await page.waitForSelector('#job [data-act="session"]');
   await click('#job [data-act="session"]');
   await page.waitForFunction(()=>document.querySelector('#title').textContent==='Órbita');
   if(link===links[0]){
     await click('#lyricToggle');await page.waitForSelector('#lyricSearch');
     assert.equal(searches,0);
     await snap('Letra-Vacia');
     await page.setViewportSize({width:730,height:530});await snap('Letra-Vacia730');
     await page.setViewportSize({width:1140,height:800});
     lyricsError=true;await click('#lyricSearch');
     await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('LRCLIB'));
     lyricsError=false;await click('#lyricSearch');await page.waitForSelector('#lyricPick',{state:'hidden'});
     await click('[data-act=next]');await page.waitForSelector('#lyricPick');
     assert(heldSearch);
     await page.evaluate(ev=>onSurco(ev),{...heldSearch,type:'lyrics',kind:'synced',lines:[{ms:0,text:'Descartar'}]});
     assert.equal(await page.locator('.verse').count(),0);
     await click('[data-act=prev]');await page.waitForSelector('#lyricSearch');
     await click('#lyricSearch');await cue(0);
     await lyricTools(false);await click('#lyricEdit');await lyricTools(true);
     assert.equal(await page.locator('#lyricSource').textContent(),'Sincronizada · LRCLIB');
     await click('#lyricToggle');await vinyl();
   }
   await click('#queue');await page.waitForSelector('#queueList .row');
   assert.deepEqual(await page.locator('#queueSongs .choose').evaluateAll(a=>a.map(el=>el.dataset.id)),fixtures);
   await click('nav [data-go="downloads"]');await click('#job [data-act="cancelJob"]');
 }
 assert.deepEqual(submitted,links);
 await click('nav [data-go=library]');await click('#panelToggle');await panel(false);
 await page.reload();await page.waitForFunction(()=>!!document.querySelector('#title').textContent);
 await panel(false);
 await page.keyboard.press('Control+f');await panel(true);
 assert.deepEqual(errors,[]);
 console.log('OK · Lectura limpia, ajustes de letra, controles inferiores, letra transparente, cambio rápido, biblioteca plegable, pantalla completa, letra sincronizada, crossfade, selección, ajustes, caché, temas, errores, respuestas tardías, estados, búsqueda, favoritos, cola, eliminación, atajos, volumen, listas, recuperación y orden');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{child.stdin.end();await browser?.close()})
