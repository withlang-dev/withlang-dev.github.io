layout(location=0) in vec4 particle;
uniform vec4 U[16];
out float opacity;
void main() {
    vec2 dim=U[0].xy;
    vec3 rel=particle.xyz-U[1].xyz;
    float yaw=U[1].w, pitch=U[2].x;
    vec3 fwd=vec3(cos(yaw)*cos(pitch),sin(yaw)*cos(pitch),sin(pitch));
    vec3 right=vec3(sin(yaw),-cos(yaw),0.0);
    float d=dot(fwd,rel);
    float c=cos(U[2].z), s=sin(U[2].z);
    vec2 xy=mat2(c,-s,s,c)*vec2(dot(right,rel),dot(cross(right,fwd),rel));
    xy.x*=dim.y/dim.x;
    float depth=length(rel)/(length(rel)+1.0);
    gl_Position=vec4(xy/U[2].y,(2.0*depth-1.0)*d,d);
    gl_PointSize=clamp(0.019*dim.y*particle.w/max(d,0.5),1.0,7.0);
    opacity=particle.w*smoothstep(0.6,2.0,d);
}
