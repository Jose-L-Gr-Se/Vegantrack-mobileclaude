import React from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import { ProductDetailSheet } from '@/components/ProductDetailSheet';
import { useAuthStore } from '@/stores/authStore';
import { useDiaryStore } from '@/stores/diaryStore';
import { useCustomFoodStore } from '@/stores/customFoodStore';
import type { FoodPer100g, OpenFoodFactsProduct } from '@/types';

jest.mock('expo-sqlite', () => ({}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/stores/authStore', () => ({ useAuthStore: jest.fn() }));
jest.mock('@/stores/diaryStore', () => ({ useDiaryStore: jest.fn() }));
jest.mock('@/stores/customFoodStore', () => ({ useCustomFoodStore: jest.fn() }));
jest.mock('@/utils/shareProductCard', () => ({
  shareProductCard: jest.fn().mockResolvedValue({ error: null }),
}));

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const food: FoodPer100g = {
  food_name: 'Tofu marinado',
  brand: 'Vemondo',
  barcode: '1234567890123',
  image_url: null,
  is_vegan: false,
  source: 'openfoodfacts',
  source_ref: '1234567890123',
  calories: 133,
  protein_g: 13,
  carbs_g: 3,
  fat_g: 8,
  fiber_g: 1,
  sugar_g: 0.5,
  saturated_fat_g: 1,
  sodium_mg: 400,
  vitamin_b12_mcg: null,
  iron_mg: null,
  zinc_mg: null,
  calcium_mg: null,
  omega3_g: null,
  vitamin_d_mcg: null,
  vitamin_b12_known: false,
  iron_known: false,
  zinc_known: false,
  calcium_known: false,
  omega3_known: false,
  vitamin_d_known: false,
  nutriscore_grade: 'a',
  nova_group: 3,
};

const offProduct: OpenFoodFactsProduct = {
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

beforeEach(() => {
  jest.clearAllMocks();
  (useAuthStore as unknown as jest.Mock).mockImplementation(
    (selector: (s: unknown) => unknown) => selector({ user: { id: 'user-1' } })
  );
  (useDiaryStore as unknown as jest.Mock).mockReturnValue({
    addEntry: jest.fn().mockResolvedValue({ error: null }),
    deleteEntry: jest.fn(),
    selectedDate: '2026-12-21',
  });
  (useCustomFoodStore as unknown as jest.Mock).mockImplementation(
    (selector: (s: unknown) => unknown) => selector({ createCustomFood: jest.fn() })
  );
});

function render(props: Partial<React.ComponentProps<typeof ProductDetailSheet>>) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <ProductDetailSheet onClose={() => {}} lockedMealType="lunch" {...props} />
      </SafeAreaProvider>
    );
  });
  return renderer;
}

function texts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAllByType(Text)
    .map((node) => node.props.children)
    .filter((child): child is string => typeof child === 'string');
}

describe('ProductDetailSheet — ¿Por qué es apto? + tarjeta compartible', () => {
  it('un solo veredicto tocable, sin pill contradictoria, y botón de compartir', () => {
    const renderer = render({ food, offProduct, veganConfidence: 'medium' });
    const all = texts(renderer);
    expect(all).toContain('Parece apto, sin confirmar · ¿Por qué?');
    expect(all).not.toContain('Apto para veganos');
    expect(all).toContain('Compartir tarjeta');

    const why = renderer.root.findAll(
      (node) => node.props.accessibilityLabel === 'Parece apto, sin confirmar. ¿Por qué?'
    )[0];
    expect(why).toBeDefined();
    act(() => why.props.onPress());
    expect(texts(renderer).join(' ')).toContain('se contradicen');
  });

  it('sin producto OFF no hay tarjeta compartible', () => {
    const renderer = render({ food: { ...food, source: 'manual', barcode: null } });
    expect(texts(renderer)).not.toContain('Compartir tarjeta');
  });
});
