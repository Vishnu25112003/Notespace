// Copies a secret and clears the clipboard 30 seconds later. On the phone VaultDevice.java does the clearing, also while
// another app is in front.
import { vaultDevice } from './device.js';

export const CLIPBOARD_SECONDS = 30;
let timer = null;

export async function copySecret(text, { onCleared } = {}) {
  if (vaultDevice) await vaultDevice.copy({ text, seconds: CLIPBOARD_SECONDS });
  else await navigator.clipboard.writeText(text);
  clearTimeout(timer);
  timer = setTimeout(() => { clearClipboardNow(); onCleared?.(); }, CLIPBOARD_SECONDS * 1000);
}

export function clearClipboardNow() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  if (vaultDevice) vaultDevice.clearCopy(); else navigator.clipboard.writeText('').catch(() => {});
}
