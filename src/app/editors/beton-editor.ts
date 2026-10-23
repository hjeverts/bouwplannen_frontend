import { Component, computed, inject, input, output } from '@angular/core';
import { DENSITY, MIX_PRESETS } from '../geometry/concrete';
import { formatVolume, lengthInput } from '../geometry/units';
import { computeAfdakEntry } from '../model/compute-afdak';
import { computeBeton } from '../model/compute';
import { BetonItem, BetonPart, DakItem, emptyBetonPart } from '../model/models';
import { ProjectStore } from '../model/project-store';
import { MeasureField } from '../ui/measure-field';
import { ResultRow, Results } from '../ui/results';

const nl = (n: number, digits = 1) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: digits }).format(n);
const kg = (n: number) => `${nl(n, 0)} kg`;

/** Concrete for footings, strip foundations or a slab: volume and what goes into it. */
@Component({
  selector: 'app-beton-editor',
  imports: [MeasureField, Results],
  template: `
    <p class="lead">
      Beton voor een fundering, poeren of een vloer. Vul per deel de maten in; de app rekent het volume uit en hoeveel cement, zand, grind en water je nodig hebt,
      ook per zak cement en per betonmolen.
    </p>

    <h3 class="group-title">Wat je stort</h3>
    <div class="beton-parts">
      @for (p of item().parts; track $index; let i = $index) {
        <div class="beton-part">
          <div class="beton-part-head">
            <label class="field field--text">
              <span class="field-label">Omschrijving</span>
              <input type="text" [value]="p.label" placeholder="bijv. strokenfundering voorgevel" (input)="setPart(i, 'label', $any($event.target).value)" />
            </label>
            <div class="segmented segmented--small" role="radiogroup" [attr.aria-label]="'Vorm deel ' + (i + 1)">
              <button type="button" role="radio" [attr.aria-checked]="p.shape !== 'rond'" (click)="setPart(i, 'shape', 'blok')">Rechthoekig</button>
              <button type="button" role="radio" [attr.aria-checked]="p.shape === 'rond'" (click)="setPart(i, 'shape', 'rond')">Rond</button>
            </div>
            <button type="button" class="icon-btn" (click)="remove(i)" [attr.aria-label]="'Deel ' + (i + 1) + ' verwijderen'">×</button>
          </div>
          <div class="fields fields--4">
            @if (p.shape !== 'rond') {
              <app-measure-field label="Lengte" [value]="p.length" (valueChange)="setPart(i, 'length', $event)" hint="Strook: de totale lengte" />
              <app-measure-field label="Breedte" [value]="p.width" (valueChange)="setPart(i, 'width', $event)" />
            } @else {
              <app-measure-field label="Diameter" [value]="p.width" (valueChange)="setPart(i, 'width', $event)" hint="Binnenmaat van de buis of het boorgat" />
            }
            <app-measure-field label="Hoogte / diepte" [value]="p.depth" (valueChange)="setPart(i, 'depth', $event)" hint="Dikte van een vloer, diepte van een poer" />
            <label class="field field--text">
              <span class="field-label">Aantal</span>
              <input type="number" min="1" step="1" inputmode="numeric" [value]="p.count" (input)="setPart(i, 'count', $any($event.target).value)" />
            </label>
          </div>
          @if (partVolume(i); as v) {
            <p class="hint">Volume: <strong>{{ v }}</strong></p>
          }
        </div>
      }
    </div>
    <div class="opening-actions">
      <button type="button" class="btn" (click)="add()">+ Deel</button>
      @for (a of afdaks(); track a.id) {
        <button type="button" class="btn btn--quiet" (click)="addFootings(a)">+ Poeren van {{ a.name }} ({{ a.count }} × {{ a.size }})</button>
      }
    </div>
    <p class="hint">Poeren en funderingen komen in Nederland meestal minstens 60 tot 80 cm diep, onder de vorstgrens, op vaste grond.</p>

    <h3 class="group-title">Mengsel</h3>
    <div class="segmented segmented--small" role="radiogroup" aria-label="Mengsel">
      @for (m of presets; track m.key) {
        <button type="button" role="radio" [attr.aria-checked]="item().mix === m.key" (click)="set('mix', m.key)">{{ m.label }}</button>
      }
      <button type="button" role="radio" [attr.aria-checked]="!preset()" (click)="set('mix', 'eigen')">Eigen verhouding</button>
    </div>
    @if (preset(); as m) {
      <p class="hint">{{ m.cement }} : {{ ratio(m.sand) }} : {{ ratio(m.gravel) }} (cement : zand : grind, in delen volume). {{ m.use }}.</p>
    } @else {
      <div class="fields fields--3">
        <label class="field field--text">
          <span class="field-label">Delen cement</span>
          <input type="text" inputmode="decimal" [value]="item().cement" placeholder="1" (input)="set('cement', $any($event.target).value)" />
        </label>
        <label class="field field--text">
          <span class="field-label">Delen zand</span>
          <input type="text" inputmode="decimal" [value]="item().sand" placeholder="2" (input)="set('sand', $any($event.target).value)" />
        </label>
        <label class="field field--text">
          <span class="field-label">Delen grind</span>
          <input type="text" inputmode="decimal" [value]="item().gravel" placeholder="3" (input)="set('gravel', $any($event.target).value)" />
        </label>
      </div>
    }

    <details class="more">
      <summary>Water, extra, betonmolen en zakken</summary>
      <div class="fields fields--4">
        <label class="field field--text">
          <span class="field-label">Water-cementfactor</span>
          <span class="field-box">
            <input type="text" inputmode="decimal" [value]="item().wc" [placeholder]="ratio(preset()?.wc ?? 0.5)" (input)="set('wc', $any($event.target).value)" />
          </span>
          <span class="field-note">Kilo water per kilo cement; minder water = sterker</span>
        </label>
        <label class="field field--text">
          <span class="field-label">Extra</span>
          <span class="field-box">
            <input type="text" inputmode="decimal" [value]="item().waste" placeholder="10" (input)="set('waste', $any($event.target).value)" />
            <span class="field-unit">%</span>
          </span>
          <span class="field-note">Voor morsen en een ongelijke bodem</span>
        </label>
        <label class="field field--text">
          <span class="field-label">Beton per molen</span>
          <span class="field-box">
            <input type="text" inputmode="decimal" [value]="item().batch" placeholder="80" (input)="set('batch', $any($event.target).value)" />
            <span class="field-unit">liter</span>
          </span>
          <span class="field-note">Een molen van 140 liter mengt ongeveer 80 liter per keer</span>
        </label>
        <label class="field field--text">
          <span class="field-label">Zak cement</span>
          <span class="field-box">
            <input type="text" inputmode="decimal" [value]="item().bag" placeholder="25" (input)="set('bag', $any($event.target).value)" />
            <span class="field-unit">kg</span>
          </span>
        </label>
      </div>
      <p class="hint">
        Gerekend met 1,54 m³ losse droge stof per m³ beton en per m³ los: cement {{ density.cement }} kg, zand {{ density.sand }} kg, grind
        {{ density.gravel }} kg. Een emmer is 10 liter.
      </p>
    </details>

    <app-results [rows]="rows()" [message]="message()" [state]="outcome().status" />
    @for (w of warnings(); track w) {
      <p class="status status--warn">{{ w }}</p>
    }
    @if (outcome().status === 'ok') {
      <p class="hint">
        Zand is meestal vochtig: begin met ongeveer driekwart van het water en voeg de rest beetje bij beetje toe tot het beton goed verwerkbaar is. Meng eerst
        zand en cement droog, dan het grind, dan het water.
      </p>
    }
  `,
})
export class BetonEditor {
  readonly item = input.required<BetonItem>();
  readonly changed = output<BetonItem>();
  private readonly store = inject(ProjectStore);

