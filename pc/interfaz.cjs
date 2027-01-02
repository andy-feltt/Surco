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
 let savedViewport,dragCount=0;
 await page.exposeFunction('testSend',async text=>{
  let cmd=JSON.parse(text);
  if(cmd.op==='floating'){
    if(cmd.value)savedViewport=page.viewportSize();
    await page.setViewportSize(cmd.value?{width:378,height:146}:savedViewport);
    return page.evaluate(value=>window.onSurco({type:'floating',value,top:value}),cmd.value);
  }
  if(cmd.op==='float_drag'){dragCount++;return}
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
  if(cmd.op==='stats'){
    const devices=[{id:'pc',label:'Windows',ms:19800000,plays:94,skips:6,local:true},
      {id:'android',label:'Android',ms:11100000,plays:45,skips:4},{id:'tv',label:'LG webOS',ms:7200000,plays:30,skips:3}];
    const selected=devices.find(d=>d.id===cmd.deviceId);
    const response={type:'stats',req:cmd.req,totalMs:selected?.ms??38100000,plays:selected?.plays??169,skips:selected?.skips??13,devices,
      tracks:[{id:'demo1',title:'Marea baja',artist:'Isla Norte',plays:74,skips:3},{id:'demo2',title:'Órbita',artist:'Vega Solar',plays:56,skips:7},
        {id:'demo3',title:'Luz de paso',artist:'Costa Azul',plays:39,skips:3}],
      artists:[{name:'Isla Norte',ms:15700000},{name:'Vega Solar',ms:13100000},{name:'Costa Azul',ms:9300000}],
      genres:[{name:'Electrónica',ms:22400000},{name:'Ambient',ms:15700000}],
      hours:[1,0,0,0,0,0,2,11,19,23,15,13,9,3,2,2,4,8,17,22,24,26,17,7].map(n=>n*30000),
      months:[{month:'2026-11',artist:'Vega Solar',genre:'Electrónica',ms:16300000},{month:'2026-12',artist:'Isla Norte',genre:'Ambient',ms:21800000}]};
    response.skipped= [response.tracks[1],response.tracks[0]];
    if(selected){
      response.tracks[0].title='<img src=x onerror="alert(1)">';
      response.artists[0].name='X'.repeat(280);
      response.genres=[];response.skipped=[];
    }
    return page.evaluate(event=>window.onSurco(event),response);
  }
  if(cmd.op==='pairQR'){
    // Matriz de una clave ficticia y una dirección privada de ejemplo.
    const matrix=
      ["111111100101100001010111001111111",
      "100000100101101100000110001000001",
      "101110101100011100101111001011101",
      "101110101101100010000001101011101",
      "101110101111111101000100101011101",
      "100000101001111010000010101000001",
      "111111101010101010101010101111111",
      "000000001011000100000100000000000",
      "101111100001110111111000001111100",
      "001110010100011000011111101101111",
      "110001101001100101001010110011100",
      "111110000011000010110101100011101",
      "110100100111100110001010000011000",
      "010000010111100100000001011000111",
      "111111101111110010100110111110010",
      "110011010101110110000111011100111",
      "100111100011111011101001010110000",
      "010100001110100000011011011100111",
      "101010101110001110101000011110000",
      "011111010010010100111110110111101",
      "101000110100011100111011100010011",
      "111110000010010101000101010001111",
      "100101100011011010101100000010010",
      "100100001110111100001111100011100",
      "101111111101011011110000111111001",
      "000000001010001001011100100010101",
      "111111100001010100100111101011000",
      "100000101101001011000111100011110",
      "101110101001101000111010111110000",
      "101110101110001100110111110010101",
      "101110101100011011101010101100100",
      "100000100000010110100101100011100",
      "111111101110111101110010100010010"];
    return page.evaluate(event=>window.onSurco(event),{type:'pairQR',req:cmd.req,matrix});
  }
  if(cmd.op==='syncSet'||cmd.op==='syncNow'){
    return page.evaluate(event=>window.onSurco(event),{type:'sync',enabled:cmd.enabled!==false,address:'http://192.168.1.22:8787',code:'012345abcdef',status:'ok',message:'PC sincronizada con el servidor'});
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
   const full=document.body.classList.contains('showcase');
   if(!buttons.every(q=>document.querySelectorAll(q).length===1&&
     document.querySelector((full&&q!=='#lyricToggle'?'#stage ':'#mini ')+q)?.offsetWidth))return false;
   const controls=[...mini.querySelectorAll('button,input')].filter(b=>b.offsetWidth).map(b=>b.getBoundingClientRect()).sort((a,b)=>a.left-b.left);
   return controls.every((r,i)=>r.width>0&&r.height>0&&r.top>=bar.top&&r.bottom<=bar.bottom&&
     r.left>=0&&r.right<=innerWidth&&(!i||controls[i-1].right<=r.left+1));
 }),'Controles únicos y visibles a '+page.viewportSize().width+' px');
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
 const checkWave=async()=>{
   assert(await page.evaluate(()=>{
     const timeline=document.querySelector(document.body.classList.contains('floating')?'.floatTimeline':'.timeline');
     const bars=timeline.querySelector('.waveBars'),seek=timeline.querySelector('input');
     const visible=bars.getBoundingClientRect(),hit=seek.getBoundingClientRect();
     const filled=parseFloat(bars.style.getPropertyValue('--at'));
     return visible.height>12&&Math.abs(hit.width-visible.width)<1&&hit.height>=visible.height&&
       current.wave.length===34&&bars.children.length===current.wave.length&&
       [...bars.children].every((b,i)=>parseFloat(b.style.height)===current.wave[i]&&b.offsetWidth>1)&&
       getComputedStyle(bars).maskImage!=='none'&&Math.abs(filled-100*seek.value/seek.max)<.01;
   }),'Onda de la pista, posición y área interactiva a '+page.viewportSize().width+' px');
 };
 await transport();
 await snap('Inicio');
 await click('#search');
 await click('nav [data-go=solo]');
 await page.waitForSelector('body.showcase #stage .transport');
 assert.equal(await page.getAttribute('#upNext','data-id'),'demo2');
 await click('#upNext');await page.waitForFunction(()=>state.current==='demo2'&&state.playing);
 await page.evaluate(()=>onSurco({type:'time',position:33000}));
 await page.mouse.move(0,0);
 for(const [width,height] of [[730,530],[848,611],[1366,645],[1920,990],[1140,800]]){
   await page.setViewportSize({width,height});
   await transport();
   await checkWave();
   assert(await page.evaluate(()=>{
     const stage=document.querySelector('#stage'),disc=stage.querySelector('#deck').getBoundingClientRect();
     return Math.abs(disc.width-disc.height)<1&&stage.scrollWidth<=stage.clientWidth+1&&stage.scrollHeight<=stage.clientHeight+1&&
       getComputedStyle(document.querySelector('#player')).backgroundImage==='none'&&
       [...stage.querySelectorAll('.transport button')].every(b=>b.offsetWidth&&b.getBoundingClientRect().right<=innerWidth);
   }),'Liquid Glass en Sonando a '+width);
 }
 await snap('Sonando');
 const wave=await page.locator('#seek').boundingBox();
 const point=f=>page.mouse.move(wave.x+wave.width*f,wave.y+wave.height/2);
 await point(.8);await page.mouse.down();await point(.25);
 await page.waitForFunction(()=>seeking);
 await checkWave();
 await page.mouse.up();
 await page.waitForFunction(()=>!seeking&&Math.abs(state.position/current.duration-.25)<.01);
 await page.keyboard.press('ArrowRight');
 await page.waitForFunction(()=>Math.abs((state.position-5000)/current.duration-.25)<.01);
 await page.evaluate(()=>onSurco({type:'time',position:33000}));
 await click('nav [data-go=library]');await snap('Biblioteca-Orbita');
 await checkWave();
 await click('.openPlayer');await page.waitForSelector('body.showcase #stage .transport');
 await click('#miniToggle');await page.waitForSelector('body.floating #mini .transport');
 await click('#floatExpand');await page.waitForSelector('body.showcase #stage .transport');
 await click('#stage [data-act=next]');await page.waitForFunction(()=>state.current==='demo3');
 assert.equal(await page.getAttribute('#upNext','data-act'),'showQueue');
 await click('#upNext');await page.waitForSelector('#queueList .row');
 await click('#queueList [data-act=closePanel]');await page.waitForSelector('body.showcase #stage .transport');
 await click('#stage [data-act=prev]');await page.waitForFunction(()=>state.current==='demo2');
 await click('#stage [data-act=prev]');await page.waitForFunction(()=>state.current==='demo1');
 await click('#stage .play');await page.waitForFunction(()=>!state.playing);
 await click('nav [data-go=library]');
 await transport();
 // Comprobar los colores que realmente se pintan, también si una regla del tema
 // se impone sobre los estilos derivados de la portada.
 const palette=async name=>{
   await page.mouse.move(1,1);
   await page.locator('#deck .albumPhoto').evaluate(img=>img.decode());
   const png=await snap(name);
   return page.evaluate(async data=>{
     const image=new Image();
     image.src='data:image/png;base64,'+data;
     await image.decode();
     const canvas=document.createElement('canvas');
     canvas.width=image.width;canvas.height=image.height;
     const ctx=canvas.getContext('2d',{willReadFrequently:true});
     ctx.drawImage(image,0,0);
     const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data.slice(0,3));
     const box=q=>document.querySelector(q).getBoundingClientRect();
     const player=box('#player'),chip=box('#artist'),row=box('.row.now'),play=box('#mini .play');
     const ink=q=>getComputedStyle(document.querySelector(q)).color.match(/\d+/g).slice(0,3).map(Number);
     const luminance=rgb=>rgb.reduce((v,c,i)=>v+[.2126,.7152,.0722][i]*(c<=10?c/3294.6:((c/255+.055)/1.055)**2.4),0);
     const contrast=(selector,bg)=>{
       const a=luminance(ink(selector))+.05,b=luminance(bg)+.05;
       return Math.max(a/b,b/a);
     };
     const button=pixel(play.left+6,play.top+play.height/2);
     // En Liquid Glass el color depende del recorte de la imagen. Muestrear
     // el fondo libre a ambos lados, sin tomar píxeles del texto o del disco.
     const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb);
     const samples=[];
     for(let y=player.top;y<player.bottom;y+=24)samples.push(pixel(6,y),pixel(image.width-6,y));
     const wash=samples.sort((a,b)=>chroma(b)-chroma(a))[0];
     return {
       wash,accent:ink('.row.now .num'),button,
       artist:contrast('#artist',pixel(chip.left-3,chip.top+chip.height/2)),
       selected:contrast('.row.now strong',pixel(row.left+8,row.top+row.height/2)),
       control:contrast('#mini .play',button)
     };
   },png.toString('base64'));
 };
 const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb);
 const legible=colors=>assert(colors.artist>=4.5&&colors.selected>=4.5&&colors.control>=4.5&&chroma(colors.button)>=40,
   'Contraste de artista, fila seleccionada y control de reproducción '+JSON.stringify(colors));
 await page.waitForSelector('#deck[data-player=liquid] .liquidDisc');
 assert(await page.locator('html.surco-dynamic').count());
 const neutral=()=>page.locator('#app').evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
 await page.evaluate(()=>window.SurcoStyle.set({dynamic:false}));
 const original=await neutral();
 await page.evaluate(()=>window.SurcoStyle.set({dynamic:true}));
 const swatches=[];
 for(const id of ['demo1','demo2','demo3']){
   await click('#songs .choose[data-id='+id+']');
   await page.waitForFunction(id=>state.current===id&&state.playing,id);
   const colors=await palette('Color-Despues-'+id);
   swatches.push(colors);
   assert(chroma(colors.wash)>=30&&chroma(colors.accent)>=40,id+' · fondo y acento reconocibles '+JSON.stringify(colors));
   legible(colors);
 }
 for(const key of ['wash','accent'])assert.equal(new Set(swatches.map(c=>c[key].join())).size,3);
 await click('#miniToggle');await page.waitForSelector('body.floating #floatSeek');
 await page.mouse.move(1,1);await snap('Color-Flotante-demo3');
 assert.equal(await page.locator('#mini .play').evaluate(el=>getComputedStyle(el).backgroundColor),
   'rgb('+swatches[2].button.join(', ')+')','El minirreproductor conserva el acento de la pista');
 await click('#floatExpand');await page.waitForSelector('body:not(.floating) #deck');
 await click('#songs .choose[data-id=demo1]');await page.waitForFunction(()=>state.current==='demo1');
 await click('nav [data-go=settings]');await click('[data-theme=light]');await click('nav [data-go=library]');
 const light=await palette('Color-Claro-demo1');
 legible(light);
 assert(chroma(light.wash)>=30,'Portada en claro '+JSON.stringify(light));
 await page.evaluate(()=>window.SurcoStyle.set({oled:true}));
 const oled=await palette('Color-OLED-demo1');
 assert.deepEqual(oled.wash,[0,0,0]);
 legible(oled);
 assert(chroma(oled.accent)>=40,'OLED mantiene el acento');
 await page.evaluate(()=>window.SurcoStyle.set({dynamic:false,oled:false}));
 await click('nav [data-go=settings]');await click('[data-theme=dark]');await click('nav [data-go=library]');
 assert.equal(await neutral(),original,'El fondo se restablece al desactivar los colores de la portada');
 await click('.play');await page.waitForFunction(()=>!state.playing);
 await click('nav [data-go=listening]');
 await page.waitForSelector('#listenReport');
 assert.equal(await page.locator('#listenTotal').getAttribute('title'),'635 min');
 assert.equal(await page.locator('#listenPeak').textContent(),'21:00 – 22:00');
 assert.equal(await page.locator('#listenHours span').count(),24);
 assert.equal(await page.locator('#listenDevices button').count(),3);
 assert.equal(await page.locator('#listenTracks button').count(),3);
 assert.equal(await page.locator('#listenSkipped .listenTrack').first().getAttribute('data-id'),'demo2');
 assert.equal(await page.locator('#listenMonths .listenEntry').count(),2);
 assert.equal(await page.locator('#listenGenres .listenEntry').count(),2);
 await page.mouse.move(2,2);await snap('Estadisticas');
 await page.locator('#listening').evaluate(e=>e.scrollTop=e.scrollHeight);await snap('Estadisticas-Historial');
 await click('#listenDevices [data-scope=android]');
 await page.waitForSelector('#listenTotal[title="185 min"]');
 assert.equal(await page.locator('#listenScope').inputValue(),'android');
 assert.equal(await page.locator('#listenTracks img').count(),3);
 assert.equal(await page.locator('#listenSkipped .listenEmpty').count(),1);
 await page.setViewportSize({width:730,height:530});
 assert(await page.evaluate(()=>['#listening','#listenReport','.listenGrid','header'].every(q=>{
   const e=document.querySelector(q);return e.scrollWidth<=e.clientWidth+1;
 })));
 await page.selectOption('#listenScope','');
 await page.waitForSelector('#listenTotal[title="635 min"]');await snap('Estadisticas-Compacto');
 await click('#listening [data-act=closePanel]');
 await page.setViewportSize({width:1140,height:800});
 const gesture=async(sel,dx,dy,hold=0)=>{
   const box=await page.locator(sel).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
   await page.mouse.move(x,y);
   await page.mouse.down();
   if(hold)await page.waitForTimeout(hold);
   await page.mouse.move(x+dx,y+dy,{steps:10});
   await page.mouse.up();
 };
 await gesture('#deck',-116,1);
 await page.waitForFunction(()=>state.current==='demo2'&&state.playing);
 await page.evaluate(()=>send('seek',{position:16500}));
 await page.waitForFunction(()=>state.position===16500);
 await gesture('#deck',130,1);
 await page.waitForFunction(()=>state.current==='demo1'&&state.playing);
 await click('.play');await page.waitForFunction(()=>!state.playing);
 await gesture('#deck',0,0,660);
 await page.waitForSelector('#styleDialog');
 const chooseStyle=(key,value)=>click('#styleDialog [data-choice="'+key+'"][data-value="'+value+'"]');
 await chooseStyle('player','turntable');
 for(const [key,list] of [['base',['classic','modern','minimal','metal','wood']],['vinyl',['black','white','clear','rainbow','art','red']]]){
   for(const value of list){
     await chooseStyle(key,value);
     assert.equal(await page.locator('#deck').getAttribute('data-'+key),value);
     assert.equal(await page.locator('#styleMock').getAttribute('data-'+key),value);
   }
 }
 await click('#styleLabel');
 await click('#styleDynamic');
 await page.waitForSelector('#styleMock .recordCover');
 await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--surco-ink'));
 await snap('Personalizar');
 await click('#styleAccept');
 await snap('Vinilo-Madera');
 const hue=()=>page.evaluate(()=>document.documentElement.style.getPropertyValue('--surco-ink'));
 const startColor=await hue();
 await click('#mini [data-act=next]');
 await page.waitForFunction(c=>state.current==='demo2'&&document.documentElement.style.getPropertyValue('--surco-ink')!==c,startColor);
 await click('#mini [data-act=prev]');
 await page.waitForFunction(()=>state.current==='demo1');
 await click('.play');await page.waitForFunction(()=>!state.playing);
 await click('[data-go=settings]');
 await click('#editStyle');
 await click('#styleOLED');
 assert.equal(await page.locator('#player').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
 for(const [mode,selector] of [['liquid','.liquidDisc'],['cassette','.surcoTape'],['cd','.surcoCD'],['cover','.albumPhoto']]){
   await chooseStyle('player',mode);
   await page.waitForSelector('#styleMock '+selector);
   assert.equal(await page.getAttribute('#deck','data-player'),mode);
   assert(await page.locator('#styleMock '+selector).isVisible());
 }
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('surco.appearance.v1'))),
   {player:'cover',base:'wood',vinyl:'red',dynamic:true,label:true,oled:true});
 await page.setViewportSize({width:730,height:530});
 await chooseStyle('player','turntable');
 await snap('Personalizar-Compacto');
 await click('#styleReset');
 await page.waitForSelector('html.surco-dynamic #styleMock[data-player=liquid] .liquidDisc');
 await page.setViewportSize({width:1140,height:800});
 await page.keyboard.press('Escape');await page.waitForSelector('#styleDialog',{state:'hidden'});
 await click('[data-go=library]');
 assert.equal(await page.evaluate(()=>state.playing),false);
 await click('#queue');
 await page.waitForSelector('#queueSongs .queueGrip');
 const queueOrder=ids=>page.waitForFunction(ids=>state.queue.join()===ids.join(),ids);
 const one='#queueSongs .queueGrip[data-id=demo1]',two='#queueSongs .choose[data-id=demo2]';
 const rowHeight=(await page.locator('#queueSongs .row').first().boundingBox()).height;
 await gesture(one,0,rowHeight*1.98);
 await queueOrder(['demo2','demo3','demo1']);
 await page.locator(one).focus();
 await page.keyboard.press('ArrowUp');
 await queueOrder(['demo2','demo1','demo3']);
 await click(one);await click('#sheet [data-act=queueUp]');
 await queueOrder(['demo1','demo2','demo3']);
 await page.mouse.move(1,1);await snap('Cola');
 await gesture(two,-140,0);
 await queueOrder(['demo1','demo3']);
 await gesture('#queueSongs .choose[data-id=demo1]',140,0);
 assert(await page.evaluate(()=>state.queue.join()==='demo1,demo3'&&state.tracks.length===3&&
   state.current==='demo1'&&!state.playing),'Editar la cola conserva el audio y los archivos');
 await click('#queueList [data-act=closePanel]');
 await click('#songs .choose[data-id=demo1]');
 await queueOrder(['demo1','demo2','demo3']);
 await click('.play');await page.waitForFunction(()=>!state.playing);
 await page.evaluate(()=>document.querySelector('#toast').hidden=true);
 await click('#miniToggle');
 await page.waitForSelector('body.floating #floatSeek');
 assert(await page.evaluate(()=>document.body.dataset.pinned==='true'&&!document.querySelector('main').offsetHeight&&
   ['.current','#floatLike','#floatExpand','#floatClose','#floatSeek','.transport .play'].every(s=>{
     const r=document.querySelector('#mini '+s).getBoundingClientRect();
     return r.width&&r.height&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
   })),'Controles visibles en la ventana flotante');
 await gesture('#mini .current',20,2);
 assert.equal(dragCount,1);
 await click('#floatLike');await page.waitForSelector('#floatLike[aria-pressed=true]');
 await click('#floatLike');await page.waitForSelector('#floatLike[aria-pressed=false]');
 await click('#mini [data-act=next]');await page.waitForFunction(()=>state.current==='demo2'&&state.playing);
 await click('#mini [data-act=prev]');await page.waitForFunction(()=>state.current==='demo1'&&state.playing);
 await click('#mini .play');await page.waitForFunction(()=>!state.playing);
 await click('#mini .play');await page.waitForFunction(()=>state.playing);
 await click('#floatSeek');
 await page.waitForFunction(()=>state.position>30000);
 await checkWave();
 await page.mouse.move(0,0);await snap('Flotante');
 await click('#floatExpand');await page.waitForSelector('body:not(.floating) #deck');
 assert(await page.evaluate(()=>state.position>30000&&state.playing&&document.body.dataset.pinned==='false'));
 await page.keyboard.press('Control+Shift+m');await page.waitForSelector('body.floating');
 await page.keyboard.press('Escape');await page.waitForSelector('body:not(.floating) #deck');
 await click('#mini .play');await page.waitForFunction(()=>!state.playing);
 await page.evaluate(()=>send('seek',{position:0}));await page.waitForFunction(()=>state.position===0);
 await transport();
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
 await checkWave();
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
 await click('[data-theme=light]');await tick(33604);
 await click('nav [data-go="library"]');await cue(6);await inlineLyrics();await snap('Letra-Claro');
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
 await click('[data-act=revealCode]');assert.equal(await page.locator('#syncCode').textContent(),'012345abcdef');
 await click('#pairShow');await page.waitForSelector('#pairCanvas');
 assert.equal(await page.locator('#syncCode').textContent(),'••••••••••••');
 await snap('Vincular-QR');
 await page.locator('#pairCanvas').screenshot({path:'pc/target/Pair-Test.png'});
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#pairCanvas').evaluate(c=>c.width),0);
 await click('#pairShow');await page.waitForSelector('#pairCanvas');
 await click('#pairClose');
 assert(await page.locator('#pairDialog').isHidden());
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
   await page.waitForSelector('#recentDownloads .choose');
   assert.deepEqual(await page.locator('#downloadRows .choose').evaluateAll(rows=>rows.map(r=>r.dataset.id).sort()),fixtures);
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
   await click('#mini [data-go=queueList]');await page.waitForSelector('#queueList .row');
   assert.deepEqual(await page.locator('#queueSongs .choose').evaluateAll(a=>a.map(el=>el.dataset.id)),fixtures);
   await click('nav [data-go="downloads"]');await click('#job [data-act="cancelJob"]');
 }
 assert.deepEqual(submitted,links);
 await click('nav [data-go=library]');await click('#panelToggle');await panel(false);
 await page.reload();await page.waitForFunction(()=>!!document.querySelector('#title').textContent);
 await panel(false);
 await page.keyboard.press('Control+f');await panel(true);
 assert.deepEqual(errors,[]);
 console.log('OK · Liquid Glass, Sonando, pista siguiente, estadísticas, código QR, gestos, cola editable, minirreproductor flotante, lectura limpia, ajustes de letra, controles inferiores, letra transparente, cambio rápido, biblioteca plegable, pantalla completa, letra sincronizada, crossfade, selección, ajustes, caché, temas, errores, respuestas tardías, estados, búsqueda, favoritos, eliminación, atajos, volumen, listas, recuperación y orden');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{child.stdin.end();await browser?.close()})
