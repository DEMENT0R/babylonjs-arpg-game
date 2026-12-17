import '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
  Color3,
  InstantiatedEntries,
  LoadAssetContainerAsync,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
} from '@babylonjs/core';
import type { ClassId } from '../types';
import type { ClassPalette } from '../content/classes';
import { THEMES, themeIdForDepth, type PropKind, type ThemeId, type ZoneTheme } from '../content/zones';
import {
  ANIMATION_KEYS,
  BUILTIN_NEON_SKIN,
  DEFAULT_SKIN_ID,
  countManifestModels,
  mergeModelRef,
  resolveCharacterRef,
  type CharacterAnimationKey,
  type SkinManifest,
  type SkinMaterialRule,
  type SkinModelRef,
  type SkinRuntimeInfo,
  type SkinSource,
} from '../content/skins';
import type { CharacterStyle } from './characters';

export type LitMaterial = StandardMaterial | PBRMaterial;

export interface CharacterVisual {
  materials: LitMaterial[];
  flashMats: { mat: LitMaterial; base: Color3 }[];
  pulseMats: { mat: LitMaterial; base: Color3; amp: number; speed: number; phase: number }[];
  animations: Partial<Record<CharacterAnimationKey, AnimationGroup>>;
  height: number;
  dispose(): void;
}

export interface PropVisual {
  root: TransformNode;
  materials: LitMaterial[];
  dispose(): void;
}

export interface CharacterVisualOpts {
  skinKey?: string;
  style: CharacterStyle;
  palette: ClassPalette;
  weaponColor?: string;
  name: string;
}

export interface ThemeIndexFile {
  themes: string[];
}

const CHAR_ROLE: Record<string, { paletteKey?: keyof ClassPalette; emissive: number; metallic?: number; roughness?: number }> = {
  C_Body: { paletteKey: 'body', emissive: 0.14 },
  C_Dark: { paletteKey: 'bodyDark', emissive: 0.08 },
  C_Accent: { paletteKey: 'accent', emissive: 2.1 },
  C_Skin: { paletteKey: 'skin', emissive: 0.12 },
  C_Metal: { paletteKey: 'metal', emissive: 0.06, metallic: 0.82, roughness: 0.36 },
  C_Eye: { paletteKey: 'eye', emissive: 3.2 },
  C_Cloak: { paletteKey: 'cloak', emissive: 0.1 },
  C_Weapon: { emissive: 0.35, metallic: 0.85, roughness: 0.3 },
};

const PROP_ROLE: Record<string, { color?: string; emissive: number; metallic?: number; roughness?: number }> = {
  P_Glow: { emissive: 2.0 },
  P_Accent: { emissive: 2.0 },
  P_Light: { color: '#ffd59a', emissive: 2.6 },
  P_Metal: { emissive: 0.05, metallic: 0.72, roughness: 0.42 },
  P_DarkMetal: { emissive: 0.04, metallic: 0.65, roughness: 0.5 },
  P_Glass: { emissive: 0.55, roughness: 0.15 },
};

function docUrl(path: string): string {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  return new URL(path, base).href;
}

function materialBaseName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && /^\d+$/.test(name.slice(dot + 1)) ? name.slice(0, dot) : name;
}

/**
 * Применяет цвет/свечение материала. Входные Color3 — в sRGB (как в палитрах игры);
 * для PBR-материалов переводим в линейное пространство, иначе GLB-модели выглядят пересвеченными.
 */
function applyMaterial(
  mat: LitMaterial,
  opts: { color?: Color3; emissive?: Color3; emissiveStrength?: number; metallic?: number; roughness?: number; alpha?: number },
): void {
  if (mat instanceof PBRMaterial) {
    const linear = opts.color?.toLinearSpace();
    if (linear) mat.albedoColor = linear;
    if (opts.metallic !== undefined) mat.metallic = opts.metallic;
    if (opts.roughness !== undefined) mat.roughness = opts.roughness;
    if (opts.emissive) {
      mat.emissiveColor = opts.emissive.toLinearSpace().scale(opts.emissiveStrength ?? 1);
      mat.emissiveIntensity = 1;
    } else if (linear && opts.emissiveStrength !== undefined) {
      mat.emissiveColor = linear.scale(opts.emissiveStrength);
      mat.emissiveIntensity = 1;
    }
    if (opts.alpha !== undefined) {
      mat.alpha = opts.alpha;
      if (opts.alpha < 1) mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    }
  } else {
    const color = opts.color;
    const emissive = opts.emissive ?? (color && opts.emissiveStrength !== undefined ? color.scale(opts.emissiveStrength) : undefined);
    if (color) {
      mat.diffuseColor = color.scale(0.85);
      mat.specularColor = (opts.metallic ?? 0) > 0.3 ? new Color3(0.55, 0.57, 0.64) : new Color3(0.12, 0.12, 0.16);
      mat.specularPower = (opts.roughness ?? 0.6) < 0.4 ? 48 : 24;
    }
    if (emissive) mat.emissiveColor = emissive;
    if (opts.alpha !== undefined) mat.alpha = opts.alpha;
  }
}

