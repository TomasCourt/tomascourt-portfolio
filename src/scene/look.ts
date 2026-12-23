// AgX keeps highlights from burning, but on its own it looks washed out: its authors expect a look
// on top. This one goes inside three's own function, so the final pass on a computer and the
// materials that draw straight to the canvas on a phone share it.

import { ShaderChunk } from "three";

const SPOT = "// v = agxLook(v, look);";
const chunk = ShaderChunk.tonemapping_pars_fragment;
if (chunk.includes(SPOT)) {
  ShaderChunk.tonemapping_pars_fragment = chunk.replace(SPOT, /* glsl */ `
	color = pow( color, vec3( 1.42 ) );
	float agxLuma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	color = max( mix( vec3( agxLuma ), color, 1.42 ), vec3( 0.0 ) );
`);
}
