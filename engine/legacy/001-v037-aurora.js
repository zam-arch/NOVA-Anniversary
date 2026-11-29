
const aurora37=/*@nap:literal-3@*/0; ASSETS.models.aurora37=aurora37.model; ASSETS.maps.aurora37=aurora37.map; Object.assign(ASSETS.textures,aurora37.textures);
const $=id=>document.getElementById(id),c=$('view');let gl=c.getContext('webgl2',{alpha:false,antialias:true}),ctx=gl?null:c.getContext('2d');let p,loc={},groups=[],cache=new Map(),generation=0,mode=1,wire=false,textured=true,flip=false,yaw=.65,pitch=.6,dist=22,pos=[0,2,6],target=[0,0,0],joy=[0,0],keys={},last=0,drag=null,padId=null,model,frame=0,ready=false;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,k)=>a.map(x=>x*k),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),unit=a=>mul(a,1/(Math.hypot(...a)||1));
function look(eye,center){let z=unit(sub(eye,center)),x=unit(cross([0,1,0],z)),y=cross(z,x);return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];}
function perspective(a,deg=worldFov,n=.03,F=400){let f=1/Math.tan(deg*Math.PI/360);return [f/a,0,0,0,0,f,0,0,0,0,(F+n)/(n-F),-1,0,0,2*F*n/(n-F),0];}
function matmul(a,b){let c=new Float32Array(16);for(let j=0;j<4;j++)for(let i=0;i<4;i++)for(let k=0;k<4;k++)c[j*4+i]+=a[k*4+i]*b[j*4+k];return c;}
const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));function image(name){return 'data:image/png;base64,'+ASSETS.textures[name]}
function shader(type,src){let s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}