/**
 * Explicación honesta del veredicto vegano de un producto Open Food Facts.
 *
 * La confianza antigua (`high|medium|low|unknown`) perdía el motivo: la UI
 * no podía distinguir un sello vegano de una simple palabra en el nombre.
 * Esta función pura es ahora la única fuente de verdad para la pill de la
 * ficha, la hoja «¿Por qué?» y la tarjeta compartible. Nunca redondea una
 * duda a certeza: si las señales se contradicen, el estado es `parece`.
 */
import type { OpenFoodFactsProduct, VeganConfidence } from '@/types';

export type VeganStatus = 'apto' | 'parece' | 'no_apto' | 'sin_datos';

export type VeganReasonCode =
  | 'vegan_label'
  | 'ingredient_analysis_vegan'
  | 'ingredient_analysis_non_vegan'
  | 'maybe_vegan_analysis'
  | 'animal_keyword'
  | 'positive_keyword'
  | 'no_signal';

export type VeganWarningCode = 'conflicting_signals' | 'animal_traces' | 'animal_allergens';

export interface VeganReason {
  code: VeganReasonCode;
  /** Frase corta para tarjeta y resumen. */
  short: string;
  /** Frase completa para la hoja explicativa. */
  detail: string;
}

export interface VeganWarning {
  code: VeganWarningCode;
  detail: string;
}

export interface VeganStatusExplanation {
  status: VeganStatus;
  headline: string;
  reasons: VeganReason[];
  warnings: VeganWarning[];
  /** Compatibilidad con llamadores antiguos. */
  confidence: VeganConfidence;
}

export const ANIMAL_KEYWORDS = [
  'pollo', 'pavo', 'ternera', 'cerdo', 'cordero', 'buey', 'vaca',
  'jamón serrano', 'jamón ibérico', 'jamón cocido',
  'atún claro', 'salmón ahumado', 'anchoas', 'bacalao', 'merluza',
  'gambas', 'langostino', 'pulpo', 'calamar', 'mejillón',
  'huevo campero', 'huevos de gallina',
  'leche entera', 'leche semidesnatada', 'leche desnatada',
  'queso manchego', 'queso curado', 'mozzarella di bufala',
  'yogur griego', 'yogur natural',
  'mantequilla de vaca', 'nata para montar',
  'chicken', 'turkey', 'beef', 'pork', 'lamb', 'duck',
  'cow milk', 'goat milk', 'whey', 'casein', 'lactose',
  'egg white', 'egg yolk',
  'tuna fish', 'salmon fillet', 'shrimp', 'prawn',
  'gelatin', 'gelatina', 'colágeno', 'collagen',
];

export const VEGAN_POSITIVE_KEYWORDS = [
  'vegano', 'vegana', 'vegan', 'vegetal', 'vegetariano', 'vegetariana',
  'plant-based', 'plant based', 'a base de plantas',
  'soja', 'soy', 'tofu', 'seitán', 'seitan', 'tempeh',
  'avena', 'oat', 'almendra', 'almond', 'coco', 'coconut',
  'arroz', 'rice', 'guisante', 'pea protein', 'proteína de guisante',
  'heura', 'beyond', 'impossible', 'garden gourmet',
  'sin lactosa vegetal', 'alternativa vegetal',
];

const HEADLINES: Record<VeganStatus, string> = {
  apto: 'Apto para veganos',
  parece: 'Parece apto, sin confirmar',
  no_apto: 'No apto para veganos',
  sin_datos: 'Sin datos suficientes',
};

const CONFIDENCE: Record<VeganStatus, VeganConfidence> = {
  apto: 'high',
  parece: 'medium',
  no_apto: 'low',
  sin_datos: 'unknown',
};

/** Trazas/alérgenos de origen animal que merece la pena enseñar sin
 *  convertirlos en lenguaje de seguridad alimentaria: esto NO es información
 *  sobre alérgenos, solo una señal más de la ficha colaborativa. */
const ANIMAL_TRACE_LABELS: Record<string, string> = {
  'en:milk': 'leche',
  'en:eggs': 'huevo',
  'en:fish': 'pescado',
  'en:crustaceans': 'crustáceos',
  'en:molluscs': 'moluscos',
};

function animalTagLabels(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const labels = tags
    .map((tag) => ANIMAL_TRACE_LABELS[tag.toLowerCase()])
    .filter((label): label is string => !!label);
  return [...new Set(labels)];
}

