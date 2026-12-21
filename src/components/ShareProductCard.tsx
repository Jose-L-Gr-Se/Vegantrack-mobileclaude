/**
 * ShareProductCard — tarjeta 4:5 lista para capturar y compartir.
 *
 * Colores de marca fijos (independiente de dark mode): fondo crema, verde
 * VegeTrack. Solo datos públicos del producto: nada de diario, peso,
 * objetivos ni usuario. Si el estado es «parece» o «sin datos», la tarjeta
 * lo dice tal cual; nunca se redondea a apto.
 *
 * Se renderiza fuera de pantalla a 360×450 dp y se captura a 1080×1350 px.
 */
import React, { forwardRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { brand, radii, semantic, spacing, surface } from '@/theme';
import {
  formatOffDataDate,
  type VeganStatus,
  type VeganStatusExplanation,
} from '@/utils/veganExplanation';
import type { OpenFoodFactsProduct } from '@/types';

const STATUS_COLOR: Record<VeganStatus, string> = {
  apto: semantic.success,
  parece: semantic.warning,
  no_apto: semantic.danger,
  sin_datos: semantic.orange,
};

function ScoreChip({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        backgroundColor: surface[0],
        borderColor: '#e6e2d6',
        borderWidth: 1,
        borderRadius: radii.md,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        alignItems: 'center',
        minWidth: 76,
      }}
    >
      <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.6, color: surface[500] }}>
        {label}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: brand[700] }}>{value}</Text>
    </View>
  );
}

export const ShareProductCard = forwardRef<
  View,
  {
    product: OpenFoodFactsProduct;
    explanation: VeganStatusExplanation;
    consultedAt?: Date;
    onImageSettled?: () => void;
  }
>(function ShareProductCard({ product, explanation, consultedAt, onImageSettled }, ref) {
  const [imageBroken, setImageBroken] = useState(false);
  const image = product.image_front_large_url || product.image_front_url;
  const dataDate = formatOffDataDate(product.last_modified_t);
  const consulted = (consultedAt ?? new Date()).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const protein = product.nutriments.proteins_100g;
  const color = STATUS_COLOR[explanation.status];

  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        width: 360,
        height: 450,
        backgroundColor: semantic.cream,
        padding: spacing.xl,
        justifyContent: 'space-between',
      }}
    >
      <View style={{ gap: spacing.md }}>
        <Text
          style={{
            fontSize: 11,
            fontWeight: '800',
            letterSpacing: 1.2,
            color: brand[600],
            textTransform: 'uppercase',
          }}
        >
          Come. Escanea. Entiende.
        </Text>

        <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
          {image && !imageBroken ? (
            <Image
              source={{ uri: image }}
              style={{ width: 104, height: 104, borderRadius: radii.lg, backgroundColor: surface[0] }}
              resizeMode="cover"
              onLoad={onImageSettled}
              onError={() => {
                setImageBroken(true);
                onImageSettled?.();
              }}
            />
          ) : (
            <View
              style={{
                width: 104,
                height: 104,
                borderRadius: radii.lg,
                backgroundColor: brand[100],
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 34 }}>🌱</Text>
            </View>
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              style={{ fontSize: 24, fontWeight: '800', color: brand[900], lineHeight: 28 }}
              numberOfLines={3}
            >
              {product.product_name}
            </Text>
            {product.brands ? (
              <Text style={{ fontSize: 14, color: surface[600] }} numberOfLines={2}>
                {product.brands}
              </Text>
            ) : null}
          </View>
        </View>

        <View
          style={{
            backgroundColor: surface[0],
            borderRadius: radii.lg,
            borderWidth: 1,
            borderColor: '#e6e2d6',
            padding: spacing.md,
            gap: 4,
          }}
        >
          <Text style={{ fontSize: 20, fontWeight: '800', color }}>{explanation.headline}</Text>
          <Text style={{ fontSize: 13, lineHeight: 18, color: surface[700] }}>
            {explanation.reasons[0]?.short}
          </Text>
          {explanation.warnings[0] ? (
            <Text style={{ fontSize: 12, lineHeight: 16, color: semantic.warning }}>
              {explanation.warnings[0].detail}
            </Text>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
          {product.nutriscore_grade ? (
            <ScoreChip label="NUTRI-SCORE" value={product.nutriscore_grade.toUpperCase()} />
          ) : null}
          {product.nova_group ? <ScoreChip label="NOVA" value={String(product.nova_group)} /> : null}
          {product.ecoscore_grade ? (
            <ScoreChip label="ECO-SCORE" value={product.ecoscore_grade.toUpperCase()} />
          ) : null}
          <ScoreChip
            label="PROTEÍNA /100 G"
            value={`${Number.isInteger(protein) ? protein : protein.toFixed(1)} g`}
          />
        </View>
      </View>

      <Text style={{ fontSize: 11, lineHeight: 15, color: surface[600] }}>
        Datos: Open Food Facts{dataDate ? ` · Ficha del ${dataDate}` : ''} · Consultado el{' '}
        {consulted}. La etiqueta del envase manda. — VegeTrack, en Android
      </Text>
    </View>
  );
});
