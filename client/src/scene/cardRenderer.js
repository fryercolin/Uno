// Draws every card on screen with two instanced meshes: cards on the table (which cast shadows) and cards
// held up to the camera (which do not). One geometry, one atlas, two draw calls.
import {
  Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Vector2, Vector3, Vector4,
} from 'three';
import { BACK, COLUMNS } from './atlas.js';
import { CARD_H, CARD_W, createCardGeometry } from './cardGeometry.js';

const CAPACITY = 320;
const SCALE = new Vector3();

const VERTEX_HEAD = /* glsl */ `
attribute float side;
attribute vec4 aLook;   // face index, brightness, glow, layers in the pile
attribute vec3 aGlow;
uniform vec4 uGrid;     // cell pitch xy, face size zw
uniform vec2 uPad;
varying vec2 vCardUv;
varying vec2 vAtlasUv;
varying float vSide;
varying float vDepth;
varying vec4 vLook;
varying vec3 vGlow;
vec2 atlasUv(float cell, vec2 p) {
  vec2 corner = vec2(mod(cell, ${COLUMNS}.0), floor(cell / ${COLUMNS}.0)) * uGrid.xy + uPad;
  return vec2(corner.x + p.x * uGrid.z, 1.0 - corner.y - (1.0 - p.y) * uGrid.w);
}
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
bool isBack = side > 0.5 && side < 1.5;
vCardUv = isBack ? vec2(1.0 - uv.x, uv.y) : uv;
vAtlasUv = atlasUv(isBack ? ${BACK}.0 : aLook.x, vCardUv);
vSide = side;
vDepth = position.z / ${(0.03).toFixed(3)} + 0.5;
vLook = aLook;
vGlow = aGlow;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uAtlas;
uniform sampler2D uEffects;
uniform sampler2D uReflection; // the theme's surroundings, seen only in foil and holographic print
uniform vec3 uEdge;
uniform vec3 uPile;     // the gaps between cards seen from the side of a pile
uniform vec3 uFoilColor;
uniform vec4 uFinish;   // foil, holo, edge glow, self light
uniform vec3 uTone;     // exposure, brightest printed white, gain
uniform float uTime;
varying vec2 vCardUv;
varying vec2 vAtlasUv;
varying float vSide;
varying float vDepth;
varying vec4 vLook;
varying vec3 vGlow;
vec4 gFx = vec4(0.0);
float gRim = 0.0;

// Printed inks must keep their exact hue, so cards are lit in display space and then run through the
// inverse of three's ACES curve, which the renderer applies afterwards.
vec3 undoAces(vec3 c) {
  const mat3 fromDisplay = mat3(0.64304, 0.05927, 0.00596, 0.31119, 0.93144, 0.06393, 0.04578, 0.00929, 0.93012);
  const mat3 toScene = mat3(1.76474, -0.14703, -0.03634, -0.67578, 1.16025, -0.16244, -0.08896, -0.01322, 1.19877);
  vec3 y = fromDisplay * c;
  vec3 a = 1.0 - y * 0.983729;
  vec3 b = y * 0.4329510 - 0.0245786;
  vec3 v = (b + sqrt(b * b + 4.0 * a * (y * 0.238081 + 0.000090537))) / (2.0 * a);
  return max(toScene * v, 0.0) * 0.6 / uTone.x;
}
`;

const FRAGMENT_COLOR = /* glsl */ `
if (vSide > 1.5) {
  diffuseColor.rgb = uEdge;
  if (vLook.w > 1.5) {
    float line = abs(fract(vDepth * vLook.w) - 0.5) * 2.0;
    diffuseColor.rgb = mix(uPile, uEdge, smoothstep(0.1, 0.55, line));
  }
} else {
  diffuseColor.rgb = texture2D(uAtlas, vAtlasUv).rgb;
  gFx = texture2D(uEffects, vAtlasUv);
  vec2 half_ = vec2(${(CARD_W / 2).toFixed(3)}, ${(CARD_H / 2).toFixed(3)});
  vec2 q = abs(vCardUv - 0.5) * 2.0 * half_ - half_ + 0.085;
  float inside = -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.085);
  gRim = 1.0 - smoothstep(0.022, 0.05, inside);
}
`;

const FRAGMENT_FINISH = /* glsl */ `
#include <emissivemap_fragment>
{
  vec3 toEye = normalize(vViewPosition);
  float sweep = dot(normal.xy, vec2(5.0, 3.0)) + dot(toEye.xy, vec2(4.0, -3.0)) + (vCardUv.x * 0.6 + vCardUv.y) * 4.0;
  float foil = gFx.r * uFinish.x;
  float sheen = pow(0.5 + 0.5 * sin(sweep * 2.2 + uTime * 0.5), 3.0);
  // A slight bow, so that the reflection slides across a card instead of tinting all of it at once.
  vec3 bowed = normalize(normal + vec3((vCardUv - 0.5) * vec2(0.5, 0.7), 0.0));
  vec3 mirror = texture2D(uReflection, equirectUv(transformDirectionByInverseViewMatrix(reflect(-toEye, bowed), viewMatrix))).rgb;
  float gleam = dot(mirror, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, uFoilColor * (0.62 + 0.6 * sheen) + mirror * 0.7, foil);
  totalEmissiveRadiance += diffuseColor.rgb * (uFinish.w + foil * (0.2 + 0.5 * gleam));
  if (uFinish.y > 0.0 && vSide < 1.5) {
    vec3 spectrum = 0.5 + 0.5 * cos(6.2831 * (sweep * 0.16 + vec3(0.0, 0.33, 0.67)));
    float band = smoothstep(0.55, 1.0, sin(sweep * 1.4 + uTime * 0.6));
    totalEmissiveRadiance += (spectrum * band * 0.075 + mirror * 0.09) * uFinish.y;
  }
  if (vSide > 1.5 && vLook.w < 1.5) totalEmissiveRadiance += uEdge * uFinish.z;
}
`;

