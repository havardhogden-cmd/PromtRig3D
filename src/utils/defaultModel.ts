import { AIParametersMap, MaterialProps, PrimitiveType } from '../types/scene'

export function createDefaultMaterial(overrides?: Partial<MaterialProps>): MaterialProps {
  return {
    color: '#64748b',
    roughness: 0.45,
    metalness: 0.35,
    emissive: '#000000',
    emissiveIntensity: 0,
    flatShading: false,
    ...overrides
  }
}

export const DEFAULT_CRATE_PARAMETERS: AIParametersMap = {
  width: { value: 1.4, min: 0.6, max: 3.0, step: 0.05, label: 'Width' },
  height: { value: 0.85, min: 0.4, max: 2.2, step: 0.05, label: 'Height' },
  depth: { value: 0.9, min: 0.5, max: 2.5, step: 0.05, label: 'Depth' },
  ribCount: { value: 3, min: 1, max: 6, step: 1, label: 'Reinforcement Ribs' },
  glowIntensity: { value: 1.4, min: 0, max: 4.0, step: 0.1, label: 'Energy Glow' }
}

export const DEFAULT_CRATE_BUILDER_CODE = `const group = new THREE.Group();
group.name = 'SciFi_Crate';

const w = params.width ?? 1.4;
const h = params.height ?? 0.85;
const d = params.depth ?? 0.9;
const ribs = Math.max(1, Math.round(params.ribCount ?? 3));
const glow = params.glowIntensity ?? 1.4;

const bodyMat = new THREE.MeshStandardMaterial({
  color: '#334155',
  roughness: 0.45,
  metalness: 0.65
});

const trimMat = new THREE.MeshStandardMaterial({
  color: '#1e293b',
  roughness: 0.35,
  metalness: 0.8
});

const glowMat = new THREE.MeshStandardMaterial({
  color: '#38bdf8',
  emissive: '#0ea5e9',
  emissiveIntensity: glow,
  roughness: 0.2,
  metalness: 0.1
});

// Main hull
const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.72, d), bodyMat);
base.name = 'Crate_Hull';
base.position.y = (h * 0.72) / 2 + 0.04;
base.castShadow = true;
base.receiveShadow = true;
group.add(base);

// Lid
const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, h * 0.22, d * 1.03), trimMat);
lid.name = 'Crate_Lid';
lid.position.y = h * 0.72 + (h * 0.22) / 2 + 0.05;
lid.castShadow = true;
lid.receiveShadow = true;
group.add(lid);

// Feet
const footGeom = new THREE.BoxGeometry(w * 0.16, 0.05, d * 0.96);
[-w * 0.38, w * 0.38].forEach((xPos, idx) => {
  const foot = new THREE.Mesh(footGeom, trimMat);
  foot.name = 'Crate_Foot_' + (idx === 0 ? 'Left' : 'Right');
  foot.position.set(xPos, 0.025, 0);
  foot.castShadow = true;
  foot.receiveShadow = true;
  group.add(foot);
});

// Reinforcement ribs
const ribGeom = new THREE.BoxGeometry(0.06, h * 0.78, d * 1.05);
for (let i = 0; i < ribs; i++) {
  const t = ribs === 1 ? 0 : (i / (ribs - 1)) - 0.5;
  const rib = new THREE.Mesh(ribGeom, trimMat);
  rib.name = 'Crate_Rib_' + (i + 1);
  rib.position.set(t * (w * 0.72), h * 0.42, 0);
  rib.castShadow = true;
  rib.receiveShadow = true;
  group.add(rib);
}

// Glowing status strip
const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.05, 0.03), glowMat);
strip.name = 'Crate_Status_Light';
strip.position.set(0, h * 0.55, d / 2 + 0.015);
strip.castShadow = true;
strip.receiveShadow = true;
group.add(strip);

return group;`

export const QUICK_PROMPTS = [
  {
    label: 'Sci-fi weapon crate',
    prompt: 'Create a detailed sci-fi weapon crate with an angled lid, carrying handles, and a glowing energy cell on the side.'
  },
  {
    label: 'Low-poly pine tree',
    prompt: 'Create a stylized low-poly pine tree with flat shading, a trunk, and 4 tiers of branches.'
  },
  {
    label: 'Medieval barrel with iron bands',
    prompt: 'Create a wooden medieval barrel with metal bands around it and a small tap.'
  },
  {
    label: 'Sci-fi power generator',
    prompt: 'Create an industrial sci-fi power generator with a cylindrical core, cooling fins, and a glowing plasma ring.'
  }
]

export const PRIMITIVE_LABELS: Record<PrimitiveType, string> = {
  box: 'Box',
  cylinder: 'Cylinder',
  sphere: 'Sphere',
  cone: 'Cone',
  torus: 'Torus'
}
