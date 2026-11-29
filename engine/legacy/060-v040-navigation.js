
// Aurora only: sparse, physically validated waypoint graph on the three storeys.
// Never changes recovered-map pathfinding. No teleport or forced enemy positions.
var auroraGraph40=null;
function auroraRoute40(a,b){
 const metric=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
 if(!auroraGraph40){
  let nodes=[],seen=new Set();for(const r of Object.values(aurora37.plan.routes))for(const p of r){let k=p.join(',');if(!seen.has(k)){seen.add(k);nodes.push(p);}}
  let edges=nodes.map(()=>[]);for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){let d=metric(nodes[i],nodes[j]);if(d>30 && !(nodes[i][2]===nodes[j][2]&&nodes[i][1]===nodes[j][1]))continue;if(navSegment29(nodes[i],nodes[j])&&navSegment29(nodes[j],nodes[i])){edges[i].push([j,d]);edges[j].push([i,d]);}}
  auroraGraph40={nodes,edges};
 }
 let {nodes,edges}=auroraGraph40,n=nodes.length,ps=[...nodes,a,b],adj=edges.map(e=>e.slice());adj.push([],[]);
 for(let k of [n,n+1])for(let i=0;i<n;i++){let d=metric(ps[k],ps[i]);if(d>32)continue;if(navSegment29(ps[k],ps[i]))adj[k].push([i,d]);if(navSegment29(ps[i],ps[k]))adj[i].push([k,d]);}
 let dist=ps.map(()=>Infinity),prev=ps.map(()=>-1),done=new Set();dist[n]=0;
 for(let it=0;it<ps.length;it++){let u=-1;for(let i=0;i<ps.length;i++)if(!done.has(i)&&Number.isFinite(dist[i])&&(u<0||dist[i]<dist[u]))u=i;if(u<0)break;if(u===n+1){let route=[];for(let v=u;v!==n;v=prev[v]){if(v<0)return null;route.unshift(ps[v].slice());}return route;}done.add(u);for(let [v,d] of adj[u])if(dist[u]+d<dist[v]){dist[v]=dist[u]+d;prev[v]=u;}}
 return null;
}