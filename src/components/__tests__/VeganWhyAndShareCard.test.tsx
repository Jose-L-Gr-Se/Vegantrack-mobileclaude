import React from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import { VeganWhySheet } from '@/components/VeganWhySheet';
import { ShareProductCard } from '@/components/ShareProductCard';
import { explainVeganStatus } from '@/utils/veganExplanation';
import type { OpenFoodFactsProduct } from '@/types';

jest.mock('expo-sqlite', () => ({}));

const product: OpenFoodFactsProduct = {
  code: '1234567890123',
  product_name: 'Tofu marinado',
  brands: 'Vemondo',
  image_front_url: '',
  categories_tags: [],
  labels_tags: ['en:vegan'],
  ingredients_analysis_tags: ['en:non-vegan'],
  traces_tags: ['en:milk'],
  allergens_tags: [],
  last_modified_t: 1797854400,
  nutriscore_grade: 'a',
  ecoscore_grade: null,
  nova_group: 3,
  nutriments: {
    'energy-kcal_100g': 133,
    proteins_100g: 13,
    carbohydrates_100g: 3,
    fat_100g: 8,
    fiber_100g: 1,
    sugars_100g: 0.5,
    'saturated-fat_100g': 1,
    sodium_100g: 0.4,
  },
  serving_size: '',
  serving_quantity: 0,
};

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function allText(renderer: TestRenderer.ReactTestRenderer): string {
  return renderer.root
    .findAllByType(Text)
    .map((node) => node.props.children)
    .flat()
    .filter((child) => typeof child === 'string')
    .join(' ');
}

describe('VeganWhySheet + ShareProductCard', () => {
  it('la hoja explica el conflicto, la fuente y los límites sin redondear a apto', () => {
    const explanation = explainVeganStatus(product);
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
          <VeganWhySheet
            explanation={explanation}
            productName={product.product_name}
            lastModifiedT={product.last_modified_t}
            visible
            onClose={() => {}}
          />
        </SafeAreaProvider>
      );
    });
    const text = allText(renderer);
    expect(text).toContain('Parece apto, sin confirmar');
    expect(text).toContain('se contradicen');
    expect(text).toContain('Open Food Facts');
    expect(text).toContain('La etiqueta del envase manda');
    expect(text).toContain('trazas de leche');
  });

  it('la tarjeta dice «parece» tal cual, enseña scores existentes y no inventa Eco-Score', () => {
    const explanation = explainVeganStatus(product);
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ShareProductCard
          product={product}
          explanation={explanation}
          consultedAt={new Date('2026-12-21T12:00:00Z')}
        />
      );
    });
    const text = allText(renderer);
    expect(text).toContain('Parece apto, sin confirmar');
    expect(text).not.toContain('Apto para veganos');
    expect(text).toContain('NUTRI-SCORE');
    expect(text).toContain('NOVA');
    expect(text).not.toContain('ECO-SCORE');
    expect(text).toContain('13 g');
    expect(text).toContain('Come. Escanea. Entiende.');
  });
});