const FRAGMENT_OUTPUT = /* glsl */ `
{
  bool pile = vLook.w > 1.5;
  float bright = vLook.y;
  float grey = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
  vec3 ink = mix(vec3(grey), outgoingLight, mix(0.35, 1.0, clamp(bright, 0.0, 1.0))) * bright * uTone.z;
  outgoingLight = undoAces(min(ink, vec3(uTone.y)));
  outgoingLight += diffuseColor.rgb * gFx.g * uFinish.y * bright * 0.8;
  float rim = vSide > 1.5 ? (pile ? 0.12 : 1.0) : gRim;
  outgoingLight = mix(outgoingLight, vGlow, rim * min(vLook.z, 1.0));
}
#include <opaque_fragment>
`;

function createMaterial(uniforms) {
  const material = new MeshStandardMaterial({ roughness: 0.45 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
      .replace('#include <map_fragment>', FRAGMENT_COLOR)
      .replace('#include <emissivemap_fragment>', FRAGMENT_FINISH)
      .replace('#include <opaque_fragment>', FRAGMENT_OUTPUT);
  };
  return material;
}

export class CardRenderer {
  constructor(scene) {
    this.uniforms = {
      uAtlas: { value: null }, uEffects: { value: null }, uReflection: { value: null }, uGrid: { value: new Vector4() }, uPad: { value: new Vector2() },
      uEdge: { value: new Color() }, uPile: { value: new Color() }, uFoilColor: { value: new Color() }, uFinish: { value: new Vector4() },
      uTone: { value: new Vector3(1, 0.75, 1) }, uTime: { value: 0 },
    };
    this.geometry = createCardGeometry();
    this.table = this.#batch(true);
    this.held = this.#batch(false);
    this.batches = [this.table, this.held];
    this.held.mesh.matrixAutoUpdate = false;
    scene.add(this.table.mesh, this.held.mesh);
    this.ready = false;
    this.gain = 1;
    this.matrix = new Matrix4();
  }

  #batch(casts) {
    const geometry = this.geometry.clone();
    const look = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(DynamicDrawUsage);
    const glow = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aLook', look);
    geometry.setAttribute('aGlow', glow);
    const material = createMaterial(this.uniforms);
    const mesh = new InstancedMesh(geometry, material, CAPACITY);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = casts;
    mesh.receiveShadow = casts;
    mesh.count = 0;
    return { mesh, look, glow, material, count: 0 };
  }

  /** Uses a new atlas. The caller disposes the old one. */
  setAtlas(atlas) {
    const { material: finish, edge, pile } = atlas.skin;
    const u = this.uniforms;
    u.uAtlas.value = atlas.map;
    u.uEffects.value = atlas.fxMap;
    u.uGrid.value.fromArray(atlas.grid);
    u.uPad.value.fromArray(atlas.pad);
    u.uEdge.value.set(edge);
    u.uPile.value.set(pile);
    u.uFoilColor.value.set(finish.foilColor);
    u.uFinish.value.set(finish.foil, finish.holo, finish.edgeGlow, finish.selfLight);
    for (const { material } of this.batches) {
      material.roughness = finish.roughness;
      material.metalness = finish.metalness;
    }
    this.gain = finish.gain;
    this.uniforms.uTone.value.z = finish.gain;
    this.ready = true;
  }

  /**
   * Fits the cards to a theme: foil mirrors its surroundings, and brightness follows its exposure, keeping white
   * card stock just below its bloom threshold.
   */
  setTheme({ environment, exposure, bloom }) {
    this.uniforms.uReflection.value = environment ?? null;
    const bloomThreshold = bloom?.threshold ?? 1;
    const x = (Math.min(1, bloomThreshold) * 0.94 * exposure) / 0.6;
    const white = (x * (x + 0.0245786)) / (x * (0.983729 * x + 0.432951) + 0.238081);
    this.uniforms.uTone.value.set(exposure, white, this.gain);
  }

  /** Keeps the held cards fixed on screen while the real camera shakes, sways or travels. */
  lockHand(framed, camera) {
    const { mesh } = this.held;
    mesh.matrix.multiplyMatrices(camera.matrixWorld, framed.matrixWorldInverse);
    mesh.matrixWorldNeedsUpdate = true;
  }

  begin(time) {
    this.uniforms.uTime.value = time;
    for (const batch of this.batches) batch.count = 0;
  }

  /**
   * @param {{ position, quaternion, scale: number, thickness?: number, face: number, held: boolean,
   *   bright: number, glow: number, glowColor: Color, layers?: number }} card
   */
  draw(card) {
    const batch = card.held ? this.held : this.table;
    if (!this.ready || batch.count >= CAPACITY || card.scale <= 0.001) return;
    const i = batch.count++;
    SCALE.set(card.scale, card.scale, card.scale * (card.thickness ?? 1));
    batch.mesh.setMatrixAt(i, this.matrix.compose(card.position, card.quaternion, SCALE));
    batch.look.setXYZW(i, card.face, card.bright, card.glow, card.layers ?? 1);
    batch.glow.setXYZ(i, card.glowColor.r, card.glowColor.g, card.glowColor.b);
  }

  end() {
    for (const { mesh, look, glow, count } of this.batches) {
      mesh.count = count;
      mesh.visible = count > 0;
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [look, 4], [glow, 3]]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * size);
        attribute.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.geometry.dispose();
    for (const { mesh, material } of this.batches) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
      material.dispose();
    }
  }
}
