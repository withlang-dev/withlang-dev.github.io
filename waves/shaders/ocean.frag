// Same linear wave data, projection and lighting on OpenGL 4.1 and WebGL 2.
uniform vec4 U[16];
uniform sampler2DArray VOL, AER, LIP, VEL, SEA;
uniform sampler2D YT, SKY;
out vec4 color;
const vec3 sun=normalize(vec3(-0.34,0.80,0.46));
const float first=-0.686666667;
float sat(float a) {return clamp(a,0.0,1.0);}
vec4 sea(vec2 p){ return textureLod(SEA,vec3(p/43.0,0.0),0.0); }
vec4 wind(vec2 p){ return textureLod(SEA,vec3(p/11.3,1.0),0.0); }
vec4 ripples(vec2 p){ return textureLod(SEA,vec3(p/2.9,2.0),0.0); }
vec4 lineAt(float y) {return textureLod(YT,vec2(y/180.0+0.5,0.5),0.0);}
float along(float y) {return (y+0.42*sin(y*0.53+0.5)+0.1*sin(y*1.7+2.0))/5.6548656;}

// Each array layer is an XZ mosaic with four slices per row. Filter inside
// tiles and explicitly interpolate the periodic crest coordinate.
vec2 tile(vec2 q, float s, vec2 dims, vec2 size) {
    vec2 base=vec2(mod(s,4.0),floor(s*0.25))*dims;
    return (base+clamp(q*dims,vec2(0.5),dims-0.5))/size;
}
float volume(vec2 q,float y,float f) {
    float s=y*128.0-0.5;
    vec2 sz=vec2(textureSize(VOL,0).xy),dim=sz/vec2(4.0,32.0);
    vec2 a=tile(q,mod(floor(s),128.0),dim,sz);
    vec2 b=tile(q,mod(floor(s)+1.0,128.0),dim,sz);
    return mix(textureLod(VOL,vec3(a,f),0.0).r,textureLod(VOL,vec3(b,f),0.0).r,fract(s));
}
float bubbles(vec2 q,float y,float f) {
    float s=y*64.0-0.5;
    vec2 sz=vec2(textureSize(AER,0).xy),dim=sz/vec2(4.0,16.0);
    vec2 a=tile(q,mod(floor(s),64.0),dim,sz);
    vec2 b=tile(q,mod(floor(s)+1.0,64.0),dim,sz);
    return mix(textureLod(AER,vec3(a,f),0.0).r,textureLod(AER,vec3(b,f),0.0).r,fract(s));
}
float swell(vec2 p) {
    return sea(p).r+wind(p).r;
}
float fadeAt(vec4 row, float u) {
    float live=smoothstep(-2.68,-1.75,row.x)*(1.0-smoothstep(1.86,2.74,row.x));
    return live*smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.84,1.0,u))
        *(1.0-smoothstep(3.08,3.59,U[0].z));
}
vec2 samplePoint(vec3 p,vec4 row) {
    float z=p.z-swell(p.xy);
    return vec2((p.x-row.y+7.0)/11.0,(z/max(1.0e-3,z>0.0?row.z:1.0)+0.31)/2.81);
}
// Transition from profiles to the recorded volume over 240 ms. The flow
// field predicts the two sampling locations for subframe interpolation.
float density(vec3 p) {
    vec4 row=lineAt(p.y);
    vec2 q=samplePoint(p,row);
    float blend=fadeAt(row,q.x);
    float base=sat(0.5-(q.y*2.81-0.31)*8.0);
    if(blend<0.002 || q.y<0.0 || q.y>1.0) return base;
    float d=0.0;
    float part=smoothstep(first,first+0.24,row.x);
    if(part<1.0) {
        float n=clamp((row.x+row.w+2.68666667)*60.0,0.0,143.999);
        d=mix(textureLod(LIP,vec3(q,floor(n)),0.0).r,
              textureLod(LIP,vec3(q,floor(n)+1.0),0.0).r,fract(n));
    }
    if(part>0.0) {
        float f=clamp((row.x-first)*30.0,0.0,102.999);
        vec2 v=(textureLod(VEL,vec3(q,floor(f+0.5)),0.0).rg*255.0-128.0)*(12.0/127.0)/vec2(330.0,84.3);
        float k=fract(f), y=along(p.y);
        float r=mix(volume(q-v*k,y,floor(f)),volume(q+v*(1.0-k),y,floor(f)+1.0),k);
        d=mix(d,r,part);
    }
    return mix(base,d,blend);
}
float aeration(vec3 p) {
    vec4 row=lineAt(p.y);
    vec2 q=samplePoint(p,row);
    float f=clamp((row.x-first)*30.0,0.0,102.999);
    if(q.y>1.0 || q.x<=0.0 || q.x>=1.0 || row.x<=first) return 0.0;
    vec2 v=(textureLod(VEL,vec3(q,floor(f+0.5)),0.0).rg*255.0-128.0)*(12.0/127.0)/vec2(330.0,84.3);
    float y=along(p.y), k=fract(f);
    float a=bubbles(q-v*k,y,floor(f)), b=bubbles(q+v*(1.0-k),y,floor(f)+1.0);
    return max(0.0,mix(a,b,k)-0.045)*1.047*smoothstep(first,first+0.17,row.x)
            *fadeAt(row,q.x)*smoothstep(-0.10,0.04,q.y);
}

