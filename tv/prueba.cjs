// Desde surco, después de preparar la app y el servidor: node tv/prueba.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn,execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const root = path.dirname(__dirname);
const target = path.join(fs.realpathSync(__dirname), 'target');
const id = 'pc0000000000000001';
const song = { name: 'Canción compartida', artist: 'Artista local', favorite: false, version: 1 };
const sharedWave = Array.from({length:34},(_,i)=>10+(i*17)%91);
const waveLevels = page=>page.locator('#wave i').evaluateAll(bars=>bars.map(bar=>parseInt(bar.style.height,10)));
const lyricPath = '/sync/lyrics/' + id;
const lines = ['Primera línea', 'Segunda línea', 'Tercera línea'].map((text, i) => ({ ms: i * 10000, text }));
const replacement = [{ ms: 1500, text: 'Texto' }, { ms: 9000, text: 'Texto dos' }];
const hd = { width: 1280, height: 720 };
const fullHD = { width: 1920, height: 1080 };
const streamPath = /^\/tv\/stream\/[0-9a-f]{32,}\.mp3$/i;

async function waitFor(label, test, timeout = 12000) {
  const start = Date.now();
  while (!await test()) {
    assert(Date.now() - start < timeout, 'Tiempo agotado esperando ' + label);
    await sleep(150);
  }
}

async function checkLayout(page, selectors, screenshot) {
  for (const viewport of [fullHD, hd]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const clipped = await page.evaluate(selectors => {
      const controls = ['#prev', '#play', '#next', '#showLyrics', '#seek', '#repeat', '#shuffle'];
      return controls.concat(selectors).filter(selector => {
        const elements = document.querySelectorAll(selector);
        return !elements.length || [...elements].some(element => {
          const r = element.getBoundingClientRect();
          const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          if (element.matches('button, input') && (!hit || !element.contains(hit))) return true;
          return !r.width || !r.height || r.left < -1 || r.top < -1 ||
            r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
        });
      });
    }, selectors);
    assert.deepEqual(clipped, [], 'Elementos fuera de pantalla a ' + viewport.width + ' px');
    assert(await page.locator('#wave').evaluate(wave=>{
      const bounds=wave.getBoundingClientRect(),center=(bounds.top+bounds.bottom)/2;
      return wave.children.length===34 && Array.from(wave.children).every(bar=>{
        const rect=bar.getBoundingClientRect(),style=getComputedStyle(bar);
        return rect.width>1 && rect.height>=3 && Math.abs((rect.top+rect.bottom)/2-center)<1 &&
          parseFloat(style.borderRadius)>0 && style.backgroundImage.includes('linear-gradient');
      });
    }), 'Onda centrada con barras redondeadas a '+viewport.width+' px');
    if (screenshot && viewport === fullHD) {
      await page.screenshot({ path: path.join(target, screenshot), animations: 'disabled' });
    }
  }
  await page.setViewportSize(fullHD);
}

// Reproduce una pista de muestra con portada en el servidor temporal.
function sampleWithCover(temp,dest) {
  const jpeg=fs.readFileSync(path.join(root,'web','covers','demo1.jpg'));
  const u32=value=>{const b=Buffer.alloc(4);b.writeUInt32BE(value);return b;};
  const picture=Buffer.concat([u32(3),u32(10),Buffer.from('image/jpeg'),u32(0),
    u32(0),u32(0),u32(24),u32(0),u32(jpeg.length),jpeg]);
  const tags=path.join(temp,'cover.txt');
  fs.writeFileSync(tags,';FFMETADATA1\nMETADATA_BLOCK_PICTURE='+picture.toString('base64')+'\n');
  execFileSync('ffmpeg',['-nostdin','-loglevel','error','-i',path.join(root,'demo','demo1.opus'),
    '-f','ffmetadata','-i',tags,'-map','0:a:0','-map_metadata','1','-c:a','copy',dest],
    {windowsHide:true});
}

function checkCounter() {
  // Relojes sintéticos para validar los umbrales sin esperar un minuto.
  let wall=0;
  const storage={};
  const factory=require('node:vm').runInNewContext(
    fs.readFileSync(path.join(target,'app','stats.js'),'utf8')+'\ncreateHistory',
    {crypto:require('node:crypto').webcrypto,performance:{now:()=>wall},
      document:{getElementById:()=>({hidden:true})}});
  const meter=factory((key,fallback)=>storage[key] || fallback,
    (key,value)=>{storage[key]=JSON.parse(JSON.stringify(value));});
  const state={currentTime:0,duration:120,paused:false,waiting:false};
  const t={id:'demo1',name:'Larga',artist:'Artista',genre:'Rock'};
  const tick=seconds=>{wall+=1000;state.currentTime+=seconds;meter.sample(t,state);};
  meter.sample(t,state);
  for(let i=0;i<18;i++) tick(1);
  tick(20); // desplazamiento en el reproductor nativo
  state.paused=true;
  tick(0);
  wall+=20000;
  state.paused=false;
  tick(0);
  for(let i=0;i<11;i++) tick(1);
  meter.flush();
  assert.equal(storage.history.tracks.demo1.ms,29000);
  assert.equal(storage.history.tracks.demo1.plays,0);
  tick(1); tick(1);
  meter.finish(t,state,true);
  assert.equal(storage.history.tracks.demo1.plays,1);
  assert.equal(storage.history.tracks.demo1.skips,1);
  t.id='demo2';
  state.currentTime=0; state.duration=12;
  meter.sample(t,state);
  for(let i=0;i<6;i++) tick(1);
  meter.finish(t,state,false);
  assert.equal(storage.history.tracks.demo2.plays,1);
  assert.equal(storage.history.tracks.demo2.skips,0);
  assert.equal(storage.history.hours.reduce((a,b)=>a+b),37000);
  assert.equal(Object.values(storage.history.months)[0].demo1.ms,31000);
}

