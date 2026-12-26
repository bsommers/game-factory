// Projection only. Keep authored graph edges distinct from document order.
export function projectFlow(data,mode) {
  const nodes=[],edges=[],seen=new Set();
  const add=row=>{
    if (seen.has(row.id)) return false;
    nodes.push(row); seen.add(row.id); return true;
  };
  const link=(a,b)=>{if(seen.has(a)&&seen.has(b)) edges.push([a,b]);};
  const [kind,relation]={tasks:['task','requires'],levels:['place','leadsTo'],story:['beat','nextBeat']}[mode];
  const authored=data.entities.filter(e=>e.kind===kind);
  for(const e of authored) {
    const task=data.tasks.find(t=>t.id===e.id);
    add({...e,kind:task?.state??kind,summary:[e.summary,task?.owner,e.detail&&JSON.stringify(e.detail)].filter(Boolean).join(' · ')});
  }
  for(const e of authored) for(const b of e.relations?.[relation]??[]) {
    if(mode==='tasks') link(b,e.id); else link(e.id,b);
  }
  if(mode==='tasks')for(const e of data.jobs??[]) {
    if(e.station && e.state && !seen.has(e.station)) {
      add({id:'station.'+e.factory+'.'+e.station,name:e.station,kind:e.state,summary:(e.origin??'Source FLX')+' · '+e.t});
    }
  }
  let prev;
  for(const row of data.sourceFlows?.[mode]??[]) {
    if(!add(row)) continue;
    if(prev) link(prev,row.id);
    prev=row.id;
  }
  return {nodes,edges};
}

const byId=id=>document.getElementById(id);
function make(parent,tag,label,attrs={}) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  if(label) el.textContent=label;
  parent.append(el);
  return el;
}

