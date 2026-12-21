/**
 * VeganWhySheet — «¿Por qué es apto?» (o por qué solo lo parece).
 *
 * Hermana de ScoreInfoSheet: motivo, fuente y límites en lenguaje llano.
 * Nunca convierte una duda en certeza ni habla como si fuera información
 * de alérgenos; la etiqueta del envase manda.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { semantic, spacing, useTheme } from '@/theme';
import {
  VEGAN_EXPLANATION_LIMITS,
  formatOffDataDate,
  type VeganStatus,
  type VeganStatusExplanation,
} from '@/utils/veganExplanation';

const STATUS_COLOR: Record<VeganStatus, string> = {
  apto: semantic.success,
  parece: semantic.warning,
  no_apto: semantic.danger,
  sin_datos: semantic.orange,
};

export function VeganWhySheet({
  explanation,
  productName,
  lastModifiedT,
  visible,
  onClose,
}: {
  explanation: VeganStatusExplanation | null;
  productName?: string;
  lastModifiedT?: number | null;
  visible: boolean;
  onClose: () => void;
}) {
  const t = useTheme();
  if (!explanation) {
    return <BottomSheet visible={visible} onClose={onClose}>{null}</BottomSheet>;
  }
  const dataDate = formatOffDataDate(lastModifiedT);
  const color = STATUS_COLOR[explanation.status];

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeightFraction={0.75}>
      <View style={{ gap: spacing.md, paddingTop: spacing.sm }}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 24, fontWeight: '700', color }}>{explanation.headline}</Text>
          {productName ? (
            <Text style={{ color: t.textMuted, fontSize: 13 }}>{productName}</Text>
          ) : null}
        </View>

        <View style={{ gap: spacing.sm }}>
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.8,
              textTransform: 'uppercase',
              color: t.textMuted,
            }}
          >
            Por qué decimos esto
          </Text>
          {explanation.reasons.map((reason) => (
            <Text
              key={reason.code}
              style={{ color: t.text, fontSize: 14, lineHeight: 20 }}
            >
              {reason.detail}
            </Text>
          ))}
        </View>

        {explanation.warnings.length > 0 ? (
          <View
            style={{
              backgroundColor: 'rgba(201,138,43,0.12)',
              borderRadius: 16,
              padding: spacing.md,
              gap: spacing.xs,
            }}
          >
            {explanation.warnings.map((warning) => (
              <Text
                key={warning.code}
                style={{ color: t.text, fontSize: 13, lineHeight: 18 }}
              >
                {warning.detail}
              </Text>
            ))}
          </View>
        ) : null}

        <View
          style={{
            backgroundColor: t.primarySoft,
            borderRadius: 16,
            padding: spacing.md,
            gap: 4,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.8,
              textTransform: 'uppercase',
              color: t.primary,
            }}
          >
            Fuente y límites
          </Text>
          <Text style={{ color: t.text, fontSize: 13, lineHeight: 18 }}>
            Datos de Open Food Facts{dataDate ? `, ficha actualizada el ${dataDate}` : ''}.{' '}
            {VEGAN_EXPLANATION_LIMITS}
          </Text>
        </View>
      </View>
    </BottomSheet>
  );
}
