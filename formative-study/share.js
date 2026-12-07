'use strict';
/* The shared, read-only page: opens the encrypted snapshot with the password, then shows the Data gallery and the app's own Analysis (Report, Table, Matrix, Codebook) on it. Nothing is saved anywhere. */
const $=s=>document.querySelector(s),main=$('#main');
let mode='analysis';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const add=(parent,...children)=>{children.filter(Boolean).forEach(c=>parent.append(c));return parent};
const button=(text,cls,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b};
const clock=t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
const SHARE_ICONS={question:'message-circle',agent:'bot',chevron:'chevron-down',refresh:'refresh-cw'};
function iconMarkup(name){const key=SHARE_ICONS[name]||name,svg=LucideIcons[key]||'';return svg.replace(/<svg\b[^>]*>/,`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`)}
function iconButton(label,name,action){const b=button('','icon-btn',action);b.setAttribute('aria-label',label);b.innerHTML=iconMarkup(name);return b}
function disclosureSummary(label){const s=el('summary','lucide-summary'),a=el('span','disclosure-icon');a.innerHTML=iconMarkup('chevron');s.append(el('span','',label),a);return s}

const share={snap:null,urls:{},tab:'gallery',user:'',valid:true,thumb:localStorage.getItem('share-thumb')||'genai',focus:null};
function assetURL(v){return share.urls['asset:'+v]||''}
function genaiVersionURL(v){return v?share.urls['genai:'+String(v).split('?')[0]]||'':''}
async function api(path,data){
 if(data!==undefined)throw new Error('This shared page is read only.');
 if(path.startsWith('/api/data'))return {tables:[{id:'requests',rows:share.snap.rows}]};
 if(path.startsWith('/api/analysis'))return structuredClone(share.snap.doc);
 throw new Error('Not available on the shared page.');
}

/* Opening: PBKDF2 → AES-GCM, as share_export.mjs sealed it (12-byte IV, then the ciphertext). */
async function shareKey(password){
 const meta=await (await fetch('data/meta.json',{cache:'no-store'})).json(),salt=Uint8Array.from(atob(meta.salt),c=>c.charCodeAt(0));
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:meta.iterations,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
}
async function shareOpen(key,file){const b=new Uint8Array(await (await fetch('data/'+file,{cache:'no-store'})).arrayBuffer());return crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},key,b.slice(12))}
async function shareUnlock(password){
 const status=$('#share-status'),go=$('#share-gate button');go.disabled=true;status.textContent='Opening…';
 try{
  const key=await shareKey(password);let raw;
  try{raw=await shareOpen(key,'payload.bin')}catch(e){throw new Error('Wrong password.')}
  share.snap=JSON.parse(new TextDecoder().decode(raw));
  const list=Object.entries(share.snap.assets);let done=0;
  for(let i=0;i<list.length;i+=8)await Promise.all(list.slice(i,i+8).map(async([k,a])=>{share.urls[k]=URL.createObjectURL(new Blob([await shareOpen(key,a.file)],{type:a.type}));status.textContent=`Opening images ${++done}/${list.length}…`}));
  sessionStorage.setItem('share-pass',password);
  $('#share-tabs').hidden=false;shareRender();
 }catch(e){status.textContent=e.message;go.disabled=false;sessionStorage.removeItem('share-pass')}
}

function shareRender(){
 for(const b of document.querySelectorAll('#share-tabs .mode-tab'))b.classList.toggle('active',b.dataset.tab===share.tab);
 document.querySelector('.ana-tip')?.remove();
 if(share.tab==='analysis'){mode='analysis';if(!['report','table','matrix','codebook'].includes(ana.view))ana.view='report';renderAnalysis();return}
 mode='gallery';anaClosePicker();main.classList.remove('ana-main');shareGallery();
}
function seg(options,value,onChange){const g=el('div','ana-seg');for(const [v,l] of options){const b=button(l,v===value?'active':'',()=>onChange(v));g.append(b)}return g}

