import {
  AbstractMesh,
  ArcRotateCamera,
  Color3,
  Color4,
  Constants,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  ImageProcessingConfiguration,
  Matrix,
  Mesh,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { SettingsStore, Quality } from '../core/settings';
import type { ZoneTheme } from '../content/zones';
import type { Vec2 } from '../types';
import { SharedAssets } from './textures';
import { Fx } from './fx';
import { SkinManager } from './skins';

export type CameraMode = 'follow' | 'orbit';

const FOLLOW_BETA = 0.74;
const BASE_ZOOM = 17.5;

export class RenderScene {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  readonly assets: SharedAssets;
  readonly fx: Fx;
  readonly skins: SkinManager;
  readonly canvas: HTMLCanvasElement;

  private readonly settings: SettingsStore;
  private hemi: HemisphericLight;
  private dir: DirectionalLight;
  private glowLayer: GlowLayer | null = null;
  private pipeline: DefaultRenderingPipeline | null = null;
  private shadowGen: ShadowGenerator | null = null;
  private lastQuality: Quality | null = null;

  private mode: CameraMode = 'follow';
  private camX = 0;
  private camZ = 0;
  private zoomRadius = BASE_ZOOM;
  private targetZoom = BASE_ZOOM;
  private orbitT = 0;
  private orbitX = 0;
  private orbitZ = 0;
  private shakeT = 0;
  private shakeAmp = 0;
  private frameCount = 0;
  private fpsAccum = 0;
  private fps = 60;
  private onFrame?: (dt: number) => void;
  private resizeHandler = () => {
    this.engine.resize();
  };

  constructor(canvas: HTMLCanvasElement, settings: SettingsStore) {
    this.canvas = canvas;
    this.settings = settings;
    this.engine = new Engine(
      canvas,
      true,
      {
        preserveDrawingBuffer: false,
        stencil: true,
        antialias: true,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      },
      false,
    );
    this.scene = new Scene(this.engine);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogEnabled = true;
    this.scene.autoClear = true;
    this.scene.skipPointerMovePicking = true;

    this.camera = new ArcRotateCamera('isocam', -Math.PI / 2, FOLLOW_BETA, BASE_ZOOM, new Vector3(0, 0, 0), this.scene);
    this.camera.fov = 0.72;
    this.camera.minZ = 0.5;
    this.camera.maxZ = 420;
    this.camera.lowerBetaLimit = FOLLOW_BETA;
    this.camera.upperBetaLimit = FOLLOW_BETA;

    this.hemi = new HemisphericLight('hemi', new Vector3(0.15, 1, 0.2), this.scene);
    this.hemi.intensity = 0.72;
    this.dir = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.3), this.scene);
    this.dir.intensity = 1.25;
    this.dir.shadowMinZ = 1;
    this.dir.shadowMaxZ = 90;

    this.assets = new SharedAssets(this.scene);
    this.fx = new Fx(this.scene, this.assets);
    this.skins = new SkinManager(this.scene);

    this.applyQuality(settings.value.quality);
    settings.onChange(() => {
      if (settings.value.quality !== this.lastQuality) this.applyQuality(settings.value.quality);
    });

    window.addEventListener('resize', this.resizeHandler);
  }

  start(loop: (dt: number) => void): void {
    this.onFrame = loop;
    let last = performance.now();
    this.engine.runRenderLoop(() => {
      const now = performance.now();
      const raw = (now - last) / 1000;
      last = now;
      const dt = Math.min(0.05, Math.max(0.0005, raw));
      this.fpsAccum += raw;
      this.frameCount++;
      if (this.fpsAccum >= 0.5) {
        this.fps = this.frameCount / this.fpsAccum;
        this.frameCount = 0;
        this.fpsAccum = 0;
      }
      this.onFrame?.(dt);
      this.scene.render();
    });
  }

  getFps(): number {
    return this.fps;
  }

  private applyQuality(q: Quality): void {
    this.lastQuality = q;
    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') {
      this.engine.setHardwareScalingLevel(1.35);
      this.disposePipeline();
      if (this.shadowGen) {
        this.shadowGen.dispose();
        this.shadowGen = null;
      }
      if (this.glowLayer) {
        this.glowLayer.dispose();
        this.glowLayer = null;
      }
    } else {
      this.engine.setHardwareScalingLevel(q === 'high' ? 1 / Math.min(dpr, 2) : Math.min(1, 1 / dpr));
      const blur = q === 'high' ? 48 : 32;
      if (!this.glowLayer) {
        this.glowLayer = new GlowLayer('glow', this.scene, {
          blurKernelSize: blur,
          mainTextureFixedSize: q === 'high' ? 512 : 256,
        });
      }
      this.glowLayer.intensity = q === 'high' ? 0.42 : 0.38;
      this.applyShadows(q);
      this.buildPipeline(q);
    }
    this.engine.resize();
  }

  private applyShadows(q: Quality): void {
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
    }
    if (q === 'low') return;
    try {
      const size = q === 'high' ? 2048 : 1024;
      const sg = new ShadowGenerator(size, this.dir);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = q === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
      sg.bias = 0.0025;
      sg.normalBias = 0.02;
      sg.setDarkness(0.32);
      this.shadowGen = sg;
      for (const mesh of this.scene.meshes) {
        const meta = mesh.metadata as { castShadow?: boolean; noShadow?: boolean } | null;
        if (meta && meta.castShadow && !meta.noShadow) sg.addShadowCaster(mesh, false);
      }
    } catch (err) {
      console.warn('[render] shadows disabled', err);
      this.shadowGen = null;
    }
  }

  /**
   * Помечает меши-потомки как источники теней и добавляет их в ShadowGenerator.
   * Аддитивные/светящиеся материалы и плоскости-тени автоматически пропускаются.
   */
  registerShadowCaster(root: Mesh | TransformNode): void {
    const meshes: AbstractMesh[] = root instanceof AbstractMesh ? [root, ...root.getChildMeshes(false)] : root.getChildMeshes(false);
    for (const mesh of meshes) {
      if (!(mesh instanceof AbstractMesh)) continue;
      const meta = (mesh.metadata ?? {}) as { castShadow?: boolean; noShadow?: boolean };
      if (meta.noShadow) continue;
      const mat = mesh.material as StandardMaterial | null;
      if (mat && (mat.disableLighting || mat.alphaMode === Constants.ALPHA_ADD)) {
        mesh.receiveShadows = false;
        continue;
      }
      mesh.metadata = { ...meta, castShadow: true };
      mesh.receiveShadows = true;
      this.shadowGen?.addShadowCaster(mesh, false);
    }
  }

  registerShadowReceiver(mesh: AbstractMesh): void {
    mesh.receiveShadows = true;
  }

  private disposePipeline(): void {
    if (this.pipeline) {
      this.pipeline.dispose();
      this.pipeline = null;
    }
  }

  private buildPipeline(q: Quality): void {
    this.disposePipeline();
    try {
      const pipeline = new DefaultRenderingPipeline('pipeline', q === 'high', this.scene, [this.camera]);
      pipeline.fxaaEnabled = true;
      pipeline.imageProcessingEnabled = true;
      pipeline.imageProcessing.toneMappingEnabled = true;
      pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      pipeline.imageProcessing.exposure = 1.2;
      pipeline.imageProcessing.contrast = 1.12;
      pipeline.imageProcessing.vignetteEnabled = true;
      pipeline.imageProcessing.vignetteWeight = 1.05;
      pipeline.imageProcessing.vignetteStretch = 0.5;
      pipeline.imageProcessing.vignetteColor = new Color4(0.02, 0.0, 0.04, 0);
      if (q === 'high') {
        pipeline.bloomEnabled = true;
        pipeline.bloomThreshold = 0.86;
        pipeline.bloomWeight = 0.13;
        pipeline.bloomKernel = 40;
        pipeline.bloomScale = 0.42;
        pipeline.grainEnabled = true;
        pipeline.grain.intensity = 6;
        pipeline.grain.animated = true;
        pipeline.chromaticAberrationEnabled = true;
        pipeline.chromaticAberration.aberrationAmount = 3;
        pipeline.chromaticAberration.radialIntensity = 0.35;
      }
      this.pipeline = pipeline;
    } catch (err) {
      console.warn('[render] pipeline disabled', err);
      this.pipeline = null;
    }
  }

  applyTheme(theme: ZoneTheme): void {
    const clear = Color3.FromHexString(theme.fogColor);
    this.scene.clearColor = new Color4(clear.r, clear.g, clear.b, 1);
    this.scene.fogColor = Color3.FromHexString(theme.fogColor);
    this.scene.fogDensity = theme.fogDensity;
    this.hemi.diffuse = Color3.FromHexString(theme.hemiColor);
    this.hemi.groundColor = Color3.FromHexString(theme.hemiGround);
    this.hemi.intensity = theme.hemiIntensity * 1.28;
    this.dir.diffuse = Color3.FromHexString(theme.dirColor);
    this.dir.direction = new Vector3(theme.dirDir[0], theme.dirDir[1], theme.dirDir[2]).normalize();
    this.dir.intensity = theme.dirIntensity * 1.12;
    this.scene.ambientColor = Color3.FromHexString(theme.ambient);
  }

  setCameraMode(mode: CameraMode, orbitX = 0, orbitZ = 0): void {
    this.mode = mode;
    this.orbitX = orbitX;
    this.orbitZ = orbitZ;
    this.orbitT = 0;
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = mode === 'orbit' ? 0.82 : FOLLOW_BETA;
    this.camera.radius = mode === 'orbit' ? 20 : this.zoomRadius;
    if (mode === 'follow') this.zoomRadius = this.targetZoom;
  }

  snapCamera(x: number, z: number): void {
    this.camX = x;
    this.camZ = z;
  }

  setZoom(delta: number): void {
    this.targetZoom = Math.max(11.5, Math.min(28, this.targetZoom + delta));
  }

  setZoomAbsolute(zoom: number): void {
    this.targetZoom = Math.max(11.5, Math.min(28, zoom));
  }

  addShake(amount: number): void {
    if (!this.settings.value.screenShake) return;
    const prev = this.shakeT > 0 ? this.shakeAmp * (this.shakeT / 0.28) : 0;
    this.shakeAmp = Math.min(1.6, Math.max(prev, amount * 0.05));
    this.shakeT = 0.28;
  }

  updateCamera(dt: number, x: number, z: number, lookX = 0, lookZ = 0): void {
    const cam = this.camera;
    if (this.mode === 'orbit') {
      this.orbitT += dt;
      const k = 1 - Math.exp(-dt * 2.5);
      this.camX += (this.orbitX - this.camX) * k;
      this.camZ += (this.orbitZ - this.camZ) * k;
      cam.target.set(this.camX, 0.6, this.camZ);
      cam.alpha = -Math.PI / 2 + Math.sin(this.orbitT * 0.16) * 0.5;
      cam.beta = 0.82 + Math.sin(this.orbitT * 0.11) * 0.035;
      cam.radius = 21.5 + Math.sin(this.orbitT * 0.19) * 1.6;
      cam.fov = 0.72;
      return;
    }
    const k = 1 - Math.exp(-dt * 8);
    this.camX += (x - this.camX) * k;
    this.camZ += (z - this.camZ) * k;
    this.zoomRadius += (this.targetZoom - this.zoomRadius) * (1 - Math.exp(-dt * 6));
    let sx = 0;
    let sz = 0;
    let sr = 0;
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      const amp = this.shakeAmp * (this.shakeT / 0.28);
      sx = (Math.random() * 2 - 1) * amp;
      sz = (Math.random() * 2 - 1) * amp;
      sr = (Math.random() * 2 - 1) * amp * 0.8;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    cam.alpha = -Math.PI / 2;
    cam.beta = FOLLOW_BETA;
    cam.radius = this.zoomRadius + sr;
    cam.target.set(this.camX + lookX + sx, 0, this.camZ + lookZ + sz);
    cam.fov = 0.72;
  }

  screenToGround(clientX: number, clientY: number): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    // createPickingRay принимает координаты в CSS-пикселях холста и сам
    // учитывает аппаратное масштабирование движка.
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const ray = this.scene.createPickingRay(px, py, Matrix.Identity(), this.camera);
    if (Math.abs(ray.direction.y) < 1e-5) return null;
    const t = -ray.origin.y / ray.direction.y;
    if (t <= 0 || t > 600) return null;
    return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
  }

  worldToScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const w = this.engine.getRenderWidth();
    const h = this.engine.getRenderHeight();
    const p = Vector3.Project(
      new Vector3(x, y, z),
      Matrix.IdentityReadOnly,
      this.scene.getTransformMatrix(),
      this.camera.viewport.toGlobal(w, h),
    );
    const rect = this.canvas.getBoundingClientRect();
    const sx = rect.left + (p.x / w) * rect.width;
    const sy = rect.top + (p.y / h) * rect.height;
      return { x: sx, y: sy, visible: p.z > 0 && p.z < 1 && sx > 2 && sx < rect.width - 2 && sy > 2 && sy < rect.height - 2 };
  }

  dispose(): void {
    window.removeEventListener('resize', this.resizeHandler);
    this.disposePipeline();
    this.shadowGen?.dispose();
    this.shadowGen = null;
    this.glowLayer?.dispose();
    this.fx.clear();
    this.skins.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
