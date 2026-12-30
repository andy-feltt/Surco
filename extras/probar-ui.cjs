// Developer checks. Run in surco/ with Playwright and Edge, after cargo build --release.
const {chromium}=require('playwright');
const {spawn}=require('child_process');
const fs=require('fs'),path=require('path'),readline=require('readline'),url=require('url');
const tmp=fs.mkdtempSync(path.resolve('target','testUI-'));
for(const name of fs.readdirSync('demo'))fs.copyFileSync('demo/'+name,tmp+'/'+name);
const child=spawn('target/release/surco.exe',[tmp],{windowsHide:true});
const lines=readline.createInterface({input:child.stdout});
const assert=require('assert').strict;
let browser;
(async()=>{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:393,height:791},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const err=[];
 page.on('pageerror',e=>{err.push(e);console.error(e)});
 page.on('console',e=>{if(e.type()==='error')console.log(e.text())});
 await page.exposeFunction('testSend',text=>{
  let cmd=JSON.parse(text);
  if(cmd.op==='net'){
    return page.evaluate(event=>window.onSurco(event),{type:'net',req:cmd.req,error:'Sin conexión a la PC'});
  }
  child.stdin.write(text+'\n');
 });
 lines.on('line',line=>page.evaluate(x=>window.onSurco(x),JSON.parse(line)).catch(()=>{}));
 await page.addInitScript(()=>{window.Surco={send:t=>window.testSend(t)}});
 await page.goto(url.pathToFileURL(path.resolve('web/index.html')).href);
 await page.waitForFunction(()=>document.querySelector('#title').textContent==='Marea baja');
 await page.evaluate(()=>document.fonts.ready);
 const snap=async name=>page.screenshot({path:'target/'+name+'.png',animations:'disabled'});
 const click=sel=>page.locator(sel).first().click({timeout:3000});
 await snap('inicio');
 await click('.play');
 await page.waitForSelector('body.playing');
 await page.evaluate(()=>onSurco({type:'time',position:33604,duration:78763}));
 await page.waitForTimeout(1050);await snap('reproductor');
 for(const [width,height] of [[320,530],[360,630],[384,696],[412,865],[760,344]]){
  await page.setViewportSize({width,height});
  console.log(width,height,await page.evaluate(()=>[document.querySelector('#stage').getBoundingClientRect().height,document.querySelector('#player').clientHeight]));
  await snap('vista'+width);
 }
 await page.setViewportSize({width:393,height:791});
 await click('#like');
 await click('#mini [data-go=library]');
 await snap('canciones');
 await page.locator('#sort').selectOption('artist');
 await page.waitForFunction(()=>document.querySelector('.choose').dataset.id==='demo3');
 await page.locator('#search').fill('orbita');
 await page.waitForFunction(()=>document.querySelectorAll('.choose').length===1);
 await click('.choose');
 await page.waitForFunction(()=>document.querySelector('#title').textContent==='Órbita');
 await click('#mini [data-go=downloads]');
 await snap('descargas');
 await click('header [data-go=settings]');
 await snap('ajustes');assert(await page.locator('#mini').isHidden());
 await page.locator('#base').fill('192.168.0.11');
 await page.locator('#key').fill('aaa');
 await click('#settings [data-act=connect]');
 await page.waitForSelector('#settings .connection .light.off');
 await click('#settings [data-act=back]');
 await click('#mini [data-go=library]');
 await page.locator('#search').fill('');
 await page.waitForFunction(()=>document.querySelectorAll('.choose').length===3);
 await page.locator('#filter').selectOption('favorites');
 await page.waitForFunction(()=>document.querySelectorAll('.choose').length===1);
 await click('.row .icon');await snap('detalles');await click('[data-act=confirm]');await click('[data-act=remove]');
 await page.waitForSelector('#empty:visible');
 assert.deepEqual(err,[]);
 console.log('OK');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 child.stdin.end();if(browser)await browser.close();
 fs.rmSync(tmp,{recursive:true,force:true});
});
