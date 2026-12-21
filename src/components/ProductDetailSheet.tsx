/**
 * ProductDetailSheet — LA ficha de alimento de la app.
 *
 * Es la misma hoja para todos los flujos, de modo que el usuario ve siempre
 * la misma información y estética:
 *   · resultado de búsqueda por texto,
 *   · resultado de escaneo de código de barras,
 *   · selección desde "Recientes",
 *   · edición de una entrada ya registrada en el Diario (`editEntry`).
 *   · análisis IA de un plato (source `ai_photo`): nombre editable y opción
 *     de guardar como alimento habitual para no volver a gastar tokens.
 *
 * Auto-enriquecido: si el alimento tiene código de barras pero le faltan los
 * indicadores ricos (Nutri/Eco/NOVA, ingredientes, imagen grande) —caso
 * típico de recientes y entradas guardadas— los recupera de OpenFoodFacts
 * (caché local, instantáneo) y los fusiona. Así la ficha es consistente.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Input, Pill, ProgressRing } from '@/components/ui';
import { BottomSheet } from '@/components/BottomSheet';
import { EcoScoreBadge, NovaBadge, NutriScoreBadge } from '@/components/ScoreBadges';
import { ScoreInfoSheet, type ScoreKind } from '@/components/ScoreInfoSheet';
import { VeganWhySheet } from '@/components/VeganWhySheet';
import { ShareProductCard } from '@/components/ShareProductCard';
import { explainVeganStatus } from '@/utils/veganExplanation';
import { shareProductCard } from '@/utils/shareProductCard';
import { radii, semantic, spacing, useTheme } from '@/theme';
import { buildEntry, mealTypeForHour } from '@/utils/foodEntry';
import { track } from '@/lib/analytics';
import {
  FIELDS_WITHOUT_UNKNOWN_REPRESENTATION,
  NUTRITION_QUALITY_IMPOSSIBLE_TEXT,
  NUTRITION_QUALITY_SUSPICIOUS_TEXT,
  isSafeToPersist,
  validateProductNutrition,
} from '@/utils/productNutritionValidation';
import { useAuthStore } from '@/stores/authStore';
import { useDiaryStore } from '@/stores/diaryStore';
import { useCustomFoodStore } from '@/stores/customFoodStore';
import {
  canSuggestVeganAlternative,
  getProductByBarcode,
  getVeganConfidence,
} from '@/lib/openfoodfacts';
import { analysisToFood, correctMealAnalysis, manualVeganConfidence, type MealAnalysis } from '@/lib/mealVision';
import { MEAL_ICONS, MEAL_LABELS } from '@/components/AddFoodModal';
import type {
  FoodLogEntry,
  FoodPer100g,
  MealType,
  OpenFoodFactsProduct,
  VeganConfidence,
} from '@/types';

const SERVING_PRESETS = [50, 100, 150, 200];
const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

type MacroFieldName = (typeof FIELDS_WITHOUT_UNKNOWN_REPRESENTATION)[number];

/** Sólo para foto-IA: cuando una macro/energía/sodio estimada por la IA es
 *  'impossible', se ofrece edición manual de ese campo concreto — nunca se
 *  corrige sola. Misma lista de campos que el guard de guardado, importada,
 *  no reinventada. */
const MACRO_FIELD_LABELS: Record<MacroFieldName, string> = {
  calories: 'Calorías (kcal) por 100 g',
  protein_g: 'Proteína (g) por 100 g',
  carbs_g: 'Carbohidratos (g) por 100 g',
  fat_g: 'Grasa (g) por 100 g',
  fiber_g: 'Fibra (g) por 100 g',
  sugar_g: 'Azúcares (g) por 100 g',
  saturated_fat_g: 'Grasa saturada (g) por 100 g',
  sodium_mg: 'Sodio (mg) por 100 g',
};

/** Convierte una entry del diario a su forma per-100g para reusar la ficha. */
function entryToPer100g(e: FoodLogEntry): FoodPer100g {
  const ratio = e.serving_size_g > 0 ? 100 / e.serving_size_g : 0;
  const per = (v: number | null) => (v === null ? null : v * ratio);
  return {
    food_name: e.food_name,
    brand: e.brand,
    barcode: e.barcode,
    image_url: e.image_url,
    is_vegan: e.is_vegan,
    source: e.source ?? 'manual',
    source_ref: e.source_ref ?? null,
    calories: e.calories * ratio,
    protein_g: e.protein_g * ratio,
    carbs_g: e.carbs_g * ratio,
    fat_g: e.fat_g * ratio,
    fiber_g: e.fiber_g * ratio,
    sugar_g: e.sugar_g * ratio,
    saturated_fat_g: e.saturated_fat_g * ratio,
    sodium_mg: e.sodium_mg * ratio,
    vitamin_b12_mcg: per(e.vitamin_b12_mcg),
    iron_mg: per(e.iron_mg),
    zinc_mg: per(e.zinc_mg),
    calcium_mg: per(e.calcium_mg),
    omega3_g: per(e.omega3_g),
    vitamin_d_mcg: per(e.vitamin_d_mcg),
    vitamin_b12_known: e.vitamin_b12_known,
    iron_known: e.iron_known,
    zinc_known: e.zinc_known,
    calcium_known: e.calcium_known,
    omega3_known: e.omega3_known,
    vitamin_d_known: e.vitamin_d_known,
  };
}

function MacroRingChip({
  label,
  value,
  target,
  unit,
  color,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
  color: string;
}) {
  const t = useTheme();
  const progress = target > 0 ? Math.min(1, value / target) : 0;
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <ProgressRing progress={progress} size={64} strokeWidth={5} color={color}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: t.text }}>
          {Math.round(value)}
        </Text>
      </ProgressRing>
      <Text style={{ color: t.textMuted, fontSize: 10, marginTop: 3 }}>{label}</Text>
      <Text style={{ color: t.textMuted, fontSize: 9 }}>{unit}</Text>
    </View>
  );
}

