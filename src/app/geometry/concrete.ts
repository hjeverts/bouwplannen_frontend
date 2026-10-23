/**
 * Concrete for footings, strip foundations and slabs, mixed on site: the volume, and how much
 * cement, sand, gravel and water that takes for a mix given in parts by volume (1 : 2 : 3).
 *
 * Mixed concrete takes up less room than the loose dry materials that go into it: the sand fills
 * the gaps in the gravel and the cement those in the sand. The usual rule of thumb is that 1 m³ of
 * concrete needs about 1,54 m³ of loose dry material (DRY_FACTOR); that volume is split in the
 * ratio of the mix, and each part is weighed with its loose bulk density. The water follows from
 * the water–cement ratio (kg water per kg cement).
 */

export interface MixPreset {
  key: string;
  label: string;
  /** What it is for, and the strength class it comes near (indicative only). */
  use: string;
  cement: number;
  sand: number;
  gravel: number;
  /** Water–cement ratio. */
  wc: number;
}

export const MIX_PRESETS: MixPreset[] = [
  { key: 'fundering', label: 'Fundering, poeren', use: 'Gewapend of ongewapend, ongeveer C20/25', cement: 1, sand: 2, gravel: 3, wc: 0.5 },
  { key: 'vloer', label: 'Vloer, zwaarder belast', use: 'Vloeren, opritten, buiten in weer en wind; ongeveer C25/30', cement: 1, sand: 1.5, gravel: 3, wc: 0.45 },
  { key: 'werkvloer', label: 'Werkvloer, opvulling', use: 'Schraal beton onder een fundering of als vulling; ongeveer C12/15', cement: 1, sand: 3, gravel: 6, wc: 0.6 },
];

/** Loose dry material per m³ of mixed concrete. */
export const DRY_FACTOR = 1.54;

/** Loose bulk densities, kg/m³. */
export const DENSITY = { cement: 1440, sand: 1600, gravel: 1500 };

/** A building bucket, m³ (10 litres). */
export const BUCKET = 0.01;

export type PartShape = 'blok' | 'rond';

export interface ConcretePart {
  shape: PartShape;
  /** Block: length × width × depth; round: diameter × depth. */
  length: number;
  width: number;
  depth: number;
  count: number;
}

export function partVolume(p: ConcretePart): number {
  const one = p.shape === 'rond' ? (Math.PI / 4) * p.width * p.width * p.depth : p.length * p.width * p.depth;
  return one * p.count;
}

export interface ConcreteSpec {
  cement: number;
  sand: number;
  gravel: number;
  wc: number;
  /** Extra for spillage and an uneven trench, as a fraction (0.1 = 10 %). */
  waste: number;
  /** Concrete per mixer load, m³. */
  batch: number;
  /** Cement bag, kg. */
  bag: number;
}

export interface Material {
  /** Loose volume, m³; weight, kg. */
  volume: number;
  kg: number;
}

export interface ConcreteResult {
  /** Volume of the parts, and with the extra. */
  net: number;
  volume: number;
  dry: number;
  cement: Material & { bags: number };
  sand: Material;
  gravel: Material;
  /** Litres. */
  water: number;
  /** Per bag of cement: buckets of sand and gravel, litres of water, and the concrete it makes. */
  perBag: { sand: number; gravel: number; water: number; yield: number };
  /** Mixer loads, and what goes into one. */
  batches: { count: number; cement: number; sand: number; gravel: number; water: number };
  /** Ready-mixed concrete to order: rounded up to a quarter m³. */
  order: number;
  warnings: string[];
}

export function concreteNeeds(net: number, spec: ConcreteSpec): ConcreteResult {
  const { cement: c, sand: s, gravel: g } = spec;
  if (!(c > 0) || s < 0 || g < 0) throw new RangeError('De mengverhouding moet minstens 1 deel cement hebben.');
  if (!(spec.wc > 0)) throw new RangeError('De water-cementfactor moet groter zijn dan 0.');
  const warnings: string[] = [];
  const volume = net * (1 + Math.max(0, spec.waste));
  const dry = volume * DRY_FACTOR;
  const parts = c + s + g;
  const loose = (n: number) => (dry * n) / parts;
  const cement = { volume: loose(c), kg: loose(c) * DENSITY.cement };
  const sand = { volume: loose(s), kg: loose(s) * DENSITY.sand };
  const gravel = { volume: loose(g), kg: loose(g) * DENSITY.gravel };
  const water = cement.kg * spec.wc;
  const bags = Math.ceil(cement.kg / spec.bag - 1e-9);

  // One bag of cement, and the rest in the same ratio.
  const bagVolume = spec.bag / DENSITY.cement;
  const perBag = {
    sand: (bagVolume * s) / c / BUCKET,
    gravel: (bagVolume * g) / c / BUCKET,
    water: spec.bag * spec.wc,
    yield: ((bagVolume * parts) / c / DRY_FACTOR) * 1000,
  };

  const count = Math.max(1, Math.ceil(volume / spec.batch - 1e-9));
  const per = (m: Material) => m.volume / count;
  const batches = { count, cement: cement.kg / count, sand: per(sand) / BUCKET, gravel: per(gravel) / BUCKET, water: water / count };

  const cementPerM3 = cement.kg / volume;
  if (cementPerM3 < 280 && net > 0) warnings.push(`Weinig cement: ${Math.round(cementPerM3)} kg per m³. Voor een dragende fundering is meestal minstens 280–300 kg per m³ nodig.`);
  if (spec.wc > 0.6) warnings.push('Veel water (water-cementfactor boven 0,6): het beton wordt zwakker en krimpt meer.');
  if (volume > 1) warnings.push(`Dat is ${volume.toFixed(2).replace('.', ',')} m³: met de hand mengen is veel werk. Betonmortel laten storten kan goedkoper en sterker uitvallen.`);
  return { net, volume, dry, cement: { ...cement, bags }, sand, gravel, water, perBag, batches, order: Math.ceil(volume * 4 - 1e-9) / 4, warnings };
}
