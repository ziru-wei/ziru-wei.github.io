'use strict';
/* Shared shadow lift for media display and explicitly migrated stored backgrounds. */
const MediaColor=(()=>{
 let storedProfiles={};
 async function loadStoredProfiles(){try{const response=await fetch('media-color-state.json',{cache:'no-store'});if(response.ok)storedProfiles=(await response.json()).applied||{}}catch(e){storedProfiles={}}}
 function storedProfile(item){return item?.snapshotColorProfile||item?.['Context color profile']||(!item?.snapshot&&storedProfiles[item?.['Request ID']])||null}
 const profiles={
  'Home 01':{id:'home-01-v1',gamma:.82},
  'Home 02':{id:'home-02-v1',gamma:.74},
  'Home 03':{id:'home-03-v1',gamma:.82},
  'Home 04':{id:'home-04-v1',gamma:.90},
  'Office 01':{id:'office-01-v1',gamma:.74},
  'Office 02':{id:'office-02-v1',gamma:.80}
 };
 function profile(item){
  const key=String(item?.scenarioKey||item?.scenario||item?.Scenario||item?.title||'').match(/^(Home|Office)\s+(0[1-4])(?:\s|$)/i)?.slice(1).join(' ');
  const entry=Object.entries(profiles).find(([name])=>name.toLowerCase()===key?.toLowerCase());return entry?entry[1]:null;
 }
 function table(gamma){return Uint8ClampedArray.from({length:256},(_,i)=>Math.round(255*(i/255)**gamma))}
 function hasSketch(design){return !!design?.sketchPreview||!!design?.strokes?.length||!!design?.sketchScene?.elements?.some(element=>!element.isDeleted)}
 function gradeSketch(item,design){const value=profile(item);return !!value&&(!hasSketch(design)||design?.backgroundDisplayProfile===value.id)}
 function filterId(value){
  const id='media-color-'+value.id;if(document.getElementById(id))return id;
  const ns='http://www.w3.org/2000/svg';let defs=document.getElementById('media-color-definitions');
  if(!defs){const svg=document.createElementNS(ns,'svg');svg.setAttribute('aria-hidden','true');svg.setAttribute('width','0');svg.setAttribute('height','0');svg.style.position='absolute';svg.style.pointerEvents='none';defs=document.createElementNS(ns,'defs');defs.id='media-color-definitions';svg.append(defs);document.body.append(svg)}
  const filter=document.createElementNS(ns,'filter');filter.id=id;filter.setAttribute('color-interpolation-filters','sRGB');filter.setAttribute('x','0');filter.setAttribute('y','0');filter.setAttribute('width','100%');filter.setAttribute('height','100%');
  const transfer=document.createElementNS(ns,'feComponentTransfer');for(const channel of ['R','G','B']){const fn=document.createElementNS(ns,'feFunc'+channel);fn.setAttribute('type','gamma');fn.setAttribute('amplitude','1');fn.setAttribute('exponent',String(value.gamma));fn.setAttribute('offset','0');transfer.append(fn)}filter.append(transfer);defs.append(filter);return id;
 }
 function apply(element,item){const value=profile(item);if(value&&!storedProfile(item)){element.style.filter=`url("#${filterId(value)}")`;element.dataset.colorDisplay=value.id}else{element.style.removeProperty('filter');delete element.dataset.colorDisplay}return element}
 async function framePreview(snapshot,item){
  const value=profile(item);if(!value||storedProfile(item))return snapshot;
  const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Scenario preview could not be loaded.'));img.src=snapshot});
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),lut=table(value.gamma);
  for(let i=0;i<pixels.data.length;i+=4){pixels.data[i]=lut[pixels.data[i]];pixels.data[i+1]=lut[pixels.data[i+1]];pixels.data[i+2]=lut[pixels.data[i+2]]}ctx.putImageData(pixels,0,0);return canvas.toDataURL('image/png');
 }
 return {profiles,profile,table,apply,hasSketch,gradeSketch,framePreview,storedProfile,loadStoredProfiles};
})();
if(typeof module!=='undefined')module.exports=MediaColor;
