// Shaders GLSL ES 3.00 do modo de compatibilidade (WebGL2). Espelham os WGSL de src/shaders/,
// com o material do terreno simplificado e sem raymarch de reflexo caro.
export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow;
layout(std140) uniform Globals {
  mat4 viewProj; mat4 invViewProj;
  vec4 cam; vec4 sun; vec4 sunCol; vec4 zenith; vec4 horizon; vec4 ambient; vec4 ground; vec4 screen; vec4 world; vec4 misc;
  vec4 planes[6]; vec4 lake;
  mat4 shadowVP0; mat4 shadowVP1; vec4 shadowInfo; vec4 moon; vec4 astro; vec4 sunTrue;
} G;
uniform sampler2D uTerr; uniform sampler2D uAux; uniform sampler2D uLow; uniform sampler2D uAlb; uniform sampler2DArray uDet; uniform sampler2DShadow uSh0; uniform sampler2DShadow uSh1; uniform sampler2DArray uFol; uniform sampler2DArray uDetN;
`;

export const FUNCS = `
// Sombras do sol em cascata. R0/R1 = toward+back de CASCADES (src/shadow.js).
const float SH_R0=280.0, SH_R1=580.0;
float pcf0(vec4 c,float bias){ vec2 uv=c.xy*0.5+0.5; float t=1.25/float(textureSize(uSh0,0).x); float s=0.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) s+=texture(uSh0,vec3(uv+vec2(float(i),float(j))*t,c.z-bias)); return s/9.0; }
float pcf1(vec4 c,float bias){ vec2 uv=c.xy*0.5+0.5; float t=1.25/float(textureSize(uSh1,0).x); float s=0.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) s+=texture(uSh1,vec3(uv+vec2(float(i),float(j))*t,c.z-bias)); return s/9.0; }
float hashi(vec2 p);
float vnoise(vec2 p);
float cloudShadow(vec2 p){
  float cover=G.sunCol.w; vec2 q=p*0.0011+vec2(G.cam.w*0.0072,G.cam.w*0.0029);
  float m=smoothstep(0.60-0.22*cover,0.74-0.18*cover,vnoise(q)*0.65+vnoise(q*2.07+vec2(5.3,1.7))*0.35);
  return 1.0-0.62*m*smoothstep(0.05,0.35,cover);
}
float sunShadowCore(vec3 wp, vec3 n);
float sunShadow(vec3 wp, vec3 n){ return sunShadowCore(wp,n)*cloudShadow(wp.xz); }
float sunShadowCore(vec3 wp, vec3 n){
  if(G.shadowInfo.z<0.5) return 1.0;
  float ndl=clamp(dot(n,G.sun.xyz),0.0,1.0), slope=sqrt(1.0-ndl*ndl)/max(ndl,0.15);
  vec4 c0=G.shadowVP0*vec4(wp+n*(2.0*G.shadowInfo.x/float(textureSize(uSh0,0).x))*2.0,1.0);
  float e0=max(abs(c0.x),abs(c0.y));
  float w0=1.0-smoothstep(0.72,0.95,e0); if(c0.z<=0.0||c0.z>=1.0) w0=0.0;
  float s0=1.0; if(w0>0.0) s0=pcf0(c0,(0.05+0.10*min(slope,3.0))/SH_R0);
  float s1=1.0;
  if(w0<1.0){
    vec4 c1=G.shadowVP1*vec4(wp+n*(2.0*G.shadowInfo.y/float(textureSize(uSh1,0).x))*2.0,1.0);
    float e1=max(abs(c1.x),abs(c1.y));
    float w1=(1.0-smoothstep(0.8,0.97,e1))*((c1.z>0.0&&c1.z<1.0)?1.0:0.0);
    if(w1>0.0) s1=mix(1.0,pcf1(c1,(0.12+0.2*min(slope,3.0))/SH_R1),w1);
  }
  return mix(s1,s0,w0);
}
float hash21(vec2 p){ vec2 q=fract(p*vec2(0.1031,0.1030)); q+=dot(q,q.yx+33.33); return fract((q.x+q.y)*q.x); }
float hash11(float x){ float p=fract(x*0.1031); p*=p+33.33; p*=p+p; return fract(p); }
uvec2 pcg2d(uvec2 v){ uvec2 x=v*1664525u+1013904223u; x.x+=x.y*1664525u; x.y+=x.x*1664525u; x^=x>>16u; x.x+=x.y*1664525u; x.y+=x.x*1664525u; x^=x>>16u; return x; }
float hashi(vec2 p){ uvec2 h=pcg2d(uvec2(ivec2(floor(p)))); return float(h.x>>8u)*(1.0/16777216.0); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hashi(i),hashi(i+vec2(1,0)),u.x), mix(hashi(i+vec2(0,1)),hashi(i+vec2(1,1)),u.x), u.y); }
vec3 vnoised(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f); vec2 du=6.0*f*(1.0-f);
  float a=hashi(i), b=hashi(i+vec2(1,0)), c=hashi(i+vec2(0,1)), d=hashi(i+vec2(1,1));
  float v=a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y;
  return vec3(v, du.x*((b-a)+(a-b-c+d)*u.y), du.y*((c-a)+(a-b-c+d)*u.x)); }
float fbm4(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,-9.7); a*=0.5; } return s/0.9375; }
float fbm2(vec2 p){ return vnoise(p)*0.65+vnoise(p*2.07+vec2(5.3,1.7))*0.35; }

vec4 tFetch(int i,int j){ int n=int(G.world.y); return texelFetch(uTerr, ivec2(clamp(i,0,n-1), clamp(j,0,n-1)), 0); }
vec4 terrainFull(vec2 p){ float n=G.world.y; vec2 f=clamp((p/G.world.x+0.5)*(n-1.0), vec2(0.0), vec2(n-1.001)); ivec2 i=ivec2(floor(f)); vec2 t=fract(f);
  return mix(mix(tFetch(i.x,i.y),tFetch(i.x+1,i.y),t.x), mix(tFetch(i.x,i.y+1),tFetch(i.x+1,i.y+1),t.x), t.y); }
float terrainH(vec2 p){ float n=G.world.y; vec2 f=clamp((p/G.world.x+0.5)*(n-1.0), vec2(0.0), vec2(n-1.001)); ivec2 i=ivec2(floor(f)); vec2 t=fract(f);
  return mix(mix(tFetch(i.x,i.y).x,tFetch(i.x+1,i.y).x,t.x), mix(tFetch(i.x,i.y+1).x,tFetch(i.x+1,i.y+1).x,t.x), t.y); }
vec4 auxFull(vec2 p){ vec2 q=p/G.world.x+0.5; float n=G.world.y, m=G.misc.z;
  vec2 g=texture(uAux, q*(n-1.0)/n+0.5/n).xy; vec2 l=texture(uLow, q*(m-1.0)/m+0.5/m).xy; return vec4(g,l); }
vec3 terrainNormal(vec4 a){ return normalize(vec3(-a.x,1.0,-a.y)); }

