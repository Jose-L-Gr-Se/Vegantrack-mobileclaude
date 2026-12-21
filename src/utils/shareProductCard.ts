/**
 * Captura y compartición de la tarjeta de producto.
 *
 * Sigue el patrón de `exportCsv.ts`: fichero real compartido con
 * `expo-sharing`, nunca contenido por `Share.share`/EXTRA_TEXT. La captura
 * la hace `react-native-view-shot` a 1080×1350 px (4:5). El temporal no se
 * borra justo tras compartir: en Android la app receptora puede leerlo de
 * forma asíncrona; vive en caché temporal del sistema.
 */
import type { RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

export async function shareProductCard(
  cardRef: RefObject<View | null>
): Promise<{ error: string | null }> {
  if (!cardRef.current) {
    return { error: 'No se pudo generar la tarjeta. Inténtalo de nuevo.' };
  }
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    return { error: 'Este dispositivo no permite compartir archivos ahora mismo.' };
  }

  let uri: string;
  try {
    uri = await captureRef(cardRef, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
      width: 1080,
      height: 1350,
      sizeUnit: 'px',
      fileName: 'vegetrack-producto',
    });
  } catch {
    return { error: 'No se pudo generar la tarjeta. Inténtalo de nuevo.' };
  }

  try {
    await Sharing.shareAsync(uri, {
      mimeType: 'image/png',
      dialogTitle: 'Compartir producto',
    });
    return { error: null };
  } catch {
    return { error: 'No se pudo compartir la tarjeta.' };
  }
}