/* Gallery: the Data page's cards, read only. A click on the text opens the card: all of it, with every image. */
function shareGallery(){
 main.replaceChildren();
 const rows=share.snap.rows,users=[...new Set(rows.map(r=>r['User ID']))],shown=rows.filter(r=>(!share.user||r['User ID']===share.user)&&(!share.valid||r['Validity']!=='Invalid'));
 const bar=el('div','share-bar');
 bar.append(seg([['','All participants'],...users.map(u=>[u,u])],share.user,v=>{share.user=v;share.focus=null;shareGallery()}),
  seg([[true,`Valid (${rows.filter(r=>(!share.user||r['User ID']===share.user)&&r['Validity']!=='Invalid').length})`],[false,`All (${rows.filter(r=>!share.user||r['User ID']===share.user).length})`]].map(([v,l])=>[String(v),l]),String(share.valid),v=>{share.valid=v==='true';shareGallery()}));
 if(rows.some(r=>r['Gen AI version']))bar.append(seg([['genai','Gen AI version'],['sketch','Sketch']],share.thumb,v=>{share.thumb=v;localStorage.setItem('share-thumb',v);shareGallery()}));
 bar.append(el('span','ana-muted share-built',`Snapshot of ${new Date(share.snap.builtAt).toLocaleDateString([],{year:'numeric',month:'short',day:'numeric'})}`));
 main.append(bar);
 for(const u of users){
  const list=shown.filter(r=>r['User ID']===u).sort((a,b)=>(+a.Case)-(+b.Case));if(!list.length)continue;
  main.append(el('h2','share-user',`${u} · ${list.length} request${list.length>1?'s':''}`));
  const grid=el('div','research-gallery compact-gallery');for(const r of list)grid.append(shareCard(r));main.append(grid);
 }
 if(share.focus){const c=document.querySelector(`[data-request="${share.focus}"]`);if(c){c.classList.add('expanded','focused');c.scrollIntoView({block:'center'})}share.focus=null}
}
function shareCard(row){
 const invalid=row['Validity']==='Invalid',card=el('article','compact-case'+(invalid?' invalid':''));card.dataset.request=row['Request ID'];
 const gen=share.thumb==='genai'&&genaiVersionURL(row['Gen AI version']),sketch=row['Lo-fi sketch']&&assetURL(row['Lo-fi sketch']),scene=row['Context image']&&assetURL(row['Context image']);
 const src=gen||sketch||scene,thumb=el(src?'a':'div','case-thumb'+(gen?' is-genai':''));
 if(src){thumb.href=src;thumb.target='_blank';const img=el('img');img.src=src;img.alt='';img.loading='lazy';if(!gen&&!sketch)MediaColor.apply(img,row);thumb.append(img);if(gen)thumb.append(el('span','case-thumb-genai','Gen AI'))}
 else thumb.append(el('div','visual-empty','No image'));
 thumb.append(el('span','case-thumb-tag',`#${row.Case}${invalid?' · Invalid':''}`));
 const line=(kind,icon,value,empty)=>{const p=el('p','case-line '+kind+(value?'':' is-empty')),m=el('span','case-text-icon');m.innerHTML=iconMarkup(icon);p.append(m,el('span','case-line-text',value||empty));return p};
 const text=add(el('div','case-notes'),line('case-q','question',row.Request,'No request'),line('case-a','agent',row['Agent response'],'Not recorded'),line('case-intent-line','pencil',row['Design description'],'No design intent'));
 const shots=el('div','share-shots');
 for(const [v,l,u] of [[scene,'Scene',row['Context image']],[sketch,'Sketch'],[genaiVersionURL(row['Gen AI version']),'Gen AI version']])if(v){const a=el('a');a.href=v;a.target='_blank';const i=el('img');i.src=v;i.alt=l;i.loading='lazy';if(l==='Scene')MediaColor.apply(i,row);a.append(i,el('span','',l));shots.append(a)}
 text.append(shots);
 const reflections=Object.keys(row).filter(k=>k.endsWith('?')&&row[k]);
 if(reflections.length){const d=el('details','case-reflections');d.append(disclosureSummary('Design reflections'));for(const q of reflections)d.append(el('h3','',q),el('p','',row[q]));text.append(d)}
 text.addEventListener('click',e=>{if(!e.target.closest('details,a'))card.classList.toggle('expanded')});
 card.append(thumb,text);return card;
}

function shareStart(){
 // Read only: nothing is sent; a request opened from the Analysis is shown in the Gallery.
 window.anaSend=async()=>[];window.anaToggle=async()=>{};window.anaOpenPicker=()=>{};
 window.anaPoll=()=>{};
 window.anaGoAnnotate=id=>{share.focus=id;share.tab='gallery';share.user='';share.valid=false;document.querySelector('.ana-tip')?.remove();shareRender()};
 window.anaAnnotate=()=>window.anaGoAnnotate(ana.current);
 for(const b of document.querySelectorAll('#share-tabs .mode-tab'))b.onclick=()=>{share.tab=b.dataset.tab;shareRender()};
 $('#share-gate').onsubmit=e=>{e.preventDefault();shareUnlock($('#share-password').value)};
 const saved=sessionStorage.getItem('share-pass');if(saved)shareUnlock(saved);
}
