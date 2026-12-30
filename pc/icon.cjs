// Rasterize the Surco vinyl logo for the Windows shell. Run once with node and Playwright.
const fs = require('node:fs');
(async()=>{
 const browser=await require("playwright").chromium.launch({channel:'msedge',headless:true});
 const tab=await browser.newPage();
 const sizes=[16,24,32,48,64,128,256], icons=[];
 for(const n of sizes) {
  const data=await tab.evaluate(n=>{
   const c=document.createElement('canvas'),x=c.getContext('2d');
   c.width=c.height=n*4;x.scale(c.width/108,c.height/108);
   const box=(h,fill)=>{x.fillStyle=fill;x.beginPath();x.roundRect(1,1,106,h,22);x.fill()};
   const circle=(r,fill,y=53,start=0,end=2*Math.PI)=>{x.beginPath();x.arc(54,y,r,start,end);x.fillStyle=fill;x.fill()};
   box(106,"#797979");
   let surface=x.createLinearGradient(10,2,98,105);
   surface.addColorStop(0,"#fff");surface.addColorStop(.44,"#e4e4e4");surface.addColorStop(1,"#aeb0b1");
   box(103,surface);circle(45,'#0003',56);circle(44,'#0c0c0c');
   let disc=x.createConicGradient(0,54,53);
   ["#0e0e0e","#484848","#191919","#0a0a0a","#111","#474747","#181818","#101010","#0e0e0e"].forEach((v,i)=>disc.addColorStop(i/8,v));
   circle(43,disc);
   for(let r=23;r<42;r+=3){x.beginPath();x.arc(54,53,r,0,Math.PI*2);x.lineWidth=.6;x.strokeStyle='#fff3';x.stroke()}
   circle(20,"#101010");circle(18,"#f4eddc");circle(18,"#fff",53,Math.PI,2*Math.PI);circle(5,"#242424");circle(3,surface);
   const target=document.createElement("canvas");target.width=target.height=n;
   const y=target.getContext("2d");y.imageSmoothingQuality='high';y.drawImage(c,0,0,n,n);
   return target.toDataURL().split(',')[1];
  },n);
  icons.push(Buffer.from(data,"base64"));
 }
 const header=Buffer.alloc(6+16*icons.length);header.writeUInt16LE(1,2);header.writeUInt16LE(icons.length,4);
 let offset=header.length;
 sizes.forEach((n,i)=>{const p=6+16*i;header[p]=header[p+1]=n%256;header.writeUInt16LE(1,p+4);header.writeUInt16LE(32,p+6);header.writeUInt32LE(icons[i].length,p+8);header.writeUInt32LE(offset,p+12);offset+=icons[i].length});
 fs.writeFileSync(__dirname+'/surco.ico',Buffer.concat([header,...icons]));await browser.close();
})().catch(e=>{console.error(e);process.exit(1)})