function applyMaterialRule(mat: LitMaterial, rule: SkinMaterialRule): void {
  const color = rule.color ? Color3.FromHexString(rule.color) : undefined;
  const emissive = rule.emissive ? Color3.FromHexString(rule.emissive) : undefined;
  applyMaterial(mat, {
    color,
    emissive,
    emissiveStrength: rule.emissiveStrength,
    metallic: rule.metallic,
    roughness: rule.roughness,
  });
  // Если правило задаёт только emissive, базовый цвет не меняем — applyMaterial это уже учёл.
}

function parseManifest(raw: unknown, fallbackId: string): SkinManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : fallbackId;
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) return null;
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : id;
  const source: SkinSource = r.source === 'models' ? 'models' : 'procedural';
  const out: SkinManifest = {
    id,
    name,
    description: typeof r.description === 'string' ? r.description : '',
    version: typeof r.version === 'string' ? r.version : '1.0.0',
    author: typeof r.author === 'string' ? r.author : undefined,
    source,
    preview: r.preview && typeof r.preview === 'object' ? (r.preview as SkinManifest['preview']) : undefined,
    ui: r.ui && typeof r.ui === 'object' ? (r.ui as SkinManifest['ui']) : undefined,
    palettes: r.palettes && typeof r.palettes === 'object' ? (r.palettes as SkinManifest['palettes']) : undefined,
    zones: r.zones && typeof r.zones === 'object' ? (r.zones as SkinManifest['zones']) : undefined,
    portalColors: r.portalColors && typeof r.portalColors === 'object' ? (r.portalColors as SkinManifest['portalColors']) : undefined,
    models: r.models && typeof r.models === 'object' ? (r.models as SkinManifest['models']) : {},
    characters: r.characters && typeof r.characters === 'object' ? (r.characters as SkinManifest['characters']) : {},
    props: r.props && typeof r.props === 'object' ? (r.props as SkinManifest['props']) : {},
  };
  out.preview = {
    accent: typeof out.preview?.accent === 'string' ? out.preview.accent : '#c9a45c',
    background: typeof out.preview?.background === 'string' ? out.preview.background : '#0b0d13',
  };
  return out;
}

export class SkinManager {
  readonly scene: Scene;
  private readonly manifests = new Map<string, SkinManifest>();
  private readonly bases = new Map<string, string>();
  private readonly order: string[] = [];
  private readonly containers = new Map<string, AssetContainer>();
  private readonly failed = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private active: SkinManifest = BUILTIN_NEON_SKIN;
  private appliedVars: string[] = [];
  private initialized = false;
  private activateSeq = 0;

  constructor(scene: Scene) {
    this.scene = scene;
    this.registerManifest(BUILTIN_NEON_SKIN, docUrl('themes/neon/'));
  }

  get activeManifest(): SkinManifest {
    return this.active;
  }

  get activeId(): string {
    return this.active.id;
  }

  private registerManifest(manifest: SkinManifest, baseUrl: string): void {
    if (!this.manifests.has(manifest.id)) this.order.push(manifest.id);
    this.manifests.set(manifest.id, manifest);
    this.bases.set(manifest.id, baseUrl);
  }

