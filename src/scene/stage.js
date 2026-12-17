// Renderer, camera, post-processing chain, resize and WebGL context-loss handling.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Emitter } from "../core/events.js";

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBrightness: { value: 1 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.025 },
    uTime: { value: 0 },
    uSaturation: { value: 1.06 },
    uWarmth: { value: 0.0 },
    uFlash: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBrightness, uVignette, uGrain, uTime, uSaturation, uWarmth, uFlash;
    uniform vec2 uResolution;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb * uBrightness;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split toning: cool emerald shadows, warm champagne highlights
      c += vec3(-0.004, 0.006, 0.010) * (1.0 - smoothstep(0.0, 0.25, l));
      c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), smoothstep(0.35, 1.6, l) * (0.55 + uWarmth));
      c = mix(vec3(l), c, uSaturation);
      float d = distance(vUv, vec2(0.5)) * 1.25;
      c *= mix(1.0, 1.0 - uVignette, smoothstep(0.35, 1.0, d));
      c += (hash(vUv * uResolution + fract(uTime) * 91.7) - 0.5) * uGrain * (0.4 + l);
      c += vec3(1.0, 0.92, 0.8) * uFlash;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }
  `,
};

export class Stage extends Emitter {
  constructor(container, { tier, tierName }) {
    super();
    this.container = container;
    this.tier = tier;
    this.tierName = tierName;
    this.dprCap = tier.maxDpr;
    this.lost = false;

    this.renderer = new THREE.WebGLRenderer({
      antialias: tierName !== "low",
      powerPreference: "high-performance",
      alpha: false,
      stencil: false,
    });
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x02060a, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !!tier.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05121a, 0.0065);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1200);
    this.camera.position.set(0, 14, 60);

    // Values shared by every particle shader (point size needs the viewport height).
    this.shared = {
      uTime: { value: 0 },
      uPointScale: { value: 500 },
      uPixelRatio: { value: 1 },
    };

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.5, 0.78);
    const bloomSetSize = this.bloom.setSize.bind(this.bloom);
    // Bloom runs at reduced resolution for speed, but never so small that its
    // lowest mips turn into visible blocks (short side of the base ≥ ~360 px).
    this.bloom.setSize = (w, h) => {
      const k = Math.min(1, Math.max(this.tier.bloomScale, 360 / Math.max(1, Math.min(w, h))));
      bloomSetSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    };
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);
    window.visualViewport?.addEventListener("resize", this._onResize);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      this.emit("context-lost");
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.resize();
      this.emit("context-restored");
    });

    this.resize();
  }

  setDprCap(cap) {
    this.dprCap = cap;
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Portrait screens: widen the vertical FOV so the whole tree stays in frame.
    this.camera.fov = w / h < 0.8 ? 56 : w / h < 1.2 ? 46 : 40;
    this.camera.updateProjectionMatrix();
    this.shared.uPixelRatio.value = dpr;
    this.shared.uPointScale.value = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    this.grade.uniforms.uResolution.value.set(w * dpr, h * dpr);
    this.size = { w, h, dpr, aspect: w / h };
    this.emit("resize", this.size);
  }

  render(time) {
    if (this.lost) return;
    this.shared.uTime.value = time;
    this.grade.uniforms.uTime.value = time;
    this.renderer.info.reset(); // count the whole frame (scene, shadows, bloom), not just the last pass
    this.composer.render();
  }

  dispose() {
    window.removeEventListener("resize", this._onResize);
    window.visualViewport?.removeEventListener("resize", this._onResize);
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
        m.dispose();
      }
    });
    this.envTexture.dispose();
    this.composer.dispose?.();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