const vec3 extinction=vec3(0.68,0.29,0.23);
const vec3 deep=vec3(0.006,0.105,0.143);
const float nearPlane=0.10;
const float farPlane=1000.0;

float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.0-2.0*f);
    vec4 q=fract(vec4(i.x,i.x+1.0,i.x,i.x+1.0)*0.1031+
                 vec4(i.y,i.y,i.y+1.0,i.y+1.0)*0.11369);
    q=fract(q*(q+33.33)*(q+q+9.7));
    return mix(mix(q.x,q.y,f.x),mix(q.z,q.w,f.x),f.y);
}

// World-space detail travels with each breaking crest.
float turbulence(vec3 p) {
    float f=fract(p.z);
    vec2 ij=p.xy+vec2(37.0,17.0)*floor(p.z);
    return mix(noise(ij),noise(ij+vec2(37.0,17.0)),f*f*(3.0-2.0*f));
}

vec3 frothCoord(vec3 p) {
    vec3 q=p-vec3(4.65*U[0].z,0.0,0.0);
    q.xy+=0.35*wind(q.xy+q.z).yz;
    q.yz+=0.19*ripples(q.yz+q.x).yz;
    return q;
}

float frothDensity(vec3 p) {
    float d=density(p);
    if(d<0.18 || d>0.87) return d;
    float air=smoothstep(0.035,0.47,aeration(p));
    if(air<0.002) return d;
    vec3 q=frothCoord(p);
    float a=turbulence(q*14.0), b=turbulence(q*47.0), c=turbulence(q*121.0);
    return d+air*(0.68*a+0.43*b+0.27*c-0.71);
}

vec3 atmosphere(vec3 ray) {
    float h=max(0.0,ray.z), s=sat(dot(ray,sun));
    float path=sqrt(1284200.0+40589641.0*h*h)-6371.0*h;
    vec3 trans=textureLod(SKY,vec2(sat((path-100.0)/1033.0),0.0078125),0.0).rgb;
    vec3 sky=mix(vec3(0.78,0.94,1.04),vec3(0.012,0.099,0.323),1.0-exp(-6.7*h));
    vec3 halo=vec3(1.0,0.87,0.63)*(0.29*pow(s,5.0)+1.36*pow(s,44.0)+12.0*pow(s,850.0));
    vec2 cloud=ray.xy/(h+0.12)*1.85;
    float mist=noise(cloud)*0.56+noise(cloud*2.62)*0.29+noise(cloud*6.4)*0.15;
    sky=mix(sky,vec3(0.86,0.92,1.0),0.23*smoothstep(0.45,0.91,mist)*smoothstep(0.0,0.21,h));
    return sky+halo+0.024*(1.0-trans);
}