  /** Загружает индекс тем и манифесты из public/themes. При ошибке остаётся встроенная тема. */
  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      const indexPath = docUrl('themes/index.json');
      const res = await fetch(indexPath);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const index = (await res.json()) as Partial<ThemeIndexFile>;
      const list = Array.isArray(index.themes) ? index.themes : [];
      const results = await Promise.all(
        list.map(async (entry) => {
          if (typeof entry !== 'string' || !entry) return null;
          const id = entry.replace(/^\/+|\/+$/g, '');
          const manifestPath = docUrl(`themes/${id}/theme.json`);
          try {
            const r = await fetch(manifestPath);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const manifest = parseManifest(await r.json(), id);
            if (!manifest) throw new Error('invalid manifest');
            return { manifest, base: new URL('./', manifestPath).href };
          } catch (err) {
            console.warn(`[skins] не удалось загрузить тему «${id}»`, err);
            return null;
          }
        }),
      );
      for (const item of results) {
        if (!item) continue;
        // Встроенный procedural-манифест важнее, если внешний не смог объявить модели.
        if (item.manifest.id === BUILTIN_NEON_SKIN.id && item.manifest.source === 'procedural') {
          this.registerManifest({ ...BUILTIN_NEON_SKIN, ...item.manifest }, item.base);
          continue;
        }
        this.registerManifest(item.manifest, item.base);
      }
    } catch (err) {
      console.warn('[skins] индекс тем недоступен, используется встроенная тема', err);
    }
  }

  list(): SkinRuntimeInfo[] {
    return this.order.map((id) => {
      const m = this.manifests.get(id)!;
      return {
        id: m.id,
        name: m.name,
        description: m.description,
        version: m.version,
        author: m.author,
        source: m.source,
        preview: m.preview ?? { accent: '#c9a45c', background: '#0b0d13' },
        modelCount: countManifestModels(m),
        loaded: m.source === 'procedural' || this.requiredUrls(m).every((u) => this.containers.has(u)),
      };
    });
  }

  private resolveRef(manifest: SkinManifest, ref: SkinModelRef): { ref: SkinModelRef; url: string } | null {
    let merged = ref;
    if (ref.model) {
      const baseRef = manifest.models?.[ref.model];
      if (!baseRef) return null;
      merged = mergeModelRef(baseRef, ref);
    }
    if (!merged.url) return null;
    const base = this.bases.get(manifest.id) ?? docUrl('themes/neon/');
    const url = /^(https?:|data:|blob:)/i.test(merged.url) ? merged.url : new URL(merged.url, base).href;
    return { ref: merged, url };
  }

  private requiredUrls(manifest: SkinManifest): string[] {
    const urls = new Set<string>();
    const add = (ref: SkinModelRef | undefined) => {
      if (!ref) return;
      const resolved = this.resolveRef(manifest, ref);
      if (resolved) urls.add(resolved.url);
    };
    for (const ref of Object.values(manifest.characters?.classes ?? {})) add(ref);
    for (const ref of Object.values(manifest.characters?.enemies ?? {})) add(ref);
    for (const ref of Object.values(manifest.characters?.npcs ?? {})) add(ref);
    for (const ref of Object.values(manifest.characters?.styles ?? {})) add(ref);
    for (const ref of Object.values(manifest.props ?? {})) add(ref);
    return [...urls];
  }

  private loadContainer(url: string): Promise<void> {
    if (this.containers.has(url) || this.failed.has(url)) return Promise.resolve();
    const pending = this.loading.get(url);
    if (pending) return pending;
    const job = (async () => {
      try {
        const container = await LoadAssetContainerAsync(url, this.scene, { pluginExtension: '.glb' });
        // Контейнеры живут вне сцены до инстанцирования.
        this.containers.set(url, container);
      } catch (err) {
        this.failed.add(url);
        console.warn(`[skins] модель не загружена: ${url}`, err);
      } finally {
        this.loading.delete(url);
      }
    })();
    this.loading.set(url, job);
    return job;
  }

  async preload(manifest: SkinManifest): Promise<void> {
    const urls = this.requiredUrls(manifest);
    await Promise.all(urls.map((u) => this.loadContainer(u)));
  }

  /** Загружает все GLB активной темы и применяет её CSS-переменные. */
  async activate(id: string): Promise<SkinManifest> {
    const seq = ++this.activateSeq;
    const target = this.manifests.get(id) ?? this.manifests.get(DEFAULT_SKIN_ID) ?? BUILTIN_NEON_SKIN;
    if (target.source === 'models') await this.preload(target);
    // Пока грузились модели, пользователь мог выбрать другую тему.
    if (seq !== this.activateSeq) return this.active;
    this.active = target;
    this.applyCss(target);
    return target;
  }

  private applyCss(manifest: SkinManifest): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    for (const key of this.appliedVars) root.style.removeProperty(key);
    this.appliedVars = [];
    root.dataset.skin = manifest.id;
    document.title = manifest.ui?.documentTitle ?? `РАЗЛОМ — ${manifest.name}`;
    const vars = manifest.ui?.vars ?? {};
    for (const [key, value] of Object.entries(vars)) {
      if (!key.startsWith('--') || typeof value !== 'string') continue;
      root.style.setProperty(key, value);
      this.appliedVars.push(key);
    }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta && manifest.preview?.background) meta.content = manifest.preview.background;
  }

  // ─────────────────────────── Палитры и зоны ───────────────────────────

  paletteForClass(id: ClassId, base: ClassPalette): ClassPalette {
    return { ...base, ...(this.active.palettes?.classes?.[id] ?? {}) };
  }

  paletteForEnemy(id: string, base: ClassPalette): ClassPalette {
    return { ...base, ...(this.active.palettes?.enemies?.[id] ?? {}) };
  }

  paletteForNpc(id: string, base: ClassPalette): ClassPalette {
    return { ...base, ...(this.active.palettes?.npcs?.[id] ?? {}) };
  }

  zoneTheme(id: ThemeId): ZoneTheme {
    const base = THEMES[id];
    const override = this.active.zones?.[id];
    if (!override) return base;
    return { ...base, ...override, id: base.id };
  }

  themeForDepth(depth: number): ZoneTheme {
    return this.zoneTheme(themeIdForDepth(depth));
  }

  portalColor(kind: 'rift' | 'exit'): string {
    return (kind === 'rift' ? this.active.portalColors?.rift : this.active.portalColors?.exit) ?? (kind === 'rift' ? '#b56bff' : '#5cffb0');
  }

  // ─────────────────────────── Инстанцирование моделей ───────────────────────────

  private instantiate(url: string, parent: TransformNode): { entries: InstantiatedEntries; root: TransformNode } | null {
    const container = this.containers.get(url);
    if (!container) return null;
    const entries = container.instantiateModelsToScene((sourceName) => sourceName, true);
    const root = new TransformNode('skin_model_root', this.scene);
    root.parent = parent;
    for (const node of entries.rootNodes) node.parent = root;
    return { entries, root };
  }

  private collectMaterials(roots: TransformNode[], entries: InstantiatedEntries): LitMaterial[] {
    const set = new Set<LitMaterial>();
    const visit = (node: TransformNode) => {
      const meshes: AbstractMesh[] = [];
      if (node instanceof AbstractMesh) meshes.push(node);
      meshes.push(...node.getChildMeshes(false));
      for (const mesh of meshes) {
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        const mat = mesh.material;
        if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) set.add(mat);
      }
    };
    for (const n of roots) visit(n);
    void entries;
    return [...set];
  }

  private configureCharacterMaterial(
    mat: LitMaterial,
    palette: ClassPalette,
    weaponColor: string | undefined,
    rules: Record<string, SkinMaterialRule> | undefined,
  ): { pulse?: { amp: number; speed: number } } {
    const baseName = materialBaseName(mat.name);
    const role = CHAR_ROLE[baseName];
    const strength = role?.emissive ?? 0.08;
    const metallic = role?.metallic;
    const roughness = role?.roughness;
    const rule = rules?.[baseName] ?? rules?.[mat.name];

    if (baseName === 'C_Weapon') {
      applyMaterial(mat, { color: Color3.FromHexString(weaponColor ?? palette.accent), emissiveStrength: strength, metallic, roughness });
    } else if (role?.paletteKey) {
      applyMaterial(mat, { color: Color3.FromHexString(palette[role.paletteKey] ?? palette.body), emissiveStrength: strength, metallic, roughness });
    } else if (!rule) {
      // Неизвестные материалы в моделях героев сохраняют авторский цвет и получают мягкую самоподсветку.
      if (mat instanceof PBRMaterial) {
        mat.emissiveColor = mat.albedoColor.scale(strength);
        if (metallic !== undefined) mat.metallic = metallic;
        if (roughness !== undefined) mat.roughness = roughness;
      } else {
        mat.emissiveColor = mat.diffuseColor.scale(strength);
      }
    }
    if (rule) applyMaterialRule(mat, rule);

    return {
      pulse: baseName === 'C_Accent' ? { amp: 0.22, speed: 2.6 } : baseName === 'C_Eye' ? { amp: 0.15, speed: 3.4 } : undefined,
    };
  }

  /** Создаёт GLB-визуал персонажа для активной темы или возвращает null (тогда используется процедурная модель). */
  createCharacterVisual(opts: CharacterVisualOpts, parent: TransformNode): CharacterVisual | null {
    if (this.active.source !== 'models') return null;
    const resolvedRef = resolveCharacterRef(this.active, opts.skinKey, opts.style);
    if (!resolvedRef.ref) return null;
    const resolved = this.resolveRef(this.active, resolvedRef.ref);
    if (!resolved) return null;
    const inst = this.instantiate(resolved.url, parent);
    if (!inst) return null;
    const ref = resolved.ref;
    if (ref.scale !== undefined) inst.root.scaling.scaleInPlace(ref.scale);
    if (ref.yOffset !== undefined) inst.root.position.y += ref.yOffset;
    if (ref.rotationY !== undefined) inst.root.rotation.y += ref.rotationY;

    const materials = this.collectMaterials([inst.root], inst.entries);
    const flashMats: { mat: LitMaterial; base: Color3 }[] = [];
    const pulseMats: { mat: LitMaterial; base: Color3; amp: number; speed: number; phase: number }[] = [];
    const seed = Math.random() * 10;
    for (const mat of materials) {
      const cfg = this.configureCharacterMaterial(mat, opts.palette, opts.weaponColor, ref.materials);
      const base = mat.emissiveColor.clone();
      if (cfg.pulse) pulseMats.push({ mat, base, amp: cfg.pulse.amp, speed: cfg.pulse.speed, phase: seed });
      else flashMats.push({ mat, base });
    }

    const animations: Partial<Record<CharacterAnimationKey, AnimationGroup>> = {};
    for (const key of ANIMATION_KEYS) {
      const wanted = (ref.animations?.[key] ?? key).toLowerCase();
      const group =
        inst.entries.animationGroups.find((g) => g.name.toLowerCase() === wanted) ??
        inst.entries.animationGroups.find((g) => g.name.toLowerCase().includes(wanted));
      if (group) {
        group.stop();
        animations[key] = group;
      }
    }

    let disposed = false;
    return {
      materials,
      flashMats,
      pulseMats,
      animations,
      height: opts.style === 'hound' ? 1.3 : 1.9,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        for (const g of Object.values(animations)) g?.stop();
        inst.entries.dispose();
        for (const m of materials) m.dispose(false, false);
        inst.root.dispose();
      },
    };
  }

  /** Создаёт GLB-проп для активной темы. accent подставляется в P_Accent/P_Glow. */
  createPropVisual(kind: PropKind, parent: TransformNode, accent: string): PropVisual | null {
    if (this.active.source !== 'models') return null;
    const ref = this.active.props?.[kind];
    if (!ref) return null;
    const resolved = this.resolveRef(this.active, ref);
    if (!resolved) return null;
    const inst = this.instantiate(resolved.url, parent);
    if (!inst) return null;
    const modelRef = resolved.ref;
    if (modelRef.scale !== undefined) inst.root.scaling.scaleInPlace(modelRef.scale);
    if (modelRef.yOffset !== undefined) inst.root.position.y += modelRef.yOffset;
    if (modelRef.rotationY !== undefined) inst.root.rotation.y += modelRef.rotationY;

    const materials = this.collectMaterials([inst.root], inst.entries);
    for (const mat of materials) {
      const baseName = materialBaseName(mat.name);
      const role = PROP_ROLE[baseName];
      if (baseName === 'P_Glow' || baseName === 'P_Accent') {
        applyMaterial(mat, { color: Color3.FromHexString(accent), emissiveStrength: role?.emissive ?? 2, metallic: 0, roughness: 0.5 });
      } else if (baseName === 'P_Light') {
        applyMaterial(mat, { color: Color3.FromHexString(role?.color ?? '#ffd59a'), emissiveStrength: role?.emissive ?? 2.6, metallic: 0, roughness: 0.4 });
      } else if (mat instanceof PBRMaterial) {
        // Сохраняем авторский цвет PBR-материала (он уже в линейном пространстве) и добавляем мягкую подсветку.
        mat.emissiveColor = mat.albedoColor.scale(role?.emissive ?? 0.08);
        if (role?.metallic !== undefined) mat.metallic = role.metallic;
        if (role?.roughness !== undefined) mat.roughness = role.roughness;
      } else {
        mat.emissiveColor = mat.diffuseColor.scale(role?.emissive ?? 0.08);
      }
      const rule = modelRef.materials?.[baseName] ?? modelRef.materials?.[mat.name];
      if (rule) applyMaterialRule(mat, rule);
    }

    let disposed = false;
    return {
      root: inst.root,
      materials,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        inst.entries.dispose();
        for (const m of materials) m.dispose(false, false);
        inst.root.dispose();
      },
    };
  }

  dispose(): void {
    for (const c of this.containers.values()) c.dispose();
    this.containers.clear();
    this.loading.clear();
    this.failed.clear();
    if (typeof document !== 'undefined') {
      for (const key of this.appliedVars) document.documentElement.style.removeProperty(key);
      this.appliedVars = [];
    }
  }
}
