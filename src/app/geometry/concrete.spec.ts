import { describe, expect, it } from 'vitest';
import { computeBeton } from '../model/compute';
import { BetonItem, createItem } from '../model/models';
import { concreteNeeds, DENSITY, DRY_FACTOR, partVolume } from './concrete';

const spec = { cement: 1, sand: 2, gravel: 3, wc: 0.5, waste: 0, batch: 0.08, bag: 25 };

describe('concrete', () => {
  it('works out the volume of blocks and round footings', () => {
    expect(partVolume({ shape: 'blok', length: 10, width: 0.4, depth: 0.6, count: 1 })).toBeCloseTo(2.4, 12);
    expect(partVolume({ shape: 'blok', length: 0.4, width: 0.4, depth: 0.8, count: 3 })).toBeCloseTo(0.384, 12);
    expect(partVolume({ shape: 'rond', length: 0, width: 0.3, depth: 1, count: 2 })).toBeCloseTo(2 * Math.PI * 0.0225, 12);
  });

  it('splits 1 m³ of 1 : 2 : 3 into cement, sand, gravel and water', () => {
    const c = concreteNeeds(1, spec);
    expect(c.dry).toBeCloseTo(DRY_FACTOR, 12);
    // 1,54 m³ dry in 6 parts: 0,257 m³ cement ≈ 370 kg, 0,513 m³ sand ≈ 821 kg, 0,77 m³ gravel = 1155 kg.
    expect(c.cement.kg).toBeCloseTo((1.54 / 6) * DENSITY.cement, 9);
    expect(Math.round(c.cement.kg)).toBe(370);
    expect(Math.round(c.sand.kg)).toBe(821);
    expect(Math.round(c.gravel.kg)).toBe(1155);
    expect(c.water).toBeCloseTo(c.cement.kg * 0.5, 9);
    expect(c.cement.bags).toBe(15);
    // The parts keep the ratio by volume.
    expect(c.sand.volume / c.cement.volume).toBeCloseTo(2, 12);
    expect(c.gravel.volume / c.cement.volume).toBeCloseTo(3, 12);
    expect(c.order).toBe(1);
  });

  it('adds the extra, rounds the order up to a quarter m³, and splits it over mixer loads', () => {
    const c = concreteNeeds(0.384, { ...spec, waste: 0.1 });
    expect(c.volume).toBeCloseTo(0.4224, 12);
    expect(c.order).toBe(0.5);
    expect(c.batches.count).toBe(Math.ceil(0.4224 / 0.08));
    expect(c.batches.cement * c.batches.count).toBeCloseTo(c.cement.kg, 9);
  });

  it('says how much sand, gravel and water go with one bag of cement, and what that makes', () => {
    const c = concreteNeeds(1, spec);
    const bag = 25 / DENSITY.cement; // m³ loose
    expect(c.perBag.sand).toBeCloseTo((bag * 2) / 0.01, 9);
    expect(c.perBag.gravel).toBeCloseTo((bag * 3) / 0.01, 9);
    expect(c.perBag.water).toBeCloseTo(12.5, 12);
    // One bag makes 1000 / 370 × 25 ≈ 68 litres of concrete.
    expect(c.perBag.yield).toBeCloseTo((25 / c.cement.kg) * 1000, 6);
  });

  it('warns about a lean mix, much water, and a large pour', () => {
    expect(concreteNeeds(0.2, { ...spec, sand: 3, gravel: 6 }).warnings.some((w) => /Weinig cement/.test(w))).toBe(true);
    expect(concreteNeeds(0.2, { ...spec, wc: 0.7 }).warnings.some((w) => /Veel water/.test(w))).toBe(true);
    expect(concreteNeeds(3, spec).warnings.some((w) => /betonmortel/i.test(w))).toBe(true);
    expect(concreteNeeds(0.2, spec).warnings).toEqual([]);
    expect(() => concreteNeeds(1, { ...spec, cement: 0 })).toThrow();
  });
});

describe('Beton item', () => {
  const item = (extra: Partial<BetonItem> = {}): BetonItem => ({ ...(createItem('beton') as BetonItem), ...extra });

  it('needs the sizes of at least one part', () => {
    expect(computeBeton(item()).status).toBe('incomplete');
  });

  it('adds the parts, with the default mix, extra and mixer', () => {
    const r = computeBeton(
      item({
        parts: [
          { label: 'Poeren', shape: 'blok', length: '0,4', width: '0,4', depth: '0,8', count: '3' },
          { label: 'Paal', shape: 'rond', length: '', width: '0,3', depth: '1', count: '1' },
          { label: 'Nog leeg', shape: 'blok', length: '', width: '', depth: '', count: '1' },
        ],
      }),
    );
    if (r.status !== 'ok') throw new Error(r.message);
    const net = 0.384 + Math.PI * 0.0225;
    expect(r.value.result.net).toBeCloseTo(net, 12);
    expect(r.value.result.volume).toBeCloseTo(net * 1.1, 12);
    expect(r.value.parts[2]).toBeNull();
    expect(r.value.result.warnings[0]).toMatch(/1 van de 3 delen/);
    expect(r.value.mix.label).toBe('Fundering, poeren');
  });

  it('takes an own ratio and settings', () => {
    const r = computeBeton(item({ parts: [{ label: '', shape: 'blok', length: '1', width: '1', depth: '1', count: '1' }], mix: 'eigen', cement: '1', sand: '2,5', gravel: '3,5', wc: '0,45', waste: '0', bag: '20', batch: '100' }));
    if (r.status !== 'ok') throw new Error(r.message);
    const c = r.value.result;
    expect(c.sand.volume / c.cement.volume).toBeCloseTo(2.5, 12);
    expect(c.water / c.cement.kg).toBeCloseTo(0.45, 12);
    expect(c.cement.bags).toBe(Math.ceil(c.cement.kg / 20));
    expect(c.batches.count).toBe(10);
    expect(computeBeton(item({ parts: [{ label: 'x', shape: 'blok', length: '1', width: '1', depth: '1', count: 'twee' }] })).status).toBe('error');
  });
});
