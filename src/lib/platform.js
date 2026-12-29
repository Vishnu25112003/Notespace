import { useEffect, useRef } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isAndroid = Capacitor.isNativePlatform(); // false in a browser on the PC, where the tests run

const AppTheme = isAndroid ? registerPlugin('AppTheme') : null;

// Colours Android's own bars like the page
export const applySystemTheme = theme => AppTheme?.set({ dark: theme === 'dark' });

// ── Android Back button: closes the top-most open layer, else goes back, else leaves the app ──
const layers = [];

export function useBackClose(onClose, open = true) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const close = () => ref.current?.();
    layers.push(close);
    return () => { layers.splice(layers.indexOf(close), 1); };
  }, [open]);
}

export async function listenForBack() {
  if (!isAndroid) return;
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', ({ canGoBack }) => {
    if (layers.length) layers.at(-1)();
    else if (canGoBack && window.location.pathname !== '/') window.history.back();
    else App.minimizeApp();
  });
}
