import { getTowerSceneConfig } from './towerSceneRegistry';

export interface TowerWarehouseVariant {
  id: string;
  stageId: 'konoha';
  label: string;
  shortLabel: string;
  description: string;
  isOriginal: boolean;
  /** null means use the protected production asset from towerSceneRegistry */
  towerUrl: string | null;
  previewUrl: string;
  dimensions: string;
}

export function getKonohaWarehouseVariants(): TowerWarehouseVariant[] {
  const konoha = getTowerSceneConfig('naruto');
  const originalUrl = konoha.assets?.classicTowerUrl ?? '';

  return [
    {
      id: 'konoha-original',
      stageId: 'konoha',
      label: 'Oficial V6 (konoha_tower_v6.png)',
      shortLabel: 'Oficial V6',
      description: 'Recurso oficial activo en producción (264×668 RGBA).',
      isOriginal: true,
      towerUrl: null,
      previewUrl: originalUrl,
      dimensions: '264×668 RGBA',
    },
    {
      id: 'konoha-v4',
      stageId: 'konoha',
      label: 'Konoha V4 — Integración Nocturna',
      shortLabel: 'V4 · Nocturna',
      description:
        'Paleta crepuscular armonizada con konoha_backdrop.png, madera envejecida, piedra musgosa y variaciones por piso.',
      isOriginal: false,
      towerUrl: '/dev-stage-lab/towers/konoha/v4_work/konoha_v4.png',
      previewUrl: '/dev-stage-lab/towers/konoha/v4_work/konoha_v4.png',
      dimensions: '264×668 RGBA',
    },
    {
      id: 'konoha-v6',
      stageId: 'konoha',
      label: 'Konoha V6 — Geometría Exacta',
      shortLabel: 'V6 · Exacta',
      description:
        'Mantiene la dirección artística nocturna de V5 con alineación exacta de los 7 balcones (±0.6 px) y transparencia limpia sin halo.',
      isOriginal: false,
      towerUrl: '/dev-stage-lab/towers/konoha/v6_work/konoha_v6.png',
      previewUrl: '/dev-stage-lab/towers/konoha/v6_work/konoha_v6.png',
      dimensions: '264×668 RGBA',
    },
    {
      id: 'konoha-master-ref',
      stageId: 'konoha',
      label: 'Konoha Maestra — Ref. Gemini',
      shortLabel: 'Maestra (Ref)',
      description:
        'Edición img2img guiada por la referencia de Gemini (tejas teal, madera cálida, faroles y shimenawa, máscara propia).',
      isOriginal: false,
      towerUrl: '/dev-stage-lab/towers/konoha/konoha_master_ref.png',
      previewUrl: '/dev-stage-lab/towers/konoha/konoha_master_ref.png',
      dimensions: '264×668 RGBA',
    },
    {
      id: 'konoha-variant-b',
      stageId: 'konoha',
      label: 'Variante B (Previa)',
      shortLabel: 'Var B (Previa)',
      description: 'Iteración anterior conservada solo como referencia comparativa.',
      isOriginal: false,
      towerUrl: '/dev-stage-lab/towers/konoha/konoha_variant_b.png',
      previewUrl: '/dev-stage-lab/towers/konoha/konoha_variant_b.png',
      dimensions: '264×668 RGBA',
    },
  ];
}