/**
 * Auditoría de cantidades/escalado nutricional: el número de decimales se
 * decidía por la MAGNITUD del valor (`<1`→2 dec., `<10`→1 dec., `≥10`→0 —
 * redondeado a entero), no por la precisión con la que `buildEntry()` lo va
 * a persistir en `food_log` (fibra/azúcares/grasa saturada/hierro/zinc/
 * calcio: siempre 1 decimal; B12/vitamina D: siempre 2 — sea cual sea la
 * magnitud). Con una ración que escalara cualquiera de estos por encima de
 * 10, la ficha lo mostraba redondeado a entero (p. ej. "25 g" de azúcares)
 * mientras food_log guardaba el valor con su decimal real (25,4 g) — la
 * ficha y lo guardado dejaban de coincidir. Ahora cada llamada indica los
 * decimales reales de ESE campo (ver los `decimals=` en cada `<MicroRow>` de
 * abajo), y aquí sólo se formatea con ellos, sin volver a decidir nada por
 * magnitud. */
function MicroRow({
  label,
  value,
  unit,
  decimals,
}: {
  label: string;
  value: number | null;
  unit: string;
  decimals: number;
}) {
  const t = useTheme();
  if (value === null || value === undefined) return null;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text style={{ color: t.textSecondary, fontSize: 12 }}>{label}</Text>
      <Text style={{ color: t.text, fontSize: 12, fontWeight: '700' }}>
        {value.toFixed(decimals)} {unit}
      </Text>
    </View>
  );
}

