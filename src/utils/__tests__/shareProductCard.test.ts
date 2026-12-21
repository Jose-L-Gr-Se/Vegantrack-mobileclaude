import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { shareProductCard } from '@/utils/shareProductCard';

jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn() }));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

const ref = { current: {} as never };

beforeEach(() => {
  jest.clearAllMocks();
  (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true);
  (Sharing.shareAsync as jest.Mock).mockResolvedValue(undefined);
  (captureRef as jest.Mock).mockResolvedValue('file:///cache/vegetrack-producto.png');
});

describe('shareProductCard', () => {
  it('captura a 1080×1350 px y comparte el PNG real', async () => {
    const { error } = await shareProductCard(ref);
    expect(error).toBeNull();
    expect(captureRef).toHaveBeenCalledWith(
      ref,
      expect.objectContaining({ width: 1080, height: 1350, sizeUnit: 'px', format: 'png' })
    );
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/vegetrack-producto.png',
      expect.objectContaining({ mimeType: 'image/png' })
    );
  });

  it('sin ref no captura ni comparte', async () => {
    const { error } = await shareProductCard({ current: null });
    expect(error).not.toBeNull();
    expect(captureRef).not.toHaveBeenCalled();
  });

  it('sin sharing disponible no captura', async () => {
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    const { error } = await shareProductCard(ref);
    expect(error).not.toBeNull();
    expect(captureRef).not.toHaveBeenCalled();
  });

  it('errores de captura/compartir no exponen detalle técnico', async () => {
    (captureRef as jest.Mock).mockRejectedValue(new Error('native boom'));
    const first = await shareProductCard(ref);
    expect(first.error).not.toContain('native boom');

    (captureRef as jest.Mock).mockResolvedValue('file:///cache/x.png');
    (Sharing.shareAsync as jest.Mock).mockRejectedValue(new Error('intent failed'));
    const second = await shareProductCard(ref);
    expect(second.error).not.toContain('intent failed');
  });
});
