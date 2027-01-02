// Produce un directorio autocontenido. webOS sirve estos ficheros desde file://.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {measureWave} = require('./app/playback.js');
process.chdir(path.dirname(__dirname));
const stage = 'tv/target/app';
fs.mkdirSync(stage, {recursive:true});
const entries = new Set();
const dest = name => {
  entries.add(name);
  fs.mkdirSync(path.dirname(stage + '/' + name), {recursive:true});
  return stage + '/' + name;
};
const copy = (src, name) => fs.copyFileSync(src, dest(name));
const read = src => fs.readFileSync(src, 'utf8');
const ff = (...args) => execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...args],
                                     {windowsHide:true, stdio:'inherit'});
for(const f of ['appinfo.json','tv.css','tv.js','playback.js','stats.js']) copy('tv/app/'+f, f);
const table = read('pc/ui/index.html').match(/<svg viewBox="0 0 470 385"[^>]*id="turntable"[\s\S]*?<\/svg>/);
if (!table) throw Error('No se encontró el tocadiscos de Surco.');
fs.writeFileSync(dest('index.html'), read('tv/app/index.html').replace('<!-- VINYL -->', () => table[0]));
for (const f of ['icons.js','disc.svg','personalizar.js','personalizar.css','liquid.css',
                 'fonts/jersey.ttf','fonts/mono.ttf','fonts/mono-bold.ttf','fonts/press.ttf',
                 'fonts/jersey10-OFL.txt','fonts/pressstart2p-OFL.txt','fonts/spacemono-OFL.txt',
                 'fonts/dm-sans.woff2','fonts/DM-Sans-OFL.txt']) copy('web/'+f, f);
for (const [name,size] of [['icon',80],['largeIcon',130]]) {
  ff('-i','pc/surco.ico','-map','0:v:6','-vf','scale='+size+':'+size+':flags=lanczos','-frames:v','1',dest(name+'.png'));
}
// Las muestras del televisor se reproducen desde file://. Calculamos sus
// 34 niveles al empaquetar para no abrir un segundo decodificador en webOS.
const waves = {};
for(const id of ['demo1','demo2','demo3']) {
  copy('web/covers/'+id+'.jpg', id+'.jpg');
  const pcm = execFileSync('ffmpeg',['-nostdin','-v','error','-i','demo/'+id+'.opus',
    '-map','0:a:0','-ar','8000','-ac','1','-f','f32le','pipe:1'],{windowsHide:true,maxBuffer:8*1024*1024});
  waves[id] = measureWave(pcm.length/4,8000,(samples,from)=>{
    for(let j=0;j<samples.length;j++) samples[j]=pcm.readFloatLE((from+j)*4);
  });
  ff('-i','demo/'+id+'.opus','-map','0:a:0','-codec:a','libmp3lame','-b:a','160k','-ar','44100','-ac','2','-map_metadata','-1',dest(id+'.mp3'));
  const encoded=fs.readFileSync(stage+'/'+id+'.mp3').toString('base64');
  fs.writeFileSync(dest(id+'.audio.js'),'window.'+id+'Mp3="'+encoded+'";\n');
}
const lines = [];
for (const line of read('demo/Marea-baja.lrc').split(/\r?\n/)) {
  const m = line.match(/^\[(\d+):(\d+\.\d+)\](.+)$/);
  if (m) lines.push({ms:Math.round((Number(m[1])*60+Number(m[2]))*1000),text:m[3].trim()});
}
if (!lines.length) throw Error('Falta la letra de muestra.');
fs.writeFileSync(dest('demo.js'),'const sampleLines='+JSON.stringify(lines)+';\nconst sampleWaves='+JSON.stringify(waves)+';\n');
// No empaquetar archivos de pruebas, claves ni recursos ajenos al build.
function checkEntries(prefix='') {
  for (const ent of fs.readdirSync(stage+'/'+prefix,{withFileTypes:true})) {
    const f = prefix+ent.name;
    if (ent.isDirectory() && f === 'fonts') checkEntries(f+'/');
    else if (!ent.isFile() || !entries.has(f)) throw Error('Archivo inesperado en el paquete: '+f);
  }
}
checkEntries();
console.log(entries.size+' archivos preparados en '+stage);
