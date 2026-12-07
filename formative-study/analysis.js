/* Analysis workspace: label requests and the segments of their design texts against a codebook that is revised while coding.
   Labels live in outcome/<cohort>/analysis.json (/api/analysis); sessions are only read. */
const ANA_FIELDS=[['description','Design description','Response'],['interact','How would you interact with this spatial UI?','Interaction'],['why','Why did you design it this way?','Rationale'],['sketch','Sketch (read by the researcher)','Sketch']];
/* The sketch field has no text in the session: its segments are what a researcher reads from the drawing (one element per line, saved as a split), so a design with no written answers can still be labelled. */
const ANA_LAYERS=[['request','Request'],['design','Response design'],['why','Rationale']];
const ANA_VIEWS=[['report','Report'],['table','Table'],['matrix','Matrix'],['codebook','Codebook']];
const ANA_HUES=[210,150,30,280,0,190,330,95,250,55,170,310];
let ana={cohort:localStorage.getItem('ana-cohort')||'pilot',view:localStorage.getItem('ana-view')||'annotate',rows:null,doc:null,loading:false,error:'',
 current:null,by:localStorage.getItem('ana-by')||'',f:{user:'',env:'',q:'',valid:true,tag:''},unit:'segment',group:'',sort:null,
 boardDim:'what',exImg:localStorage.getItem('ana-ex-img')||'genai',mx:{row:'request_type',col:'what',unit:'request'},mxCell:null,editSplit:null,picker:null,poll:null,saving:0};