  protected readonly presets = MIX_PRESETS;
  protected readonly density = DENSITY;
  protected readonly outcome = computed(() => computeBeton(this.item()));
  protected readonly preset = computed(() => MIX_PRESETS.find((m) => m.key === this.item().mix) ?? null);
  protected readonly message = computed(() => {
    const o = this.outcome();
    return o.status === 'ok' ? null : o.message;
  });
  protected readonly warnings = computed(() => {
    const o = this.outcome();
    return o.status === 'ok' ? o.value.result.warnings : [];
  });

  protected ratio(n: number): string {
    return nl(n, 2);
  }

  protected partVolume(i: number): string | null {
    const o = this.outcome();
    const v = o.status === 'ok' ? o.value.parts[i] : null;
    return v === null || v === undefined ? null : formatVolume(v, 3);
  }

  protected readonly rows = computed<ResultRow[]>(() => {
    const o = this.outcome();
    if (o.status !== 'ok') return [];
    const c = o.value.result;
    const rows: ResultRow[] = [
      { label: 'Beton nodig', value: `${formatVolume(c.volume)}${c.volume > c.net + 1e-9 ? ` (${formatVolume(c.net)} + extra)` : ''}`, main: true },
      { label: 'Cement', value: `${kg(c.cement.kg)} · ${c.cement.bags} ${c.cement.bags === 1 ? 'zak' : 'zakken'}`, main: true },
      { label: 'Zand', value: `${kg(c.sand.kg)} · ${formatVolume(c.sand.volume)} los` },
      { label: 'Grind', value: `${kg(c.gravel.kg)} · ${formatVolume(c.gravel.volume)} los` },
      { label: 'Water', value: `${nl(c.water, 0)} liter` },
      {
        label: 'Per zak cement',
        value: `${nl(c.perBag.sand)} emmers zand · ${nl(c.perBag.gravel)} emmers grind · ${nl(c.perBag.water)} l water → ${nl(c.perBag.yield, 0)} liter beton`,
      },
      {
        label: `Per molen (${c.batches.count}×)`,
        value: `${kg(c.batches.cement)} cement · ${nl(c.batches.sand)} emmers zand · ${nl(c.batches.gravel)} emmers grind · ${nl(c.batches.water)} l water`,
      },
      { label: 'Of betonmortel bestellen', value: formatVolume(c.order) },
    ];
    return rows;
  });