// Servidor de pruebas aislado, sin datos de ninguna biblioteca personal.
async function checkDiscoveryAndHistory(browser,base,key,api) {
  const context=await browser.newContext({viewport:fullHD,serviceWorkers:'block'});
  const incoming=await api('/health');
  const old='http://127.0.0.2:'+incoming.port;
  const name='surco-fixture.local';
  const alias='http://'+name+':'+incoming.port;
  const page=await context.newPage();
  const errors=[];
  let original=0,viaName=0,verified=0,rejectProof=false;
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const remote={
    id:'d'.repeat(32),version:1,label:'Windows',
    tracks:{
      demo1:{title:'Marea baja',artist:'Isla Norte',genre:'Indie pop',ms:12480000,plays:60,skips:1},
      demo2:{title:'Órbita',artist:'Vega Solar',genre:'Electrónica',ms:11280000,plays:43,skips:12},
      demo3:{title:'Luz de paso',artist:'Costa Azul',genre:'Jazz',ms:11070000,plays:31,skips:7}
    },
    hours:Array.from({length:24},(_,i)=>i===21?15000000:i===15?8000000:i===17?11830000:0),
    months:{'2026-12':{demo1:{ms:12480000,plays:60}},'2026-11':{demo2:{ms:11280000,plays:43}},
      '2026-10':{demo3:{ms:11070000,plays:31}}}
  };
  const other=await api('/sync/stats',remote);
  assert(!other.devices.some(d=>d.id===remote.id));
  try {
    await context.route(url=>/^https?:$/.test(url.protocol),async route=>{
      const r=route.request(), url=new URL(r.url());
      const headers=await r.allHeaders();
      if (url.href.includes(key)) errors.push('Clave expuesta en URL');
      if (url.pathname==='/discover') {
        if ('x-surco-key' in headers) errors.push('Se entregó la clave buscando la PC');
        if (url.origin===base) {verified++;return route.continue();}
        if (url.origin===old) original++;
        else if (url.origin===alias) viaName++;
        else errors.push('Destino ajeno a la vinculación');
        const proof=await api(url.pathname+url.search);
        if (url.origin===old || rejectProof) proof.proof='0'.repeat(64);
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:proof});
      }
      if (url.origin!==base) {errors.push('Petición autenticada a PC incorrecta');return route.abort();}
      return route.continue();
    });
    const el=s=>page.locator(s), press=k=>page.keyboard.press(k);
    await page.goto(pathToFileURL(path.join(target,'app','index.html')).href);
    await el('#statsTab').click();
    await el('#statsScope:focus').waitFor();
    assert.equal(await el('#statsTime').textContent(),'0 s');
    await checkLayout(page,['#statsTab','#statsGrid','#statsTips','#statsScope','#statsHead']);
    await press('ArrowDown'); await el('#play:focus').waitFor();
    await press('Enter');
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>1.1);
    await press('Enter');
    await el('#next').click();
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>0.5);
    await el('#play').click();
    await press('ArrowUp'); await el('#statsScope:focus').waitFor();
    await press('Escape'); await el('#statsTab:focus').waitFor();
    const own=await page.evaluate(()=>JSON.parse(localStorage.getItem('surco.history')));
    assert.equal(own.tracks.demo1.skips,1);
    assert(own.tracks.demo1.ms>=400 && own.tracks.demo1.ms<5000);
    assert.equal(own.tracks.demo1.plays,0);
    assert.equal(own.hours.reduce((a,b)=>a+b),own.tracks.demo1.ms+own.tracks.demo2.ms);
    await page.evaluate(peer=>localStorage.setItem('surco.pc',JSON.stringify(peer)),
      {host:old,code:key,serverId:incoming.serverId,hostname:name,stats:true});
    await page.reload();
    await el('#light.online').waitFor();
    assert(original && viaName && verified,'Falta comprobar la IP asignada a la PC');
    assert.equal(await el('#address').inputValue(),base);
    await el('#statsTab').click();
    await el('#statsStatus').filter({hasText:'Sincronizado'}).waitFor();
    await el('#statsArtists').filter({hasText:'Isla Norte'}).waitFor();
    assert.match(await el('#statsGenres').textContent(),/Electrónica/);
    assert.match(await el('#statsTrend').textContent(),/Nov 2026/);
    assert.match(await el('#statsPeak').textContent(),/21:00/);
    assert.match(await el('#statsSongs').textContent(),/Marea baja60/);
    assert.match(await el('#statsSkipped').textContent(),/Órbita12/);
    assert.equal(await el('#statsPlays').textContent(),'134');
    assert.equal(await el('#statsHours span').count(),24);
    assert.equal(await el('#statsGrid>div').count(),6);
    assert.equal(await el('#statsDevice').textContent(),'Todos los dispositivos');
    await el('#toast').waitFor({state:'hidden'});
    await checkLayout(page,['#statsView','#statsTime','#statsTrend','#statsScope','#statsTips','#statsGrid>div'],'TV-Estadisticas.png');
    assert(await page.evaluate(()=>document.querySelector('#statsTips').getBoundingClientRect().bottom<
      document.querySelector('footer').getBoundingClientRect().top));
    await press('ArrowRight');
    assert.equal(await el('#statsDevice').textContent(),'Esta TV');
    assert.equal(await el('#statsPlays').textContent(),'0');
    await press('ArrowRight');
    assert.equal(await el('#statsDevice').textContent(),'Windows');
    assert.equal(await el('#statsPlays').textContent(),'134');
    await press('Enter');
    assert.equal(await el('#statsDevice').textContent(),'Todos los dispositivos');
    const served=await api('/sync/stats',remote);
    assert.deepEqual(served.devices.find(d=>d.id===own.id),own);
    rejectProof=true;
    await page.evaluate(peer=>localStorage.setItem('surco.pc',JSON.stringify(peer)),
      {host:old,code:key,serverId:incoming.serverId,hostname:name,stats:true});
    await page.reload();
    await el('#syncStatus').filter({hasText:'No se encontró'}).waitFor({state:'attached'});
    assert.equal(await el('#address').inputValue(),old);
    await el('#statsTab').click();
    // Sin red debe conservarse la última copia de los otros dispositivos.
    assert.equal(await el('#statsPlays').textContent(),'134');
    await el('#connectView').click();
    await el('#forget').click();
    assert(await page.evaluate(()=>!localStorage.getItem('surco.history.peers')));
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

