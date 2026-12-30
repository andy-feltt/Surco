// Test the real Surco server, web UI and Rust library on loopback. The phone
// specific API is replaced with a test transport. Only the CC BY sample is fetched.
const {chromium}=require('playwright');
const {spawn}=require('child_process');
const fs=require('fs'),path=require('path'),readline=require('readline'),url=require('url');
const assert=require('assert').strict;
const tmp=fs.mkdtempSync(path.resolve('target','testNet-'));
const base='http://127.0.0.1:38787';
const server=spawn('Servidor/SurcoServidor.exe',[],{env:{...process.env,SURCO_IP:'127.0.0.1',SURCO_PORT:'38787',SURCO_DATA:tmp},windowsHide:true,stdio:'ignore'});
const child=spawn('target/release/surco.exe',[tmp],{windowsHide:true});
const lines=readline.createInterface({input:child.stdout});
let browser,simulateFailure=true;
(async()=>{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:380,height:788},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>{errors.push(e);console.error(e)});
 await page.exposeFunction('testSend',async text=>{
   const cmd=JSON.parse(text);
   if(cmd.op!=='net'){child.stdin.write(text+'\n');return}
   assert.equal(cmd.base,base);
   const event={type:'net',req:cmd.req};
   try{
      if(simulateFailure&&cmd.path.startsWith('/jobs/')){
        simulateFailure=false;
        throw Error('Sin conexión');
      }
      const options={headers:{'X-Surco-Key':cmd.key,'Content-Type':'application/json'}};
      if(cmd.url){options.method='POST';options.body=JSON.stringify({url:cmd.url})}
      const res=await fetch(base+cmd.path,options);
      if(!res.ok) throw Error((await res.json()).error);
      if(cmd.path.startsWith('/audio/')){
         const id=cmd.path.slice(7);
         assert.match(id,/^yt[a-z0-9]+$/);
         const file=id+'.opus';
         fs.writeFileSync(tmp+'/'+file,Buffer.from(await res.arrayBuffer()));
         child.stdin.write(JSON.stringify({op:'import',id,filename:file})+'\n');
         event.data={ok:true};
      }else event.data=await res.json();
   }catch(e){event.error=e.message}
   await page.evaluate(e=>window.onSurco(e),event);
 });
 lines.on('line',line=>page.evaluate(x=>window.onSurco(x),JSON.parse(line)).catch(()=>{}));
 await page.addInitScript(()=>{window.Surco={send:t=>window.testSend(t)}});
 await page.goto(url.pathToFileURL(path.resolve('web/index.html')).href);
 await page.waitForFunction(()=>document.querySelector('#title').textContent==='Sin canciones');
 for(let i=0;i<70&&!fs.existsSync(tmp+'/clave.txt');i++)await page.waitForTimeout(100);
 const key=fs.readFileSync(tmp+'/clave.txt','utf8').trim();
 await page.click('header [data-go=settings]');
 await page.fill('#base',base);
 await page.fill('#key',key);
 await page.click('#settings [data-act=connect]');
 await page.waitForSelector('#settings .light.on');
 await page.click('#settings [data-go=downloads]');
 await page.fill('#url','https://youtu.be/V1S1IfoX8Yg');
 await page.click('#download');
 await page.waitForSelector('[data-act=resume]');
 await page.click('#downloads [data-act=connect]');
 await page.waitForSelector('[data-act=downloaded]',{timeout:180000});
 await page.click('[data-act=downloaded]');
 await page.waitForFunction(()=>document.querySelector('.choose strong')?.textContent.includes('Discovery'));
 const downloaded=JSON.parse(fs.readFileSync(tmp+'/surco.json')).tracks[0];
 console.log(downloaded.title, downloaded.artist, downloaded.duration,downloaded.bytes,downloaded.cover,downloaded.wave.length);
 assert(downloaded.cover&&downloaded.duration>10000&&downloaded.wave.length===34);
 assert.equal(errors.length,0);
 console.log('OK: enlace, interrupción simulada, reintento, transferencia y análisis Opus');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 child.stdin.end();server.kill();
 if(browser)await browser.close();
 fs.rmSync(tmp,{recursive:true,force:true,maxRetries:8});
});
