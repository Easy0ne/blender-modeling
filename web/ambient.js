import * as T from 'three'

// Contact shading runs only when the camera stops. Work in view space so
// millimetre radii are the same in plan, orbit and interior views.
export function contactShading(renderer, scene){
  const target=new T.WebGLRenderTarget(1,1,{samples:4,depthTexture:new T.DepthTexture(1,1)})
  target.texture.generateMipmaps=false
  const uniforms={
    picture:{value:target.texture},zbuf:{value:target.depthTexture},
    inv:{value:new T.Matrix4()},size:{value:new T.Vector2()},radius:{value:1},ortho:{value:false}
  }
  const material=new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec2 coord;
      void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }
    `,
    fragmentShader:`
      varying vec2 coord;
      uniform sampler2D picture,zbuf;
      uniform vec2 size;
      uniform mat4 inv;
      uniform float radius;
      uniform bool ortho;
      vec3 getPoint(vec2 uv) {
        float d=texture2D(zbuf,uv).x;
        vec4 v=inv*vec4(uv*2.-1., d*2.-1.,1.);
        return v.xyz/v.w;
      }
      vec3 tangent(vec3 p, vec2 offset) {
        vec3 a=getPoint(coord+offset)-p;
        vec3 b=p-getPoint(coord-offset);
        return abs(a.z)<abs(b.z)?a:b;
      }
      void main(){
        vec4 base=texture2D(picture,coord);
        vec3 p=getPoint(coord);
        if(base.a>.95 && p.z<0.){
          vec3 n=normalize(cross(tangent(p,vec2(1./size.x,0.)),tangent(p,vec2(0.,1./size.y))));
          float angle=6.2831853*fract(52.982*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
          float scale=clamp(radius/(ortho?1.:-p.z),4.,75.);
          float total=0.;
          for(int i=0;i<28;i++){
            float r=(.5+float(i))/28.;
            vec2 stepUV=vec2(cos(angle),sin(angle))*max(1.5,r*scale)/size;
            vec3 v=getPoint(coord+stepUV)-p;
            float d=max(length(v),.01);
            total+=max(0.,dot(n,v)/d-.06)*max(0.,1.-d/310.);
            angle+=2.39996;
          }
          base.rgb*=max(.29,1.-total*.124);
        }
        gl_FragColor=base;
        #include <colorspace_fragment>
      }
    `,
    depthWrite:false,depthTest:false
  })
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  const frame=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const screen=new T.Scene()
  screen.add(quad)
  return camera=>{
    const size=renderer.getDrawingBufferSize(uniforms.size.value)
    if(!size.x||!size.y||size.x*size.y>4600000)return
    target.setSize(size.x,size.y)
    uniforms.inv.value.copy(camera.projectionMatrixInverse)
    uniforms.radius.value=110*size.y*camera.projectionMatrix.elements[5]
    uniforms.ortho.value=!!camera.isOrthographicCamera
    try{
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
    }finally{
      renderer.setRenderTarget(null)
    }
    renderer.render(screen,frame)
  }
}
