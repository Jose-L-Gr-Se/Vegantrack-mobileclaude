import { explainVeganStatus, formatOffDataDate } from '@/utils/veganExplanation';
import type { OpenFoodFactsProduct } from '@/types';

function product(over: Partial<OpenFoodFactsProduct>): OpenFoodFactsProduct {
  return {
    code: '123',
    product_name: 'Producto',
    brands: 'Marca',
    image_front_url: '',
    categories_tags: [],
    labels_tags: [],
    ingredients_analysis_tags: [],
    allergens_tags: [],
    traces_tags: [],
    last_modified_t: null,
    nutriments: {
      'energy-kcal_100g': 100,
      proteins_100g: 10,
      carbohydrates_100g: 5,
      fat_100g: 2,
      fiber_100g: 1,
      sugars_100g: 1,
      'saturated-fat_100g': 0,
      sodium_100g: 0,
    },
    serving_size: '',
    serving_quantity: 0,
    ...over,
  };
}

describe('explainVeganStatus', () => {
  it('sello vegano → apto con motivo', () => {
    const e = explainVeganStatus(product({ labels_tags: ['en:vegan'] }));
    expect(e.status).toBe('apto');
    expect(e.confidence).toBe('high');
    expect(e.reasons[0].code).toBe('vegan_label');
  });

  it('análisis de ingredientes vegano → apto con motivo', () => {
    const e = explainVeganStatus(product({ ingredients_analysis_tags: ['en:vegan'] }));
    expect(e.status).toBe('apto');
    expect(e.reasons[0].code).toBe('ingredient_analysis_vegan');
  });

  it('sello contradicho por análisis no vegano → parece, nunca apto', () => {
    const e = explainVeganStatus(
      product({ labels_tags: ['en:vegan'], ingredients_analysis_tags: ['en:non-vegan'] })
    );
    expect(e.status).toBe('parece');
    expect(e.confidence).toBe('medium');
    expect(e.headline).toContain('sin confirmar');
    expect(e.warnings.map((w) => w.code)).toContain('conflicting_signals');
  });

  it('análisis no vegano → no apto', () => {
    const e = explainVeganStatus(product({ ingredients_analysis_tags: ['en:non-vegan'] }));
    expect(e.status).toBe('no_apto');
    expect(e.reasons[0].code).toBe('ingredient_analysis_non_vegan');
  });

  it('maybe-vegan → parece sin confirmar', () => {
    const e = explainVeganStatus(product({ ingredients_analysis_tags: ['en:maybe-vegan'] }));
    expect(e.status).toBe('parece');
    expect(e.reasons[0].code).toBe('maybe_vegan_analysis');
  });

  it('solo palabra positiva en el nombre → parece, con la debilidad dicha', () => {
    const e = explainVeganStatus(product({ product_name: 'Tofu marinado' }));
    expect(e.status).toBe('parece');
    expect(e.reasons[0].detail).toContain('solo');
  });

  it('palabra animal en el nombre → no apto', () => {
    const e = explainVeganStatus(product({ product_name: 'Yogur griego natural' }));
    expect(e.status).toBe('no_apto');
    expect(e.reasons[0].code).toBe('animal_keyword');
  });

  it('sin señal → sin datos', () => {
    const e = explainVeganStatus(product({ product_name: 'Galletas de chocolate' }));
    expect(e.status).toBe('sin_datos');
    expect(e.confidence).toBe('unknown');
  });

  it('trazas y alérgenos animales avisan sin cambiar el estado por sí solos', () => {
    const e = explainVeganStatus(
      product({
        labels_tags: ['en:vegan'],
        traces_tags: ['en:milk', 'en:eggs', 'en:soybeans'],
        allergens_tags: ['en:milk'],
      })
    );
    expect(e.status).toBe('apto');
    expect(e.warnings.map((w) => w.code)).toEqual(['animal_traces', 'animal_allergens']);
    expect(e.warnings[0].detail).toContain('leche');
    expect(e.warnings[0].detail).toContain('huevo');
  });
});

describe('formatOffDataDate', () => {
  it('formatea segundos Unix y descarta valores inválidos', () => {
    expect(formatOffDataDate(1797854400)).toMatch(/2026/);
    expect(formatOffDataDate(null)).toBeNull();
    expect(formatOffDataDate(0)).toBeNull();
    expect(formatOffDataDate(Number.NaN)).toBeNull();
  });
});