// Stop on the first change of medium. Close to the eye even a few centimetres
// matter. Away from the breaker skip empty space above the ambient swell.
float trace(vec3 eye,vec3 rd,bool under) {
    float t=nearPlane;
    float x=U[0].z*5.617061;
    float dx=min(rd.x,-0.0001);
    float entry=(x+4.9-eye.x)/dx;
    float exitAt=(x-7.95-eye.x)/dx;
    for(int i=0;i<224;i++) {
        float last=t;
        vec3 p=eye+rd*t;
        if(under) {
            if(t>13.0 || (p.z< -0.54 && rd.z<0.0)) break;
            t+=min(0.012+0.045*t,0.065+0.007*t);
        } else {
            if(t>65.0 || (p.z>3.0 && rd.z>0.0)) break;
            if(t<entry || t>exitAt) {
                float clearance=p.z-swell(p.xy);
                if(t>exitAt && rd.z>0.0 && p.z>0.37) break;
                t+=max(0.024+t*0.012,clearance*0.82/(abs(rd.z)+0.25));
                if(last<entry) t=min(t,entry+0.001);
            } else {
                t+=min(0.014+t*0.055,0.046+0.002*t);
            }
        }
        float d=frothDensity(eye+rd*t);
        if((d>=0.5)!=under) {
            float lo=last, hi=t;
            for(int j=0;j<6;j++) {
                float mid=0.5*(lo+hi);
                if((frothDensity(eye+rd*mid)>=0.5)!=under) hi=mid; else lo=mid;
            }
            return 0.5*(lo+hi);
        }
    }
    if(!under && rd.z< -0.0001 && eye.z>0.0) return max(t,-eye.z/rd.z);
    return farPlane;
}

vec3 waveNormal(vec3 p,float dist,float air) {
    vec3 x=vec3(0.035+min(dist,10.0)*0.001,0.0,0.0);
    vec3 g=vec3(density(p-x)-density(p+x),density(p-x.yxz)-density(p+x.yxz),
                density(p-x.yzx)-density(p+x.yzx));
    vec3 n=normalize(g+vec3(0.0,0.0,0.0001));
    vec3 swellNormal=normalize(vec3(-sea(p.xy).yz-wind(p.xy).yz,1.0));
    vec4 row=lineAt(p.y);
    float w=fadeAt(row,(p.x-row.y+7.0)/11.0);
    n=normalize(mix(swellNormal,n,smoothstep(0.05,0.47,w)));
    // Short waves ride up the face. Project their slopes onto the tangent
    // plane so vertical walls and overturning sections also catch the light.
    vec2 uv=p.xy+vec2(-1.31,0.27)*p.z;
    vec2 chop=wind(uv).yz;
    vec2 small=ripples(uv).yz;
    vec2 fine=ripples(uv*3.7+vec2(0.13,-0.34)*U[0].w).yz;
    vec3 slope=vec3(chop*0.73+small*2.0+fine*0.94,-small.x*1.95-0.96*fine.y);
    if(air>0.02) {
        vec3 q=frothCoord(p)*74.0;
        vec3 grit=vec3(turbulence(q),turbulence(q.yzx),turbulence(q.zxy))-0.5;
        slope+=grit*1.36*smoothstep(0.02,0.5,air);
    }
    float rough=(1.0+0.6*air)*(1.0-smoothstep(6.0,44.0,dist));
    return normalize(n-rough*(slope-n*dot(slope,n)));
}