export function flowPanel() {
  const panel=byId('flows'),svg=byId('map'),mode=byId('layer'),play=byId('playFlow');
  let model,key,signature,points,active,timer,drag,box,lookup,lines;
  function stop(){clearInterval(timer);timer=null;play.textContent='▶ Play';}
  function view(){svg.setAttribute('viewBox',box.join(' '));}
  function fit(){
    const all=[...points.values()];
    const x=all.map(p=>p.x),y=all.map(p=>p.y);
    box=[Math.min(...x)-116,Math.min(...y)-60,Math.max(...x)-Math.min(...x)+232,Math.max(...y)-Math.min(...y)+120];
    box[2]=Math.max(box[2],460);box[3]=Math.max(box[3],210);view();
  }
  function save(){try{localStorage.setItem(key,JSON.stringify([...points]));}catch{/* optional persistence */}}
  function update(){
    for(const [id,el] of lookup){
      const p=points.get(id);
      el.setAttribute('transform','translate('+p.x+' '+p.y+')');
      el.classList.toggle('chosen',id===active);
      el.setAttribute('aria-pressed',String(id===active));
    }
    for(const [a,b,path] of lines){
      const u=points.get(a),v=points.get(b),dx=v.x-u.x,dy=v.y-u.y;
      const r=Math.max(Math.abs(dx)/94,Math.abs(dy)/35,1);
      path.setAttribute('d',a===b?'M'+u.x+' '+(u.y-35)+' c0 -44 65 -44 65 0':
        'M'+(u.x+dx/r)+' '+(u.y+dy/r)+' L'+(v.x-dx/r)+' '+(v.y-dy/r));
      path.classList.toggle('lit',a===active);
    }
  }
  function choose(id){
    active=id;
    const row=model.nodes.find(n=>n.id===id);
    if(!row)return;
    byId('nodeName').textContent=row.name;
    byId('nodeInfo').textContent=row.summary||'No additional details';
    byId('nodeId').textContent=row.kind+' · '+id;
    const links=byId('branches');links.replaceChildren();
    for(const [a,b] of model.edges)if(a===id||b===id){
      const next=a===id?b:a;
      const btn=document.createElement('button');
      btn.textContent=(a===id?'→ ':'← ')+model.nodes.find(r=>r.id===next).name;
      btn.onclick=()=>{stop();choose(next);}; links.append(btn);
    }
    update();
  }
  function draw(reset=false){
    stop(); drag=null;
    svg.querySelectorAll('g,path.edge').forEach(el=>el.remove());
    const n=model.nodes.length;
    byId('mapCount').textContent=n+' nodes · '+model.edges.length+' links';
    byId('inspector').hidden=svg.hidden=!n;
    svg.style.display=n?'block':'none';
    byId('emptyMap').hidden=!!n;
    for(const b of panel.querySelectorAll('.mapTools button')) b.disabled=!n;
    play.disabled=!model.edges.length;
    if(!n)return;
    points=new Map();lines=[];lookup=new Map();
    let saved;
    try{if(!reset)saved=new Map(JSON.parse(localStorage.getItem(key)));}catch{/* ignore bad coordinates */}
    const cols=Math.min(n,Math.max(2,Math.ceil(Math.sqrt(n*1.45))));
    model.nodes.forEach((row,i)=>{
      const j=Math.floor(i/cols), p=saved?.get(row.id);
      points.set(row.id,Number.isFinite(p?.x)&&Number.isFinite(p?.y)?p:{x:(j%2?cols-1-i%cols:i%cols)*238,y:j*109});
    });
    for(const [a,b] of model.edges)lines.push([a,b,make(svg,'path','',{class:'edge','marker-end':'url(#arrow)'})]);
    for(const row of model.nodes){
      const el=make(svg,'g','',{class:'vertex',tabindex:0,role:'button','aria-label':row.name});
      lookup.set(row.id,el);
      make(el,'rect','',{x:-91,y:-32,width:182,height:64,rx:11});
      make(el,'text',row.kind.toUpperCase(),{x:-78,y:-8,class:'phase'});
      make(el,'text',row.name.length>21?row.name.slice(0,20)+'…':row.name,{x:-78,y:15});
      make(el,'title',row.name);
      el.onpointerdown=e=>{
        if(e.button!==0)return;
        stop();choose(row.id);
        const p=points.get(row.id);drag={id:row.id,x:p.x,y:p.y,...origin(e)};
        el.setPointerCapture(e.pointerId);e.stopPropagation();
      };
      el.onclick=()=>choose(row.id);
      el.onkeydown=e=>{
        const shift={ArrowUp:[0,-10],ArrowDown:[0,10],ArrowRight:[10,0],ArrowLeft:[-10,0]}[e.key];
        if(!shift&&!['Enter',' '].includes(e.key))return;
        e.preventDefault();stop();choose(row.id);
        if(shift){const p=points.get(active);p.x+=shift[0];p.y+=shift[1];update();save();}
      };
    }
    fit();choose(lookup.has(active)?active:model.nodes[0].id);
    if(reset)save();
  }
  function origin(e){return {startX:e.clientX,startY:e.clientY,scale:svg.getScreenCTM().a,pointer:e.pointerId};}
  svg.onpointerdown=e=>{
    if(e.button!==0||!model.nodes.length)return;
    drag={x:box[0],y:box[1],...origin(e)};
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    const dx=(e.clientX-drag.startX)/drag.scale,dy=(e.clientY-drag.startY)/drag.scale;
    if(drag.id){points.set(drag.id,{x:drag.x+dx,y:drag.y+dy});update();}
    else{box[0]=drag.x-dx;box[1]=drag.y-dy;view();}
  };
  svg.onlostpointercapture=svg.onpointercancel=svg.onpointerup=()=>{if(drag?.id)save();drag=null;};
  byId('fitFlow').onclick=fit;
  byId('resetFlow').onclick=()=>draw(true);
  for(const [id,k] of [['closer',.8],['further',1.25]])byId(id).onclick=()=>{
    if(box[2]*k<180||box[2]*k>100000)return;
    for(let i=0;i<2;i++){box[i]+=box[i+2]*(1-k)/2;box[i+2]*=k;}view();
  };
  play.onclick=()=>{
    if(timer)return stop();
    if(!model.edges.some(([a])=>a===active))choose(model.edges[0]?.[0]??active);
    const visited=new Set([active]);play.textContent='Ⅱ Pause';
    timer=setInterval(()=>{
      const link=model.edges.find(([a,b])=>a===active&&!visited.has(b));
      if(!link)return stop();
      visited.add(link[1]);choose(link[1]);
    },1350);
  };
  let latest;
  mode.onchange=()=>{active=null;render(latest);};
  function render(data){
    panel.hidden=!data;
    if(!data){stop();return;}
    latest=data;
    const next=projectFlow(data,mode.value);
    const id='bgf-flow:'+location.port+':'+data.game+':'+mode.value;
    const sig=JSON.stringify(next);
    if(key===id&&signature===sig)return;
    signature=sig;key=id;model=next;draw();
  }
  return render;
}
