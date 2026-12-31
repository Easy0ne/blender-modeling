// Azimuth is clockwise from geographic north. northYaw is the clockwise
// rotation from model +Y to geographic north, before Three's Z-up conversion.
export function directions(config,angle) {
  return config.directions[Math.round(((angle%360)+360)%360/45)%8]
}

export function lightModes(base,config,orientation) {
  const modes={...base}
  if(!orientation)return modes
  const {windowAzimuth,northYaw}=orientation
  for(const [key,offset] of Object.entries(config.positions)){
    const azimuth=((windowAzimuth+offset)%360+360)%360
    modes[key]={...base.day,name:directions(config,azimuth)+'光',web:config.web,watts:config.watts,
      sun:{azimuth,yaw:azimuth+northYaw,altitude:config.altitude,color:config.color,energy:config.energy}}
  }
  return modes
}

export function sunDirection({yaw,altitude}){
  const az=yaw*Math.PI/180,alt=altitude*Math.PI/180
  return [Math.sin(az)*Math.cos(alt), Math.sin(alt), -Math.cos(az)*Math.cos(alt)]
}

// An illustrative blend, not cloud cover or a measured illuminance. Keep
// azimuth and altitude fixed as the directional component fades out.
export function diffuseSun(preset,day,amount,altitude){
  if(!preset.sun)return preset
  const t=Math.min(1,Math.max(0,amount/100))
  const mix=(a,b)=>a+(b-a)*t
  return {...preset,soft:t,
    sun:{...preset.sun,altitude,energy:preset.sun.energy*(1-t)},
    watts:{...preset.watts,window:mix(preset.watts.window,day.watts.window)},
    web:{...preset.web,key:preset.web.key*(1-t),ambient:mix(preset.web.ambient,day.web.ambient),
      window:mix(preset.web.window,day.web.window)}}
}