async function checkCoverColors(browser) {
  const page=await browser.newPage({viewport:hd});
  try {
    const el=selector=>page.locator(selector);
    const colors=()=>page.evaluate(()=>{
      const style=selector=>getComputedStyle(document.querySelector(selector));
      return {
        background:style('#screen').backgroundImage,
        canvas:style('#screen').backgroundColor,
        bars:['header','footer'].map(selector=>[style(selector).backgroundColor,style(selector).backgroundImage]),
        play:style('#play').backgroundColor,
        icon:style('#play').color,
        nav:style('#normalNav button[aria-pressed=true]').backgroundColor,
        photo:style('.liquidLabel').backgroundImage,
        glass:style('#normalNav nav').boxShadow,
        active:style('.track.selected b').color,
        ring:style('#play').boxShadow
      };
    });
    const rgb=color=>color.match(/\d+/g).map(Number);
    const luminance=color=>rgb(color).reduce((sum,c,i)=>{
      const v=c/255;
      return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    },0);
    const checkContrast=palette=>{
      assert.notEqual(palette.nav,'rgba(0, 0, 0, 0)','El menú destaca la vista seleccionada');
      assert.notEqual(palette.glass,'none','La navegación conserva su borde de cristal');
      assert.match(palette.ring,/rgb\(255, 255, 255\)/,'El mando mantiene un foco blanco separado del acento');
      assert((luminance(palette.play)+.05)/(luminance(palette.icon)+.05)>=4.5,'Contraste del icono de reproducción');
    };
    const save=async name=>{
      await el('#play').focus();
      await page.mouse.move(1,1);
      await page.screenshot({path:path.join(target,name),animations:'disabled'});
      const palette=await colors();
      checkContrast(palette);
      return palette;
    };
    await page.goto(pathToFileURL(path.join(target,'app','index.html')).href);
    await el('#play:focus').waitFor();
    const warm=await save('TV-1.9.0-Marea.png');
    const marea=await waveLevels(page);
    assert(new Set(marea).size>10);
    assert.match(warm.background,/demo1\.jpg/);
    assert.match(warm.photo,/demo1\.jpg/);
    await el('#styleTab').click();
    await el('[data-style="dynamic"]').click();
    await el('#playerTab').click();
    const normal=await colors();
    assert.notEqual(warm.background,normal.background);
    assert.notEqual(warm.active,normal.active);
    assert.equal(warm.photo,normal.photo);
    await el('#styleTab').click();
    await el('[data-style="dynamic"]').click();
    await el('#libraryTab').click();
    await el('#tracks [data-id="demo2"]').click();
    await el('#screen.playing').waitFor();
    await el('#play').click();
    await el('#cover[src="demo2.jpg"]').waitFor();
    await el('#nowPanel').click();
    await el('#play:focus').waitFor();
    assert.notDeepEqual(await waveLevels(page),marea,'La forma depende de la pista');
    const wave=await el('#wave').boundingBox();
    await page.mouse.click(wave.x+wave.width*.43,wave.y+wave.height/2);
    await page.waitForFunction(()=>Math.abs(document.querySelector('#wave').style.getPropertyValue('--played')/34-.43)<.005);
    assert(await el('#music').evaluate(a=>a.paused && Math.abs(a.currentTime/a.duration-.43)<.005),'Puntero al 43 %');
    const cool=await save('TV-1.9.0-Orbita.png');
    assert.match(cool.photo,/demo2\.jpg/);
    assert.match(cool.background,/demo2\.jpg/);
    assert.notEqual(warm.background,cool.background);
    const first=rgb(warm.active),second=rgb(cool.active);
    assert(first.some((v,i)=>Math.abs(v-second[i])>=32),'El color de selección debe ajustarse a la carátula');
    await el('#styleTab').click();
    await el('[data-style="oled"]').click();
    await el('#libraryTab').click();
    const oled=await save('TV-1.9.0-OLED.png');
    assert.equal(oled.play,cool.play);
    assert.equal(oled.active,cool.active);
    assert.equal(oled.canvas,'rgb(0, 0, 0)');
    assert.equal(oled.background,'none');
    for (const bar of oled.bars) assert.deepEqual(bar,['rgb(0, 0, 0)','none']);
    await el('#styleTab').click();
    await el('#styleReset').click();
    await el('#libraryTab').click();
    assert.equal((await colors()).background,cool.background);
    assert.equal((await colors()).play,cool.play);
  } finally { await page.close(); }
}