// Probe along sunlight for the thickness of the lip and the shadow it
// casts into the water. Beer absorption is stronger at red wavelengths.
vec3 sunlight(vec3 p) {
    float path=0.0, foam=0.0, stepSize=0.065;
    for(int i=0;i<9;i++) {
        p+=sun*stepSize;
        float w=sat((density(p)-0.3)*1.43)*stepSize;
        path+=w;
        if(w>0.002) foam+=w*aeration(p);
        stepSize*=1.39;
    }
    return exp(-extinction*path*1.7-foam*3.6);
}

float caustics(vec2 p) {
    vec4 a=wind(p*0.76);
    vec2 q=p+0.43*a.yz;
    vec4 b=ripples(q*0.47);
    float line=abs(a.x*29.0+b.x*131.0+0.15);
    return 0.39+0.65*a.w+2.14*exp(-4.2*line)+0.42*b.w;
}

vec3 bed(vec3 p,vec3 rd,vec3 light) {
    if(rd.z>=-0.02) return deep;
    float t=max(0.0,(-1.34-p.z)/rd.z);
    vec2 xy=p.xy+t*rd.xy;
    float ripple=sin(xy.x*25.0+noise(xy*1.6)*3.6+1.4*sin(xy.y*4.5));
    float sand=0.93+0.07*ripple+0.15*(noise(xy*12.0)-0.5);
    vec3 bottom=vec3(0.46,0.57,0.33)*sand*(0.18+0.82*light)*caustics(xy);
    return mix(deep,bottom,exp(-extinction*1.5*t));
}

// When a reflection hits the wall of the breaker, reflect the wave and
// the suspended whitewater there instead of an unbroken strip of sky.
vec3 reflected(vec3 p,vec3 ray,float dist) {
    vec3 sky=atmosphere(ray);
    float blocked=0.0, air=0.0;
    float t=0.14+0.01*dist;
    for(int i=0;i<10;i++) {
        vec3 q=p+t*ray;
        if(q.z>2.8 || q.x<U[0].z*5.617061-8.0) break;
        float cover=smoothstep(0.08,0.91,density(q))/(1.0+0.13*t);
        if(cover>blocked) {
            blocked=cover;
            air=aeration(q);
            if(cover>0.98) break;
        }
        t*=1.54;
    }
    vec3 body=mix(vec3(0.016,0.135,0.153),vec3(0.62,0.78,0.85),sat(air*2.2));
    return mix(sky,body,max(blocked,1.0-smoothstep(-0.14,0.13,ray.z)));
}

vec3 above(vec3 p,vec3 rd,float dist) {
    float air=aeration(p);
    vec3 n=waveNormal(p,dist,air);
    n=normalize(n-rd*max(0.0,dot(n,rd)+0.02));
    vec3 light=sunlight(p);
    float facing=sat(-dot(rd,n));
    float fresnel=0.0204+0.9796*pow(1.0-facing,5.0);
    vec3 r=reflect(rd,n);
    vec3 reflection=reflected(p+n*0.025,r,dist);
    vec3 tr=refract(rd,n,0.7502);
    vec3 inside=p+0.18*tr;
    float air1=aeration(inside), air2=aeration(p+0.43*tr);
    vec3 water=bed(p,tr,light);
    // Light transmitted through the thin forward edge of the wave.
    float crest=smoothstep(0.05,1.46,p.z);
    float backlit=pow(sat(dot(rd,sun)),3.0);
    float wall=sat(1.0-n.z);
    vec3 lit=vec3(0.004,0.43,0.49)*light*(0.24+1.2*backlit)*(0.36+0.74*crest+0.5*dot(n,sun));
    water=mix(water,deep*0.37+lit,sat(crest+wall*0.8));
    water+=vec3(0.004,0.035,0.030)*light;
    // A short path exiting the back of a thin lip lets daylight through.
    float thin=1.0-density(p+tr*0.52);
    water+=vec3(0.012,0.45,0.38)*thin*light*crest;
    float scatter=1.0-exp(-3.2*(air1+0.55*air2));
    water=mix(water,vec3(0.12,0.50,0.51)*(0.38+light*0.8),scatter);
    vec3 rgb=mix(water,reflection,fresnel);
    float spec=sat(dot(r,sun));
    rgb+=light*vec3(1.0,0.90,0.74)*(5.4*pow(spec,740.0)+0.28*pow(spec,75.0));
    // Break up the aeration field in coordinates travelling with the lip.
    vec3 q=frothCoord(p);
    float fine=turbulence(q*166.0);
    float cells=turbulence(q*35.0)*0.5+turbulence(q*74.0)*0.3+fine*0.2;
    float patchiness=turbulence(q*6.8)*0.52+turbulence(q*13.0)*0.23+cells*0.25;
    float froth=air*1.1+air1*0.51+wall*crest*0.13;
    float foam=smoothstep(0.05,0.71,froth+1.43*(patchiness-0.53)+0.62*(cells-0.5))
               *smoothstep(0.025,0.21,froth);
    float diffuse=sat(dot(n,sun)*0.68+0.5);
    vec3 white=vec3(0.17,0.31,0.44)+vec3(1.3,1.16,0.98)*light*diffuse;
    rgb=mix(rgb,white*(0.21+0.88*cells+0.65*fine),foam);
    // Average unresolved short waves near the horizon.
    rgb=mix(rgb,vec3(0.19,0.38,0.45),0.46*smoothstep(3.0,25.0,dist)*(1.0-crest));
    float haze=1.0-exp(-0.009*dist);
    return mix(rgb,atmosphere(vec3(rd.xy,0.0)),haze);
}