function anaHash(s){let h=2166136261;for(const c of s){h^=c.codePointAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
function anaDims(layer){return (ana.doc?.codebook||[]).filter(d=>!layer||d.layer===layer)}
function anaDim(id){return anaDims().find(d=>d.id===id)}
function anaHue(dim){return ANA_HUES[Math.max(0,anaDims().indexOf(dim))%ANA_HUES.length]}
function anaTag(dim,id){return dim?.tags.find(t=>t.id===id)}
function anaField(row,f){return row[ANA_FIELDS.find(x=>x[0]===f)[1]]||''}

/* Auto split: one segment per line or bullet; a paragraph becomes its sentences. */
function anaAutoSplit(text){
 const out=[];
 for(const line of String(text||'').split(/\n+/)){
  const t=line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/,'').trim();if(!t)continue;
  if(t.length>160)out.push(...t.split(/(?<=[.!?])\s+(?=["“(A-Z])/).map(s=>s.trim()).filter(Boolean));else out.push(t);
 }
 return out;
}
function anaSegments(row){
 const id=row['Request ID'],splits=ana.doc?.splits?.[id]||{},out=[];
 for(const [f] of ANA_FIELDS){
  const parts=splits[f]||anaAutoSplit(anaField(row,f)),seen={};
  parts.forEach((text,i)=>{let sid=`${id}:${f}:${anaHash(text)}`;if(seen[sid])sid+='-'+i;seen[sid]=1;out.push({kind:'segment',id:sid,request:id,field:f,text,row,manual:!!splits[f]})});
 }
 return out;
}
function anaItem(id){return ana.doc?.items?.[id]}
function anaSegRec(id){return ana.doc?.segments?.[id]}
/* Tags of a unit on a dimension: request dimensions come from the request; a request unit carries the union of its segments' tags. */
function anaTagsOf(u,dim){
 if(dim.layer==='request')return anaItem(u.request)?.tags?.[dim.id]?.ids||[];
 if(u.kind==='segment')return anaSegRec(u.id)?.tags?.[dim.id]?.ids||[];
 return [...new Set(anaSegments(u.row).flatMap(s=>anaSegRec(s.id)?.tags?.[dim.id]?.ids||[]))];
}
function anaRows(){
 const f=ana.f,q=f.q.trim().toLowerCase();
 return (ana.rows||[]).filter(r=>(!f.valid||r['Validity']!=='Invalid')&&(!f.user||r['User ID']===f.user)&&(!f.env||r['Environment']===f.env)
  &&(!q||[r['Request'],r['Agent response'],...ANA_FIELDS.map(x=>r[x[1]])].join(' ').toLowerCase().includes(q)));
}
function anaUnits(kind){
 const rows=anaRows();let units=kind==='request'?rows.map(row=>({kind:'request',id:row['Request ID'],request:row['Request ID'],row})):rows.flatMap(anaSegments);
 if(ana.f.tag){const [d,t]=ana.f.tag.split('|'),dim=anaDim(d);if(dim)units=units.filter(u=>{const tags=anaTagsOf(u,dim);return t==='__none'?!tags.length:tags.includes(t)})}
 return units;
}
function anaLabel(row){return `${row['User ID']} · ${row['Case']}`}

async function anaLoad(){
 ana.loading=true;ana.error='';
 try{const [data,doc]=await Promise.all([api('/api/data?cohort='+encodeURIComponent(ana.cohort)),api('/api/analysis?cohort='+encodeURIComponent(ana.cohort))]);
  ana.rows=(data.tables.find(t=>t.id==='requests')?.rows||[]).slice().sort((a,b)=>a['User ID'].localeCompare(b['User ID'])||(+a['Case'])-(+b['Case']));ana.doc=doc;
  if(!ana.rows.some(r=>r['Request ID']===ana.current))ana.current=anaRows()[0]?.['Request ID']||null;
 }catch(e){ana.error=e.message}finally{ana.loading=false;if(mode==='analysis')renderAnalysis()}
}
async function anaSend(ops){
 ana.saving++;
 try{const doc=await api('/api/analysis',{cohort:ana.cohort,by:ana.by,ops});ana.doc=doc;return doc.created||[]}
 catch(e){alert('Unable to save: '+e.message);return []}
 finally{ana.saving--;if(mode==='analysis')anaRerender()}
}
function anaPoll(){
 clearInterval(ana.poll);
 ana.poll=setInterval(async()=>{
  if(mode!=='analysis'){clearInterval(ana.poll);return}
  if(ana.saving||ana.picker||ana.editSplit||document.activeElement?.matches('input,textarea,select'))return;
  try{const doc=await api('/api/analysis?cohort='+encodeURIComponent(ana.cohort));if(doc.revision!==ana.doc?.revision){ana.doc=doc;anaRerender()}}catch(e){}
 },15000);
}
/* Re-render keeping where the researcher was. */
function anaRerender(){
 const keep=[...document.querySelectorAll('[data-keep-scroll]')].map(e=>[e.dataset.keepScroll,e.scrollTop,e.scrollLeft]),y=window.scrollY;
 renderAnalysis();
 for(const [k,t,l] of keep){const e=document.querySelector(`[data-keep-scroll="${k}"]`);if(e){e.scrollTop=t;e.scrollLeft=l}}
 window.scrollTo(0,y);
}

function renderAnalysis(){
 document.querySelector('footer').hidden=true;$('#progress').hidden=true;
 main.classList.add('data-main','ana-main');main.replaceChildren();if(mode!=='analysis')anaClosePicker();
 if(!ana.rows&&!ana.error){main.append(el('div','loading','Loading analysis…'));if(!ana.loading)anaLoad();return}
 anaPoll();
 main.append(anaToolbar());
 if(ana.error){main.append(el('div','error','Unable to load the analysis. '+ana.error),button('Retry','secondary',()=>{ana.rows=null;renderAnalysis()}));return}
 ({report:anaReport,annotate:anaAnnotate,table:anaTable,board:anaBoard,matrix:anaMatrix,codebook:anaCodebook}[ana.view]||anaAnnotate)();
}
function anaSeg(options,value,onChange,cls='ana-seg'){
 const g=el('div',cls);for(const [v,l] of options){const b=el('button',v===value?'active':'',l);b.type='button';b.onclick=()=>onChange(v);g.append(b)}return g;
}
function anaSelect(options,value,onChange,label){
 const s=el('select','ana-select');if(label)s.setAttribute('aria-label',label);
 for(const [v,l] of options){const o=el('option','',l);o.value=v;if(v===value)o.selected=true;s.append(o)}
 s.onchange=()=>onChange(s.value);return s;
}
function anaToolbar(){
 const bar=el('div','ana-toolbar');
 const top=el('div','ana-toolbar-row');
 top.append(anaSeg([['pilot','Pilot'],['main','Main study']],ana.cohort,v=>{ana.cohort=v;localStorage.setItem('ana-cohort',v);ana.rows=null;ana.doc=null;ana.current=null;ana.f.user='';renderAnalysis()}),
  anaSeg(ANA_VIEWS,ana.view,v=>{ana.view=v;localStorage.setItem('ana-view',v);ana.mxCell=null;renderAnalysis()},'ana-seg ana-views'));
 const who=el('input','ana-by');who.placeholder='Your name';who.value=ana.by;who.setAttribute('aria-label','Annotator');who.onchange=()=>{ana.by=who.value.trim();localStorage.setItem('ana-by',ana.by)};
 const refresh=iconButton('Refresh','refresh',()=>{ana.rows=null;renderAnalysis()});
 top.append(add(el('div','ana-toolbar-end'),el('span','ana-muted','Coding as'),who,refresh));
 bar.append(top);
 if(ana.view==='codebook')return bar;
 const rows=ana.rows||[],users=[...new Set(rows.map(r=>r['User ID']))],envs=[...new Set(rows.map(r=>r['Environment']).filter(Boolean))];
 const tagOpts=[['','Any label']];for(const d of anaDims()){tagOpts.push([d.id+'|__none',`${d.name}: unlabelled`]);for(const t of d.tags)tagOpts.push([d.id+'|'+t.id,`${d.name}: ${t.name}`])}
 const q=el('input','ana-search');q.type='search';q.placeholder='Search text';q.value=ana.f.q;q.oninput=()=>{ana.f.q=q.value;clearTimeout(q.t);q.t=setTimeout(()=>{anaRerender();const n=document.querySelector('.ana-search');n.focus();n.setSelectionRange(n.value.length,n.value.length)},250)};
 const valid=el('label','ana-check');const cb=el('input');cb.type='checkbox';cb.checked=ana.f.valid;cb.onchange=()=>{ana.f.valid=cb.checked;anaRerender()};valid.append(cb,document.createTextNode('Valid only'));
 const n=anaRows().length;
 bar.append(add(el('div','ana-toolbar-row ana-filters'),
  anaSelect([['','All participants'],...users.map(u=>[u,u])],ana.f.user,v=>{ana.f.user=v;anaRerender()},'Participant'),
  anaSelect([['','All environments'],...envs.map(e=>[e,e])],ana.f.env,v=>{ana.f.env=v;anaRerender()},'Environment'),
  anaSelect(tagOpts,ana.f.tag,v=>{ana.f.tag=v;anaRerender()},'Label filter'),q,valid,el('span','ana-muted',`${n} request${n===1?'':'s'}`)));
 return bar;
}

/* Chips and the tag picker */
function anaChip(dim,tag,{on=true,onClick,small}={}){
 const c=el(onClick?'button':'span','ana-chip'+(on?' on':'')+(small?' small':''),tag.name);c.style.setProperty('--h',anaHue(dim));
 if(onClick){c.type='button';c.onclick=e=>{e.stopPropagation();onClick()}}
 if(tag.definition)c.title=tag.definition;return c;
}
function anaChips(u,dims,small=true){
 const box=el('span','ana-chips');
 for(const d of dims)for(const id of anaTagsOf(u,d)){const t=anaTag(d,id);if(t)box.append(anaChip(d,t,{small}))}
 return box;
}
function anaTarget(u){return u.kind==='segment'?{target:'segment',id:u.id,request:u.request,field:u.field,text:u.text}:{target:'item',id:u.request}}
async function anaToggle(u,dim,tagId){
 const cur=anaTagsOf(u,dim);let next=cur.includes(tagId)?cur.filter(x=>x!==tagId):[...cur,tagId];
 await anaSend([{op:'tag',dim:dim.id,tags:next,...anaTarget(u)}]);
}
async function anaNewTag(u,dim,name){
 name=name.trim();if(!name)return;
 const existing=dim.tags.find(t=>t.name.toLowerCase()===name.toLowerCase());
 const id=existing?.id||(await anaSend([{op:'tagDef',dim:dim.id,tag:{name}}]))[0];
 if(id&&u&&!anaTagsOf(u,dim).includes(id))await anaToggle(u,anaDim(dim.id),id);
}
function anaClosePicker(){document.querySelector('.ana-picker')?.remove();ana.picker=null;document.removeEventListener('pointerdown',anaPickerAway,true)}
function anaPickerAway(e){if(!e.target.closest('.ana-picker'))anaClosePicker()}
function anaOpenPicker(anchor,u,dims){
 anaClosePicker();ana.picker={u,dims:dims.map(d=>d.id)};
 const p=el('div','ana-picker');
 const fill=()=>{p.replaceChildren();
  for(const id of ana.picker.dims){const d=anaDim(id);if(!d)continue;const sec=el('div','ana-picker-dim');
   sec.append(add(el('div','ana-picker-head'),el('span','ana-dim-name',d.name)));
   const row=el('div','ana-chips');for(const t of d.tags)row.append(anaChip(d,t,{on:anaTagsOf(u,d).includes(t.id),onClick:async()=>{await anaToggle(u,anaDim(d.id),t.id);fill()}}));
   const add1=el('input','ana-newtag');add1.placeholder='+ new tag';add1.onkeydown=async e=>{if(e.key==='Enter'){await anaNewTag(u,anaDim(d.id),add1.value);fill();p.querySelector(`[data-dim="${d.id}"]`)?.focus()}if(e.key==='Escape')anaClosePicker()};add1.dataset.dim=d.id;
   row.append(add1);sec.append(row);p.append(sec)}};
 fill();document.body.append(p);
 const r=anchor.getBoundingClientRect(),w=Math.min(420,innerWidth-16);p.style.width=w+'px';
 p.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';
 const below=innerHeight-r.bottom-8,above=r.top-8,room=below>=Math.min(p.scrollHeight,innerHeight*.6)||below>=above?below:above;
 const h=Math.min(p.scrollHeight,innerHeight*.6,room);p.style.maxHeight=h+'px';
 p.style.top=Math.max(8,room===below?r.bottom+4:r.top-h-4)+'px';
 setTimeout(()=>document.addEventListener('pointerdown',anaPickerAway,true));
}

/* Annotate */
function anaAnnotate(){
 const rows=anaRows();if(!rows.some(r=>r['Request ID']===ana.current))ana.current=rows[0]?.['Request ID']||null;
 const grid=el('div','ana-annotate'),list=el('nav','ana-list');list.dataset.keepScroll='list';
 const reqDims=anaDims('request'),segDims=anaDims().filter(d=>d.layer!=='request');
 let user='';
 for(const r of rows){
  if(r['User ID']!==user){user=r['User ID'];list.append(el('div','ana-list-user',user))}
  const id=r['Request ID'],segs=anaSegments(r),done=reqDims.filter(d=>anaTagsOf({request:id},d).length).length,segDone=segs.filter(s=>segDims.some(d=>anaTagsOf(s,d).length)).length;
  const b=el('button','ana-list-item'+(id===ana.current?' active':''));b.type='button';
  b.append(el('span','ana-list-case',String(r['Case'])),el('span','ana-list-text',r['Request']||'(no request text)'),
   el('span','ana-list-progress'+(done===reqDims.length&&segDone===segs.length&&segs.length?' done':''),`${done}/${reqDims.length} · ${segDone}/${segs.length}`));
  b.title=`Request labels ${done}/${reqDims.length}; segments labelled ${segDone}/${segs.length}`;
  b.onclick=()=>{ana.current=id;ana.editSplit=null;anaRerender();document.querySelector('.ana-detail')?.scrollTo(0,0)};list.append(b);
 }
 if(!rows.length)list.append(el('p','ana-muted','No requests match the filters.'));
 grid.append(list);
 const row=rows.find(r=>r['Request ID']===ana.current);
 const detail=el('section','ana-detail');detail.dataset.keepScroll='detail';grid.append(detail);main.append(grid);
 if(!row)return;
 const id=row['Request ID'],i=rows.indexOf(row);
 const nav=add(el('div','ana-detail-nav'),button('↑ Previous','secondary',()=>{ana.current=rows[i-1]['Request ID'];ana.editSplit=null;anaRerender()}),button('Next ↓','secondary',()=>{ana.current=rows[i+1]['Request ID'];ana.editSplit=null;anaRerender()}));
 nav.children[0].disabled=i===0;nav.children[1].disabled=i===rows.length-1;
 detail.append(add(el('div','ana-detail-head'),add(el('div',''),el('div','ana-muted',`${row['User ID']} · Case ${row['Case']} · ${row['Environment']} · ${row['Scenario']} · ${row['Video time (s)']}s`+(row['Validity']==='Invalid'?' · Invalid':'')),el('h2','ana-request',row['Request']||'(no request text)')),nav));
 const media=el('div','ana-media');
 for(const [k,l] of [['Context image','Scene'],['Lo-fi sketch','Sketch'],['Generated design','Generated'],['Gen AI version','Gen AI version']]){
  if(!row[k]||(k==='Generated design'&&row[k]===row['Lo-fi sketch']))continue;const url=k==='Gen AI version'?genaiVersionURL(row[k],ana.cohort):assetURL(row[k],ana.cohort);
  const a=el('a','ana-shot');a.href=url;a.target='_blank';a.rel='noopener';const img=el('img');img.src=url;img.alt=l;img.loading='lazy';a.append(img,el('span','',l));media.append(a);
  if(k==='Context image'&&row['Scenario ID']){a.classList.add('ana-shot-video');a.title='Play the video at this moment';a.querySelector('span').textContent=`Scene · ▶ ${row['Video time (s)']}s`;a.onclick=e=>{e.preventDefault();anaVideo(row)}}
 }
 if(media.children.length)detail.append(media);
 const reply=el('details','ana-reply');reply.append(el('summary','','Agent response'),el('div','ana-reply-text',row['Agent response']||'(none)'));detail.append(reply);
 const reqBox=el('div','ana-reqdims'),u={kind:'request',id,request:id,row};
 for(const d of reqDims){
  const line=el('div','ana-dimrow');line.append(add(el('div','ana-dimrow-name',d.name),d.definition?el('span','ana-def',d.definition):null));
  const chips=el('div','ana-chips');for(const t of d.tags)chips.append(anaChip(d,t,{on:anaTagsOf(u,d).includes(t.id),onClick:()=>anaToggle(u,anaDim(d.id),t.id)}));
  const nt=el('input','ana-newtag');nt.placeholder='+ new';nt.onkeydown=e=>{if(e.key==='Enter')anaNewTag(u,anaDim(d.id),nt.value)};chips.append(nt);
  if(d.id==='followup')chips.append(anaFollows(row));
  const by=anaItem(id)?.tags?.[d.id];line.append(chips,el('span','ana-by-stamp',by?by.by:''));reqBox.append(line);
 }
 detail.append(reqBox);
 const segs=anaSegments(row);
 for(const [f,label,short] of ANA_FIELDS){
  const sec=el('section','ana-field'),mine=segs.filter(s=>s.field===f),text=f==='sketch'?mine.map(s=>s.text).join('\n'):anaField(row,f),canRead=f==='sketch'&&!!row['Lo-fi sketch'];
  if(f==='sketch'&&!canRead&&!text)continue;
  const head=add(el('div','ana-field-head'),el('h3','',label),mine[0]?.manual&&f!=='sketch'?el('span','ana-muted','split by hand'):null);
  const edit=button(ana.editSplit===f?'Cancel':f==='sketch'?(text?'Edit elements':'Read the sketch'):'Edit segments','ana-link',()=>{ana.editSplit=ana.editSplit===f?null:f;anaRerender()});if(text||canRead)head.append(edit);
  sec.append(head);
  if(!text&&ana.editSplit!==f){sec.append(el('p','ana-empty',f==='sketch'?'Not read yet: list what the drawing shows, one element per line.':'Empty'));detail.append(sec);continue}
  if(ana.editSplit===f){
   const ta=el('textarea','ana-split');ta.value=mine.map(s=>s.text).join('\n');ta.rows=Math.max(4,mine.length+2);
   const save=button('Save segments','primary',async()=>{ana.editSplit=null;await anaSend([{op:'split',request:id,field:f,parts:ta.value.split('\n')}])});
   const reset=button('Auto split','secondary',async()=>{ana.editSplit=null;await anaSend([{op:'split',request:id,field:f,parts:null}])});
   if(f==='sketch')reset.textContent='Clear';
   const orig=el('details','ana-orig');orig.append(el('summary','','Original text'),el('pre','',text));
   sec.append(el('p','ana-muted',f==='sketch'?'One drawn element per line (what it is and where it is). Labels stay with an element while its text stays the same.':'One segment per line. Labels stay with a segment while its text stays the same.'),ta,add(el('div','ana-actions'),reset,save),...(f==='sketch'?[]:[orig]));detail.append(sec);continue;
  }
  for(const s of mine){
   const line=el('div','ana-segment');const txt=el('div','ana-seg-text',s.text);
   const plus=el('button','ana-add','+');plus.type='button';plus.setAttribute('aria-label','Label this segment');
   const rank=d=>(d.layer==='why')!==(f==='why')?1:0,order=[...segDims].sort((a,b)=>rank(a)-rank(b));
   plus.onclick=e=>{e.stopPropagation();anaOpenPicker(plus,s,order)};
   line.onclick=e=>{if(!e.target.closest('button,input'))anaOpenPicker(plus,s,order)};
   line.append(txt,add(anaChips(s,segDims,false),plus));sec.append(line);
  }
  detail.append(sec);
 }
 const live=new Set(segs.map(s=>s.id)),orphans=Object.entries(ana.doc.segments||{}).filter(([k,v])=>v.request===id&&!live.has(k));
 if(orphans.length){
  const o=el('details','ana-orphans');o.append(el('summary','',`${orphans.length} labelled segment${orphans.length>1?'s':''} whose text changed`));
  for(const [k,v] of orphans){const seg={kind:'segment',id:k,request:id,field:v.field,text:v.text,row};const line=el('div','ana-segment');
   line.append(el('div','ana-seg-text',v.text),add(anaChips(seg,segDims),button('Remove labels','ana-link',()=>anaSend(segDims.filter(d=>anaTagsOf(seg,d).length).map(d=>({op:'tag',dim:d.id,tags:[],...anaTarget(seg)}))))));o.append(line)}
  detail.append(o);
 }
 const note=el('textarea','ana-note');note.placeholder='Memo on this request';note.value=anaItem(id)?.note?.text||'';
 note.onchange=()=>anaSend([{op:'note',target:'item',id,text:note.value}]);
 detail.append(add(el('section','ana-field'),el('h3','','Memo'),note));
}
document.addEventListener('keydown',e=>{
 if(mode!=='analysis'||ana.view!=='annotate'||e.metaKey||e.ctrlKey||e.altKey||e.target.closest?.('input,textarea,select'))return;
 if(e.key==='Escape'){anaClosePicker();return}
 if(e.key!=='j'&&e.key!=='k')return;const rows=anaRows(),i=rows.findIndex(r=>r['Request ID']===ana.current),n=rows[i+(e.key==='j'?1:-1)];
 if(n){e.preventDefault();ana.current=n['Request ID'];ana.editSplit=null;anaRerender()}
});

/* Table: a database of requests or segments; any label cell is edited in place. */
function anaTable(){
 const dims=anaDims(),kind=ana.unit;let units=anaUnits(kind);
 const controls=add(el('div','ana-toolbar-row ana-viewbar'),anaSeg([['request','Requests'],['segment','Segments']],kind,v=>{ana.unit=v;ana.sort=null;anaRerender()}),
  el('span','ana-muted','Group by'),anaSelect([['','None'],...dims.map(d=>[d.id,d.name])],ana.group,v=>{ana.group=v;anaRerender()},'Group by'),
  button('Export CSV','secondary',()=>anaCSV(`analysis-${ana.cohort}-${kind}s.csv`,[['Participant','Case','Request',...(kind==='segment'?['Field','Segment']:[]),...dims.map(d=>d.name)],
   ...units.map(u=>[u.row['User ID'],u.row['Case'],u.row['Request'],...(kind==='segment'?[u.field,u.text]:[]),...dims.map(d=>anaTagsOf(u,d).map(t=>anaTag(d,t)?.name).join('; '))])])),
  el('span','ana-muted',`${units.length} ${kind}s`));
 main.append(controls);
 const cols=[['user','Participant',u=>u.row['User ID']],['case','Case',u=>+u.row['Case']],['request','Request',u=>u.row['Request']||''],
  ...(kind==='segment'?[['field','Field',u=>ANA_FIELDS.find(x=>x[0]===u.field)[2]],['text','Segment',u=>u.text]]:[]),
  ...dims.map(d=>[d.id,d.name,u=>anaTagsOf(u,d).map(t=>d.tags.findIndex(x=>x.id===t)).sort((a,b)=>a-b)[0]??1e9,d])];
 if(ana.sort){const c=cols.find(c=>c[0]===ana.sort.col);if(c)units=units.slice().sort((a,b)=>{const x=c[2](a),y=c[2](b);return (x<y?-1:x>y?1:0)*ana.sort.dir})}
 const wrap=el('div','ana-table-wrap');wrap.dataset.keepScroll='table';const t=el('table','ana-table'),hr=el('tr');
 for(const [k,l] of cols){const th=el('th',ana.sort?.col===k?'sorted':'',l+(ana.sort?.col===k?(ana.sort.dir>0?' ↑':' ↓'):''));th.onclick=()=>{ana.sort={col:k,dir:ana.sort?.col===k?-ana.sort.dir:1};anaRerender()};hr.append(th)}
 const thead=el('thead');thead.append(hr);t.append(thead);const body=el('tbody');
 const groups=ana.group?anaGroups(units,anaDim(ana.group)):[[null,units]];
 for(const [g,list] of groups){
  if(g){const tr=el('tr','ana-group-row'),td=el('td');td.colSpan=cols.length;td.append(g.tag?anaChip(g.dim,g.tag):el('span','ana-muted','Unlabelled'),el('span','ana-muted',` ${list.length}`));tr.append(td);body.append(tr)}
  for(const u of list){
   const tr=el('tr');
   for(const [k,,get,d] of cols){
    const td=el('td','ana-td-'+(d?'dim':k));
    if(d){td.append(anaChips(u,[d]));td.onclick=()=>anaOpenPicker(td,u,[d])}
    else{td.textContent=get(u);if(k==='request'||k==='text'){td.classList.add('ana-open');td.title='Open in Annotate';td.onclick=()=>{ana.view='annotate';ana.current=u.request;localStorage.setItem('ana-view','annotate');renderAnalysis()}}}
    tr.append(td)}
   body.append(tr)}
 }
 t.append(body);wrap.append(t);main.append(wrap);
}
function anaGroups(units,dim){
 const out=dim.tags.map(tag=>[{dim,tag},units.filter(u=>anaTagsOf(u,dim).includes(tag.id))]);
 out.push([{dim,tag:null},units.filter(u=>!anaTagsOf(u,dim).length)]);
 return out.filter(([,l])=>l.length);
}

/* Board: columns are the tags of one dimension; drag a card to relabel it. */
function anaBoard(){
 const dims=anaDims();let dim=anaDim(ana.boardDim)||dims[0];if(!dim)return;ana.boardDim=dim.id;
 const kind=dim.layer==='request'?'request':'segment',units=anaUnits(kind);
 main.append(add(el('div','ana-toolbar-row ana-viewbar'),el('span','ana-muted','Columns'),anaSelect(dims.map(d=>[d.id,d.name]),dim.id,v=>{ana.boardDim=v;anaRerender()},'Board dimension'),
  el('span','ana-muted',`${units.length} ${kind}s · drag a card to move its label · hold ⌥ while dropping to add a label and keep the old one · drop on Unlabelled to clear`)));
 const board=el('div','ana-board');board.dataset.keepScroll='board';
 const col=(tag)=>{
  const list=units.filter(u=>tag?anaTagsOf(u,dim).includes(tag.id):!anaTagsOf(u,dim).length);
  const c=el('div','ana-col'+(tag?'':' ana-col-none')),head=el('div','ana-col-head');
  head.append(tag?anaChip(dim,tag):el('span','ana-muted','Unlabelled'),el('span','ana-muted',String(list.length)));c.append(head);
  if(tag?.definition)c.append(el('div','ana-def',tag.definition));
  const cards=el('div','ana-cards');cards.dataset.keepScroll='col-'+(tag?.id||'none');
  for(const u of list){
   const card=el('div','ana-card');card.draggable=true;
   card.append(el('div','ana-card-text',u.kind==='segment'?u.text:u.row['Request']),el('div','ana-card-meta',`${anaLabel(u.row)}${u.kind==='segment'?' · '+ANA_FIELDS.find(x=>x[0]===u.field)[2]:''} · ${u.kind==='segment'?u.row['Request']:u.row['Environment']}`));
   card.ondragstart=e=>{e.dataTransfer.setData('text/plain',u.id);e.dataTransfer.effectAllowed='copyMove';card.classList.add('dragging');ana.drag={u,from:tag?.id||null}};card.ondragend=()=>card.classList.remove('dragging');
   card.ondblclick=()=>{ana.view='annotate';ana.current=u.request;localStorage.setItem('ana-view','annotate');renderAnalysis()};
   cards.append(card)}
  c.append(cards);
  c.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect=e.altKey&&tag?'copy':'move';c.classList.add('over')};c.ondragleave=()=>c.classList.remove('over');
  c.ondrop=async e=>{e.preventDefault();c.classList.remove('over');const d=ana.drag;ana.drag=null;if(!d||d.from===(tag?.id||null))return;
   const keep=e.altKey?anaTagsOf(d.u,dim):anaTagsOf(d.u,dim).filter(x=>x!==d.from),cur=tag?[...new Set([...keep,tag.id])]:[];
   await anaSend([{op:'tag',dim:dim.id,tags:cur,...anaTarget(d.u)}])};
  return c;
 };
 board.append(col(null));for(const t of dim.tags)board.append(col(t));
 const newCol=el('div','ana-col ana-col-new'),ni=el('input','ana-newtag');ni.placeholder='+ new column (tag)';ni.onkeydown=e=>{if(e.key==='Enter')anaNewTag(null,dim,ni.value)};newCol.append(ni);board.append(newCol);
 main.append(board);
}

/* Matrix: how often labels of two dimensions occur together. */
function anaMatrix(){
 const dims=anaDims(),m=ana.mx;const R=anaDim(m.row)||dims[0],C=anaDim(m.col)||dims[1]||dims[0];if(!R||!C)return;
 const units=anaUnits(m.unit);
 main.append(add(el('div','ana-toolbar-row ana-viewbar'),el('span','ana-muted','Rows'),anaSelect(dims.map(d=>[d.id,d.name]),R.id,v=>{m.row=v;ana.mxCell=null;anaRerender()},'Rows'),
  el('span','ana-muted','Columns'),anaSelect(dims.map(d=>[d.id,d.name]),C.id,v=>{m.col=v;ana.mxCell=null;anaRerender()},'Columns'),
  el('span','ana-muted','Count'),anaSeg([['request','Requests'],['segment','Segments']],m.unit,v=>{m.unit=v;ana.mxCell=null;anaRerender()}),
  button('Export CSV','secondary',()=>anaCSV(`matrix-${R.name}-x-${C.name}.csv`,[[`${R.name} \\ ${C.name}`,...ctags.map(t=>t?t.name:'Unlabelled'),'Total'],...rtags.map(r=>[r?r.name:'Unlabelled',...ctags.map(c=>cell(r,c).length),cell(r,undefined).length])]))));
 const has=(u,d,t)=>t===undefined?true:t===null?!anaTagsOf(u,d).length:anaTagsOf(u,d).includes(t.id);
 const cell=(r,c)=>units.filter(u=>has(u,R,r)&&has(u,C,c));
 const rtags=[...R.tags,null],ctags=[...C.tags,null];
 const max=Math.max(1,...rtags.flatMap(r=>ctags.map(c=>cell(r,c).length)));
 const t=el('table','ana-matrix'),hr=el('tr');hr.append(el('th','',`${units.length} ${m.unit}s`));
 for(const c of ctags)hr.append(add(el('th'),c?anaChip(C,c,{small:true}):el('span','ana-muted','Unlabelled')));hr.append(el('th','','Total'));t.append(hr);
 for(const r of rtags){const tr=el('tr');tr.append(add(el('th'),r?anaChip(R,r,{small:true}):el('span','ana-muted','Unlabelled')));
  for(const c of [...ctags,undefined]){const list=cell(r,c),td=el('td',list.length?'':'zero',list.length?String(list.length):'');
   if(c!==undefined)td.style.setProperty('--a',(list.length/max*.55).toFixed(3));else td.classList.add('total');
   const key=`${r?.id||'none'}|${c===undefined?'all':c?.id||'none'}`;if(ana.mxCell?.key===key)td.classList.add('picked');
   if(list.length)td.onclick=()=>{ana.mxCell=ana.mxCell?.key===key?null:{key,r,c};anaRerender()};tr.append(td)}
  t.append(tr)}
 const wrap=el('div','ana-table-wrap');wrap.append(t);main.append(wrap);
 if(ana.mxCell){const {r,c}=ana.mxCell,list=cell(r,c),box=el('section','ana-cell-list');
  box.append(el('h3','',`${r?r.name:'Unlabelled'} × ${c===undefined?'any':c?c.name:'Unlabelled'} · ${list.length}`));
  for(const u of list){const line=el('div','ana-segment ana-open');line.append(add(el('div','ana-seg-text'),el('div','',u.kind==='segment'?u.text:u.row['Request']),el('div','ana-card-meta',`${anaLabel(u.row)} · ${u.row['Request']}`)),anaChips(u,anaDims().filter(d=>d.layer!=='request')));
   line.onclick=()=>{ana.view='annotate';ana.current=u.request;localStorage.setItem('ana-view','annotate');renderAnalysis()};box.append(line)}
  main.append(box)}
}
function anaCSV(name,rows){
 const csv=rows.map(r=>r.map(v=>{v=String(v??'');if(/^[=+\-@]/.test(v))v="'"+v;return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',')).join('\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

/* The earlier request a follow-up builds on: any earlier request of the same participant, chosen by meaning. */
function anaFollowsOf(id){return anaItem(id)?.follows?.id||''}
function anaFollows(row){
 const id=row['Request ID'],earlier=(ana.rows||[]).filter(r=>r['Session ID']===row['Session ID']&&r['Recorded at']<row['Recorded at']).sort((a,b)=>a['Recorded at'].localeCompare(b['Recorded at']));
 const s=anaSelect([['','Follows… (none)'],...earlier.reverse().map(r=>[r['Request ID'],`#${r['Case']} ${r['Request'].slice(0,48)}`])],anaFollowsOf(id),v=>anaSend([{op:'follows',id,follows:v}]),'Follows request');
 s.classList.add('ana-follows');s.disabled=!earlier.length;return s;
}
/* Report: a glanceable summary computed from the labels, so it follows every edit. Counts are requests (a request carries the union of its segments' labels), within the toolbar's filters; a tag's share is of the requests labelled on its dimension (a request may carry several tags). */
const ANA_PRE='Claude (pre-label)';
function anaTip(node,text){node.onpointerenter=e=>{let t=document.querySelector('.ana-tip');if(!t){t=el('div','ana-tip');document.body.append(t)}t.textContent=text;t.hidden=false;anaTipMove(e)};node.onpointermove=anaTipMove;node.onpointerleave=()=>{const t=document.querySelector('.ana-tip');if(t)t.hidden=true}}
function anaTipMove(e){const t=document.querySelector('.ana-tip');if(!t)return;const w=t.offsetWidth;t.style.left=Math.min(innerWidth-w-8,e.clientX+12)+'px';t.style.top=(e.clientY+14)+'px'}
function anaGoTable(dim,tagId){ana.view='table';ana.unit=dim.layer==='request'?'request':'segment';ana.f.tag=dim.id+'|'+tagId;localStorage.setItem('ana-view','table');document.querySelector('.ana-tip')?.remove();renderAnalysis()}
function anaGoAnnotate(id){ana.view='annotate';ana.current=id;localStorage.setItem('ana-view','annotate');document.querySelector('.ana-tip')?.remove();renderAnalysis()}
function anaPending(){
 let total=0,pre=0;const ids=new Set(anaRows().map(r=>r['Request ID']));
 const count=rec=>{for(const t of Object.values(rec?.tags||{})){if(!t.ids?.length)continue;total++;if(t.by===ANA_PRE)pre++}};
 for(const id of ids)count(anaItem(id));
 for(const s of Object.values(ana.doc?.segments||{}))if(ids.has(s.request))count(s);
 return {total,pre};
}
function anaReport(){
 const rows=anaRows(),units=rows.map(row=>({kind:'request',id:row['Request ID'],request:row['Request ID'],row}));
 const wrap=el('div','ana-report');
 if(!units.length){wrap.append(el('p','ana-empty','No requests match the filters.'));main.append(wrap);return}
 // Headline numbers
 const pend=anaPending(),memos=rows.filter(r=>anaItem(r['Request ID'])?.note?.text?.trim());
 const designDims=anaDims('design'),designed=units.filter(u=>designDims.some(d=>anaTagsOf(u,d).length)).length;
 const reqDims=anaDims('request'),reqDone=units.filter(u=>reqDims.every(d=>anaTagsOf(u,d).length)).length;
 const stat=(n,label,sub)=>add(el('div','ana-stat'),el('div','ana-stat-n',String(n)),el('div','ana-stat-label',label),sub?el('div','ana-muted',sub):'');
 wrap.append(add(el('div','ana-stats'),
  stat(units.length,'Requests',`${new Set(rows.map(r=>r['User ID'])).size} participants`),
  stat(`${reqDone}/${units.length}`,'Request coded','type and referent'),
  stat(`${designed}/${units.length}`,'Design coded','at least one design label'),
  stat(pend.pre,'Pre-labels to confirm',`of ${pend.total} labels`),
  stat(memos.length,'Memos')));
 // Distributions, one per dimension
 const dist=(d)=>{
  const sec=el('section','ana-rsec'),labelled=units.filter(u=>anaTagsOf(u,d).length);
  sec.append(add(el('div','ana-rsec-head'),el('h3','',d.name),el('span','ana-muted',`${labelled.length} of ${units.length} requests labelled`)));
  const data=d.tags.map(t=>({t,list:units.filter(u=>anaTagsOf(u,d).includes(t.id))})).filter(x=>x.list.length).sort((a,b)=>b.list.length-a.list.length);
  if(!data.length){sec.append(el('p','ana-empty','Not labelled yet.'));return sec}
  const chart=el('div','ana-bars'),pct=n=>Math.round(n/labelled.length*100);
  for(const {t,list} of data){
   const row=el('button','ana-bar-row');row.type='button';row.onclick=()=>anaGoTable(d,t.id);
   const bar=el('span','ana-bar');bar.style.width=(list.length/labelled.length*100)+'%';
   row.append(el('span','ana-bar-name',t.name),add(el('span','ana-bar-track'),bar),add(el('span','ana-bar-n'),el('b','',pct(list.length)+'%'),el('span','',` ${list.length}`)));
   anaTip(row,`${t.name}: ${list.length} of ${labelled.length} labelled requests (${pct(list.length)}%)${t.definition?' · '+t.definition:''}`);chart.append(row)}
  sec.append(chart);return sec;
 };
 const grid=el('div','ana-rgrid');
 for(const [layer,label] of ANA_LAYERS){const ds=anaDims(layer);if(!ds.length)continue;grid.append(el('h2','ana-rlayer',label));for(const d of ds)grid.append(dist(d))}
 wrap.append(grid);
 // Key crosses
 const cross=(R,C)=>{
  if(!R||!C)return '';
  const rt=R.tags.filter(t=>units.some(u=>anaTagsOf(u,R).includes(t.id))),ct=C.tags.filter(t=>units.some(u=>anaTagsOf(u,C).includes(t.id)));
  if(!rt.length||!ct.length)return '';
  const cell=(r,c)=>units.filter(u=>anaTagsOf(u,R).includes(r.id)&&anaTagsOf(u,C).includes(c.id));
  const max=Math.max(1,...rt.flatMap(r=>ct.map(c=>cell(r,c).length)));
  const sec=el('section','ana-rsec ana-rcross');sec.append(add(el('div','ana-rsec-head'),el('h3','',`${R.name} × ${C.name}`),el('span','ana-muted','requests')));
  const t=el('table','ana-matrix ana-xmatrix'),hr=el('tr');hr.append(el('th'));for(const c of ct)hr.append(add(el('th','ana-xcol'),el('span','',c.name)));t.append(hr);
  for(const r of rt){const tr=el('tr');tr.append(el('th','',r.name));for(const c of ct){const l=cell(r,c),td=el('td',l.length?'':'zero',l.length?String(l.length):'');td.style.setProperty('--a',(l.length/max*.6).toFixed(3));
   if(l.length){anaTip(td,`${r.name} × ${c.name}: ${l.map(u=>anaLabel(u.row)).join(', ')}`);td.onclick=()=>{ana.view='matrix';ana.mx={row:R.id,col:C.id,unit:'request'};ana.mxCell={key:`${r.id}|${c.id}`,r,c};localStorage.setItem('ana-view','matrix');document.querySelector('.ana-tip')?.remove();renderAnalysis()}}tr.append(td)}t.append(tr)}
  sec.append(add(el('div','ana-xwrap'),t));return sec;
 };
 const crosses=add(el('div','ana-rcrosses'),cross(anaDim('request_type'),anaDim('what')),cross(anaDim('what'),anaDim('where')),cross(anaDim('what'),anaDim('why')));
 if(crosses.children.length)wrap.append(add(el('h2','ana-rlayer','Patterns')),crosses);
 // Exemplars: the most used UI elements, each with designs that show it
 const what=anaDim('what');
 if(what){
  const segs=rows.flatMap(anaSegments),top=what.tags.map(t=>({t,list:segs.filter(s=>(anaSegRec(s.id)?.tags?.what?.ids||[]).includes(t.id))})).filter(x=>x.list.length).sort((a,b)=>new Set(b.list.map(s=>s.request)).size-new Set(a.list.map(s=>s.request)).size).slice(0,8);
  if(top.length){
   const ex=el('div','ana-examples'),withGen=rows.some(r=>r['Gen AI version']),gen=withGen&&ana.exImg!=='sketch';
   for(const {t,list} of top){
    const col=el('section','ana-example');col.append(add(el('div','ana-rsec-head'),anaChip(what,t),el('span','ana-muted',`${new Set(list.map(s=>s.request)).size} requests`)));
    // Two designs, from different participants when possible, those with the image shown first.
    const has=r=>gen&&r['Gen AI version']?2:r['Lo-fi sketch']?1:0;
    const byReq=list.slice().sort((a,b)=>has(b.row)-has(a.row)).filter((s,i,a)=>a.findIndex(x=>x.request===s.request)===i);
    const picks=[];for(const s of byReq)if(picks.length<2&&!picks.some(p=>p.row['User ID']===s.row['User ID']))picks.push(s);
    for(const s of byReq)if(picks.length<2&&!picks.includes(s))picks.push(s);
    for(const s of picks){
     const card=el('button','ana-excard');card.type='button';card.onclick=()=>anaGoAnnotate(s.request);
     const v=gen&&s.row['Gen AI version'],src=s.row['Lo-fi sketch']||s.row['Context image'];
     if(v||src){const img=el('img');img.loading='lazy';img.src=v?genaiVersionURL(v,ana.cohort):assetURL(src,ana.cohort);img.alt='';if(!v&&!s.row['Lo-fi sketch'])MediaColor.apply(img,s.row);card.append(img);if(v)card.append(el('span','ana-ex-genai','Gen AI'))}
     card.append(el('div','ana-ex-q',`“${s.row['Request']}”`),el('div','ana-ex-t',s.text),el('div','ana-card-meta',anaLabel(s.row)));col.append(card)}
    ex.append(col)}
   wrap.append(add(el('h2','ana-rlayer','Examples by UI element'),withGen?anaSeg([['genai','Gen AI version'],['sketch','Sketch']],gen?'genai':'sketch',v=>{ana.exImg=v;localStorage.setItem('ana-ex-img',v);anaRerender()}):''),ex);
  }
 }
 // Memos to review
 if(memos.length){
  const fold=el('details','ana-memo-fold'),box=el('section','ana-rsec ana-memos');fold.open=localStorage.getItem('ana-memos-open')!=='0';fold.ontoggle=()=>localStorage.setItem('ana-memos-open',fold.open?'1':'0');
  for(const r of memos){const line=el('button','ana-memo');line.type='button';line.onclick=()=>anaGoAnnotate(r['Request ID']);
   line.append(el('span','ana-memo-who',anaLabel(r)),add(el('span',''),el('div','ana-memo-q',`“${r['Request']}”`),el('div','ana-memo-t',anaItem(r['Request ID']).note.text)));box.append(line)}
  fold.append(add(el('summary','ana-rlayer'),el('span','',`Memos (${memos.length})`),el('span','ana-muted','open one to confirm or relabel')),box);wrap.append(fold);
 }
 main.append(wrap);
}

/* Codebook: dimensions and tags, with counts; rename, define, merge, reorder, delete. */
function anaCodebook(){
 const all=(ana.rows||[]),reqUnits=all.map(row=>({kind:'request',id:row['Request ID'],request:row['Request ID'],row})),segUnits=all.flatMap(anaSegments);
 const wrap=el('div','ana-codebook');
 for(const [layer,label] of ANA_LAYERS){
  const sec=el('section','ana-layer');sec.append(el('h2','',label));
  for(const d of anaDims(layer)){
   const units=layer==='request'?reqUnits:segUnits,card=el('div','ana-dimcard');card.style.setProperty('--h',anaHue(d));
   const name=el('input','ana-dim-title');name.value=d.name;name.onchange=()=>anaSend([{op:'dim',dim:{id:d.id,name:name.value}}]);
   const def=el('textarea','ana-def-edit');def.value=d.definition||'';def.placeholder='What this dimension captures';def.rows=1;def.onchange=()=>anaSend([{op:'dim',dim:{id:d.id,definition:def.value}}]);
   const del=button('Delete dimension','ana-link danger-link',()=>{if(confirm(`Delete "${d.name}" and all its labels?`))anaSend([{op:'dimDelete',id:d.id}])});
   const lay=anaSelect(ANA_LAYERS,d.layer,v=>anaSend([{op:'dim',dim:{id:d.id,layer:v}}]),'Layer');
   card.append(add(el('div','ana-dimcard-head'),name,lay,del),def);
   const tbl=el('table','ana-tags');const labelled=units.filter(u=>anaTagsOf(u,d).length).length;
   tbl.append(add(el('tr'),el('th','','Tag'),el('th','','Definition'),el('th','',`Used (${labelled}/${units.length})`),el('th','','')));
   d.tags.forEach((t,i)=>{
    const tr=el('tr'),tn=el('input','ana-tag-name');tn.value=t.name;tn.style.setProperty('--h',anaHue(d));tn.onchange=()=>anaSend([{op:'tagDef',dim:d.id,tag:{id:t.id,name:tn.value}}]);
    const td=el('textarea','ana-def-edit');td.value=t.definition||'';td.rows=1;td.placeholder='When to use it';td.onchange=()=>anaSend([{op:'tagDef',dim:d.id,tag:{id:t.id,definition:td.value}}]);
    const n=units.filter(u=>anaTagsOf(u,d).includes(t.id)).length;
    const cnt=el('button','ana-link',String(n));cnt.type='button';cnt.title='Show in Table';cnt.onclick=()=>{ana.view='table';ana.unit=layer==='request'?'request':'segment';ana.f.tag=d.id+'|'+t.id;localStorage.setItem('ana-view','table');renderAnalysis()};
    const merge=anaSelect([['','Merge into…'],...d.tags.filter(x=>x.id!==t.id).map(x=>[x.id,x.name])],'',v=>{if(v&&confirm(`Merge "${t.name}" into "${anaTag(d,v).name}"? Its ${n} labels move there.`))anaSend([{op:'tagMerge',dim:d.id,id:t.id,into:v}]);else anaRerender()},'Merge');
    const up=iconless('↑',()=>anaSend([{op:'tagMove',dim:d.id,id:t.id,index:i-1}]),i===0),down=iconless('↓',()=>anaSend([{op:'tagMove',dim:d.id,id:t.id,index:i+1}]),i===d.tags.length-1);
    const rm=iconless('×',()=>{if(confirm(`Delete "${t.name}"${n?` and its ${n} labels`:''}?`))anaSend([{op:'tagDelete',dim:d.id,id:t.id}])});
    tr.append(add(el('td'),tn),add(el('td'),td),add(el('td','ana-count'),cnt),add(el('td','ana-tag-actions'),merge,up,down,rm));tbl.append(tr)});
   const nt=el('input','ana-newtag');nt.placeholder='+ new tag';nt.onkeydown=e=>{if(e.key==='Enter')anaNewTag(null,d,nt.value)};
   card.append(tbl,nt);sec.append(card);
  }
  const addDim=button('+ Dimension','secondary',()=>anaSend([{op:'dim',dim:{layer,name:'New dimension'}}]));sec.append(addDim);wrap.append(sec);
 }
 main.append(wrap);
}
function iconless(label,fn,disabled){const b=el('button','ana-mini',label);b.type='button';b.onclick=fn;b.disabled=!!disabled;return b}

/* Floating video: the scenario's recording around the request, opened from the scene snapshot. */
async function anaScenario(id){
 if(!ana.scenarios)ana.scenarios=api('/api/scenarios').catch(e=>{ana.scenarios=null;throw e});
 return (await ana.scenarios).find(d=>d.id===id);
}
function anaVideoClose(){const w=document.querySelector('.ana-video');if(!w)return;w.querySelector('video')?.pause();w.remove()}
async function anaVideo(row){
 let w=document.querySelector('.ana-video');
 if(!w){
  w=el('div','ana-video');const saved=JSON.parse(localStorage.getItem('ana-video-box')||'null');
  if(saved){Object.assign(w.style,{left:Math.min(saved.left,innerWidth-200)+'px',top:Math.min(saved.top,innerHeight-120)+'px',width:saved.width+'px'})}
  document.body.append(w);
  w.onpointerup=()=>{const r=w.getBoundingClientRect();localStorage.setItem('ana-video-box',JSON.stringify({left:r.left,top:r.top,width:r.width}))};
 }
 w.querySelector('video')?.pause();w.replaceChildren();
 const head=el('div','ana-video-head'),title=el('span','ana-video-title',`${anaLabel(row)} · ${row['Scenario']}`),close=el('button','ana-mini','×');close.type='button';close.setAttribute('aria-label','Close video');close.onclick=anaVideoClose;
 head.append(title,close);w.append(head);
 const remember=()=>{const r=w.getBoundingClientRect();localStorage.setItem('ana-video-box',JSON.stringify({left:r.left,top:r.top,width:r.width}))};
 head.onpointerdown=e=>{if(e.target.closest('button'))return;const r=w.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;head.setPointerCapture(e.pointerId);
  head.onpointermove=m=>{w.style.left=Math.max(0,Math.min(innerWidth-80,m.clientX-dx))+'px';w.style.top=Math.max(0,Math.min(innerHeight-40,m.clientY-dy))+'px';w.style.right='auto';w.style.bottom='auto'};
  head.onpointerup=()=>{head.onpointermove=null;remember()}};
 const status=el('div','ana-muted ana-video-status','Loading video…');w.append(status);
 let d;try{d=await anaScenario(row['Scenario ID'])}catch(e){status.textContent='Unable to load the scenario list. '+e.message;return}
 if(!d){status.textContent='This scenario video is not available.';return}
 status.remove();
 const video=el('video');video.playsInline=true;video.preload='auto';MediaColor.apply(video,d);
 const at=+row['Video time (s)']||0,total=d.duration;let seg=-1,want=0;
 const segAt=t=>Math.max(0,d.segments.findIndex(x=>t>=x.offset&&t<x.offset+x.length)),now=()=>seg<0?0:d.segments[seg].offset+(video.currentTime-d.segments[seg].start);
 const load=t=>{t=Math.max(0,Math.min(total-.05,t));const i=segAt(t),x=d.segments[i];want=x.start+(t-x.offset);
  if(i!==seg){seg=i;video.src=`/api/video?id=${encodeURIComponent(d.id)}&segment=${i}&v=${d.version}`;video.addEventListener('loadedmetadata',()=>{video.currentTime=want},{once:true})}else video.currentTime=want};
 const bar=el('div','ana-video-bar'),play=el('button','ana-mini','▶'),range=el('input'),time=el('span','ana-video-time'),back=el('button','ana-link','Request moment');
 play.type=back.type='button';range.type='range';range.min=0;range.max=total;range.step=.01;range.value=at;
 const mark=el('span','ana-video-mark');mark.style.left=(at/total*100)+'%';mark.title='When the request was made';
 const track=add(el('div','ana-video-track'),range,mark);
 const sync=()=>{const t=now();if(document.activeElement!==range)range.value=t;time.textContent=`${clock(t)} / ${clock(total)}`;play.textContent=video.paused?'▶':'❚❚'};
 video.ontimeupdate=()=>{const x=d.segments[seg];if(x&&video.currentTime>=x.end-.03){if(seg<d.segments.length-1){const p=!video.paused;load(d.segments[seg+1].offset);if(p)video.addEventListener('seeked',()=>video.play(),{once:true})}else video.pause()}sync()};
 video.onplay=video.onpause=sync;
 play.onclick=()=>{if(video.paused){if(now()>=total-.1)load(0);video.play()}else video.pause()};
 video.onclick=()=>play.click();
 range.oninput=()=>load(+range.value);back.onclick=()=>{load(at);video.pause()};
 bar.append(play,track,time,back);w.append(video,bar);load(at);sync();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.ana-video')&&!document.querySelector('.ana-picker'))anaVideoClose()});
