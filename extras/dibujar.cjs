// Export layers from our local vector drawings, ready for Android Canvas.
const {chromium}=require('playwright');
const path=require('path'),url=require('url'),fs=require('fs');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:470,height:385},deviceScaleFactor:2.5});
  await p.route('**/app.js',r=>r.fulfill({body:'',contentType:'text/javascript'}));
  await p.goto(url.pathToFileURL(path.resolve('web/index.html')).href);
  await p.evaluate(async()=>{
    const svg=document.querySelector('#turntable');
    document.body.replaceChildren(svg);
    document.documentElement.style.background=document.body.style.background='transparent';
    await document.fonts.ready;
    const arm=document.querySelector('#arm'), rot=document.querySelector('#rotor');
    const top=document.createElementNS(svg.namespaceURI,'g');
    top.setAttribute('transform','translate(390 89)');
    while(arm.nextSibling)top.append(arm.nextSibling);
    const pin=document.createElementNS(svg.namespaceURI,'g');
    pin.setAttribute('transform','translate(199 192)');
    while(rot.nextSibling)pin.append(rot.nextSibling);
    const led=document.querySelector('#lamp');led.style.opacity='1';
    const group=(name,items)=>{
      let g=document.createElementNS(svg.namespaceURI,'g');g.id=name;
      for(let el of items)g.append(el);svg.append(g);
    };
    const separate=el=>{
      let g=el.parentElement.cloneNode(false);
      g.append(el);return g;
    };
    const a=separate(arm),b=separate(rot);
    led.remove();
    group('base',Array.from(svg.children).filter(e=>e.tagName!=='defs'));
    group('platter',[b]);group('needle',[a]);group('details',[pin,led,top]);
  });
  fs.mkdirSync('web/ui',{recursive:true});
  for(const name of ['base','platter','needle','details']){
    await p.evaluate(n=>{for(let el of document.querySelectorAll('#turntable > g'))el.style.display=el.id===n?'':'none'},name);
    await p.screenshot({path:'web/ui/'+name+'.png',omitBackground:true,animations:'disabled'});
  }
  await p.setViewportSize({width:48,height:48});
  for(const name of await p.evaluate(()=>[...Object.keys(icons),'liked','fallback'])){
    await p.evaluate(name=>{
      const html=name==='fallback'?'<img width="48" height="48" src="disc.svg"/>':icon(name==='liked'?'heart':name);
      document.body.innerHTML=html;const el=document.body.firstElementChild;
      el.style.width='48px';el.style.height='48px';if(name==='liked')el.style.fill='currentColor';
    },name);
    await p.screenshot({path:'web/ui/'+name+'.png',omitBackground:true});
  }
 }finally{await browser.close()}
})();
