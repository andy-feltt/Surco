'use strict';
// Vista compartida por WebView2 y webOS 6 (Chromium 79).
(function () {
  const $ = id => document.getElementById(id);
  const deck = $('deck'), root = document.documentElement, tv = !!$('screen');
  const catalog = {
    player: [['liquid','Liquid Glass'],['turntable','Tocadiscos'],['cassette','Casete'],['cd','CD'],['cover','Portada']],
    vinyl: [['black','Negro'],['clear','Transparente'],['red','Rojo'],['white','Blanco'],['rainbow','Multicolor'],['art','Ilustrado']],
    base: [['classic','Clásico'],['modern','Moderno'],['wood','Madera'],['metal','Metálico'],['minimal','Minimalista']]
  };
  const defaults = {player:'liquid',vinyl:'black',base:'classic',label:false,dynamic:true,oled:false};
  const config = Object.assign({},defaults);
  const key='surco.appearance.v1';
  function assign(options) {
    Object.keys(defaults).forEach(k=>{
      if (catalog[k] ? catalog[k].some(item=>item[0]===options[k]) : typeof options[k]==='boolean') config[k]=options[k];
    });
  }
  try { assign(JSON.parse(localStorage.getItem(key)) || {}); } catch (_) {}
  let art='', playing=false, dialog, panel, preview, tint=[152,152,152], lastPalette="";
  const svgNS='http://www.w3.org/2000/svg';
  function group(parent,markup) {
    const g=document.createElementNS(svgNS,'g');
    g.innerHTML=markup; parent.appendChild(g); return g;
  }
  function repeat(n,fn) { return Array.from({length:n},(_,i)=>fn(i)).join(''); }
  function gradient(name,values,direction) {
    return '<linearGradient id="'+name+'" '+(direction || 'x1="0" y1="0" x2=".9" y2="1"')+'>'+
      values.map((v,i)=>'<stop offset="'+i/(values.length-1)+'" stop-color="'+v+'"/>').join('')+'</linearGradient>';
  }
  function paintDeck() {
    const table=$('turntable'), rotor=$('rotor'), defs=table.querySelector('defs');
    // La textura de nogal es vectorial, sin mapas de bits ni filtros en cada fotograma.
    const lines=repeat(194,i=>{
      const y=i*2, a=Math.sin(i*.83)*5;
      return '<path d="M0 '+y+' q34 '+a+' 70 0 t70 0 t70 0 t70 0 t70 0 t70 0 t70 0" fill="none" stroke="'+(i%3?'#381605':'#ffc780')+'" stroke-width="'+(.3+i%5*.19)+'" opacity="'+(.18+i%4*.045)+'"/>';
    });
    defs.innerHTML+=
      gradient('plinth-modern',['#40434b','#262931','#171a21','#292c32','#13151b'])+
      gradient('walnut',['#bc8053','#8c4e2c','#a26539','#64341d','#a2683e'])+
      gradient('plinth-metal',['#4c5966','#b6c0cc','#85939e','#65717c','#abb4bd','#4b5660'],'x2=".72" y2=".18"')+
      gradient('plinth-minimal',['#fffef9','#ede9e0','#dedacf'])+
      gradient('disc-red',['#79051e','#f84147','#ad0c24','#8d0b20','#df223a','#690419'])+
      gradient('disc-clear',['#e9ffff','#8bbbc8','#d4f5ff','#7da5b6','#f1fbfe'])+
      gradient('disc-white',['#cccac3','#fffff7','#eeeae5','#d7d6d2','#fff'])+
      gradient('disc-rainbow',['#e74466','#fa754b','#ffcc55','#6ac887','#279fb3','#4850af','#9861cd','#df437e'])+
      gradient('skylight',['#161934','#573066','#ee6b5b','#eebb70','#201433'],'x1="0" x2="0" y1="0" y2="1"')+
      '<pattern id="plinth-wood" width="470" height="385" patternUnits="userSpaceOnUse"><rect width="470" height="385" fill="url(#walnut)"/>'+lines+'</pattern>'+
      '<pattern id="polish" width="8" height="6" patternUnits="userSpaceOnUse"><path stroke="#fff" opacity=".33" d="M0 1h8M0 4h8" stroke-width=".6"/><path stroke="#09111a" opacity=".28" d="M0 2h8" stroke-width=".55"/></pattern>'+
      '<clipPath id="surcoArtwork"><circle r="153"/></clipPath><clipPath id="surcoSticker"><circle r="51.5"/></clipPath>';
    // Keep the original tonearm, spindle and platter geometry.
    const surface=table.querySelector('rect[fill="url(#aluminum)"]');
    surface.classList.add('plinth');
    const brush=document.createElementNS(svgNS,'rect');
    ['x','y','width','height','rx'].forEach(k=>brush.setAttribute(k,surface.getAttribute(k)));
    brush.setAttribute('fill','url(#polish)');brush.classList.add('brushed');
    surface.parentNode.insertBefore(brush,surface.nextSibling);
    table.querySelectorAll(':scope > use,:scope > g[fill="none"],:scope > g[transform="translate(412 220)"],:scope > g[transform="translate(413 329)"]').forEach(n=>n.classList.add('hardware'));
    const plate=rotor.parentNode.querySelector('circle[r="171"]');
    plate.classList.add('underplate');
    const radial=group(rotor.parentNode,repeat(12,i=>'<rect x="-9" y="-146" width="18" height="85" rx="9" fill="#414d58" transform="rotate('+i*30+')"/>'));
    radial.classList.add('underSpokes');
    rotor.parentNode.insertBefore(radial,rotor);
    const record=rotor.querySelector('circle[r="154"]');
    record.classList.add('pressed-record');
    // Ilustración original para el picture disc.
    const scene=group(rotor,'<g clip-path="url(#surcoArtwork)"><circle r="154" fill="url(#skylight)"/>'+
      repeat(64,i=>'<circle fill="white" opacity=".79" cx="'+(Math.sin(i*43)*152)+'" cy="'+(-143+(i*43)%118)+'" r="'+(.26+i%4*.21)+'"/>')+
      '<circle cx="75" cy="-60" r="36" fill="#ffd390"/><path d="M-160 30l72-112 68 87 29-35 52 45 50-58 58 43v160h-329z" fill="#56315b"/>'+
      '<path d="M-130-22l42-60 30 38-32-15-10 12-9-2zm216 8 25-29 18 15-19-4z" fill="#f7a384"/>'+
      '<path d="M-160-7l61 47 59-20 39 43 56-11 84-60 25 4v86h-324z" fill="#24223e"/>'+
      '<path d="M-150 52H156V155H-150Z" fill="#27244d"/>'+repeat(19,i=>'<path d="M'+(39+21*Math.cos(i*1.7)-i*3)+' '+(54+i*5)+'h'+(56+i*3)+'" stroke="#ffc578" stroke-width="'+(3-i*.13)+'"/>')+
      '<path d="M-155 50L-90 76-55 83-14 126 60 155H-155ZM160 71L81 110 48 150H160Z" fill="#101632"/></g>');
    rotor.insertBefore(scene,$('grooves')); scene.classList.add('recordArt');
    $('grooves').classList.add('recordGrooves');
    const shine=group(rotor,'<path d="M-47-32L-152-23A154 154 0 0 1-108-108ZM47 32L152 23A154 154 0 0 1 108 108Z" fill="white" opacity=".12"/>');
    shine.classList.add('shine');
    const sticker=group(rotor,'<image x="-52" y="-52" width="104" height="104" class="art-photo" clip-path="url(#surcoSticker)" preserveAspectRatio="xMidYMid slice"/>');
    sticker.classList.add('recordCover');
    const addon=group(table,'<g transform="translate(392 345)" fill="currentColor"><path d="M0 0h40" stroke="currentColor" stroke-width="2"/><text y="17" font-size="9" font-family="Mono,monospace" font-weight="bold" letter-spacing="1.1">SURCO</text></g>');
    addon.classList.add('plinthMark');
    table.classList.add('surcoTable');
  }
  function cassette() {
    const teeth=repeat(6,i=>'<rect x="-4" y="-20" width="8" height="10" rx="1" transform="rotate('+i*60+')" fill="#ede7ce"/>');
    const hub=x=>'<g transform="translate('+x+' 191)"><g class="surcoReel"><circle r="34" fill="#191b1f" stroke="#54524b" stroke-width="2"/><circle r="27" fill="#e9e2d4" stroke="#090a0c" stroke-width="2"/><circle r="19" fill="#18191b"/>'+teeth+'<circle r="7" fill="#060709"/>'+repeat(6,i=>'<circle cy="-23" r="2" fill="#85837b" transform="rotate('+(i*60+30)+')"/>')+'</g></g>';
    const screw=(x,y)=>'<g transform="translate('+x+' '+y+')"><circle r="7" fill="#111"/><circle r="5" fill="#b6b5ac"/><path d="M-3 0h6M0-3v6" stroke="#333" stroke-width="1.7" transform="rotate(24)"/></g>';
    return '<svg class="surcoTape" viewBox="0 0 470 385" aria-hidden="true"><defs>'+
      gradient('tapeShell',['#44454b','#17171d','#333237','#121317'])+
      gradient('tapePaper',['#faf3e3','#e9dabd','#e8dabf'])+
      '<clipPath id="tape-window"><rect x="186" y="165" width="98" height="51" rx="7"/></clipPath></defs>'+
      '<rect x="5" y="48" width="460" height="296" rx="18" fill="#060608"/>'+
      '<rect x="6" y="42" width="458" height="296" rx="16" stroke="#727270" stroke-width="2" fill="url(#tapeShell)"/>'+
      '<g fill="none" stroke="#000" opacity=".56">'+repeat(12,i=>'<path d="M13 '+(90+i*13)+'H457"/>')+'</g>'+
      '<rect x="30" y="60" rx="13" width="410" height="218" fill="#121315" stroke="#555" stroke-width="2"/>'+
      '<rect x="33" y="63" rx="10" width="404" height="212" fill="url(#tapePaper)"/>'+
      '<g font-family="Mono,monospace" font-weight="bold" fill="#1c2024"><rect x="50" y="79" width="39" height="39" rx="4"/>'+
      '<text x="59" y="109" font-size="31" fill="#f7f1e5">A</text><text x="106" y="111" font-family="Press,monospace" font-size="25">SURCO</text>'+
      '<text x="331" y="112" font-size="40" font-style="italic">C60</text><path d="M51 126H418" stroke="#363538" stroke-width="2"/>'+
      '<text x="49" y="261" font-size="12" letter-spacing=".8">STEREO · NORMAL POSITION</text><text x="321" y="261" font-size="12">TYPE I</text></g>'+
      '<rect x="33" y="144" width="404" height="27" fill="#edac43"/><rect x="33" y="171" width="404" height="27" fill="#ec6835"/><rect x="33" y="198" width="404" height="27" fill="#ba3633"/>'+
      '<rect x="81" y="147" width="308" height="88" rx="42" fill="#242529" stroke="#090a0c" stroke-width="4"/>'+
      '<g clip-path="url(#tape-window)"><rect width="470" height="385" fill="#96918a"/><circle cx="132" cy="191" r="93" fill="#211816"/><circle cx="338" cy="191" r="75" fill="#211816"/>'+
      repeat(13,i=>'<rect x="'+(192+i*7)+'" y="167" width="1.1" height="'+(i%3?6:10)+'" fill="#eee"/>')+'</g>'+
      '<rect x="186" y="165" width="98" height="51" rx="7" fill="none" stroke="#070706" stroke-width="4"/>'+hub(132)+hub(338)+
      '<path d="M72 337L88 283H382L398 337Z" fill="#242529" stroke="#111" stroke-width="3"/>'+
      repeat(6,i=>'<path d="M99 '+(290+i*7)+'H371" stroke="#424243" stroke-width="1.5"/>')+
      '<g fill="#0a0b0d" stroke="#777" stroke-width="2"><circle cx="118" cy="317" r="10"/><circle cx="352" cy="317" r="10"/><circle cx="169" cy="307" r="8"/><circle cx="301" cy="307" r="8"/></g>'+
      screw(21,58)+screw(449,58)+screw(21,323)+screw(449,323)+screw(235,299)+'</svg>';
  }
  function compactDisc() {
    return '<svg class="surcoCD" viewBox="0 0 470 385" aria-hidden="true"><defs>'+
      gradient('cdSilver',['#7a8394','#dfede8','#adb5bf','#f9faf1','#a2acb0','#d4d9e3','#727d88'])+
      '<radialGradient id="cdIris"><stop offset="0" stop-color="white"/><stop offset=".42" stop-color="#a5b6c9"/><stop offset=".79" stop-color="#ffffff" stop-opacity=".24"/><stop offset="1" stop-color="#8396a1" stop-opacity=".85"/></radialGradient>'+
      '<mask id="cdHole"><circle r="185" fill="white"/><circle r="14" fill="black"/></mask><clipPath id="cdSticker"><circle r="58"/></clipPath></defs>'+
      '<g transform="translate(235 192)"><g class="surcoSpinningCD" mask="url(#cdHole)"><circle r="184" fill="url(#cdSilver)" stroke="#fcfffe" stroke-width="2"/>'+
      '<circle r="180" fill="url(#cdIris)" stroke="#9fadbb"/>'+
      repeat(180,i=>'<path d="M0 0L-3.4-179H3.4Z" transform="rotate('+(i*2)+')" fill="hsl('+(i*8%360)+',88%,74%)" opacity="'+(.47*Math.pow(.5+.5*Math.sin(i*Math.PI/30),8)).toFixed(2)+'"/>')+
      repeat(50,i=>'<circle r="'+(63+i*2.26)+'" stroke="#576776" opacity=".11" stroke-width=".5" fill="none"/>')+
      '<g font-weight="bold" font-family="Mono,monospace" text-anchor="middle" fill="#202331"><text y="-95" font-size="29" letter-spacing="3">SURCO</text><text y="121" font-size="11" letter-spacing="2">DIGITAL AUDIO</text></g>'+
      '<circle r="59" fill="#b2bdc7" stroke="#747f81" stroke-width="2"/><image class="art-photo" x="-59" y="-59" width="118" height="118" clip-path="url(#cdSticker)" preserveAspectRatio="xMidYMid slice"/>'+
      '<circle r="31" fill="#d9e4e9" stroke="#6a6c76" stroke-width="3"/><circle r="17" fill="#7e8794" stroke="#fff" stroke-width="3"/></g></g></svg>';
  }
  // Agrupar por matiz mantiene juntos los reflejos y las sombras de un mismo
  // color. Un marco negro o un fondo blanco no desplazan al color de la portada.
  function coverTone(pixels) {
    const bins=Array.from({length:24},()=>[0,0,0,0]);
    for (let i=0;i<pixels.length;i+=4) {
      if (pixels[i+3]<150) continue;
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      const top=Math.max(r,g,b), range=top-Math.min(r,g,b);
      if (top<41 || range<21 || range<top*.12) continue;
      const hue=top===r?(g-b)/range:top===g?2+(b-r)/range:4+(r-g)/range;
      const center=Math.round(hue*4)+24;
      for (let offset=-1;offset<=1;offset++) {
        const bin=bins[(center+offset)%24];
        const weight=range*range*top*(offset===0?1:.38);
        bin[0]+=weight; bin[1]+=r*weight; bin[2]+=g*weight; bin[3]+=b*weight;
      }
    }
    const best=bins.reduce((a,b)=>a[0]>=b[0]?a:b);
    if (best[0]<255*255*255*.6) return [152,152,152];
    const rgb=best.slice(1).map(v=>v/best[0]);
    const peak=Math.max(...rgb), spread=peak-Math.min(...rgb);
    const saturation=Math.min(.95,spread/peak*1.13);
    return rgb.map(v=>Math.round(245*(1-saturation*(peak-v)/spread)));
  }
  function luminance(rgb) {
    const linear=rgb.map(v=>v<=10?v/3294.6:Math.pow((v/255+.055)/1.055,2.4));
    return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
  }
  function palette() {
    const dark=tv || root.classList.contains('dark') || config.oled;
    const stamp=[dark,config.dynamic,tint].join('/');
    if (stamp===lastPalette) return;
    lastPalette=stamp;
    const paper=dark?[21,22,25]:[233,233,233];
    const mix=(a,b,x)=>a.map((v,i)=>Math.round(v+(b[i]-v)*x));
    const put=(key,rgb)=>root.style.setProperty('--surco-'+key,'rgb('+rgb.join(',')+')');
    // Limitar por luminosidad real, para que un amarillo y un violeta puedan
    // destacar sobre el mismo texto sin lavar el color de las portadas oscuras.
    let strength=dark ? .46 : .40;
    while (strength>.10) {
      const l=luminance(mix(paper,tint,strength));
      if (dark?l<=.077:l>=.50) break;
      strength-=.02;
    }
    const surface=x=>mix(paper,tint,strength*x);
    const contrast=dark?[255,255,255]:[0,0,0];
    let amount=dark ? .18 : .12;
    let ink=mix(tint,contrast,amount);
    while (amount<1 && (dark?luminance(ink)<.54:luminance(ink)>.068)) {
      amount+=.02;
      ink=mix(tint,contrast,amount);
    }
    put('ink',ink);
    put('wash',surface(1));
    put('shade',surface(.50));
    put('tint',surface(.62));
    put('surface',surface(.13));
  }
  function pickColor(url) {
    // Algunas versiones de webOS aíslan los recursos del lienzo.
    const fallback={'demo1.jpg':[245,58,12],'demo2.jpg':[107,62,245],'demo3.jpg':[245,133,46]};
    const neutral=[152,152,152];
    const backup=fallback[url.split('/').pop()] || neutral;
    const use=color=>{if (url===art && config.dynamic) {tint=color;palette();}};
    if (!url || /disc\.svg$/.test(url)) { use(neutral); return; }
    const img=new Image();
    img.onload=()=>{
      if (url!==art || !config.dynamic) return;
      try {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=32;
        const g=canvas.getContext('2d');
        g.drawImage(img,0,0,32,32);
        use(coverTone(g.getImageData(0,0,32,32).data));
      } catch (_) { use(backup); }
    };
    img.onerror=()=>use(backup);
    img.src=url;
  }
  function showArt() {
    const real=art && !/disc\.svg$/.test(art);
    root.style.setProperty('--surco-art',real?'url('+JSON.stringify(art)+')':'none');
    root.classList.toggle('surco-artwork',!!real);
    deck.querySelectorAll('.art-photo').forEach(el=>el.setAttribute('href',art || 'disc.svg'));
    deck.querySelector('.albumPhoto').src=art || 'disc.svg';
    deck.classList.toggle('record-label',!!(real && config.label));
    deck.classList.toggle('has-photo',!!real);
  }
  function update(obj) {
    if (typeof obj.playing==='boolean') playing=obj.playing;
    deck.classList.toggle('is-spinning',playing);
    if ('cover' in obj && (obj.cover||'')!==art) {
      art=obj.cover||'';
      showArt();
      if (config.dynamic) pickColor(art);
      syncPreview();
    }
    palette();
  }
  function syncPreview() {
    if (!preview || !dialog.open) return;
    const copy=deck.cloneNode(true);
    // El clon solo sirve de muestra. Cada referencia SVG conserva su propio espacio.
    copy.querySelectorAll('[id]').forEach(el=>el.id='preview-'+el.id);
    copy.querySelectorAll('*').forEach(el=>{
      for (const a of Array.from(el.attributes)) {
        const val=a.value.replace(/url\(#/g,'url(#preview-');
        if (a.name==='href' && val[0]==='#') el.setAttribute(a.name,'#preview-'+val.slice(1));
        else if(val!==a.value) el.setAttribute(a.name,val);
      }
    });
    preview.className='styleMock '+copy.className;
    preview.dataset.base=config.base; preview.dataset.vinyl=config.vinyl; preview.dataset.player=config.player;
    preview.textContent='';
    while(copy.firstChild) preview.appendChild(copy.firstChild);
  }
  function apply() {
    root.classList.toggle('surco-oled',config.oled);
    root.classList.toggle('surco-dynamic',config.dynamic);
    deck.dataset.base=config.base; deck.dataset.vinyl=config.vinyl; deck.dataset.player=config.player;
    const surface=deck.querySelector('.plinth');
    surface.setAttribute('fill','url(#'+(config.base==='classic'?'aluminum':'plinth-'+config.base)+')');
    const vinyl=config.vinyl;
    deck.querySelector('.pressed-record').setAttribute('fill','url(#'+(['black','art'].includes(vinyl)?'black':'disc-'+vinyl)+')');
    showArt(); palette();
    if (panel) refreshControls();
  }
  function set(values) {
    const oled=config.oled, dynamic=config.dynamic;
    assign(values);
    try { localStorage.setItem(key,JSON.stringify(config)); } catch (_) {}
    apply();
    if (config.oled!==oled) window.dispatchEvent(new Event('surco-style-theme'));
    if (config.dynamic && !dynamic && art) pickColor(art);
  }
  function reset() { set(defaults); }
  function open() {
    if (!dialog || dialog.open) return;
    dialog.showModal(); refreshControls();
    dialog.querySelector('[data-choice=player][aria-pressed=true]').focus({preventScroll:true});
  }
  function name(k) {return catalog[k].find(item=>item[0]===config[k])[1];}
  function refreshControls() {
    panel.querySelectorAll('[data-choice]').forEach(b=>b.setAttribute('aria-pressed',String(config[b.dataset.choice]===b.dataset.value)));
    panel.querySelectorAll('[data-option]').forEach(b=>b.setAttribute('aria-checked',String(config[b.dataset.option])));
    ['base','vinyl'].forEach(k=>{$('value-'+k).textContent=name(k);});
    $('styleSummary').textContent=name('player')+(config.player==='turntable'?' · '+name('vinyl')+' · '+name('base'):'');
    $('styleCurrent').textContent=name('player');
    $('recordStyles').hidden=config.player!=='turntable';
    $('styleLabel').hidden=!['turntable','cd'].includes(config.player);
    syncPreview();
  }
  function desktop() {
    const playerIcons=[
      '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M5 12a7 7 0 0 1 7-7m7 7a7 7 0 0 1-7 7"/>',
      '<rect x="2" y="4" width="20" height="16" rx="2"/><circle cx="10" cy="12" r="5"/><path d="M19 7v6l-3 3"/>',
      '<rect x="1" y="5" width="22" height="15" rx="3"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="12" r="2"/><path d="M7 19l1-2h8l1 2"/>',
      '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><path d="M6 9a7 7 0 0 1 4-4m8 10a7 7 0 0 1-4 4"/>',
      '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/>'
    ];
    const svg=shape=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
    const choice=(k,title)=>'<div class="styleGroup"><div class="choiceLabel">'+title+'<span id="value-'+k+'"></span></div><div class="choiceGrid '+k+'Choices" role="group" aria-label="'+title+'">'+
      catalog[k].map(([id,label],i)=>'<button type="button" data-choice="'+k+'" data-value="'+id+'" aria-label="'+label+'" title="'+label+'">'+
      (k==='player'?svg(playerIcons[i])+label:'<i class="sample-'+id+'"></i>')+'</button>').join('')+'</div></div>';
    const toggle=(k,label,id)=>'<button class="styleToggle" id="'+id+'" data-option="'+k+'" role="switch">'+label+'<i></i></button>';
    $('styleSettings').innerHTML='<button class="setting" id="editStyle">'+svg(playerIcons[0])+'<span>Personalizar reproductor<small id="styleSummary"></small></span><i>›</i></button>';
    $('editStyle').onclick=open;
    dialog=document.createElement('dialog');dialog.id='styleDialog';dialog.setAttribute('aria-labelledby','styleTitle');
    dialog.innerHTML='<div class="styleWindow"><div class="styleShowcase"><div id="styleMock" aria-hidden="true"></div><span id="styleCurrent"></span></div>'+
      '<div class="stylePanel"><div class="styleTop"><h2 id="styleTitle">Personalizar</h2><button id="styleDone" aria-label="Cerrar personalización">'+svg('<path d="M5 5l14 14M19 5 5 19"/>')+'</button></div>'+
      choice('player','Reproductor')+'<div id="recordStyles">'+choice('vinyl','Vinilo')+choice('base','Tocadiscos')+'</div>'+
      '<div class="styleSwitches">'+toggle('label','Portada en el disco','styleLabel')+toggle('dynamic','Colores de la portada','styleDynamic')+toggle('oled','Negro OLED','styleOLED')+'</div>'+
      '<div class="styleActions"><button id="styleReset">Restablecer</button><button id="styleAccept">Listo</button></div></div></div>';
    document.body.appendChild(dialog);
    panel=dialog.querySelector('.stylePanel'); preview=$('styleMock');
    $('styleDone').onclick=$('styleAccept').onclick=()=>dialog.close();
    $('styleReset').onclick=reset;
    dialog.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if (b && b.dataset.choice) set({[b.dataset.choice]:b.dataset.value});
      else if (b && b.dataset.option) set({[b.dataset.option]:!config[b.dataset.option]});
      else if (e.target===dialog) dialog.close();
      e.stopPropagation();
    });
    dialog.addEventListener('keydown',e=>e.stopPropagation());
  }
  paintDeck();
  deck.classList.add('surcoDeck');
  const alternatives=document.createElement('div');
  alternatives.className='surcoAlternatives'; alternatives.setAttribute('aria-hidden','true');
  alternatives.innerHTML='<div class="liquidDisc"><div class="liquidRim"></div><div class="liquidLabel"></div></div>'+
    cassette()+compactDisc()+'<img alt="" class="albumPhoto" draggable="false">';
  deck.appendChild(alternatives);
  if (!tv && $('styleSettings')) desktop();
  window.SurcoStyle={catalog,settings:()=>Object.assign({},config),set,update,open,reset};
  apply();
}());