vec3 skyBase(vec3 d){
  vec3 sunD=G.sun.xyz; float y=d.y;
  vec3 col=mix(G.horizon.rgb, G.zenith.rgb, pow(clamp(y,0.0,1.0),0.45));
  float mu=max(dot(d,sunD),0.0);
  vec3 warm=G.sunCol.rgb*(0.012+0.10*pow(mu,5.0)+0.5*pow(mu,28.0));
  col+=warm*(1.0-G.sunCol.w*0.7);
  float anti=max(-dot(normalize(vec3(d.x,0.0,d.z)+vec3(1e-4)), normalize(vec3(sunD.x,0.0,sunD.z)+vec3(1e-4))),0.0);
  col+=vec3(0.42,0.20,0.30)*G.misc.y*anti*exp(-abs(y)*9.0)*0.55;
  return mix(col, G.horizon.rgb*0.45, clamp(-y*6.0,0.0,1.0));
}
float gustAt(vec2 xz){
  vec2 q=(xz-vec2(0.8,0.6)*G.cam.w*8.0)*0.018;
  return G.astro.w*(0.12+0.88*smoothstep(0.35,0.8,vnoise(q)*0.7+vnoise(q*2.3+4.0)*0.3));
}
// ---------- Corpos celestes (espelha funcs.wgsl) ----------
const float LAT=0.811578;
vec3 toCelestial(vec3 d){
  vec3 P=vec3(0.0,sin(LAT),-cos(LAT)); float c=G.astro.x, sn=G.astro.y;
  return d*c+cross(P,d)*sn+P*dot(P,d)*(1.0-c);
}
vec3 sunDisc(vec3 d){
  float mu=dot(d,G.sun.xyz), ang=sqrt(max(2.0*(1.0-mu),0.0)), r=ang/0.0085;
  float edge=1.0-smoothstep(0.93,1.03,r), limb=0.62+0.38*sqrt(max(1.0-r*r,0.0));
  vec3 col=G.sunCol.rgb*edge*limb*20.0;
  col+=G.sunCol.rgb*(0.85*exp(-ang*80.0)+0.22*exp(-ang*16.0)+0.035*exp(-ang*3.2));
  return col*(1.0-G.sunCol.w*0.85)*G.astro.z;
}
vec3 starLayer(vec3 dc,float sc,float dens,float size,float seed,float t){
  vec3 sp=dc*sc+vec3(seed), cell=floor(sp);
  float h=hash21(cell.xy*1.31+cell.z*17.7+seed);
  if(h<1.0-dens) return vec3(0.0);
  float h2=hash21(cell.yz*2.17+cell.x*9.3+seed), h3=hash21(cell.zx*3.11+cell.y*5.9+seed), h4=hash21(cell.xz*1.77+cell.y*3.3+seed);
  vec3 f=fract(sp)-0.5-(vec3(h2,h3,h4)-0.5)*0.4;
  float k=1.0-smoothstep(0.0,size,length(f)), mag=h3*h3*h3;
  float tw=1.0+0.3*sin(t*(1.5+5.0*h2)+h*50.0)*(0.4+0.6*h4);
  vec3 tint=mix(vec3(1.0,0.76,0.58),vec3(0.68,0.8,1.0),h2);
  return tint*k*k*(0.22+1.9*mag)*tw;
}
vec3 milkyWay(vec3 dc){
  vec3 n=normalize(vec3(0.35,0.8,-0.49)), a=normalize(cross(n,vec3(0.0,0.0,1.0))), b=cross(n,a);
  float lat=dot(dc,n); vec2 uv=vec2(dot(dc,a),dot(dc,b));
  float band=exp(-lat*lat/0.02), cloud=fbm4(uv*4.5+3.0), dust=fbm4(uv*10.0+vec2(lat*16.0,7.0));
  float lane=1.0-0.75*smoothstep(0.5,0.78,dust)*exp(-lat*lat/0.006);
  vec3 gc=normalize(a*0.8+b*0.55); float core=0.45+1.1*pow(max(dot(dc,gc),0.0),2.5);
  float m=band*(0.3+0.9*cloud)*lane*core;
  return mix(vec3(0.5,0.58,0.85),vec3(0.95,0.82,0.65),clamp(core-0.5,0.0,1.0))*m*0.032;
}
float meteor(vec3 d,float t){
  float per=7.0, id=floor(t/per), f=t-id*per;
  if(hash21(vec2(id,3.1))>0.7||f>0.8) return 0.0;
  float u=f/0.8;
  vec3 s0=normalize(vec3(hash21(vec2(id,1.7))-0.5,0.35+0.5*hash21(vec2(id,9.3)),hash21(vec2(id,5.1))-0.5));
  vec3 v0=normalize(cross(s0,vec3(hash21(vec2(id,2.2))-0.5,0.2,hash21(vec2(id,7.7))-0.5)));
  vec3 head=normalize(s0+v0*(u*0.32)), tg=normalize(v0-head*dot(v0,head)), rel=d-head;
  float along=-dot(rel,tg), perp=length(rel+tg*along), tail=0.10*min(1.0,u*5.0);
  float m=smoothstep(0.0,0.01,along)*(1.0-smoothstep(0.0,tail,along));
  return m*m*(1.0-smoothstep(0.0,0.0018,perp))*(1.0-u*u)*smoothstep(0.02,0.2,d.y);
}
float craterLayer(vec2 q,float sc,float seed){
  vec2 p=q*sc, id=floor(p);
  if(hash21(id+seed)<0.5) return 0.0;
  vec2 c=vec2(hash21(id*1.7+seed+3.0),hash21(id*2.3+seed+9.0))*0.5+0.25;
  float r=0.12+0.17*hash21(id+seed+5.0), dd=length(fract(p)-c);
  return -0.55*(1.0-smoothstep(0.0,r,dd))+0.5*smoothstep(r*0.7,r,dd)*(1.0-smoothstep(r,r*1.3,dd));
}
vec3 moonDisc(vec3 d){
  vec3 M=G.moon.xyz; float c=dot(d,M), ang=sqrt(max(2.0*(1.0-c),0.0)), R=0.085;
  vec3 col=vec3(0.0);
  float low=smoothstep(-0.02,0.25,M.y);
  vec3 tint=mix(vec3(1.0,0.72,0.5),vec3(1.0,0.97,0.92),low);
  vec3 up0=normalize(vec3(0.0,1.0,0.0)-M*M.y+vec3(1e-5)), rgt=normalize(cross(up0,M));
  float ph=clamp(dot(-M,G.sunTrue.xyz)*0.5+0.5,0.0,1.0);
  col+=vec3(0.55,0.65,0.9)*(0.04*exp(-ang*22.0)+0.010*exp(-ang*5.0))*(0.35+0.65*ph)*low;
  if(ang<R*1.05){
    float x=dot(d,rgt)/R, y=dot(d,up0)/R, r2=x*x+y*y, z=sqrt(max(1.0-r2,0.0));
    vec3 nrm=rgt*x+up0*y-M*z; float ndl=dot(nrm,G.sunTrue.xyz);
    float lit=smoothstep(-0.02,0.10,ndl)*(0.72+0.28*clamp(ndl,0.0,1.0));
    vec2 q=vec2(x,y); float mare=0.0; vec2 e;
    e=q-vec2(-0.30,0.42); mare+=exp(-dot(e,e)/0.075);
    e=q-vec2(0.17,0.50);  mare+=exp(-dot(e,e)/0.028);
    e=q-vec2(0.37,0.16);  mare+=exp(-dot(e,e)/0.040);
    e=q-vec2(0.60,-0.12); mare+=exp(-dot(e,e)/0.030);
    e=q-vec2(0.76,0.30);  mare+=exp(-dot(e,e)/0.012);
    e=q-vec2(-0.66,0.08); mare+=exp(-dot(e,e)/0.11);
    e=q-vec2(-0.22,-0.40);mare+=exp(-dot(e,e)/0.028);
    e=q-vec2(-0.50,-0.30);mare+=exp(-dot(e,e)/0.012);
    float edgeN=fbm4(q*5.0+11.0);
    mare=smoothstep(0.26,0.5,mare*(0.55+0.9*edgeN));
    float fine=fbm4(q*22.0+3.0), crat=fbm4(q*46.0+19.0);
    float alb=mix(0.95,0.20,mare)*(0.80+0.36*fine)*(0.9+0.2*crat);
    alb*=1.0+0.95*(craterLayer(q,6.0,1.0)+0.8*craterLayer(q,13.0,4.0)+0.6*craterLayer(q,29.0,9.0)+0.4*craterLayer(q,61.0,2.0));
    vec2 ty=q-vec2(-0.12,-0.72), co=q-vec2(-0.34,0.18);
    alb+=0.55*exp(-dot(ty,ty)/0.0016)+0.18*exp(-length(ty)*5.0)*(0.5+0.5*fbm4(ty*12.0+atan(ty.y,ty.x)*3.0));
    alb+=0.40*exp(-dot(co,co)/0.0012);
    float limbF=0.82+0.18*z;
    vec3 shine=vec3(0.30,0.38,0.55)*0.012*(1.0-lit);
    vec3 moonC=tint*(alb*lit*limbF*0.21)+shine*alb;
    col+=moonC*(1.0-smoothstep(0.96,1.02,sqrt(r2)));
  }
  return col;
}
vec3 nightSky(vec3 d){
  vec3 col=moonDisc(d)*(0.06+0.94*smoothstep(0.8,2.0,G.misc.x)); float night=G.ambient.w;
  if(night>0.02&&d.y>-0.05){
    vec3 dc=toCelestial(d); float t=G.cam.w;
    vec3 st=starLayer(dc,60.0,0.15,0.22,1.0,t)*1.1+starLayer(dc,120.0,0.19,0.20,7.0,t)*0.8+starLayer(dc,240.0,0.24,0.19,13.0,t)*0.6;
    st+=milkyWay(dc);
    float hz=smoothstep(0.0,0.16,d.y);
    col+=(st*hz+vec3(0.85,0.92,1.0)*meteor(d,t)*1.6)*night*(1.0-G.sunCol.w*0.7);
  }
  return col;
}

