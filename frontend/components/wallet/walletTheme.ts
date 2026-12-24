import { darkTheme, type Theme } from '@rainbow-me/rainbowkit';
import { palette } from '@/tailwind.config';

const { floor, foxglove, lichen, rowan } = palette;
const ALPHA_80 = 'cc';
const base = darkTheme({
  accentColor: foxglove.DEFAULT,
  accentColorForeground: foxglove.ink,
  borderRadius: 'medium',
  overlayBlur: 'none',
});

export const walletTheme: Theme = {
  ...base,
  colors: {
    ...base.colors,
    actionButtonSecondaryBackground: floor.step,
    closeButton: lichen.DEFAULT,
    closeButtonBackground: floor.step,
    connectButtonBackground: floor.step,
    connectButtonBackgroundError: rowan.DEFAULT,
    connectButtonInnerBackground: floor.wet,
    connectButtonText: lichen.DEFAULT,
    connectButtonTextError: lichen.DEFAULT,
    connectionIndicator: palette.moss.DEFAULT,
    downloadBottomCardBackground: floor.bank,
    downloadTopCardBackground: floor.step,
    error: rowan.pale,
    generalBorder: floor.step,
    generalBorderDim: floor.step,
    menuItemBackground: floor.step,
    modalBackdrop: `${floor.bank}${ALPHA_80}`,
    modalBackground: floor.wet,
    modalBorder: 'transparent',
    modalText: lichen.DEFAULT,
    modalTextDim: lichen.soft,
    modalTextSecondary: lichen.soft,
    profileAction: floor.step,
    profileActionHover: floor.lift,
    profileForeground: floor.wet,
    selectedOptionBorder: lichen.soft,
  },
  fonts: { body: 'var(--font-text), sans-serif' },
  shadows: { ...base.shadows, connectButton: 'none', selectedWallet: 'none' },
};
