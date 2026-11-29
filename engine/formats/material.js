// Material classification for the map renderer: which texture is the albedo, which is the
// lightmap, which UV set each uses, and how the material blends. Facts vs hypotheses are
// recorded per material in `evidence` so the renderer and docs can show provenance.

const UV_BY_CHANNEL = { CHANNEL1: 'uv0', CHANNEL2: 'uv1' };

// textureInfo(name) -> { hasAlpha: bool, alphaUsed: bool|undefined } | null (optional)
export function classifyMaterial(model, materialIndex, textureInfo = () => null) {
  const mat = model.materials[materialIndex];
  if (!mat) return null;
  const fx = model.effects[mat.effect];
  const evidence = [];
  const tex = (slot) => {
    const s = fx.slots[slot];
    if (s?.kind !== 'texture' || !s.textures.length) return null;
    const t = s.textures[0];
    return { image: model.images[t.image].name, uvSet: UV_BY_CHANNEL[t.texcoord] ?? null, texcoord: t.texcoord };
  };
  const diffuse = tex('diffuse');
  const ambient = tex('ambient');
  const transparent = tex('transparent');

  let lightmap = null;
  if (ambient) {
    lightmap = ambient;
    evidence.push('fact: texture in ambient slot' + (ambient.texcoord ? ` (${ambient.texcoord})` : ''));
    if (/lightingmap|lightmap/i.test(ambient.image)) evidence.push('fact: lightmap image name');
  }
  if (diffuse && diffuse.uvSet === 'uv1') evidence.push('note: diffuse uses CHANNEL2');

  const names = [diffuse?.image, transparent?.image].filter(Boolean);
  const additiveName = names.some((n) => /(^|_)add(_|\.|\d|$)|_add/i.test(n));
  let alphaMode = 'opaque';
  if (transparent) {
    const info = textureInfo(transparent.image);
    if (info && info.hasAlpha === false) {
      alphaMode = 'additive';
      evidence.push('fact: transparent slot texture has no alpha channel', 'hypothesis: rendered additive');
    } else {
      alphaMode = 'blend';
      evidence.push('fact: transparent slot uses texture alpha' + (info ? '' : ' (texture header not checked)'));
    }
    if (transparent.image.toLowerCase() !== diffuse?.image?.toLowerCase()) evidence.push(`note: opacity image ${transparent.image} differs from albedo`);
  }
  if (additiveName) {
    evidence.push('hypothesis: "add" in texture name → additive');
    if (alphaMode === 'opaque' || mat.flag7 === 1) alphaMode = 'additive';
  }
  if (mat.flag7 === 1) evidence.push('hypothesis: material word 7 = 1 (76 materials, mostly additive textures)');
  if (fx.transparency < 1) evidence.push(`fact: transparency ${fx.transparency}`);

  const color = (slot) => (fx.slots[slot]?.kind === 'color' ? fx.slots[slot].rgba : null);
  return {
    name: mat.name, effect: fx.name, diffuse, lightmap, opacity: transparent, alphaMode,
    alphaTest: alphaMode === 'blend', // engine may choose test vs blend; both use the same alpha source
    transparency: fx.transparency, ambientColor: color('ambient'), diffuseColor: color('diffuse'),
    evidence,
  };
}

// GLSL ES 3.00 fragment snippet matching the classification (documented hypothesis:
// albedo * vertexColor * lightmap; the 2x lightmap scale is configurable, not verified).
export const MAP_FRAGMENT_GLSL = `#version 300 es
precision mediump float;
uniform sampler2D uAlbedo; uniform sampler2D uLightmap;
uniform bool uHasLightmap; uniform float uLightmapScale; uniform int uAlphaMode; // 0 opaque, 1 blend, 2 additive
uniform float uAlphaCutoff;
in vec2 vUv0; in vec2 vUv1; in vec4 vColor;
out vec4 outColor;
void main(){
  vec4 c = texture(uAlbedo, vUv0) * vColor;
  if (uHasLightmap) c.rgb *= texture(uLightmap, vUv1).rgb * uLightmapScale;
  if (uAlphaMode == 1 && c.a < uAlphaCutoff) discard;
  if (uAlphaMode == 0) c.a = 1.0;
  outColor = c;
}`;