// View from below. Outside Snell's window the underside of the surface
// reflects the seabed. Inside the window a compressed sky shines through.
vec3 underside(vec3 p,vec3 rd,float dist) {
    vec3 n=waveNormal(p,dist,aeration(p));
    if(dot(n,rd)>0.0) n=-n;
    vec3 tr=refract(rd,n,1.333);
    vec3 bounce=bed(p,reflect(rd,n),vec3(0.78));
    if(dot(tr,tr)<0.1) return bounce;
    float c=-dot(n,rd), k=abs(dot(n,tr));
    float rs=(1.333*c-k)/(1.333*c+k);
    float rp=(c-1.333*k)/(c+1.333*k);
    return mix(atmosphere(tr)*1.36,bounce,0.5*(rs*rs+rp*rp));
}

// Small pockets of air scattered in moving YZ slices. Resolve the bright
// rim near the eye and fade it into the volume at subpixel sizes.
float pockets(vec3 eye,vec3 rd,float reach) {
    float dx=max(-rd.x,0.1);
    float origin=eye.x-2.65*U[0].z;
    float glow=0.0;
    for(int i=0;i<9;i++) {
        float layer=floor(origin*6.0)-float(i);
        float t=(origin-layer/6.0)/dx;
        if(t>reach) break;
        vec3 p=eye+rd*t;
        vec2 uv=(p.yz-vec2(0.04,0.38)*U[0].w)*31.0+layer*vec2(7.33,14.1);
        vec2 cell=floor(uv);
        vec2 center=vec2(noise(cell),noise(cell.yx+9.0));
        float size=0.023+0.113*pow(noise(cell+4.6),3.0);
        float pixel=31.0*t/U[0].y;
        vec2 q=fract(uv)-mix(vec2(0.17),vec2(0.83),center);
        float radius=length(q);
        float edge=1.0-smoothstep(0.0,pixel+size*0.39,abs(radius-size*0.8));
        float energy=sat(size/max(pixel,0.001))*smoothstep(0.075,0.28,t)*exp(-0.94*t);
        glow+=energy*edge*(0.27+1.36*max(q.y,0.0)/size);
    }
    return glow;
}