async function checkCustomization(browser) {
  const context = await browser.newContext({ viewport: hd, serviceWorkers:'block' });
  const errors=[];
  try {
    await context.route(url=>/^https?:$/.test(url.protocol),route=>{
      errors.push('Una muestra intentó contactar con la red');
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror',error=>errors.push(error.message));
    const el=selector=>page.locator(selector);
    const press=key=>page.keyboard.press(key);
    const style=()=>page.evaluate(()=>window.SurcoStyle.settings());
    const queue=()=>page.locator('.qRow').evaluateAll(rows=>rows.map(row=>row.dataset.track));
    const gesture=async (start,target)=>{
      const r=await el(start).boundingBox();
      const x=r.x+r.width/2,y=r.y+r.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      if (typeof target==='number') await page.mouse.move(x+r.width*target,y,{steps:4});
      else if (target) {
        const end=await el(target).boundingBox();
        await page.mouse.move(x,end.y+end.height/2,{steps:10});
      } else await el('#styleView').waitFor();
      await page.mouse.up();
    };
    await page.goto(pathToFileURL(path.join(target,'app','index.html')).href);
    await el('#play:focus').waitFor();
    // Espera a que termine la entrada inicial y al primer repintado del SVG.
    // Con la caché fría el primer movimiento puede llegar tras la pulsación larga.
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all(document.querySelector('#home').getAnimations().map(a=>a.finished));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    await gesture('#deck',-.35);
    assert.equal(await el('#title').textContent(),'Órbita');
    await page.waitForFunction(()=>!document.querySelector('#music').paused && document.querySelector('#music').duration>10);
    await el('#music').evaluate(a=>{a.currentTime=24;});
    await gesture('#deck',.35);
    assert.equal(await el('#title').textContent(),'Marea baja');
    await page.waitForFunction(()=>!document.querySelector('#music').paused && document.querySelector('#music').duration>10);
    await el('#play').click();
    await el('#music').evaluate(a=>{a.currentTime=18;});
    await gesture('#deck');
    await el('[data-style="player"]:focus').waitFor();
    assert.equal((await style()).player,'liquid');
    for (const player of ['turntable','cassette','cd','cover','liquid','turntable']) {
      await press('ArrowRight');
      assert.equal((await style()).player,player);
      assert.equal(await el('[data-style="vinyl"]').isEnabled(),player==='turntable');
      await checkLayout(page,['#deck','#styleOptions button','#styleReset','#queueTab','#styleTab']);
    }
    await press('ArrowDown');
    await press('ArrowRight');
    await press('ArrowRight');
    await press('ArrowDown');
    await press('ArrowRight');
    await press('ArrowRight');
    await press('ArrowDown'); await press('Enter');
    await press('ArrowDown'); await press('ArrowDown'); await press('Enter');
    const theme=await style();
    assert.deepEqual(theme,{player:'turntable',vinyl:'red',base:'wood',dynamic:true,label:true,oled:true});
    await checkLayout(page,['#styleOptions button','#styleReset'],'TV-Estilo.png');
    await press('Escape');
    await el('#styleTab:focus').waitFor();
    await press('ArrowLeft');
    await press('Enter');
    const order=['demo3','demo1','demo2'];
    assert.deepEqual(await queue(),order);
    await checkLayout(page,['.qRow button','#queueReset','#queueCount'],'TV-Cola.png');
    await press('ArrowRight');
    await press('Enter');
    await press('ArrowUp');
    assert.deepEqual(await queue(),['demo1','demo3','demo2']);
    await press('Escape');
    assert.deepEqual(await queue(),order);
    await press('Enter');
    await press('ArrowDown');
    await press('Enter');
    assert.deepEqual(await queue(),['demo3','demo2','demo1']);
    await gesture('[data-track="demo2"] .qHandle','[data-track="demo3"] .qHandle');
    assert.deepEqual(await queue(),['demo2','demo3','demo1']);
    await gesture('[data-track="demo1"] .track',.32);
    assert.equal((await queue()).length,3);
    await gesture('[data-track="demo3"] .track',-.34);
    assert.deepEqual(await queue(),['demo2','demo1']);
    assert.equal(await el('#tracks button').count(),3);
    assert(await el('#music').evaluate(a=>a.paused && Math.abs(a.currentTime-18)<0.2));
    await page.reload();
    assert.deepEqual(await style(),theme);
    await el('#queueTab').click();
    assert.deepEqual(await queue(),['demo2','demo1']);
    await el('#queueReset').click();
    assert.deepEqual(await queue(),order);
    await el('#styleTab').click();
    await el('#styleReset').click();
    assert.equal((await style()).vinyl,'black');
    await el('#next').click();
    assert.equal(await el('#title').textContent(),'Órbita');
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

async function checkApp(browser, base, key, api) {
  const context = await browser.newContext({ viewport: fullHD, serviceWorkers: 'block' });
  const errors = [];
  let searches = 0, duration;
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== base, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === 'https://lrclib.net' && url.pathname === '/api/search' && request.method() === 'GET') {
      searches++;
      const headers = await request.allHeaders();
      if ('x-surco-key' in headers || JSON.stringify(headers).toLowerCase().includes(key) ||
          request.url().toLowerCase().includes(key)) errors.push('Se adjuntó la clave de Surco a la consulta de letra');
      if (url.searchParams.get('track_name') !== song.name || url.searchParams.get('artist_name') !== song.artist ||
          url.searchParams.size !== 2) errors.push('Parámetros incorrectos al buscar en LRCLIB');
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: [{
          id: 17, trackName: song.name, artistName: song.artist, albumName: 'Disco de prueba',
          duration, instrumental: false, syncedLyrics: '[00:01.50]Texto\n[00:09.00]Texto dos'
        }]
      });
    }
    errors.push('Petición fuera del servidor de prueba');
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.url().toLowerCase().includes(key)) errors.push('La clave de la PC apareció en una URL');
  });
  const el = selector => page.locator(selector);
  const press = key => page.keyboard.press(key);
  const playing = previous => page.waitForFunction(previous => {
    const audio = document.querySelector('audio#music');
    return !audio.paused && audio.currentSrc !== previous && audio.currentTime > 0.2 && audio.readyState >= 2;
  }, previous);
  const checkReading = async text => {
    await el('#lyricView').waitFor();
    await el('#verses').filter({ hasText: text }).waitFor();
    await el('#tools').waitFor();
    assert.equal(await el('#tools').getAttribute('aria-expanded'), 'false');
    for (const selector of ['#timing', '#source', '#earlier', '#later', '#changeLyric', '#matches']) {
      assert(await el(selector).isHidden(), selector + ' visible sin abrir los ajustes de letra');
    }
  };
  const openLyrics = async text => {
    await el('#showLyrics').click();
    await checkReading(text);
  };
  await page.goto(pathToFileURL(path.join(target, 'app', 'index.html')).href);
  await el('#play:focus').waitFor();
  assert.match(await el('#title').textContent(), /marea baja/i);
  await checkLayout(page, ['#deck .liquidDisc', '#title', '#favorite', '#openQueue', '#nextUp', '#connectView'], 'TV-Inicio.png');
  assert(await el('#library').isHidden());
  assert.equal(await el('#nextTitle').textContent(),'Órbita');
  await press('ArrowDown');
  await el('#nextUp:focus').waitFor();
  await press('ArrowRight');
  await el('#openQueue:focus').waitFor();
  await press('ArrowUp');
  await el('#play:focus').waitFor();
  await press('ArrowLeft');
  await el('#prev:focus').waitFor();
  await press('ArrowRight');
  await el('#play:focus').waitFor();
  await press('Enter');
  await playing('');
  const demo = await el('audio#music').evaluate(audio => audio.currentSrc);
  await press('Enter');
  await page.waitForFunction(() => document.querySelector('#music').paused);
  await press('ArrowUp');
  await el('#seek:focus').waitFor();
  await press('Enter');
  await press('ArrowRight');
  assert(await el('#music').evaluate(a => a.currentTime >= 10));
  assert(await el('#wave').evaluate(wave=>Number(wave.style.getPropertyValue('--played'))>4),'El mando avanza la onda');
  await press('Enter');
  await press('ArrowLeft');
  await el('#showLyrics:focus').waitFor();
  await press('Enter');
  await press('ArrowUp');
  await el('#tools:focus').waitFor();
  await press('Enter');
  await el('#timing').waitFor();
  const lgBack = () => page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:461})));
  await lgBack();
  await el('#timing').waitFor({state:'hidden'});
  await lgBack();
  await el('#screen[data-view="player"]').waitFor();
  await el('#music').evaluate(audio => { audio.currentTime = 27.5; });
  await openLyrics('Hay una calle bajo el agua');
  await checkLayout(page, ['#verses', '#tools', '#closeLyrics'], 'TV-Letra.png');
  await press('Escape');
  await press('Escape');
  await el('#library').waitFor();
  await checkLayout(page, ['#featureCover','#nowPanel','#favorite','#library','#tracks button','#connectView','#toPlayer'],'TV-Biblioteca.png');
  await el('#toPlayer').click();
  await press('ArrowUp'); await press('ArrowUp'); await press('ArrowUp');
  await el('#playerTab:focus').waitFor();
  await press('ArrowRight'); await press('Enter');
  await el('#all:focus').waitFor();
  await el('#connectView').click();
  await checkLayout(page, ['#address', '#code', '#connect', '#syncStatus'],'TV-Vincular.png');
  await press('Escape');
  await el('#library').waitFor();

  // A partir de aquí nunca se guardan imágenes de la pantalla de vinculación.
  await el('#connectView').click();
  await el('#address').fill(base);
  await el('#code').fill(key);
  await el('#connect').click();
  const track = el('#tracks button[data-id="' + id + '"]');
  await track.waitFor({ state: 'attached' });
  if (await el('#address').isVisible()) await press('Escape');
  await track.waitFor();
  for (const search of [false,true]) {
    if (search) await el('#find').click();
    await checkLayout(page, ['#tracks button','#pages']);
    assert(await page.evaluate(() => document.querySelector('#tracks').getBoundingClientRect().bottom <
      document.querySelector('#pages').getBoundingClientRect().top),'Paginación encima de las pistas');
    await el('#after').click();
    assert.match(await el('#page').innerText(), /^2 /);
    await el('#before').click();
    if (search) {
      await el('#query').fill('cancion compartida');
      assert.equal(await el('#tracks button').count(),1);
      await press('Escape');
    }
  }
  await el('#queueTab').click();
  await checkLayout(page,['.qRow button','#qBefore','#qAfter','#queueCount']);
  assert(await page.evaluate(()=>document.getElementById('queueRows').getBoundingClientRect().bottom <
    document.getElementById('queuePages').getBoundingClientRect().top),'Las páginas se superponen a la cola');
  const first=el('.qRow').first();
  const movingId=await first.getAttribute('data-track');
  await first.locator('.qHandle').click();
  for (let i=0;i<5;i++) await press('ArrowDown');
  assert.equal(await first.getAttribute('data-track'),movingId,'Mover entre páginas');
  await press('Enter');
  await el('#qBefore').click();
  assert.notEqual(await first.getAttribute('data-track'),movingId);
  await el('#queueReset').click();
  assert.equal(await first.getAttribute('data-track'),movingId);
  await press('Escape');
  const [ticket, response,cover] = await Promise.all([
    page.waitForResponse(r => r.url() === base + '/tv/play/' + id && r.request().method() === 'POST'),
    page.waitForResponse(r => r.url().startsWith(base + '/tv/stream/') && r.request().method() === 'GET'),
    page.waitForResponse(r => r.url() === base + '/tv/cover/' + id && r.request().method() === 'GET'),
    track.click()
  ]);
  assert.equal(cover.status(),200);
  assert((await cover.request().allHeaders())['x-surco-key']===key,'Portada sin clave de la PC');
  await page.waitForFunction(()=>document.querySelector('#cover').src.startsWith('blob:') && document.querySelector('#cover').naturalWidth>0);
  assert.equal(ticket.status(), 200);
  assert((await ticket.request().allHeaders())['x-surco-key'] === key, 'Falta autenticar la preparación de la pista');
  const { path: relative } = await ticket.json();
  assert(streamPath.test(relative) && !relative.includes(key), 'La ruta debe llevar solo el permiso temporal');
  assert(response.url() === base + relative, 'El audio debe proceder de la misma PC');
  const mediaHeaders = await response.request().allHeaders();
  assert(!('x-surco-key' in mediaHeaders), 'El reproductor nativo solo necesita el permiso');
  assert([200, 206].includes(response.status()));
  assert.match(response.headers()['content-type'], /^audio\/mpeg/);
  assert.equal(response.headers()['accept-ranges'], 'bytes');
  await playing(demo);
  assert.deepEqual(await waveLevels(page),sharedWave,'La TV muestra las amplitudes de la PC');
  assert(await el('#music').evaluate(a => a.currentSrc) === response.url(), 'Se esperaba reproducción HTTP nativa');
  await el('#play').click();
  await page.waitForFunction(() => document.querySelector('#music').paused);
  const pausedAt = await el('#music').evaluate(a => a.currentTime);
  await el('#seek').focus();
  await press('Enter');
  await press('ArrowRight');
  await press('Enter');
  await page.waitForFunction(at => {
    const a = document.querySelector('#music');
    return a.paused && !a.seeking && Math.abs(a.currentTime - at - 10) < 0.5;
  }, pausedAt);
  await el('#play').click();
  await page.waitForFunction(at => {
    const a = document.querySelector('#music');
    return !a.paused && a.currentTime > at + 10.2;
  }, pausedAt);
  assert.equal(await el('#title').textContent(), song.name);
  assert.equal(await el('#artist').textContent(), song.artist);
  await el('#favorite[aria-pressed="false"]').click();
  await el('#favorite[aria-pressed="true"]').waitFor();
  await waitFor('la favorita en el servidor', async () => (await api('/sync', { tracks: {} })).tracks[id].favorite);
  await openLyrics(lines[0].text);
  for (const { text } of lines) assert((await el('#verses').textContent()).includes(text));
  await el('#tools').click();
  await el('#timing').waitFor();
  assert.equal(await el('#tools').getAttribute('aria-expanded'), 'true');
  await checkLayout(page, ['#verses', '#tools', '#source', '#changeLyric', '#earlier', '#offset', '#later']);
  for (const [button, offset] of [['#later', 500], ['#earlier', 0]]) {
    await el(button).click();
    await waitFor('la sincronía de ' + offset + ' ms', async () => (await api(lyricPath)).offset === offset);
  }
  assert.deepEqual((await api(lyricPath)).lines, lines);
  await el('#tools').click();
  await el('#timing').waitFor({ state: 'hidden' });
  await checkReading(lines[0].text);

  // Una letra importada manualmente en otro equipo reemplaza la anterior
  // al abrir la vista, aunque la pista se mantenga seleccionada.
  await press('Escape');
  const prior=await api(lyricPath);
  const manual={...prior,source:'Archivo',version:prior.version+10,revision:9,
    lines:[{ms:1200,text:'Verso importado desde Android'}],offset:1500};
  await api(lyricPath,manual,'PUT');
  await openLyrics(manual.lines[0].text);
  await el('#tools').click();
  await el('#source').filter({hasText:'Archivo'}).waitFor();
  assert.equal(await el('#offset').textContent(),'+1,5 s');
  await el('#earlier').click();
  await waitFor('el ajuste de la letra importada',async()=>(await api(lyricPath)).offset===1000);
  await el('#tools').click();
  await el('#timing').waitFor({state:'hidden'});

  // Un TXT reemplaza la letra temporizada sin mostrar la sincronía anterior.
  await press('Escape');
  const afterAdjustment=await api(lyricPath);
  const plain={...afterAdjustment,source:'Archivo',version:afterAdjustment.version+10,
    revision:10,lines:[{ms:-1,text:'Texto manual desde Windows'},{ms:-1,text:'Segunda estrofa'}],offset:0};
  await api(lyricPath,plain,'PUT');
  await openLyrics(plain.lines[0].text);
  assert.deepEqual(await el('#verses .verse').allTextContents(),plain.lines.map(v=>v.text));
  await el('#tools').click();
  await el('#source').filter({hasText:'Sin tiempos · Archivo'}).waitFor();
  assert(await el('#timing').isHidden());
  await el('#tools').click();

  // La búsqueda requiere una acción explícita y nunca sale a Internet.
  await el('#tools').click();
  duration = await el('#music').evaluate(audio => Math.round(audio.duration));
  assert.equal(searches, 0);
  await el('#changeLyric').click();
  await el('#matches button').first().waitFor();
  assert.equal(searches, 1);
  assert.deepEqual(errors, []);
  await checkLayout(page, ['#matches button']);
  await el('#matches button').first().click();
  await checkReading(replacement[1].text);
  await waitFor('la letra de LRCLIB en la PC', async () => (await api(lyricPath)).source === 'LRCLIB');
  const updated = await api(lyricPath);
  assert.deepEqual(updated.lines, replacement);
  assert.equal(updated.offset, 0);
  assert.deepEqual(await el('#verses .verse').allTextContents(), replacement.map(line => line.text));
  for (const line of replacement) {
    await el('#music').evaluate((audio, ms) => { audio.currentTime = ms / 1000 + 0.1; }, line.ms);
    await page.waitForFunction(text => document.querySelector('#verses .verse.active')?.textContent === text, line.text);
  }
  await el('#tools').click();
  await el('#source').filter({ hasText: 'LRCLIB' }).waitFor();
  await el('#timing').waitFor();
  await el('#tools').click();
  await press('Escape');
  await el('#library').waitFor();

  // Una recarga conserva la vinculación hasta que el usuario la elimina.
  await page.reload();
  await el('#libraryTab').click();
  await track.waitFor();
  await el('#connectView').click();
  await el('#forget').click();
  await el('#forget').waitFor({ state: 'hidden' });
  assert.equal(await el('#address').inputValue(), '');
  assert.equal((await el('#code').inputValue()).length, 0);
  assert(await page.evaluate(() => localStorage.getItem('surco.pc') === null));
  await press('Escape');
  await el('#library').waitFor();
  assert.equal(await track.count(), 0);
  assert.match(await el('#title').textContent(), /marea baja/i);
  assert.equal(searches, 1);
  assert.deepEqual(errors, []);
  await context.close();
}