function warningsFor(product: OpenFoodFactsProduct, conflicting: boolean): VeganWarning[] {
  const warnings: VeganWarning[] = [];
  if (conflicting) {
    warnings.push({
      code: 'conflicting_signals',
      detail:
        'Las señales se contradicen: hay sello vegano, pero el análisis de ingredientes detecta algo de origen animal. Hasta resolverlo, no lo damos por confirmado.',
    });
  }
  const traces = animalTagLabels(product.traces_tags);
  if (traces.length > 0) {
    warnings.push({
      code: 'animal_traces',
      detail: `Ojo: Open Food Facts indica posibles trazas de ${traces.join(', ')}. Eso no lo hace automáticamente no vegano, pero importa si tienes alergia.`,
    });
  }
  const allergens = animalTagLabels(product.allergens_tags);
  if (allergens.length > 0) {
    warnings.push({
      code: 'animal_allergens',
      detail: `Open Food Facts lista ${allergens.join(', ')} entre los alérgenos del producto. Revisa la etiqueta del envase: esto no sustituye la información de alérgenos del fabricante.`,
    });
  }
  return warnings;
}

function build(
  status: VeganStatus,
  reasons: VeganReason[],
  product: OpenFoodFactsProduct,
  conflicting = false
): VeganStatusExplanation {
  return {
    status,
    headline: HEADLINES[status],
    reasons,
    warnings: warningsFor(product, conflicting),
    confidence: CONFIDENCE[status],
  };
}

export function explainVeganStatus(product: OpenFoodFactsProduct): VeganStatusExplanation {
  const labels = product.labels_tags || [];
  const analysis = product.ingredients_analysis_tags || [];
  const hasVeganLabel = labels.some((t) => t === 'en:vegan' || t === 'en:vegan-society');
  const analysisVegan = analysis.includes('en:vegan');
  const analysisNonVegan = analysis.includes('en:non-vegan');
  const maybeVegan = analysis.includes('en:maybe-vegan');

  const labelReason: VeganReason = {
    code: 'vegan_label',
    short: 'Lleva sello vegano según Open Food Facts.',
    detail: 'El envase lleva sello vegano según Open Food Facts.',
  };
  const analysisReason: VeganReason = {
    code: 'ingredient_analysis_vegan',
    short: 'El análisis de ingredientes no detecta origen animal.',
    detail:
      'El análisis de ingredientes de Open Food Facts no detecta ingredientes de origen animal.',
  };
  const nonVeganReason: VeganReason = {
    code: 'ingredient_analysis_non_vegan',
    short: 'El análisis de ingredientes detecta origen animal.',
    detail:
      'El análisis de ingredientes de Open Food Facts detecta algún ingrediente de origen animal.',
  };

  if (hasVeganLabel && analysisNonVegan) {
    return build('parece', [labelReason, nonVeganReason], product, true);
  }
  if (hasVeganLabel) {
    return build('apto', analysisVegan ? [labelReason, analysisReason] : [labelReason], product);
  }
  if (analysisNonVegan) return build('no_apto', [nonVeganReason], product);
  if (analysisVegan) return build('apto', [analysisReason], product);

  const combined = `${product.product_name} ${product.brands || ''}`.toLowerCase();
  const animalKeyword = ANIMAL_KEYWORDS.find((kw) => combined.includes(kw.toLowerCase()));
  if (animalKeyword) {
    return build(
      'no_apto',
      [
        {
          code: 'animal_keyword',
          short: `El nombre sugiere origen animal («${animalKeyword}»).`,
          detail: `No hay sello ni análisis completo, pero el nombre o la marca sugieren origen animal («${animalKeyword}»).`,
        },
      ],
      product
    );
  }
  if (maybeVegan) {
    return build(
      'parece',
      [
        {
          code: 'maybe_vegan_analysis',
          short: 'El análisis de ingredientes no es concluyente.',
          detail:
            'El análisis de ingredientes de Open Food Facts lo marca como posiblemente vegano, sin confirmarlo. Revisa la etiqueta antes de comprarlo.',
        },
      ],
      product
    );
  }
  const positiveKeyword = VEGAN_POSITIVE_KEYWORDS.find((kw) =>
    combined.includes(kw.toLowerCase())
  );
  if (positiveKeyword) {
    return build(
      'parece',
      [
        {
          code: 'positive_keyword',
          short: `Solo nos basamos en el nombre («${positiveKeyword}»).`,
          detail: `No hay sello ni análisis completo; nos basamos solo en que el nombre sugiere un producto vegetal («${positiveKeyword}»). Revisa la etiqueta antes de comprarlo.`,
        },
      ],
      product
    );
  }
  return build(
    'sin_datos',
    [
      {
        code: 'no_signal',
        short: 'Open Food Facts no tiene datos completos de este producto.',
        detail:
          'Open Food Facts no tiene ingredientes completos ni sello de este producto. Si lo tienes delante, la etiqueta del envase manda.',
      },
    ],
    product
  );
}

export const VEGAN_EXPLANATION_LIMITS =
  'Las recetas cambian y Open Food Facts es una base colaborativa: puede haber errores o datos antiguos. La etiqueta del envase manda. Esto no es información sobre alérgenos.';

/** Fecha legible del dato OFF (`last_modified_t`, segundos Unix) o null. */
export function formatOffDataDate(lastModifiedT: number | null | undefined): string | null {
  if (!lastModifiedT || !Number.isFinite(lastModifiedT) || lastModifiedT <= 0) return null;
  const date = new Date(lastModifiedT * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