  /** Afdaks in this project with footings: their posts, to add as footings. */
  protected readonly afdaks = computed(() => {
    const items = this.store.currentProject()?.items ?? [];
    return items
      .filter((i): i is DakItem => i.kind === 'dak' && !!i.afdakOn && !!i.afdak)
      .flatMap((d) => {
        const o = computeAfdakEntry(d.afdak!);
        if (o.status !== 'ok' || !o.value.plan.footing) return [];
        const f = o.value.plan.footing;
        return [{ id: d.id, name: d.name || 'Afdak', count: o.value.plan.posts.length, footing: f, size: `${Math.round(f * 1000)} × ${Math.round(f * 1000)}` }];
      });
  });

  protected addFootings(a: { name: string; count: number; footing: number }): void {
    const size = lengthInput(a.footing);
    const part: BetonPart = { ...emptyBetonPart(`Poeren ${a.name}`), length: size, width: size, count: String(a.count) };
    // Parts without any size yet (like the empty one a new item starts with) make way.
    this.emit({ parts: [...this.item().parts.filter((p) => p.length || p.width || p.depth), part] });
  }

  protected set(field: 'mix' | 'cement' | 'sand' | 'gravel' | 'wc' | 'waste' | 'batch' | 'bag', value: string): void {
    this.emit({ [field]: value });
  }

  protected setPart(i: number, field: keyof BetonPart, value: string): void {
    const parts = this.item().parts.map((p, j) => (j === i ? { ...p, [field]: value } : p));
    this.emit({ parts });
  }

  protected add(): void {
    this.emit({ parts: [...this.item().parts, emptyBetonPart()] });
  }

  protected remove(i: number): void {
    const parts = this.item().parts.filter((_, j) => j !== i);
    this.emit({ parts: parts.length ? parts : [emptyBetonPart()] });
  }

  private emit(change: Partial<BetonItem>): void {
    this.changed.emit({ ...this.item(), ...change });
  }
}