// Fallos de transporte que Edge no presenta normalmente. El reproductor,
// el MP3, la decodificación y el reloj de Web Audio siguen siendo reales.
async function checkRecovery(browser, base, key, mode) {
  const context = await browser.newContext({ viewport: hd, serviceWorkers: 'block' });
  const errors = [];
  let tickets = 0, denied = 0, downloads = 0;
  try {
    await context.route(url => /^https?:$/.test(url.protocol), async route => {
      const request = route.request(), url = new URL(request.url());
      if (mode === 'demo' || url.origin !== base || request.url().toLowerCase().includes(key)) {
        errors.push('Destino no autorizado o clave en la URL');
        return route.abort();
      }
      if (request.method() === 'OPTIONS') return route.continue();
      if (mode === 'legacy' && url.pathname === '/health') {
        return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' },
          json: { ok: true, name: 'Surco', sync: 1, lyrics: 1, tv: 1 } });
      }
      if (mode === 'legacy' && url.pathname === '/sync') {
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{tracks:{[id]:song}}});
      }
      if (url.pathname === '/tv/play/' + id) tickets++;
      if (streamPath.test(url.pathname)) {
        denied++;
        return route.fulfill({ status: 404, body: '' });
      }
      if (url.pathname === '/tv/audio/' + id) {
        downloads++;
        if ((await request.allHeaders())['x-surco-key'] !== key) errors.push('Descarga sin autenticación');
      }
      return route.continue();
    });
    await context.addInitScript(mode => {
      window.tvTest = { badFiles: 0, badBlobs: 0, decoded: false };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (mode === 'demo' && this.src.startsWith('file:')) {
          window.tvTest.badFiles++;
          this.src = 'data:audio/mpeg;base64,AA==';
        }
        return play.call(this);
      };
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = function (source) {
        const url = create(source);
        if (source instanceof Blob) {
          window.tvTest.badBlobs++;
          URL.revokeObjectURL(url);
        }
        return url;
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args);
        if (this.buffer && this.buffer.duration > 10) window.tvTest.decoded = true;
        return result;
      };
    }, mode);
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => errors.push(error.message));
    const el = selector => page.locator(selector);
    await page.goto(pathToFileURL(path.join(target, 'app', 'index.html')).href);
    await el('#play:focus').waitFor();
    if (mode === 'demo') {
      await page.keyboard.press('Enter');
    } else {
      await el('#connectView').click();
      await el('#address').fill(base);
      await el('#code').fill(key);
      await el('#connect').click();
      const [mp3] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/tv/audio/' + id && r.request().method() === 'GET'),
        el('#tracks button[data-id="' + id + '"]').click()
      ]);
      assert.equal(mp3.status(), 200);
      assert.match(mp3.headers()['content-type'], /^audio\/mpeg/);
    }
    await page.waitForFunction(() => window.tvTest.decoded && document.querySelector('#music').paused &&
      document.querySelector('#screen.playing') && document.querySelector('#elapsed').textContent !== '0:00');
    const stats = await page.evaluate(() => window.tvTest);
    const levels=await waveLevels(page);
    if (mode==='stream') assert.deepEqual(levels,sharedWave);
    if (mode==='legacy') {
      assert.notDeepEqual(levels,sharedWave);
      assert.equal(Math.max(...levels),100,'Audio decodificado en TV sin amplitudes del servidor');
    }
    if (mode === 'demo') assert(stats.badFiles > 0, 'La prueba debe rechazar la URL local');
    else assert(stats.badBlobs > 0, 'La prueba debe rechazar la URL blob');
    assert.equal(tickets, mode === 'stream' ? 1 : 0);
    assert.equal(denied > 0, mode === 'stream');
    assert.equal(downloads, mode === 'demo' ? 0 : 1);
    await el('#play').click();
    await el('#screen.playing').waitFor({ state: 'hidden' });
    const at = await el('#elapsed').textContent();
    await sleep(1100);
    assert.equal(await el('#elapsed').textContent(), at, 'La pausa debe detener el reloj');
    await el('#play').click();
    await page.waitForFunction(at => document.querySelector('#screen.playing') &&
      document.querySelector('#elapsed').textContent !== at, at);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