export function ProductDetailSheet({
  food: foodProp,
  editEntry,
  lockedMealType,
  initialGrams,
  offProduct: offProductProp,
  onClose,
  onAdded,
  onSaved,
  onDelete,
  onShowAlternatives,
  veganConfidence,
  notice,
  profile,
  isPro,
  analysis,
  onCorrected,
  onVeganCorrected,
}: {
  food?: FoodPer100g | null;
  editEntry?: FoodLogEntry | null;
  lockedMealType?: MealType | null;
  initialGrams?: number;
  offProduct?: OpenFoodFactsProduct | null;
  onClose: () => void;
  onAdded?: (message: string) => void;
  onSaved?: () => void;
  onDelete?: () => void;
  onShowAlternatives?: (product: OpenFoodFactsProduct) => void;
  veganConfidence?: VeganConfidence;
  notice?: { tone: 'warn' | 'info'; text: string } | null;
  profile?: {
    calorie_target: number;
    protein_target_g: number;
    carbs_target_g: number;
    fat_target_g: number;
  } | null;
  /** Sólo para el flujo de foto-IA: permite recalcular macros si la IA se equivocó. */
  isPro?: boolean;
  analysis?: MealAnalysis | null;
  onCorrected?: (analysis: MealAnalysis) => void;
  /** Corrección manual (gratis) de si el plato es vegano — auditoría del paywall de foto-IA, P1. */
  onVeganCorrected?: (isVegan: boolean) => void;
}) {
  const t = useTheme();
  const user = useAuthStore((s) => s.user);
  const { addEntry, selectedDate } = useDiaryStore();
  const createCustomFood = useCustomFoodStore((s) => s.createCustomFood);

  const isEdit = !!editEntry;
  const baseFood = useMemo<FoodPer100g | null>(
    () => (editEntry ? entryToPer100g(editEntry) : foodProp ?? null),
    [editEntry, foodProp]
  );
  // Sólo activo cuando el alimento viene de la IA por foto (movido aquí,
  // antes de `meal`, porque su preselección por hora lo necesita).
  const isAiPhoto = baseFood?.source === 'ai_photo' && !isEdit;

  const [food, setFood] = useState<FoodPer100g | null>(baseFood);
  const [offProduct, setOffProduct] = useState<OpenFoodFactsProduct | null>(offProductProp ?? null);
  const [confidence, setConfidence] = useState<VeganConfidence | undefined>(veganConfidence);

  const [grams, setGrams] = useState(String(initialGrams ?? editEntry?.serving_size_g ?? 100));
  // Resultado de foto-IA: preselecciona una comida por hora (editable, nunca
  // bloqueada — a diferencia de `lockedMealType`, que oculta el selector
  // entero) para que guardar no exija siempre un toque extra obligatorio
  // (auditoría IA→resultado→guardar). Otros flujos (búsqueda, código de
  // barras, edición) no se ven afectados: siguen arrancando en `null` salvo
  // que ya vinieran con `lockedMealType`/`editEntry.meal_type`.
  const [meal, setMeal] = useState<MealType | null>(
    lockedMealType ?? editEntry?.meal_type ?? (isAiPhoto ? mealTypeForHour(new Date().getHours()) : null)
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);
  const [infoKind, setInfoKind] = useState<ScoreKind | null>(null);
  const [whyVisible, setWhyVisible] = useState(false);
  const [sharingCard, setSharingCard] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const shareCardRef = useRef<View>(null);

  // Ediciones manuales de macros — sólo relevantes cuando la estimación de
  // foto-IA resulta 'impossible' (ver más abajo). Se guarda el texto tal
  // cual lo escribe el usuario (nunca el número ya parseado) para no pelear
  // con decimales a medio escribir, igual que ya hace `grams` en esta misma
  // pantalla. Nunca corrige nada sola: sólo aplica lo que el usuario tecleó.
  const [macroEdits, setMacroEdits] = useState<Partial<Record<MacroFieldName, string>>>({});

  // Corrección manual (gratis) de si el plato es vegano — auditoría del
  // paywall de foto-IA, cierre del P1: `is_vegan`/`vegan_confidence` no
  // tenían ninguna vía de corrección sin Pro, a diferencia de las macros.
  // Mismo patrón que `macroEdits`: null = sin corrección, no se toca `food`.
  const [veganOverride, setVeganOverride] = useState<boolean | null>(null);

  // — Edición del nombre y opción "guardar como habitual" —
  // (`isAiPhoto` ya se calculó más arriba, junto a `baseFood`) así el usuario
  // puede corregir un fallo de etiquetado ("carne" → "seitán con verduras") y
  // persistirlo para no volver a gastar tokens la próxima vez.
  const [editedName, setEditedName] = useState(baseFood?.food_name ?? '');
  const [saveAsCustom, setSaveAsCustom] = useState(false);

  // — Corrección Pro: recalcula macros si la IA se equivocó de plato —
  const [correcting, setCorrecting] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const canCorrect =
    isAiPhoto && isPro && !!analysis && editedName.trim().length >= 2 &&
    editedName.trim() !== (baseFood?.food_name ?? '').trim();

  const handleCorrect = async () => {
    if (!analysis || !canCorrect) return;
    setCorrecting(true);
    setCorrectionError(null);
    const res = await correctMealAnalysis(editedName.trim(), analysis);
    setCorrecting(false);
    if (!res.ok) {
      setCorrectionError(
        res.reason === 'not_pro'
          ? 'Esta función es sólo para usuarios Pro.'
          : res.message ?? 'No se pudo recalcular. Inténtalo de nuevo.'
      );
      return;
    }
    onCorrected?.(res.analysis);
    setFood((prev) => ({ ...analysisToFood(res.analysis), ...(prev?.image_url ? { image_url: prev.image_url } : {}) }));
    setEditedName(res.analysis.food_name);
    setConfidence(res.analysis.vegan_confidence);
    setMacroEdits({}); // nueva estimación de la IA: las ediciones de la anterior ya no aplican
    // El recálculo trae su propio veredicto de veganismo — sustituye a
    // cualquier corrección manual previa, no se acumulan (auditoría, test 4).
    setVeganOverride(null);
  };

  /** Corrección manual, gratis, de si el plato es vegano — nunca llama a Gemini. */
  const handleSetVegan = (isVegan: boolean) => {
    setVeganOverride(isVegan);
    setConfidence(manualVeganConfidence(isVegan));
    onVeganCorrected?.(isVegan);
  };

  // Instrumentación del resultado de foto-IA (auditoría IA→resultado→
  // guardar): "visto" una vez por resultado mostrado, y "descartado" si el
  // sheet se cierra sin haber guardado — sin importar cuántos de los 4
  // gestos de cierre del BottomSheet (tap fuera/handle/swipe/atrás) lo
  // disparen, porque todos acaban desmontando este componente una única vez,
  // y el cleanup de un efecto sólo corre una vez por desmontaje. `savedRef`
  // (no state: no debe causar un re-render ni resetearse entre renders) es
  // lo único que decide si ese cierre cuenta como guardado o como
  // descartado. Nunca incluye nombre/macros/imagen/barcode — sólo mide que
  // el paso ocurrió.
  const savedRef = useRef(false);
  useEffect(() => {
    if (!isAiPhoto) return;
    track('photo_result_viewed');
    return () => {
      if (!savedRef.current) track('photo_result_discarded');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auditoría del flujo de foto-IA: cerrar este resultado sin guardar tira
  // el análisis entero — para Free (1 a la semana) eso significa repetir la
  // única foto de la semana, y a cualquiera le cuesta una llamada a Gemini
  // ya gastada. Un toque accidental en el fondo, en el handle, o el propio
  // gesto de deslizar hacia abajo (los 4 gestos de cierre del BottomSheet)
  // lo perdían sin ningún aviso. Sólo se pregunta en este caso concreto —
  // foto-IA con un análisis todavía sin guardar; el resto de la ficha
  // (búsqueda, código de barras, edición) sigue cerrándose igual que
  // siempre, sin ningún paso de más. Cuando SÍ se guarda, `commit()` marca
  // `savedRef` antes de llamar a `onClose()` directamente (sin pasar por
  // aquí), así que un guardado con éxito nunca dispara esta confirmación.
  const handleRequestClose = () => {
    if (isAiPhoto && !savedRef.current) {
      Alert.alert(
        '¿Descartar este análisis?',
        'Si sales ahora perderás este resultado y tendrás que volver a analizar la foto.',
        [
          { text: 'Seguir aquí', style: 'cancel' },
          { text: 'Descartar', style: 'destructive', onPress: onClose },
        ]
      );
      return;
    }
    onClose();
  };

  useEffect(() => {
    setFood(baseFood);
    setEditedName(baseFood?.food_name ?? '');
    setMacroEdits({});
    setVeganOverride(null);
    if (!baseFood) return;
    const needsRich =
      !baseFood.nutriscore_grade && !baseFood.ecoscore_grade && !baseFood.nova_group && !baseFood.ingredients_text;
    // Sin `offProductProp` (recientes/entradas guardadas) se recupera la
    // ficha OFF también cuando ya hay scores: sin ella no hay explicación
    // «¿Por qué es apto?» ni tarjeta compartible. En edición del diario
    // basta el enriquecido clásico de indicadores.
    if (
      !offProductProp &&
      baseFood.barcode &&
      baseFood.source === 'openfoodfacts' &&
      (needsRich || !isEdit)
    ) {
      let cancelled = false;
      void getProductByBarcode(baseFood.barcode).then((p) => {
        if (cancelled || !p) return;
        setOffProduct(p);
        setConfidence(getVeganConfidence(p));
        setFood((prev) =>
          prev
            ? {
                ...prev,
                nutriscore_grade: p.nutriscore_grade ?? prev.nutriscore_grade ?? null,
                ecoscore_grade: p.ecoscore_grade ?? prev.ecoscore_grade ?? null,
                nova_group: p.nova_group ?? prev.nova_group ?? null,
                ingredients_text: p.ingredients_text ?? prev.ingredients_text ?? null,
                image_large_url: p.image_front_large_url ?? prev.image_large_url ?? null,
              }
            : prev
        );
      });
      return () => {
        cancelled = true;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFood]);

  if (!food) return null;

  // Aplica las ediciones manuales de macros (sólo relevantes en foto-IA,
  // ver `macroEdits` más arriba) sobre `food` SIN mutarlo ni tocar
  // normalizeProduct/FoodPer100g — `food` conserva siempre la estimación
  // original de la IA; `effectiveFood` es lo que se valida y, si procede,
  // lo que se guarda. Se ignora en silencio cualquier texto no parseable
  // (p. ej. a medio escribir) en vez de "corregirlo": simplemente no se
  // aplica todavía, se sigue mostrando el valor anterior.
  const effectiveFood: FoodPer100g = { ...food };
  for (const field of FIELDS_WITHOUT_UNKNOWN_REPRESENTATION) {
    const raw = macroEdits[field];
    if (raw === undefined) continue;
    const parsed = parseFloat(raw.replace(',', '.'));
    if (Number.isFinite(parsed)) effectiveFood[field] = parsed;
  }
  // Corrección manual de veganismo (ver `veganOverride` más arriba): mismo
  // criterio que las macros — sólo se aplica si el usuario la ha tocado.
  if (veganOverride !== null) effectiveFood.is_vegan = veganOverride;

  // Cálculo puro y barato (comparaciones numéricas, sin red ni estado) — no
  // necesita memoización; se recalcula con cada render igual que `cal`/`prot`
  // más abajo, que ya siguen el mismo patrón.
  const nutritionQuality = validateProductNutrition(effectiveFood);
  const impossibleMacroFields = isAiPhoto
    ? FIELDS_WITHOUT_UNKNOWN_REPRESENTATION.filter((f) => nutritionQuality.fields[f].status === 'impossible')
    : [];

  const g = parseFloat(grams.replace(',', '.')) || 0;
  const scale = g / 100;

  const cal = Math.round(effectiveFood.calories * scale);
  const prot = Math.round(effectiveFood.protein_g * scale * 10) / 10;
  const carb = Math.round(effectiveFood.carbs_g * scale * 10) / 10;
  const fat = Math.round(effectiveFood.fat_g * scale * 10) / 10;

  const calTarget = profile?.calorie_target ?? 0;
  const protTarget = profile?.protein_target_g ?? 0;
  const carbTarget = profile?.carbs_target_g ?? 0;
  const fatTarget = profile?.fat_target_g ?? 0;

  const sugars = Math.round(effectiveFood.sugar_g * scale * 10) / 10;
  const satFat = Math.round(effectiveFood.saturated_fat_g * scale * 10) / 10;
  const fiber = Math.round(effectiveFood.fiber_g * scale * 10) / 10;
  const salt = food.salt_g != null ? Math.round(food.salt_g * scale * 100) / 100 : null;
  const sodium = Math.round(effectiveFood.sodium_mg * scale);

  const commit = async () => {
    const parsed = parseFloat(grams.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Introduce una cantidad válida en gramos');
      if (isAiPhoto) track('photo_entry_save_failed', { reason: 'invalid_grams' });
      return;
    }
    const target = lockedMealType ?? meal;
    if (!target) {
      setError('Elige a qué comida añadirlo (desayuno, comida, cena o snack).');
      if (isAiPhoto) track('photo_entry_save_failed', { reason: 'meal_not_selected' });
      return;
    }
    if (!user) return;

    // En modo foto-IA, sustituimos el nombre por el corregido por el usuario,
    // y usamos effectiveFood (con las correcciones manuales de macros ya
    // aplicadas, si las hubo) en vez de food — es lo único que puede volver
    // 'impossible' un dato en 'valid'/'suspicious': nunca se corrige solo.
    const finalName = isAiPhoto ? editedName.trim() || effectiveFood.food_name : effectiveFood.food_name;
    const finalFood: FoodPer100g = { ...effectiveFood, food_name: finalName };

    // P0 plausibilidad: un producto con una MACRO (o energía/sodio)
    // 'impossible' no debe poder convertirse en entry — a diferencia de los
    // 6 micronutrientes (que buildEntry() ya excluye campo a campo,
    // persistiéndolos como "desconocido" sin tocar el resto), las macros
    // son NOT NULL en food_log hoy: no hay forma de "guardar sin ese
    // campo", así que aquí, antes de llegar a buildEntry()/addEntry(), se
    // bloquea el guardado entero. Un micronutriente impossible por sí solo
    // NO bloquea (isSafeToPersist lo distingue) — sigue el mismo camino de
    // siempre. 'suspicious' nunca bloquea, en ningún campo (el banner de
    // arriba ya avisa).
    if (!isSafeToPersist(nutritionQuality)) {
      setError(
        isAiPhoto
          ? 'Corrige los valores marcados arriba antes de guardar.'
          : 'No se puede guardar: algunos datos nutricionales de este producto parecen incorrectos.'
      );
      if (isAiPhoto) track('photo_entry_save_failed', { reason: 'nutrition_impossible' });
      return;
    }

    setBusy(true);

    if (isEdit && editEntry) {
      // Edición atómica (auditoría del Diario, Bug A): reutiliza el MISMO
      // id de la entry original en vez de borrarla y crear una nueva — sin
      // esto, un fallo permanente justo entre el delete y el insert podía
      // perder la entrada por completo (ni la vieja ni la nueva llegaban a
      // Supabase). addEntry() ahora hace un upsert remoto por id: si el id
      // ya existe en el servidor lo actualiza, si no (p. ej. nunca llegó a
      // sincronizar estando offline) lo crea — un único intento, atómico.
      const next = buildEntry(finalFood, parsed, target, editEntry.date, user.id, editEntry.id);
      const { error: err } = await addEntry(next);
      setBusy(false);
      if (err) setError(err);
      else onSaved?.();
      return;
    }

    // Guardar como alimento habitual (sólo en foto-IA y si el usuario lo marcó).
    // Lo hacemos antes del entry y NO bloqueamos si falla: el alta en diario
    // es lo importante; el favorito es opcional.
    if (isAiPhoto && saveAsCustom && finalName.length >= 2) {
      void createCustomFood(user.id, {
        name: finalName,
        brand: finalFood.brand ?? null,
        image_url: null,
        is_vegan: finalFood.is_vegan,
        calories_per_100g: finalFood.calories,
        protein_per_100g: finalFood.protein_g,
        carbs_per_100g: finalFood.carbs_g,
        fat_per_100g: finalFood.fat_g,
        fiber_per_100g: finalFood.fiber_g,
        sugar_per_100g: finalFood.sugar_g,
        saturated_fat_per_100g: finalFood.saturated_fat_g,
        sodium_mg_per_100g: finalFood.sodium_mg,
        vitamin_b12_mcg_per_100g: finalFood.vitamin_b12_mcg,
        iron_mg_per_100g: finalFood.iron_mg,
        zinc_mg_per_100g: finalFood.zinc_mg,
        calcium_mg_per_100g: finalFood.calcium_mg,
        omega3_g_per_100g: finalFood.omega3_g,
        vitamin_d_mcg_per_100g: finalFood.vitamin_d_mcg,
      } as any);
    }

    const entry = buildEntry(finalFood, parsed, target, selectedDate, user.id);
    const { error: err } = await addEntry(entry);
    setBusy(false);
    if (err) {
      setError(err);
      if (isAiPhoto) track('photo_entry_save_failed', { reason: 'server_error' });
    } else {
      // Marca el resultado como guardado ANTES de cerrar: el cleanup del
      // efecto de arriba lee `savedRef` al desmontar y no debe contar este
      // cierre (disparado por el propio guardado) como un descarte.
      savedRef.current = true;
      onAdded?.(`${finalName} añadido a ${MEAL_LABELS[target]}`);
      onClose();
    }
  };

  const canAlt = !isEdit && !!offProduct && canSuggestVeganAlternative(offProduct) && !!onShowAlternatives;

  // «¿Por qué es apto?» + tarjeta compartible: solo productos OFF con
  // código que coincida con el alimento mostrado. Nunca foto-IA, nunca
  // corrección manual y nunca edición del diario como si fuera veredicto.
  const matchedOffProduct =
    offProduct && food.barcode && offProduct.code === food.barcode ? offProduct : null;
  const veganExplanation =
    matchedOffProduct && !isAiPhoto && veganOverride === null
      ? explainVeganStatus(matchedOffProduct)
      : null;
  const canShareCard =
    !!matchedOffProduct && !!veganExplanation && !isEdit && food.source === 'openfoodfacts';

  const handleShareCard = async () => {
    if (!canShareCard || sharingCard || !veganExplanation) return;
    setSharingCard(true);
    setShareError(null);
    // Pequeña espera para que la foto del producto de la tarjeta oculta
    // termine de cargar antes de capturarla; si no carga, la tarjeta se
    // genera sin foto en vez de bloquear el compartir.
    await new Promise((resolve) => setTimeout(resolve, 350));
    const { error: shareErr } = await shareProductCard(shareCardRef);
    setSharingCard(false);
    if (shareErr) {
      setShareError(shareErr);
    } else {
      track('product_card_shared', { status: veganExplanation.status });
    }
  };
  const hasAnyScore = !!(food.nutriscore_grade || food.ecoscore_grade || food.nova_group);
  const heroImage = food.image_large_url || food.image_url;

  return (
    <BottomSheet
      visible={true}
      onClose={handleRequestClose}
      footer={
        <View style={{ gap: spacing.sm }}>
          {error ? <Text style={{ color: semantic.danger, fontSize: 13 }}>{error}</Text> : null}
          <Button
            title={isEdit ? 'Guardar cambios' : 'Añadir al diario'}
            onPress={commit}
            loading={busy}
          />
          {isEdit && onDelete ? (
            <Pressable
              onPress={() => {
                onDelete();
                onClose();
              }}
              style={{ alignItems: 'center', paddingVertical: spacing.xs }}
            >
              <Text style={{ color: semantic.danger, fontWeight: '700', fontSize: 14 }}>
                Eliminar del diario
              </Text>
            </Pressable>
          ) : null}
        </View>
      }
    >
      <View style={{ gap: spacing.lg, paddingTop: spacing.sm }}>
        {notice ? (
          <View
            style={{
              flexDirection: 'row',
              gap: spacing.sm,
              padding: spacing.md,
              borderRadius: radii.md,
              backgroundColor: notice.tone === 'warn' ? 'rgba(239,68,68,0.10)' : t.primarySoft,
              borderLeftWidth: 3,
              borderLeftColor: notice.tone === 'warn' ? semantic.danger : t.primary,
            }}
          >
            <Ionicons
              name={(notice.tone === 'warn' ? 'warning-outline' : 'information-circle-outline') as never}
              size={18}
              color={notice.tone === 'warn' ? semantic.danger : t.primary}
              style={{ marginTop: 1 }}
            />
            <Text style={{ flex: 1, color: t.text, fontSize: 13, lineHeight: 18 }}>{notice.text}</Text>
          </View>
        ) : null}

        {/* ── Hero ─────────────────────────────────────────── */}
        <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
          {heroImage && !imageBroken ? (
            <Image
              source={{ uri: heroImage }}
              style={{ width: 96, height: 96, borderRadius: radii.lg, backgroundColor: t.separator }}
              resizeMode="cover"
              onError={() => setImageBroken(true)}
            />
          ) : (
            <View
              style={{
                width: 96,
                height: 96,
                borderRadius: radii.lg,
                backgroundColor: t.separator,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={'fast-food-outline' as never} size={36} color={t.textMuted} />
            </View>
          )}
          <View style={{ flex: 1, gap: 4, paddingTop: 2 }}>
            {isAiPhoto ? (
              <TextInput
                value={editedName}
                onChangeText={setEditedName}
                multiline
                placeholder="Nombre del plato"
                placeholderTextColor={t.textMuted}
                style={{
                  fontSize: 20,
                  fontWeight: '700',
                  color: t.text,
                  lineHeight: 24,
                  borderWidth: 1,
                  borderColor: t.inputBorder,
                  borderRadius: radii.md,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: 6,
                  backgroundColor: t.inputBg,
                  minHeight: 44,
                }}
              />
            ) : (
              <Text
                style={{ fontSize: 22, fontWeight: '700', color: t.text, lineHeight: 26 }}
                numberOfLines={3}
              >
                {food.food_name}
              </Text>
            )}
            {food.brand ? <Text style={{ color: t.textMuted, fontSize: 13 }}>{food.brand}</Text> : null}
            <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap', marginTop: 4 }}>
              {veganExplanation ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${veganExplanation.headline}. ¿Por qué?`}
                  onPress={() => {
                    track('vegan_why_opened', { status: veganExplanation.status });
                    setWhyVisible(true);
                  }}
                  hitSlop={6}
                >
                  <Pill
                    text={`${veganExplanation.headline} · ¿Por qué?`}
                    color={
                      veganExplanation.status === 'apto'
                        ? semantic.success
                        : veganExplanation.status === 'parece'
                          ? semantic.warning
                          : veganExplanation.status === 'no_apto'
                            ? semantic.danger
                            : t.textMuted
                    }
                  />
                </Pressable>
              ) : confidence === 'medium' ? (
                <Pill text="Parece apto para veganos" color={semantic.warning} />
              ) : confidence === 'low' ? (
                <Pill text="No apto para veganos" color={semantic.danger} />
              ) : effectiveFood.is_vegan ? (
                <Pill text="Apto para veganos" color={semantic.success} />
              ) : confidence === 'unknown' ? (
                <Pill text="Sin datos suficientes" color={t.textMuted} />
              ) : null}
            </View>
            {isAiPhoto ? (
              <View style={{ gap: 2, marginTop: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                  <Text style={{ color: t.textSecondary, fontSize: 11, fontWeight: '700' }}>
                    ¿Es apto para veganos?
                  </Text>
                  <Pressable
                    onPress={() => handleSetVegan(true)}
                    style={{
                      paddingHorizontal: spacing.sm,
                      paddingVertical: 3,
                      borderRadius: radii.pill,
                      borderWidth: 1.5,
                      borderColor: effectiveFood.is_vegan ? semantic.success : t.cardBorder,
                      backgroundColor: effectiveFood.is_vegan ? t.primarySoft : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: effectiveFood.is_vegan ? semantic.success : t.textSecondary,
                      }}
                    >
                      Sí
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleSetVegan(false)}
                    style={{
                      paddingHorizontal: spacing.sm,
                      paddingVertical: 3,
                      borderRadius: radii.pill,
                      borderWidth: 1.5,
                      borderColor: !effectiveFood.is_vegan ? semantic.danger : t.cardBorder,
                      backgroundColor: !effectiveFood.is_vegan ? t.card : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: !effectiveFood.is_vegan ? semantic.danger : t.textSecondary,
                      }}
                    >
                      No
                    </Text>
                  </Pressable>
                </View>
                <Text style={{ color: t.textMuted, fontSize: 10 }}>
                  Corrige aquí si crees que la IA se ha equivocado — es tu corrección, no una verificación.
                </Text>
              </View>
            ) : null}
            {isAiPhoto ? (
              <Text style={{ color: t.textMuted, fontSize: 11, marginTop: 2 }}>
                Toca para corregir el nombre si la IA se ha confundido.
              </Text>
            ) : null}
            {isAiPhoto && isPro ? (
              <Pressable
                onPress={handleCorrect}
                disabled={!canCorrect || correcting}
                hitSlop={6}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, opacity: !canCorrect || correcting ? 0.4 : 1 }}
              >
                <Ionicons name={(correcting ? 'sync' : 'sparkles') as never} size={14} color={t.primary} />
                <Text style={{ color: t.primary, fontSize: 12, fontWeight: '700' }}>
                  {correcting ? 'Recalculando macros…' : 'Recalcular macros con IA'}
                </Text>
              </Pressable>
            ) : isAiPhoto ? (
              <Text style={{ color: t.primary, fontSize: 11, marginTop: 4, fontWeight: '600' }}>
                Con Pro, la IA recalcula los macros al corregir el plato ✨
              </Text>
            ) : null}
            {correctionError ? (
              <Text style={{ color: semantic.danger, fontSize: 11, marginTop: 2 }}>{correctionError}</Text>
            ) : null}
          </View>
        </View>

        {/* ── Scores (Nutri / Eco / NOVA) ─────────────────────── */}
        {hasAnyScore ? (
          <View style={{ gap: spacing.xs }}>
            <View
              style={{
                flexDirection: 'row',
                gap: spacing.md,
                padding: spacing.md,
                backgroundColor: t.background,
                borderRadius: radii.lg,
                borderWidth: 1,
                borderColor: t.cardBorder,
              }}
            >
              {food.nutriscore_grade ? (
                <NutriScoreBadge grade={food.nutriscore_grade} onInfo={(k) => setInfoKind(k)} />
              ) : null}
              {food.ecoscore_grade ? (
                <EcoScoreBadge grade={food.ecoscore_grade} onInfo={(k) => setInfoKind(k)} />
              ) : null}
              {food.nova_group ? (
                <NovaBadge group={food.nova_group} onInfo={(k) => setInfoKind(k)} />
              ) : null}
            </View>
            <Text style={{ color: t.textMuted, fontSize: 11, paddingHorizontal: 2 }}>
              Toca cualquier indicador para entender qué significa.
            </Text>
          </View>
        ) : null}

        {/* ── Aviso de plausibilidad nutricional (P0) ─────────────────
            Señal mínima y honesta: nunca "0 mg de hierro" cuando el dato es
            impossible/desconocido — sólo un aviso genérico, salvo en
            foto-IA con una macro impossible, donde además se ofrece
            corregirla a mano (única fuente que puede producir ese error:
            la estimación de la IA, no un dato de terceros como OFF). Mismo
            patrón visual que "needs_review"/"unsupported" en
            SupplementEditor. */}
        {impossibleMacroFields.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
              <Ionicons name={'close-circle-outline' as never} size={15} color={semantic.danger} style={{ marginTop: 1 }} />
              <Text style={{ color: semantic.danger, fontSize: 12, fontWeight: '600', flex: 1 }}>
                La IA estimó algunos valores de forma poco fiable. Corrígelos para poder guardar esta comida.
              </Text>
            </View>
            {impossibleMacroFields.map((fieldName) => (
              <Input
                key={fieldName}
                label={MACRO_FIELD_LABELS[fieldName]}
                keyboardType="decimal-pad"
                value={macroEdits[fieldName] ?? String(food[fieldName])}
                onChangeText={(text) => setMacroEdits((prev) => ({ ...prev, [fieldName]: text }))}
              />
            ))}
          </View>
        ) : nutritionQuality.overall !== 'clean' ? (
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
            <Ionicons
              name={(nutritionQuality.overall === 'has_impossible' ? 'close-circle-outline' : 'alert-circle-outline') as never}
              size={15}
              color={nutritionQuality.overall === 'has_impossible' ? semantic.danger : semantic.warning}
              style={{ marginTop: 1 }}
            />
            <Text
              style={{
                color: nutritionQuality.overall === 'has_impossible' ? semantic.danger : semantic.warning,
                fontSize: 12,
                fontWeight: '600',
                flex: 1,
              }}
            >
              {nutritionQuality.overall === 'has_impossible'
                ? NUTRITION_QUALITY_IMPOSSIBLE_TEXT
                : NUTRITION_QUALITY_SUSPICIOUS_TEXT}
            </Text>
          </View>
        ) : null}

        {/* ── Macros (por ración seleccionada) ────────────────────── */}
        <View style={{ flexDirection: 'row', gap: spacing.xs }}>
          <MacroRingChip label="Cal" value={cal} target={calTarget} unit="kcal" color={semantic.success} />
          <MacroRingChip label="Prot" value={prot} target={protTarget} unit="g" color={semantic.protein} />
          <MacroRingChip label="Carbs" value={carb} target={carbTarget} unit="g" color={semantic.carbs} />
          <MacroRingChip label="Grasa" value={fat} target={fatTarget} unit="g" color={semantic.fat} />
        </View>

        {/* ── Cantidad ─────────────────────────────────────── */}
        <View style={{ gap: spacing.sm }}>
          <Text style={{ color: t.textSecondary, fontSize: 13, fontWeight: '600' }}>Cantidad (g)</Text>
          <View style={{ flexDirection: 'row', gap: spacing.xs }}>
            {SERVING_PRESETS.map((preset) => {
              const active = parseInt(grams, 10) === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setGrams(String(preset))}
                  style={{
                    paddingHorizontal: spacing.md,
                    paddingVertical: 6,
                    borderRadius: radii.pill,
                    borderWidth: 1.5,
                    borderColor: active ? t.primary : t.cardBorder,
                    backgroundColor: active ? t.primarySoft : 'transparent',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: active ? t.primary : t.textSecondary }}>
                    {preset}g
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={grams}
            onChangeText={(v) => {
              setGrams(v);
              setError(null);
            }}
            keyboardType="numeric"
            selectTextOnFocus
            style={{
              backgroundColor: t.inputBg,
              borderColor: t.inputBorder,
              borderWidth: 1,
              borderRadius: radii.lg,
              paddingHorizontal: spacing.lg,
              paddingVertical: 12,
              fontSize: 17,
              fontWeight: '700',
              color: t.text,
            }}
            placeholder="100"
            placeholderTextColor={t.textMuted}
          />
        </View>

        {/* ── Selector de comida ────────────────────────────── */}
        {lockedMealType ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              padding: spacing.md,
              borderRadius: radii.lg,
              backgroundColor: t.primarySoft,
              borderWidth: 1,
              borderColor: t.primary,
            }}
          >
            <Text style={{ fontSize: 18 }}>{MEAL_ICONS[lockedMealType]}</Text>
            <Text style={{ flex: 1, color: t.primary, fontWeight: '700', fontSize: 14 }}>
              Se añadirá a {MEAL_LABELS[lockedMealType]}
            </Text>
            <Ionicons name={'lock-closed' as never} size={14} color={t.primary} />
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            <Text style={{ color: t.textSecondary, fontSize: 13, fontWeight: '600' }}>
              ¿A qué comida lo añades?
            </Text>
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              {MEAL_ORDER.map((m) => (
                <Pressable
                  key={m}
                  onPress={() => {
                    setMeal(m);
                    setError(null);
                  }}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    paddingVertical: spacing.sm,
                    paddingHorizontal: spacing.xs,
                    borderRadius: radii.md,
                    borderWidth: 1.5,
                    borderColor: meal === m ? t.primary : t.cardBorder,
                    backgroundColor: meal === m ? t.primarySoft : 'transparent',
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 16 }}>{MEAL_ICONS[m]}</Text>
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: '700',
                      color: meal === m ? t.primary : t.textSecondary,
                      textAlign: 'center',
                    }}
                    numberOfLines={1}
                  >
                    {MEAL_LABELS[m]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* ── Guardar como alimento habitual (sólo en foto-IA) ───────── */}
        {isAiPhoto ? (
          <Pressable
            onPress={() => setSaveAsCustom((v) => !v)}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: spacing.sm,
              padding: spacing.md,
              borderRadius: radii.lg,
              borderWidth: 1.5,
              borderColor: saveAsCustom ? t.primary : t.cardBorder,
              backgroundColor: saveAsCustom ? t.primarySoft : 'transparent',
            }}
          >
            <Ionicons
              name={(saveAsCustom ? 'checkbox' : 'square-outline') as never}
              size={22}
              color={saveAsCustom ? t.primary : t.textMuted}
              style={{ marginTop: 1 }}
            />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontWeight: '700', fontSize: 14 }}>
                Guardar como mi alimento habitual
              </Text>
              <Text style={{ color: t.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 16 }}>
                Lo encontrarás en "Mis alimentos" para reutilizarlo sin gastar análisis IA.
              </Text>
            </View>
          </Pressable>
        ) : null}

        {/* ── Detalle nutricional adicional ────────────────────── */}
        <View
          style={{
            backgroundColor: t.background,
            borderRadius: radii.lg,
            borderWidth: 1,
            borderColor: t.cardBorder,
            padding: spacing.md,
            gap: 2,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.8,
              color: t.textMuted,
              textTransform: 'uppercase',
              marginBottom: spacing.xs,
            }}
          >
            Más detalle por ración
          </Text>
          {/* decimals= replica exactamente la precisión con la que buildEntry()
              persiste cada campo en food_log (ver foodEntry.ts) — nunca la
              decide MicroRow por la magnitud del valor (esa era la causa de
              la discrepancia ficha↔food_log que corrige esta auditoría). */}
          <MicroRow label="Fibra" value={fiber} unit="g" decimals={1} />
          <MicroRow label="Azúcares" value={sugars} unit="g" decimals={1} />
          <MicroRow label="Grasas saturadas" value={satFat} unit="g" decimals={1} />
          {salt != null ? (
            <MicroRow label="Sal" value={salt} unit="g" decimals={2} />
          ) : sodium > 0 ? (
            <MicroRow label="Sodio" value={sodium} unit="mg" decimals={0} />
          ) : null}
          <MicroRow label="Hierro" value={food.iron_mg != null ? food.iron_mg * scale : null} unit="mg" decimals={1} />
          <MicroRow label="Calcio" value={food.calcium_mg != null ? food.calcium_mg * scale : null} unit="mg" decimals={1} />
          <MicroRow label="Zinc" value={food.zinc_mg != null ? food.zinc_mg * scale : null} unit="mg" decimals={1} />
          <MicroRow
            label="Vitamina B12"
            value={food.vitamin_b12_mcg != null ? food.vitamin_b12_mcg * scale : null}
            unit="mcg"
            decimals={2}
          />
          <MicroRow
            label="Vitamina D"
            value={food.vitamin_d_mcg != null ? food.vitamin_d_mcg * scale : null}
            unit="mcg"
            decimals={2}
          />
        </View>

        {/* ── Ingredientes ─────────────────────────────────── */}
        {food.ingredients_text ? (
          <View
            style={{
              backgroundColor: t.background,
              borderRadius: radii.lg,
              borderWidth: 1,
              borderColor: t.cardBorder,
              padding: spacing.md,
              gap: 6,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                letterSpacing: 0.8,
                color: t.textMuted,
                textTransform: 'uppercase',
              }}
            >
              Ingredientes
            </Text>
            <Text style={{ color: t.textSecondary, fontSize: 12, lineHeight: 17 }}>
              {food.ingredients_text}
            </Text>
          </View>
        ) : null}

        {/* ── Alternativas veganas (solo si hay una real) ─────────── */}
        {canAlt ? (
          <Pressable
            onPress={() => offProduct && onShowAlternatives?.(offProduct)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: spacing.sm,
              paddingVertical: spacing.md,
              borderRadius: radii.lg,
              borderWidth: 1.5,
              borderColor: semantic.success,
              backgroundColor: `${semantic.success}11`,
            }}
          >
            <Ionicons name={'leaf-outline' as never} size={16} color={semantic.success} />
            <Text style={{ color: semantic.success, fontWeight: '700', fontSize: 14 }}>
              Ver alternativas veganas
            </Text>
          </Pressable>
        ) : null}

        {/* ── Tarjeta compartible (solo OFF con código) ─────────── */}
        {canShareCard ? (
          <View style={{ gap: spacing.xs }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Compartir tarjeta del producto"
              onPress={handleShareCard}
              disabled={sharingCard}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: spacing.sm,
                paddingVertical: spacing.md,
                borderRadius: radii.lg,
                borderWidth: 1.5,
                borderColor: t.primary,
                backgroundColor: t.primarySoft,
                opacity: sharingCard ? 0.5 : 1,
              }}
            >
              <Ionicons name={'share-outline' as never} size={16} color={t.primary} />
              <Text style={{ color: t.primary, fontWeight: '700', fontSize: 14 }}>
                {sharingCard ? 'Generando tarjeta…' : 'Compartir tarjeta'}
              </Text>
            </Pressable>
            {shareError ? (
              <Text style={{ color: semantic.danger, fontSize: 12 }}>{shareError}</Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Tarjeta fuera de pantalla, lista para capturar a 1080×1350. */}
      {canShareCard && matchedOffProduct && veganExplanation ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: -10000, top: 0 }}
        >
          <ShareProductCard
            ref={shareCardRef}
            product={matchedOffProduct}
            explanation={veganExplanation}
          />
        </View>
      ) : null}

      <VeganWhySheet
        explanation={veganExplanation}
        productName={matchedOffProduct?.product_name}
        lastModifiedT={matchedOffProduct?.last_modified_t}
        visible={whyVisible}
        onClose={() => setWhyVisible(false)}
      />
      <ScoreInfoSheet kind={infoKind} visible={infoKind !== null} onClose={() => setInfoKind(null)} />
    </BottomSheet>
  );
}
