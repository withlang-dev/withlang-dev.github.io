in float opacity;
out vec4 color;
void main() {
    float a=1.0-smoothstep(0.02,0.26,dot(gl_PointCoord-0.5,gl_PointCoord-0.5));
    color=vec4(0.96,0.99,1.0,a*opacity*0.82);
}