// Prueba de la onda independiente de FFmpeg y del servidor de Windows.
// Incluye la respuesta de una PC anterior, que no enviaba amplitudes.
async function checkWaveCatalog(browser) {
  const page=await browser.newPage({viewport:hd});
  const el=s=>page.locator(s);
  page.setDefaultTimeout(10000);
  let requested=false,response={...song,wave:sharedWave};
  try {
    await page.route('http://127.0.0.1:8787/**',async route=>{
      const req=route.request();
      const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET'};
      if(req.method()==='OPTIONS')return route.fulfill({headers,body:''});
      if(req.url().endsWith('/health'))return route.fulfill({headers,json:{name:'Surco',tv:1}});
      if(req.url().endsWith('/sync')){
        requested=req.postDataJSON().waves===true;
        return route.fulfill({headers,json:{tracks:{[id]:response}}});
      }
      return route.abort();
    });
    await page.goto(pathToFileURL(path.join(target,'app','index.html')).href);
    await checkLayout(page,['#deck','#artist','#wave i'],'TV-Inicio.png');
    await el('#play').click();
    await el('#screen.playing').waitFor();
    await el('#play').click();
    await page.keyboard.press('ArrowUp');
    await el('#seek:focus').waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>Number(document.querySelector('#wave').style.getPropertyValue('--played'))>4);
    await page.keyboard.press('Enter');
    for(const profile of [sharedWave,undefined,[8,120]]){
      response={...song,wave:profile};
      await el('#connectView').click();
      if(profile===sharedWave){
        await el('#address').fill('http://127.0.0.1:8787');
        await el('#code').fill('012345abcdef');
      }
      await el('#connect').click();
      await el('#library').waitFor();
      assert(requested);
      const levels=await waveLevels(page);
      assert.equal(levels.length,34);
      if(profile===sharedWave)assert.deepEqual(levels,sharedWave);
      else assert.notDeepEqual(levels,sharedWave);
    }
  } finally { await page.close(); }
}

