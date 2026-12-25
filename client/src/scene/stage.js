// Renderer, post-processing and the current theme. Themes are swapped behind a cross-fade from the last frame.
import {
  ACESFilmicToneMapping, FramebufferTexture, HalfFloatType, PCFShadowMap, Scene, ShaderMaterial, Vector2, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { THEMES } from './themes/index.js';

/** Pixel ratio cap, and a cap on total pixels so large windows on small GPUs stay smooth. */
const QUALITY = {
  low: { ratio: 1.5, pixels: 1.4e6, bloom: false, samples: 0 },
  medium: { ratio: 2, pixels: 2.6e6, bloom: true, bloomScale: 0.5, samples: 2 },
  high: { ratio: 2.5, pixels: 5.2e6, bloom: true, bloomScale: 1, samples: 4 },
};
const FADE_SECONDS = 0.45;

export class Stage {
  constructor({ canvas, camera, quality }) {
    this.canvas = canvas;
    this.camera = camera;
    this.quality = quality;
    this.scene = new Scene();
    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.info.autoReset = false;
    this.renderer = renderer;
    this.theme = null;
    this.width = this.height = 1;
    this.frame = 0;

    this.fade = 0;
    this.fadeQuad = new FullScreenQuad(new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uLast: { value: null }, uOpacity: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D uLast; uniform float uOpacity; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uLast, vUv).rgb, uOpacity); }',
    }));
  }

  // ---------------------------------------------------------------- theme

  buildTheme(themeId, quality = this.quality) {
    return THEMES[themeId].build({ quality });
  }

  /** Compiles a theme's shaders ahead of the swap. */
  async warm(theme) {
    const scene = new Scene();
    scene.add(theme.group);
    scene.background = theme.background;
    scene.fog = theme.fog;
    try {
      await this.renderer.compileAsync(scene, this.camera);
    } catch { /* it will compile on first use instead */ }
    scene.clear();
  }

  useTheme(theme) {
    this.#dropTheme();
    this.theme = theme;
    this.scene.add(theme.group);
    this.scene.background = theme.background;
    this.scene.fog = theme.fog;
    this.renderer.toneMappingExposure = theme.exposure;
    this.applyBloom();
  }

  #dropTheme() {
    if (!this.theme) return;
    this.theme.group.removeFromParent();
    this.theme.group.traverse((node) => { if (node.isLight) node.dispose(); });
    this.theme.dispose();
    this.theme = null;
  }

  // ---------------------------------------------------------------- quality and size

  get settings() { return QUALITY[this.quality]; }

  setQuality(quality) {
    this.quality = quality;
    this.resize(this.width, this.height);
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const { ratio, pixels } = this.settings;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, ratio, Math.sqrt(pixels / (this.width * this.height)));
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.#endFade();
    this.#buildComposer();
  }

  #buildComposer() {
    this.#dropComposer();
    const { bloom, bloomScale, samples } = this.settings;
    if (!bloom) return;
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples });
    this.composer = new EffectComposer(this.renderer, target);
    this.bloom = new UnrealBloomPass(new Vector2(size.x * bloomScale, size.y * bloomScale), 0, 0, 1);
    const setSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => setSize(Math.round(w * bloomScale), Math.round(h * bloomScale));
    this.output = new OutputPass();
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.applyBloom();
  }

  #dropComposer() {
    if (!this.composer) return;
    this.bloom.dispose();
    this.output.dispose();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.dispose();
    this.composer = this.bloom = this.output = null;
  }

  applyBloom() {
    if (!this.bloom || !this.theme) return;
    const { strength, radius, threshold } = this.theme.bloom ?? { strength: 0, radius: 0, threshold: 1 };
    Object.assign(this.bloom, { strength, radius, threshold, enabled: strength > 0 });
  }

  // ---------------------------------------------------------------- drawing

  /** Keeps the frame just drawn on screen and fades it out over what follows. */
  holdFrame() {
    this.#endFade();
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    this.lastFrame = new FramebufferTexture(size.x, size.y);
    this.render(0);
    this.renderer.copyFramebufferToTexture(this.lastFrame);
    this.fadeQuad.material.uniforms.uLast.value = this.lastFrame;
    this.fade = 1;
  }

  #endFade() {
    this.fade = 0;
    this.lastFrame?.dispose();
    this.lastFrame = null;
  }

  render(dt) {
    const { renderer, scene, camera } = this;
    renderer.info.reset();
    // On low quality the shadow map refreshes every third frame, which halves the geometry work.
    renderer.shadowMap.autoUpdate = this.quality !== 'low';
    if (this.frame++ % 3 === 0) renderer.shadowMap.needsUpdate = true;
    if (this.composer) this.composer.render(dt);
    else renderer.render(scene, camera);
    if (this.fade <= 0) return;
    this.fade -= dt / FADE_SECONDS;
    if (this.fade <= 0) return this.#endFade();
    this.fadeQuad.material.uniforms.uOpacity.value = this.fade * this.fade * (3 - 2 * this.fade);
    renderer.autoClear = false;
    this.fadeQuad.render(renderer);
    renderer.autoClear = true;
  }

  /**
   * Lets go of everything on the GPU while the context is gone, because it cannot be freed once a new one is
   * back. Geometry, materials and textures upload themselves again when next drawn.
   */
  suspend() {
    this.#endFade();
    this.#dropComposer();
    this.scene.traverse((node) => {
      node.geometry?.dispose();
      if (node.isInstancedMesh) node.dispose();
      if (node.isLight && node.shadow?.map) {
        node.shadow.map.dispose();
        node.shadow.map = null;
      }
      for (const material of [node.material ?? []].flat()) {
        const uniforms = Object.values(material.uniforms ?? {}).map((uniform) => uniform.value);
        for (const value of [...Object.values(material), ...uniforms]) if (value?.isTexture) value.dispose();
        material.dispose();
      }
    });
    for (const value of [this.theme?.background, this.theme?.environment]) if (value?.isTexture) value.dispose();
  }

  restore() {
    this.resize(this.width, this.height);
  }

  dispose() {
    this.#endFade();
    this.#dropComposer();
    this.#dropTheme();
    this.fadeQuad.material.dispose();
    this.fadeQuad.dispose();
    this.renderer.dispose();
  }
}