vec3 submerged(vec3 eye,vec3 rd,float dist) {
    float reach=min(6.0,dist);
    vec3 light=sunlight(eye);
    vec3 target=bed(eye,rd,light);
    if(dist<12.0) target=underside(eye+rd*dist,rd,dist);
    // Integrate successive layers of bubbles and light over the view ray.
    // Quadratic spacing retains fine detail right in front of the viewer.
    vec3 sum=vec3(0.0), trans=vec3(1.0);
    float t=0.0;
    for(int i=1;i<=12;i++) {
        float next=reach*float(i*i)/144.0;
        vec3 p=eye+rd*(0.5*(next+t));
        vec2 q=p.xy+vec2(0.63,-1.35)*p.z-vec2(4.4,0.0)*U[0].z;
        q+=wind(q).yz*0.21;
        float cloudy=noise(q*4.8)*0.54+noise(q*15.3)*0.3+noise(q*51.0)*0.16;
        float air=aeration(p)*smoothstep(0.27,0.75,cloudy);
        float flecks=turbulence(frothCoord(p)*117.0);
        float scatter=air*smoothstep(0.63,0.96,flecks);
        sum+=trans*scatter*vec3(1.1,1.6,1.9);
        vec2 shaft=p.xy-sun.xy*p.z/sun.z;
        float beam=caustics(shaft);
        vec3 lit=mix(light,vec3(1.0),sat(0.22+0.64*p.z));
        vec3 fog=deep*(0.38+0.84*lit*beam);
        vec3 foam=vec3(0.28,0.69,0.74)*lit*(0.36+cloudy+0.45*beam);
        vec3 source=mix(fog,foam,sat(air*3.8));
        vec3 through=exp(-(extinction+air*6.0)*(next-t));
        sum+=trans*(1.0-through)*source;
        trans*=through;
        t=next;
    }
    float glints=pockets(eye,rd,reach)*sat(U[3].y*2.0);
    return sum+trans*target+glints*vec3(0.44,0.82,0.92);
}

void main() {
    vec3 eye=U[1].xyz;
    float yaw=U[1].w,pitch=U[2].x,roll=U[2].z;
    vec3 f=vec3(cos(yaw)*cos(pitch),sin(yaw)*cos(pitch),sin(pitch));
    vec3 r=vec3(sin(yaw),-cos(yaw),0.0);
    vec2 uv=(2.0*gl_FragCoord.xy-U[0].xy)/U[0].y;
    uv=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*uv;
    // For a moment after surfacing, a draining sheet refracts the view.
    float wash=U[3].x*(1.0-smoothstep(-0.11,0.0,U[2].w));
    vec2 runoff=uv*0.49+vec2(0.0,1.15)*U[0].w;
    uv+=wash*(0.46*wind(runoff*2.7).yz+0.17*ripples(runoff).yz);
    vec3 rd=normalize(f+U[2].y*(uv.x*r+uv.y*cross(r,f)));
    // Test each ray just in front of the eye. The moving surface can then
    // divide the view as a crest washes over the observer.
    vec3 nearPoint=eye+rd*nearPlane;
    float d=density(nearPoint);
    float threshold=mix(0.5,0.16,smoothstep(0.05,0.35,aeration(nearPoint)));
    float edge=abs(d-threshold)/max(0.018,fwidth(d-threshold));
    bool under=d>threshold;
    float t=trace(eye,rd,under);
    vec3 rgb;
    if(under) rgb=submerged(eye,rd,t);
    else if(t<farPlane) rgb=above(eye+t*rd,rd,t);
    else rgb=atmosphere(rd);
    // Soften the narrow meniscus where the near plane cuts the surface.
    rgb=mix(vec3(0.22,0.48,0.51),rgb,smoothstep(0.0,1.45,edge));
    gl_FragDepth=under?0.0:t/(1.0+t);
    // Compress daylight highlights before display conversion.
    rgb=max(rgb-vec3(0.006,0.022,0.026),vec3(0.001));
    color=vec4(sqrt(rgb*(1.0+0.11*rgb)/(0.88+0.56*rgb)),1.0);
}