async function main() {
  assert.equal(fs.realpathSync(target), target);
  fs.accessSync(path.join(target, 'app', 'index.html'));
  if(process.argv.includes('--interfaz')){
    const browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio','--disable-background-networking']});
    try {
      await checkCoverColors(browser);
      await checkCustomization(browser);
      await checkWaveCatalog(browser);
      console.log('Ondas, puntero, mando, estilos y cola comprobados en TV a 1080p y 720p con catálogo de prueba.');
    } finally { await browser.close(); }
    return;
  }
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const key = randomBytes(6).toString('hex');
  const api = async (route, body, method = body ? 'POST' : 'GET') => {
    const response = await fetch(base + route, {
      method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'X-Surco-Key': key, 'Content-Type': 'application/json' }
    });
    assert(response.ok, method + ' ' + route + ' devolvió ' + response.status);
    return response.json();
  };
  const temp = fs.mkdtempSync(path.join(target, 'servidor-'));
  let server, browser;
  try {
    const data = path.join(temp, 'datos');
    const exe = path.join(temp, 'SurcoServidor.exe');
    fs.copyFileSync(path.join(root, 'Servidor', 'SurcoServidor.exe'), exe);
    fs.mkdirSync(path.join(data, 'Audio'), { recursive: true });
    fs.writeFileSync(path.join(data, 'clave.txt'), key);
    sampleWithCover(temp,path.join(data, 'Audio', id + '.opus'));
    const env = { ...process.env, SURCO_IP: '127.0.0.1', SURCO_PORT: String(port), SURCO_DATA: data, SURCO_OCULTO: '1' };
    delete env.SPOTIFY_ACCESS_TOKEN;
    server = spawn(exe, [], { cwd: temp, env, windowsHide: true, stdio: 'ignore' });
    await once(server, 'spawn');
    await waitFor('el servidor temporal', async () => {
      assert.equal(server.exitCode, null, 'Falló el servidor de prueba. Revisa ffmpeg, yt-dlp y curl.');
      const health = await api('/health').catch(error => {
        if (error.cause?.code !== 'ECONNREFUSED') throw error;
      });
      if (!health) return false;
      assert.equal(health.tv, 1, 'Actualiza la compilación de SurcoServidor.exe');
      assert.equal(health.tvStream, 1, 'Se necesita SurcoServidor con reproducción HTTP nativa');
      assert.equal(health.tvCover, 1, 'Actualiza SurcoServidor para probar las portadas');
      assert.equal(health.stats, 1, 'Actualiza SurcoServidor a 1.8.0 para probar las estadísticas');
      return true;
    }, 45000);
    const tracks = { [id]:{...song,wave:sharedWave} };
    for (let i=2;i<=9;i++) {
      const extra='pc000000000000000'+i;
      fs.copyFileSync(path.join(data,'Audio',id+'.opus'),path.join(data,'Audio',extra+'.opus'));
      tracks[extra]={...song,name:'Tema de prueba '+i+' muy largo'.repeat(20)};
    }
    const catalog = await api('/sync', { tracks });
    assert.deepEqual(catalog.tracks[id], song);
    assert.deepEqual((await api('/sync',{tracks:{},waves:true})).tracks[id].wave,sharedWave,'Actualiza SurcoServidor a 1.9.0 para probar las ondas');
    await api(lyricPath, { source: 'Archivo', offset: 0, version: Date.now() - 60000,
      revision: 1, instrumental: false, lines }, 'PUT');
    browser = await chromium.launch({
      channel: 'msedge', headless: true, args: ['--mute-audio', '--disable-background-networking', '--no-proxy-server']
    });
    checkCounter();
    await checkCoverColors(browser);
    console.log('Colores de portada, contraste de controles, foco del mando y fondo OLED correctos.');
    await checkCustomization(browser);
    await checkDiscoveryAndHistory(browser,base,key,api);
    console.log('Minutos, saltos, evolución, filtros por dispositivo, copia sin conexión y reconexión verificada por nombre correctos.');
    console.log('Estilo, gestos, persistencia y cola editable correctos.');
    await checkApp(browser, base, key, api);
    for (const mode of ['demo', 'stream', 'legacy']) {
      await checkRecovery(browser, base, key, mode);
      console.log('Recuperación por Web Audio verificada (' + mode + ').');
    }
    console.log('TV verificada en Edge a 1080p y 720p. Audio HTTP, mando, vinculación, favoritas y letras correctos.');
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
      assert.equal(path.dirname(fs.realpathSync(temp)), target);
      assert.equal(fs.realpathSync(temp), temp);
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