vec3 applyFog(vec3 col, vec3 wp){
  vec3 v=wp-G.cam.xyz; float dist=max(length(v),1e-3); vec3 dir=v/dist; float dens=G.zenith.w;
  vec3 beta=vec3(1.00,1.45,2.30)*1.0e-5*(1.0+3.0*dens);
  float k=0.0021, h0=G.cam.y-1500.0, hd=0.00007+0.0011*dens*dens+0.00012*dens, base=hd*exp(-k*h0), od;
  if(abs(dir.y)<2e-3) od=base*dist; else od=base*(1.0-exp(-k*dir.y*dist))/(k*dir.y);
  od=clamp(od,0.0,12.0);
  vec3 T=exp(-beta*dist - od*vec3(1.0,0.95,0.9));
  vec3 fd=normalize(vec3(dir.x,max(dir.y,0.0)*0.6,dir.z));
  vec3 fog=skyBase(fd);
  float mu=max(dot(dir,G.sun.xyz),0.0);
  fog+=G.sunCol.rgb*(0.020+0.07*pow(mu,6.0))*(1.0-G.sunCol.w*0.6);
  return col*T+fog*(vec3(1.0)-T);
}

vec3 shafts(vec3 wp){
  if(G.shadowInfo.z<0.5) return vec3(0.0);
  vec3 v=wp-G.cam.xyz; float dist=max(length(v),1e-3); vec3 dir=v/dist; float L=min(dist,44.0);
  float jit=hash21(wp.xz*17.3+wp.y*3.1), lit=0.0;
  for(int i=0;i<10;i++){
    vec3 p=G.cam.xyz+dir*(L*(float(i)+jit)/10.0); vec4 c=G.shadowVP0*vec4(p,1.0);
    if(max(abs(c.x),abs(c.y))>0.97||c.z<=0.0||c.z>=1.0){ lit+=1.0; continue; }
    lit+=texture(uSh0,vec3(c.xy*0.5+0.5,c.z-0.0006));
  }
  float mu=max(dot(dir,G.sun.xyz),0.0), phase=0.35+1.6*pow(mu,3.0);
  return G.sunCol.rgb*(lit/10.0)*L*0.0016*phase*(1.0-G.sunCol.w*0.6);
}
vec3 applyFogV(vec3 col, vec3 wp){ return applyFog(col,wp)+shafts(wp); }

vec3 macroSample(vec2 p, float dist){
  vec2 uv=p/G.world.x+0.5;
  float lod=clamp(log2(max(dist*0.0012/(G.world.x/G.world.y),1.0)),0.0,4.0);
  return textureLod(uAlb,uv,lod).rgb;
}
const vec3 DMEAN[6]=vec3[6](vec3(0.1269,0.1625,0.0306),vec3(0.7134,0.6877,0.6348),vec3(0.082,0.0762,0.0628),vec3(0.3365,0.3116,0.1104),vec3(0.2051,0.1274,0.0746),vec3(0.2683,0.2055,0.0884));
vec3 detail(int layer, vec2 p, float tile, float dist){
  float lod=clamp(log2(max(dist*1.25/tile,1.0)),0.0,10.0);
  vec3 c=pow(textureLod(uDet,vec3(p/tile,float(layer)),lod).rgb,vec3(2.2));
  vec3 r=c/DMEAN[layer]; float lr=pow(dot(r,vec3(0.2126,0.7152,0.0722)),0.78);
  return clamp(mix(vec3(lr),r,0.3),vec3(0.2),vec3(1.6));
}
vec3 detailTri(int layer, vec3 wp, vec3 n, float tile, float dist){
  vec3 w=pow(abs(n),vec3(4.0)); w/=(w.x+w.y+w.z);
  return detail(layer,wp.zy,tile,dist)*w.x+detail(layer,wp.xz,tile,dist)*w.y+detail(layer,wp.xy,tile,dist)*w.z;
}
vec2 detailN(int layer, vec2 p, float tile, float dist){
  float lod=clamp(log2(max(dist*1.25/tile,1.0)),0.0,10.0);
  return textureLod(uDetN,vec3(p/tile,float(layer)),lod).rg*2.0-1.0;
}
vec3 detailNTri(int layer, vec3 wp, vec3 n, float tile, float dist){
  vec3 w=pow(abs(n),vec3(4.0)); w/=(w.x+w.y+w.z);
  vec2 a=detailN(layer,wp.zy,tile,dist), b=detailN(layer,wp.xz,tile,dist), c=detailN(layer,wp.xy,tile,dist);
  return vec3(0.0,-a.y,a.x)*w.x+vec3(b.x,0.0,-b.y)*w.y+vec3(c.x,-c.y,0.0)*w.z;
}
struct GM { vec3 alb; float snow; float grass; float rock; float wet; vec3 dn; };
GM groundMat(vec3 wp, vec3 n, vec4 tf, float dist){
  float h=wp.y;
  float fine=1.0-smoothstep(35.0,380.0,dist);
  float n1=fbm2(wp.xz*0.04);
  float n2=0.5; if(dist<900.0) n2=mix(0.5,vnoise(wp.xz*0.33),1.0-smoothstep(200.0,900.0,dist));
  float n3=0.5; if(fine>0.0) n3=mix(0.5, vnoise(wp.xz*5.5)*0.6+vnoise(wp.xz*17.0)*0.4, fine);
  float slope=1.0-n.y;
  float rockBias=slope*1.7+(h-3000.0)/900.0+(n1-0.5)*0.3;
  float rock=smoothstep(0.42,0.75,rockBias);
  vec3 lush=vec3(0.055,0.105,0.028), dry=vec3(0.150,0.140,0.052), tundra=vec3(0.115,0.105,0.062);
  vec3 grassC=mix(lush,dry,clamp(smoothstep(0.35,0.85,n1)*0.55+smoothstep(1850.0,2350.0,h)*0.55,0.0,1.0));
  grassC=mix(grassC,tundra,smoothstep(2200.0,2650.0,h));
  grassC*=0.7+0.5*n2+(n3-0.5)*0.25;
  grassC=mix(grassC,vec3(0.032,0.036,0.016),tf.z*0.85);
  float strata=mix(0.5,0.5+0.5*sin(h*0.15+n1*5.0+wp.x*0.003),1.0-smoothstep(50.0,500.0,dist));
  vec3 rockC=mix(vec3(0.085,0.080,0.075),vec3(0.185,0.168,0.148),clamp(n2*0.55+strata*0.45,0.0,1.0));
  rockC=mix(rockC,vec3(0.045,0.043,0.045),smoothstep(0.5,0.95,slope)*0.6);
  rockC*=0.85+0.3*n3;
  float scree=smoothstep(0.25,0.5,slope)*(1.0-smoothstep(0.5,0.75,slope))*smoothstep(1900.0,2500.0,h);
  rockC=mix(rockC,vec3(0.22,0.205,0.185)*(0.8+0.4*n3),scree*0.6);
  vec3 ms=macroSample(wp.xz,dist); vec3 mc=pow(ms,vec3(2.2));
  float ml=max(dot(mc,vec3(0.2126,0.7152,0.0722)),1e-4);
  float veg=smoothstep(0.012,0.075,ms.g-max(ms.r,ms.b)*0.97);
  float mx=max(ms.r,max(ms.g,ms.b)), mn=min(ms.r,min(ms.g,ms.b));
  float photoSnow=smoothstep(0.66,0.82,mn)*(1.0-smoothstep(0.07,0.18,mx-mn));
  vec3 mcn1=mc*(pow(ml,0.85)*0.8/ml)*mix(0.46,0.95,photoSnow); float ml2=dot(mcn1,vec3(0.2126,0.7152,0.0722));
  vec3 mcn=max(mix(vec3(ml2),mcn1,mix(1.55,1.0,photoSnow)),vec3(0.0))*mix(0.86,1.0,photoSnow)*mix(1.0,0.76,veg);
  float photoW=mix(0.9,0.5,(1.0-rock)*(1.0-photoSnow)*(1.0-smoothstep(2300.0,2700.0,h)));
  vec3 alb=mix(mix(grassC,rockC,rock),mcn*(0.78+0.44*n3),photoW);
  float snowline=2680.0-800.0*G.horizon.w+(n1-0.5)*300.0;
  float above=smoothstep(snowline,snowline+260.0,h+(n2-0.5)*40.0);
  float hold=1.0-smoothstep(0.32,0.72,slope+(n2-0.5)*0.18);
  float dust=above*(1.0-hold)*0.28*smoothstep(0.55,0.9,n3+n2*0.5);
  float snowProc=clamp(above*hold+dust,0.0,1.0)*smoothstep(0.04,0.4,G.horizon.w);
  float snow=max(snowProc,photoSnow);
  vec3 snowC=mix(vec3(0.62,0.67,0.75),vec3(0.80,0.83,0.90),n3);
  float glacier=smoothstep(2950.0,3150.0,h)*(1.0-smoothstep(0.12,0.3,slope))*smoothstep(0.35,0.6,n1);
  float crev=smoothstep(0.78,0.9,abs(sin(wp.x*0.05+n1*9.0)*sin(wp.z*0.043-n2*6.0)));
  vec3 iceC=mix(vec3(0.42,0.62,0.78),vec3(0.14,0.30,0.46),crev*fine);
  alb=mix(alb,mix(snowC,iceC,glacier*0.7),snowProc);
  float tm0=tf.y*(1.0-snow*0.7);
  float tm=clamp(tm0+(vnoise(wp.xz*3.1)*0.6+vnoise(wp.xz*9.0)*0.4-0.5)*0.6*smoothstep(0.0,0.3,tm0)*(1.0-smoothstep(0.85,1.0,tm0)),0.0,1.0);
  float pbl=vnoise(wp.xz*11.0)*0.6+vnoise(wp.xz*29.0)*0.4;
  vec3 dirt=mix(vec3(0.112,0.092,0.068),vec3(0.070,0.058,0.045),n2);
  dirt=mix(dirt,vec3(0.16,0.14,0.115),smoothstep(0.62,0.8,n3)*0.5);
  dirt=mix(dirt,vec3(0.045,0.039,0.031),smoothstep(0.58,0.74,pbl)*0.55*fine);
  dirt*=(0.8+0.4*n3)*(1.0-0.28*smoothstep(0.55,0.8,vnoise(wp.xz*0.9+7.0)));
  alb=mix(alb,dirt,smoothstep(0.3,0.72,tm));
  float dh=h-G.world.w, shore=(1.0-smoothstep(0.0,2.2,dh))*(1.0-smoothstep(G.lake.z,G.lake.z+6.0,distance(wp.xz,G.lake.xy)));
  alb=mix(alb,mix(vec3(0.07,0.065,0.06),vec3(0.19,0.175,0.155),n3),shore*0.9);
  vec3 rG=detail(0,wp.xz+vec2(3.1,7.7),2.3,dist)*detail(0,wp.xz*0.37,8.5,dist);
  vec3 rR=detailTri(2,wp,n,3.2,dist)*detailTri(2,wp+vec3(9.0),n,11.0,dist);
  vec3 rP=mix(detail(3,wp.xz,1.7,dist),detail(1,wp.xz+vec2(5.0),1.1,dist),0.45+0.4*n3);
  vec3 rS=detail(1,wp.xz,1.3,dist);
  vec3 rr=mix(rG,rR,rock); rr=mix(rr,rP*0.82,smoothstep(0.05,0.85,tm)); rr=mix(rr,rS,shore*0.9);
  alb*=mix(rr,vec3(1.0),snowProc*0.75);
  vec2 nG=detailN(0,wp.xz+vec2(3.1,7.7),2.3,dist); vec3 nGw=vec3(nG.x,0.0,-nG.y);
  vec2 nP0=mix(detailN(3,wp.xz,1.7,dist),detailN(1,wp.xz+vec2(5.0),1.1,dist),0.45+0.4*n3); vec3 nPw=vec3(nP0.x,0.0,-nP0.y);
  vec2 nS0=detailN(1,wp.xz,1.3,dist); vec3 nSw=vec3(nS0.x,0.0,-nS0.y);
  vec3 dnv=mix(nGw*0.9,detailNTri(2,wp,n,3.2,dist)*1.3,rock);
  dnv=mix(dnv,nPw*1.7,smoothstep(0.05,0.85,tm)); dnv=mix(dnv,nSw,shore*0.9);
  GM gm; gm.alb=alb; gm.snow=snow; gm.rock=rock; gm.wet=shore; gm.dn=dnv*(1.0-snowProc*0.6); gm.dn=dnv*(1.0-snowProc*0.6);
  gm.grass=(1.0-rock)*(1.0-snow)*(1.0-smoothstep(2650.0,2950.0,h+(n1-0.5)*120.0))*mix(0.42,1.0,veg)*(1.0-smoothstep(0.1,0.8,tf.y))*(1.0-shore)*(1.0-tf.z*0.75);
  return gm;
}
`;

// ---------- Terreno ----------
export const TERRAIN_VS = HEAD + FUNCS + `
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aInst;
out vec3 vWp;
void main(){
  vec2 xz=aInst.xy+aPos.xy*aInst.z;
  float h=terrainH(xz)-aPos.z*aInst.w;
  vWp=vec3(xz.x,h,xz.y);
  gl_Position=G.viewProj*vec4(vWp,1.0);
}`;
export const TERRAIN_FS = HEAD + FUNCS + `
in vec3 vWp; out vec4 oCol;
void main(){
  vec3 wp=vWp; float dist=distance(wp,G.cam.xyz);
  vec4 a=auxFull(wp.xz); vec4 tf=terrainFull(wp.xz); vec3 n=terrainNormal(a);
  GM m=groundMat(wp,n,tf,dist);
  n=normalize(n+m.dn);
  float fine=1.0-smoothstep(25.0,260.0,dist);
  if(fine>0.0){ float e=0.6, s=1.7; float c=vnoise(wp.xz*s);
    float dx=vnoise((wp.xz+vec2(e,0.0))*s)-c, dz=vnoise((wp.xz+vec2(0.0,e))*s)-c;
    n=normalize(n+vec3(-dx,0.0,-dz)*(0.35+1.3*m.rock)*fine); }
  float slope0=1.0-n.y, rk=0.5;
  if(m.rock>0.05||slope0>0.25){
    float far=1.0-smoothstep(300.0,4000.0,dist)*0.85;
    float w=smoothstep(0.1,0.4,max(slope0,m.rock*0.6))*far;
    vec3 tw=pow(abs(n),vec3(3.0)); tw/=(tw.x+tw.y+tw.z);
    float big=vnoise(vec2(wp.z,wp.y*2.2)*0.16)*tw.x+vnoise(vec2(wp.x,wp.y*2.2)*0.16)*tw.z+vnoise(wp.xz*0.16)*tw.y;
    rk=mix(0.5,big,w);
  }
  m.alb*=mix(1.0,0.62+0.75*rk,m.rock);
  float ndl=max(dot(n,G.sun.xyz),0.0);
  vec3 direct=G.sunCol.rgb*ndl*a.z*sunShadow(wp,n);
  vec3 sky=mix(G.ground.rgb,G.ambient.rgb,clamp(n.y*0.5+0.5,0.0,1.0))*(0.30+0.70*a.w)*vec3(1.08,1.06,0.78);
  vec3 col=m.alb*(direct+sky*2.5);
  col+=m.snow*m.alb*G.ambient.rgb*0.5;
  vec3 V=normalize(G.cam.xyz-wp);
  col+=m.wet*skyBase(reflect(-V,n))*0.08*pow(1.0-max(dot(V,n),0.0),3.0);
  oCol=vec4(applyFogV(col,wp),1.0);
}`;

// ---------- Céu ----------
export const FULLSCREEN_VS = (z) => `#version 300 es
precision highp float;
out vec2 vNdc;
void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2))*2.0-1.0; vNdc=p; gl_Position=vec4(p,${z},1.0); }`;
export const SKY_FS = HEAD + FUNCS + `
in vec2 vNdc; out vec4 oCol;
vec3 skyDir(vec2 ndc){ vec4 w=G.invViewProj*vec4(ndc,0.0001,1.0); return normalize(w.xyz/w.w-G.cam.xyz); }
vec4 cloudLayer(vec3 d,float cover,float t){
  if(d.y<0.012) return vec4(0.0);
  float tt=(4300.0-G.cam.y)/d.y; vec2 wp=G.cam.xz+d.xz*tt;
  vec2 uv=wp*0.00028+vec2(t*0.0021,t*0.0009);
  float base=fbm4(uv), detail=fbm4(uv*3.1+7.0);
  float dens0=base*0.78+detail*0.22, thr=1.0-cover*0.95;
  float dens=smoothstep(thr,thr+0.22,dens0);
  if(dens<=0.001) return vec4(0.0);
  vec2 sunOff=normalize(vec2(G.sun.x,G.sun.z)+vec2(1e-4))*0.014;
  float d2=fbm4(uv+sunOff)*0.78+fbm4(uv*3.1+7.0+sunOff*3.0)*0.22;
  float lit=clamp(0.5+(dens0-d2)*7.0,0.0,1.0);
  float mu=max(dot(d,G.sun.xyz),0.0), silver=pow(mu,8.0)*(1.0-dens*0.6);
  vec3 sunC=G.sunCol.rgb*(0.42+1.2*silver), shadeC=G.ambient.rgb*1.15+G.sunCol.rgb*0.03;
  vec3 col=mix(shadeC,sunC+G.ambient.rgb*0.6,lit*(1.0-0.55*dens*dens))*(0.9+0.1*detail);
  float fade=smoothstep(0.012,0.16,d.y);
  return vec4(col*dens*fade,dens*fade);
}
vec3 cirrus(vec3 d,float t){
  if(d.y<0.03) return vec3(0.0);
  float tt=(9000.0-G.cam.y)/d.y; vec2 wp=(G.cam.xz+d.xz*tt)*vec2(0.00005,0.00028)+vec2(t*0.0004,0.0);
  float c=smoothstep(0.55,0.9,fbm4(wp*4.0+3.0))*(1.0-G.sunCol.w*0.8);
  float mu=max(dot(d,G.sun.xyz),0.0);
  return (G.sunCol.rgb*0.11*(0.4+pow(mu,4.0))+G.ambient.rgb*0.12)*c*smoothstep(0.03,0.25,d.y);
}
void main(){
  vec3 d=skyDir(vNdc); vec3 col=skyBase(d); float mu=dot(d,G.sun.xyz);
  col+=sunDisc(d)+nightSky(d);
  col+=cirrus(d,G.cam.w);
  vec4 c=cloudLayer(d,G.sunCol.w,G.cam.w);
  oCol=vec4(col*(1.0-c.a)+c.rgb,1.0);
}`.replace('out vec4 oCol;', 'out vec4 oCol;');

// ---------- Água (reflexo por raymarch reduzido) ----------
export const WATER_VS = HEAD + FUNCS + `
out vec3 vWp;
const vec2 C[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(1,-1),vec2(1,1),vec2(-1,1));
void main(){ float h=G.lake.z+4.0; vec2 c=C[gl_VertexID]; vWp=vec3(G.lake.x+c.x*h,G.world.w,G.lake.y+c.y*h); gl_Position=G.viewProj*vec4(vWp,1.0); }`;
export const WATER_FS = HEAD + FUNCS + `
in vec3 vWp; out vec4 oCol;
vec3 groundShade(vec3 p){
  vec4 a=auxFull(p.xz), tf=terrainFull(p.xz); vec3 n=terrainNormal(a);
  GM m=groundMat(p,n,tf,max(distance(p,G.cam.xyz),400.0));
  float ndl=max(dot(n,G.sun.xyz),0.0);
  vec3 sky=mix(G.ground.rgb,G.ambient.rgb,clamp(n.y*0.5+0.5,0.0,1.0))*(0.3+0.7*a.w);
  vec3 col=m.alb*(G.sunCol.rgb*ndl*a.z+sky*1.7); col*=1.0-0.45*tf.z;
  return applyFogV(col,p);
}
vec3 waterNormal(vec2 p,float t,float wind){
  float w=0.08+0.92*wind;
  vec3 d1=vnoised(p*0.35+vec2(t*0.05,t*0.03)), d2=vnoised(p*1.1+vec2(-t*0.11,t*0.07)), d3=vnoised(p*3.3+vec2(t*0.2,-t*0.15));
  vec2 g=vec2(d1.y,d1.z)*0.35+vec2(d2.y,d2.z)*1.1*0.5+vec2(d3.y,d3.z)*3.3*0.18;
  return normalize(vec3(-g.x*0.05*w,1.0,-g.y*0.05*w));
}
void main(){
  vec3 wp=vWp; float depth=wp.y-terrainH(wp.xz);
  if(depth<=0.0||distance(wp.xz,G.lake.xy)>G.lake.z) discard;
  vec3 V=normalize(G.cam.xyz-wp); float dist=distance(G.cam.xyz,wp);
  vec3 n=waterNormal(wp.xz,G.cam.w,G.ground.w);
  n=normalize(mix(n,vec3(0.0,1.0,0.0),smoothstep(150.0,1500.0,dist)));
  vec3 R=reflect(-V,n); float ndv=max(dot(n,V),0.0), fres=0.02+0.98*pow(1.0-ndv,5.0);
  vec3 Ru=vec3(R.x,abs(R.y),R.z); vec3 refl=skyBase(Ru)+nightSky(Ru)*0.9;
  if(R.y>0.0){
    float t=3.0, prev=0.0; bool hit=false;
    for(int s=0;s<64;s++){
      vec3 q=wp+R*t; if(q.y>4800.0) break;
      if(q.y<terrainH(q.xz)){ hit=true; break; }
      prev=t; t+=max(7.0,t*0.11);
    }
    if(hit){ float lo=prev, hi=t;
      for(int k=0;k<4;k++){ float mid=0.5*(lo+hi); vec3 q=wp+R*mid; if(q.y<terrainH(q.xz)) hi=mid; else lo=mid; }
      refl=groundShade(wp+R*hi); }
  }
  float sd=max(dot(R,G.sun.xyz),0.0);
  refl+=G.sunCol.rgb*(pow(sd,900.0)*18.0+pow(sd,80.0)*0.5)*(1.0-G.sunCol.w*0.8);
  vec3 bed=vec3(0.09,0.085,0.075)*(G.sunCol.rgb*0.18+G.ambient.rgb*0.7);
  vec3 absorb=exp(-depth*vec3(0.55,0.16,0.10));
  vec3 scatter=vec3(0.010,0.11,0.125)*(G.sunCol.rgb*0.22+G.ambient.rgb*0.9)*(1.0-exp(-depth*0.7));
  vec3 col=mix(bed*absorb+scatter,refl,fres);
  col=applyFogV(col,wp);
  float alpha=clamp(max(1.0-exp(-depth*1.3),fres*0.8),0.0,1.0)*smoothstep(0.0,0.06,depth);
  oCol=vec4(col,alpha);
}`;

// ---------- Modelos instanciados ----------
export const MODEL_VS = HEAD + FUNCS + `
layout(location=0) in vec3 lp; layout(location=1) in vec3 ln; layout(location=2) in vec3 lc; layout(location=3) in float sway; layout(location=6) in vec2 luv;
layout(location=4) in vec4 A; layout(location=5) in vec4 B;
out vec3 vCol; out vec3 vWp; out vec3 vNrm; out float vTint; out float vCls; out vec2 vUv;
void main(){
  float cls=floor(sway/10.0+0.05), sw=sway-10.0*cls;
  float s=A.w, yaw=B.x, c=cos(yaw), sn=sin(yaw);
  vec3 p=lp*s;
  if(B.w>0.01) p.y*=B.w;
  float swayAmt=B.z;
  if(B.z<0.0){ float fl=-B.z; p.y+=sin(G.cam.w*(3.0+22.0*fl)+B.y*6.28)*sw*abs(lp.x)*s*fl*1.5; swayAmt=0.0; }
  float wnd=G.ground.w, ph=A.x*0.071+A.z*0.053+B.y*6.28, w2=sw*sw*swayAmt, amp=(0.35+1.9*wnd)*s;
  float gust=sin(G.cam.w*0.8+A.x*0.01+A.z*0.008)*0.5+0.5;
  p.x+=(sin(G.cam.w*1.3+ph)*0.6+gust*0.9*wnd+sin(G.cam.w*3.1+ph*2.0)*0.12)*w2*amp*0.12;
  p.z+=sin(G.cam.w*1.1+ph+1.7)*w2*amp*0.07;
  vec3 wpos=vec3(p.x*c+p.z*sn,p.y,-p.x*sn+p.z*c)+A.xyz;
  float gv=gustAt(A.xz), lean=gv*w2*s*0.6*(0.85+0.15*sin(G.cam.w*2.1+ph));
  wpos+=vec3(0.8*lean,0.0,0.6*lean);
  if(cls>3.5) wpos+=vec3(sin(G.cam.w*6.0+ph*3.0),sin(G.cam.w*7.3+ph),cos(G.cam.w*5.1+ph*2.0))*gv*0.035*sw*s;
  vec3 nrm0=vec3(ln.x*c+ln.z*sn,ln.y,-ln.x*sn+ln.z*c);
  if(cls>3.5){ vec3 rad=normalize(vec3(p.x*c+p.z*sn,0.25,-p.x*sn+p.z*c)+vec3(1e-4,0.0,1e-4)); nrm0=normalize(mix(nrm0,rad,0.55)); }
  vWp=wpos; vNrm=nrm0; vCol=lc; vTint=B.y; vCls=cls; vUv=luv;
  gl_Position=G.viewProj*vec4(wpos,1.0);
}`;
export const MODEL_FS = HEAD + FUNCS + `
in vec3 vCol; in vec3 vWp; in vec3 vNrm; in float vTint; in float vCls; in vec2 vUv; out vec4 oCol;
void main(){
  vec3 n=normalize(vNrm); vec3 V=normalize(G.cam.xyz-vWp);
  if(dot(n,V)<0.0) n=-n;
  vec4 a=auxFull(vWp.xz);
  float nz=vnoise(vWp.xz*1.9+vWp.y*1.3), nz2=vnoise(vWp.xz*7.3+vWp.y*5.1);
  float fl=floor(vUv.x*0.5); vec4 ft=texture(uFol,vec3(vUv.x-2.0*fl,vUv.y,fl)); bool isFol=vCls>3.5;
  float alpha=isFol?clamp(ft.a*2.2,0.0,1.0):1.0;
  vec3 tint3=mix(vec3(0.80,0.92,0.78),vec3(1.25,1.1,0.8),vTint);
  vec3 base=isFol?pow(ft.rgb,vec3(2.2))*vCol*tint3*(0.75+0.5*nz):vCol*tint3*(0.55+0.9*nz*nz2+0.2*nz);
  if(isFol&&fl>2.5) base+=vec3(0.030,0.042,0.012);
  float hg=vWp.y-terrainFull(vWp.xz).x;
  if(isFol&&fl<2.5) base*=mix(0.55,1.0,smoothstep(0.5,9.0,hg))*mix(vec3(0.92,1.0,0.95),vec3(1.0),smoothstep(0.5,9.0,hg));
  if(vCls>2.5&&vCls<3.5){
    base*=mix(0.45,1.0,smoothstep(0.0,1.4,hg));
    base=mix(base,base*vec3(0.7,1.25,0.6)+vec3(0.006,0.012,0.004),(1.0-smoothstep(0.0,0.7,hg))*smoothstep(0.35,0.7,nz2)*0.6);
  }
  if(vCls>0.5&&vCls<3.5){ float dd=distance(G.cam.xyz,vWp);
    int dl=5; float tl=1.1; if(vCls<1.5){ dl=4; tl=1.3; } else if(vCls<2.5){ dl=2; tl=1.6; }
    base*=detailTri(dl,vWp,n,tl,dd); n=normalize(n+detailNTri(dl,vWp,n,tl,dd)*0.9); }
  vec3 sunD=G.sun.xyz; float ndl=max(dot(n,sunD),0.0), wrap=max(dot(n,sunD)*0.5+0.5,0.0);
  float sh=sunShadow(vWp,n);
  vec3 direct=G.sunCol.rgb*mix(ndl,wrap*wrap,0.35)*a.z*sh;
  vec3 sky=mix(G.ground.rgb,G.ambient.rgb,clamp(n.y*0.5+0.5,0.0,1.0))*(0.30+0.70*a.w);
  float back=pow(max(dot(-V,sunD),0.0),4.0)*a.z*sh;
  vec3 col=base*(direct+sky*2.5)+base*G.sunCol.rgb*back*0.35;
  float tr=(isFol?1.0:0.0)*pow(max(dot(-V,sunD),0.0),2.0)*a.z*sh;
  col+=base*vec3(1.1,1.4,0.4)*G.sunCol.rgb*tr*1.3;
  oCol=vec4(applyFogV(col,vWp),alpha);
}`;

// ---------- Grama e flores ----------
export const GRASS_VS = HEAD + FUNCS + `
layout(location=0) in vec4 T0; layout(location=1) in vec4 T1;
out vec3 vCol; out vec3 vWp; out vec3 vNrm; out vec3 vUv;
vec2 rot2(vec2 v,float a){ float c=cos(a), s=sin(a); return vec2(c*v.x-s*v.y, s*v.x+c*v.y); }
vec3 bladePoint(vec3 base,float hs,float seed,int blade,float t,float side,float widthMul){
  float bs=seed*31.7+float(blade)*7.13, ang=hash11(bs)*6.2831;
  vec2 off=rot2(vec2(0.0,0.09*hash11(bs+1.0)),hash11(bs+2.0)*6.2831);
  float H=hs*(0.62+0.55*hash11(bs+3.0));
  float W=0.0135*(0.8+0.5*hash11(bs+4.0))*widthMul*(0.7+0.3*min(hs,2.0));
  vec2 fwd=vec2(cos(ang),sin(ang)), perp=vec2(-fwd.y,fwd.x);
  float bend=(0.18+0.35*hash11(bs+5.0))*H, wnd=G.ground.w, ph=base.x*0.35+base.z*0.21;
  float sway=(sin(G.cam.w*(1.4+wnd*1.2)+ph)*0.6+sin(G.cam.w*2.7+ph*2.1)*0.25+0.3*(vnoise(base.xz*0.08+vec2(G.cam.w*0.4,0.0))-0.5)*4.0)*(0.04+0.16*wnd)*H;
  float tt=t*t;
  vec3 p=base+vec3(off.x,0.0,off.y);
  p+=vec3(fwd.x,0.0,fwd.y)*bend*tt+vec3(1.0,0.0,0.35)*sway*tt;
  p+=vec3(0.8,0.0,0.6)*gustAt(base.xz)*0.32*H*tt*(0.8+0.2*sin(G.cam.w*3.0+ph));
  p.y+=H*t*(1.0-0.25*tt*(bend/max(H,0.01)));
  p+=vec3(perp.x,0.0,perp.y)*side*W*(1.0-0.92*t);
  return p;
}
const float ROWT[5]=float[5](0.0,0.3,0.6,0.85,1.0);
const float ROWW[5]=float[5](1.0,0.86,0.62,0.32,0.0);
const vec2 CORNER[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(1,-1),vec2(1,1),vec2(-1,1));
void main(){
  vec3 base=T0.xyz; float hs=T0.w, seed=T1.w;
  // Some suavemente na borda do raio de geração.
  hs*=1.0-smoothstep(28.0,34.0,distance(base.xz,G.cam.xz));
  int vi=gl_VertexID; vec3 wp; vec3 col=T1.rgb; vec3 nrm=vec3(0.0,1.0,0.0);
  vUv=vec3(0.0);
  if(hs<0.02){ gl_Position=vec4(0.0,0.0,2.0,1.0); vCol=vec3(0.0); vWp=vec3(0.0); vNrm=nrm; return; }
  if(vi<63){
    int blade=vi/21, li=vi-blade*21, tri=li/3, cn=li-tri*3, row=0; float side=-1.0;
    if(tri<6){
      int q=tri/2, up=tri-q*2; int r=q; float sd=-1.0;
      if(up==0){ if(cn==0){r=q;sd=-1.0;} else if(cn==1){r=q;sd=1.0;} else {r=q+1;sd=-1.0;} }
      else { if(cn==0){r=q;sd=1.0;} else if(cn==1){r=q+1;sd=1.0;} else {r=q+1;sd=-1.0;} }
      row=r; side=sd;
    } else { if(cn==0){row=3;side=-1.0;} else if(cn==1){row=3;side=1.0;} else {row=4;side=0.0;} }
    float t=ROWT[row];
    wp=bladePoint(base,hs,seed,blade,t,side*ROWW[row],1.0);
    float bv=hash11(seed*13.0+float(blade));
    col=col*mix(0.44,1.12,pow(t,0.7))*(0.85+0.3*bv);
    col=mix(col,col*vec3(1.5,1.25,0.6),smoothstep(0.7,1.0,hash11(seed*5.0))*t*0.7);
    nrm=normalize(vec3(0.0,1.0,0.0)+vec3(hash11(seed+float(blade))-0.5,0.0,hash11(seed*3.0+float(blade))-0.5)*0.8);
  } else {
    float fl=hash11(seed*17.0+4.0);
    if(fl>0.028){ gl_Position=vec4(0.0,0.0,2.0,1.0); vCol=vec3(0.0); vWp=vec3(0.0); vNrm=nrm; return; }
    int li=vi-63, quad=li/6, k=li-quad*6; vec2 c2=CORNER[k];
    vec3 top=bladePoint(base,hs,seed,0,1.0,0.0,1.0);
    float sz=0.032+0.026*hash11(seed*3.3), ang=hash11(seed*7.7)*6.2831;
    if(quad==0) wp=top+vec3(c2.x*cos(ang),0.012,c2.x*sin(ang))*sz+vec3(-c2.y*sin(ang),0.0,c2.y*cos(ang))*sz;
    else wp=top+vec3(c2.x*cos(ang),0.0,c2.x*sin(ang))*sz+vec3(0.0,c2.y*sz*0.8+sz*0.4,0.0);
    float sel=hash11(seed*29.0); vec3 fc=vec3(0.85,0.84,0.78);
    if(sel<0.28) fc=vec3(0.95,0.62,0.04); else if(sel<0.5) fc=vec3(0.62,0.09,0.30); else if(sel<0.7) fc=vec3(0.10,0.10,0.70); else if(sel<0.82) fc=vec3(0.75,0.06,0.05);
    col=fc; vUv=vec3(c2,1.0);
  }
  vWp=wp; vCol=col; vNrm=nrm;
  gl_Position=G.viewProj*vec4(wp,1.0);
}`;
export const GRASS_FS = HEAD + FUNCS + `
in vec3 vCol; in vec3 vWp; in vec3 vNrm; in vec3 vUv; out vec4 oCol;
void main(){
  vec3 base=vCol;
  if(vUv.z>0.5){
    float r=length(vUv.xy), an=atan(vUv.y,vUv.x);
    if(r>0.55+0.4*cos(5.0*an)) discard;
    if(r<0.22) base=vec3(0.95,0.72,0.08);
  }
  vec4 a=auxFull(vWp.xz);
  vec3 n=normalize(mix(terrainNormal(a),vNrm,0.55)); vec3 V=normalize(G.cam.xyz-vWp); vec3 sunD=G.sun.xyz;
  float ndl=max(dot(n,sunD),0.0)*0.8+0.2*max(dot(-n,sunD),0.0);
  float sh=sunShadow(vWp,n);
  vec3 direct=G.sunCol.rgb*ndl*a.z*sh;
  float back=pow(max(dot(-V,sunD),0.0),3.0)*a.z*sh;
  vec3 trans=G.sunCol.rgb*base*back*0.9;
  vec3 sky=mix(G.ground.rgb,G.ambient.rgb,0.65)*(0.35+0.65*a.w)*vec3(1.08,1.06,0.78);
  vec3 col=base*(direct+sky*2.5)+trans;
  oCol=vec4(applyFogV(col,vWp),1.0);
}`;

// ---------- Pós-processamento ----------
export const POST_FS = `#version 300 es
precision highp float; precision highp sampler2D;
layout(std140) uniform Globals {
  mat4 viewProj; mat4 invViewProj;
  vec4 cam; vec4 sun; vec4 sunCol; vec4 zenith; vec4 horizon; vec4 ambient; vec4 ground; vec4 screen; vec4 world; vec4 misc;
  vec4 planes[6]; vec4 lake;
  mat4 shadowVP0; mat4 shadowVP1; vec4 shadowInfo; vec4 moon; vec4 astro; vec4 sunTrue;
} G;
uniform sampler2D uHdr; uniform sampler2D uDepth;
in vec2 vNdc; out vec4 oCol;
float linZ(ivec2 p){ ivec2 s=ivec2(G.screen.xy); float d=texelFetch(uDepth,clamp(p,ivec2(0),s-ivec2(1)),0).r; return d>0.0?G.shadowInfo.w/d:1e9; }
// Oclusão ambiente em tela só com profundidade: pares opostos medem a concavidade local (2z - z1 - z2).
float ssao(vec2 pix){
  float zc=linZ(ivec2(pix)); if(zc>110.0) return 1.0;   // só campo próximo: a distância a concavidade em pixels vira ruído em grade
  float R=clamp(0.7*G.lake.w/zc,3.0,48.0);
  float rot=fract(52.9829189*fract(dot(pix,vec2(0.06711056,0.00583715))))*6.2831853;
  float occ=0.0;
  for(int k=0;k<6;k++){
    float a=rot+float(k)*1.0471976; float r=R*(0.35+0.65*fract(float(k)*0.618+rot));
    vec2 o=vec2(cos(a),sin(a))*r;
    float z1=linZ(ivec2(pix+o)), z2=linZ(ivec2(pix-o));
    float w=0.7+0.2*zc*0.01; float c=2.0*zc-z1-z2;
    occ+=clamp(c/(0.35*w),0.0,1.0)*(1.0-smoothstep(0.7,2.2,max(zc-z1,zc-z2)));
  }
  return 1.0-0.55*occ/6.0*(1.0-smoothstep(35.0,110.0,zc));
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),vec3(0.0),vec3(1.0)); }
void main(){
  vec2 uv=vNdc*0.5+0.5;
  vec3 c=textureLod(uHdr,uv,0.0).rgb, bl=vec3(0.0); vec2 px=G.screen.zw;
  c*=ssao(uv*G.screen.xy);
  float sc=G.screen.y/1080.0, rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2831853, wsum=0.0;
  for(int k=0;k<24;k++){
    float fk=(float(k)+0.5)/24.0, r=46.0*sc*fk*fk+2.0, a=rot+float(k)*2.399963, w=exp(-fk*fk*3.2)+0.06;
    vec3 s=textureLod(uHdr,uv+vec2(cos(a),sin(a))*r*px,0.0).rgb;
    bl+=min(max(s-vec3(1.2),vec3(0.0)),vec3(6.0))*w; wsum+=w;
  }
  c+=bl/wsum*0.34; c*=G.misc.x;
  float l=dot(c,vec3(0.2126,0.7152,0.0722));
  c=mix(c*vec3(0.96,0.99,1.06),c*vec3(1.05,1.0,0.94),smoothstep(0.1,1.0,l));
  vec3 t=aces(c); vec2 q=uv-0.5; t*=1.0-dot(q,q)*0.55;
  t=pow(t,vec3(1.0/2.2));
  t=mix(t,t*t*(3.0-2.0*t),0.22); float lg=dot(t,vec3(0.2126,0.7152,0.0722)); t=mix(vec3(lg),t,1.1);
  float g1=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+G.cam.w)*43758.5453)-0.5;
  float g2=fract(sin(dot(gl_FragCoord.xy,vec2(39.346,11.135))+G.cam.w*1.7)*24634.6345)-0.5;
  oCol=vec4(t+(g1+g2)*(0.016*(1.0-abs(lg-0.45)*1.2)),1.0);
}`;

export const SHADOW_FS = HEAD + `
in vec3 vCol; in vec3 vWp; in vec3 vNrm; in float vTint; in float vCls; in vec2 vUv; out vec4 oCol;
void main(){
  float fl=floor(vUv.x*0.5); float a=texture(uFol,vec3(vUv.x-2.0*fl,vUv.y,fl)).a;
  if(vCls>3.5&&a*2.2<0.5) discard;
  oCol=vec4(0.0);
}`;

// ---- Modo 3D (src/stereo.js): os mesmos passes de stereo_reduce.wgsl e stereo_combine.wgsl ----
const STEREO_GLOBALS = `layout(std140) uniform Globals {
  mat4 viewProj; mat4 invViewProj;
  vec4 cam; vec4 sun; vec4 sunCol; vec4 zenith; vec4 horizon; vec4 ambient; vec4 ground; vec4 screen; vec4 world; vec4 misc;
  vec4 planes[6]; vec4 lake;
  mat4 shadowVP0; mat4 shadowVP1; vec4 shadowInfo; vec4 moon; vec4 astro; vec4 sunTrue;
} G;
// Profundidade em 16 bits por canal duplo (RGBA8 funciona em qualquer WebGL2): código = log2(d) em 24 oitavas; 0 = céu.
// A codificação é monotônica, então máximos e mínimos dos códigos são os da profundidade (arredondados para o lado seguro).
float codeUp(float d){ return d<=0.0?0.0:clamp(ceil((log2(d)+24.0)/24.0*65535.0),1.0,65535.0); }
float codeDown(float d){ return d<=0.0?0.0:clamp(floor((log2(d)+24.0)/24.0*65535.0),1.0,65535.0); }
vec4 pack2(float a,float b){ float ah=floor(a/256.0), bh=floor(b/256.0); return vec4(ah,a-ah*256.0,bh,b-bh*256.0)/255.0; }
`;
// 1º nível: bloco uBlock×uBlock da profundidade do olho (uBlock = 1 na captura dos testes). O lago não escreve profundidade:
// onde o plano da água está à frente (regra de visibilidade de WATER_FS) o mais perto é a água e o mais longe o infinito
// (o reflexo mostra a imagem virtual do que reflete, até o céu).
export const STEREO_DEPTH_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
${STEREO_GLOBALS}
uniform sampler2D uDepth; uniform int uBlock;
out vec4 oCol;
float waterD(vec2 px, vec2 sz){
  vec2 ndc=px/sz*2.0-1.0;
  vec4 w=G.invViewProj*vec4(ndc,0.0001,1.0); vec3 dir=normalize(w.xyz/w.w-G.cam.xyz);
  if(dir.y>=0.0||G.cam.y<=G.world.w) return 0.0;
  vec3 hp=G.cam.xyz+dir*((G.world.w-G.cam.y)/dir.y);
  if(distance(hp.xz,G.lake.xy)>G.lake.z) return 0.0;
  vec4 c=G.viewProj*vec4(hp,1.0); return c.z/c.w*0.5+0.5;
}
void main(){
  ivec2 sz=textureSize(uDepth,0), o=ivec2(gl_FragCoord.xy)*uBlock;
  float dmax=0.0, dmin=1.0;
  for(int j=0;j<uBlock;j++) for(int i=0;i<uBlock;i++){
    ivec2 p=o+ivec2(i,j); if(p.x>=sz.x||p.y>=sz.y) continue;
    float d=texelFetch(uDepth,p,0).r, dw=waterD(vec2(p)+0.5,vec2(sz));
    dmax=max(dmax,max(d,dw)); dmin=min(dmin,dw>d?0.0:d);
  }
  oCol=pack2(codeUp(dmax),codeDown(dmin));
}`;
// Níveis seguintes: máximo do código "perto" e mínimo do código "longe" em blocos 8×8.
export const STEREO_REDUCE_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
${STEREO_GLOBALS}
uniform sampler2D uSrc;
out vec4 oCol;
void main(){
  ivec2 sz=textureSize(uSrc,0), o=ivec2(gl_FragCoord.xy)*8;
  float n=0.0, f=65535.0;
  for(int j=0;j<8;j++) for(int i=0;i<8;i++){
    ivec2 p=o+ivec2(i,j); if(p.x>=sz.x||p.y>=sz.y) continue;
    vec4 t=floor(texelFetch(uSrc,p,0)*255.0+0.5);
    n=max(n,t.r*256.0+t.g); f=min(f,t.b*256.0+t.a);
  }
  oCol=pack2(n,f);
}`;
// Último passe: junta os dois olhos (≤ 8×8 texels cada) num texel só, lido uma vez por quadro.
export const STEREO_PAIR_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uSrc; uniform sampler2D uSrc2;
out vec4 oCol;
void fold(sampler2D t, inout float n, inout float f){
  ivec2 sz=textureSize(t,0);
  for(int j=0;j<8;j++) for(int i=0;i<8;i++){
    if(i>=sz.x||j>=sz.y) continue;
    vec4 v=floor(texelFetch(t,ivec2(i,j),0)*255.0+0.5);
    n=max(n,v.r*256.0+v.g); f=min(f,v.b*256.0+v.a);
  }
}
void main(){
  float n=0.0, f=65535.0; fold(uSrc,n,f); fold(uSrc2,n,f);
  float nh=floor(n/256.0), fh=floor(f/256.0); oCol=vec4(nh,n-nh*256.0,fh,f-fh*256.0)/255.0;
}`;
// Passe final: lado a lado em metade (média dos dois pixels de cada par, vertical intacta) ou anáglifo de Dubois.
export const STEREO_COMBINE_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uEyeL; uniform sampler2D uEyeR; uniform int uMode;
out vec4 oCol;
vec3 dec(vec3 c){ return mix(pow((c+0.055)/1.055,vec3(2.4)), c/12.92, vec3(lessThanEqual(c,vec3(0.04045)))); }
vec3 enc(vec3 c){ c=clamp(c,0.0,1.0); return mix(1.055*pow(c,vec3(1.0/2.4))-0.055, c*12.92, vec3(lessThanEqual(c,vec3(0.0031308)))); }
void main(){
  vec2 sz=vec2(textureSize(uEyeL,0)), p=gl_FragCoord.xy;
  if(uMode==1){
    float hw=floor(sz.x*0.5);
    if(p.x<hw) oCol=vec4(textureLod(uEyeL,vec2(p.x/hw,p.y/sz.y),0.0).rgb,1.0);
    else oCol=vec4(textureLod(uEyeR,vec2((p.x-hw)/(sz.x-hw),p.y/sz.y),0.0).rgb,1.0);
  } else {
    vec3 l=dec(texelFetch(uEyeL,ivec2(p),0).rgb), r=dec(texelFetch(uEyeR,ivec2(p),0).rgb);
    vec3 o=vec3(dot(vec3(0.456,0.500,0.176),l)+dot(vec3(-0.043,-0.088,-0.002),r),
                dot(vec3(-0.040,-0.038,-0.016),l)+dot(vec3(0.378,0.734,-0.018),r),
                dot(vec3(-0.015,-0.021,-0.005),l)+dot(vec3(-0.072,-0.113,1.226),r));
    oCol=vec4(enc(o),1.0);
  }
}`;
