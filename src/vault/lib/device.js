// The phone's part of the Vault, VaultDevice.java. A browser on the PC has none; the tests bring their own.
import { registerPlugin } from '@capacitor/core';
import { isAndroid } from '../../lib/platform.js';

export const vaultDevice = isAndroid ? registerPlugin('VaultDevice') : window.testVaultDevice || null;

// The vault this phone's fingerprint opens
const FINGER = 'ns_vault_finger';
export const fingerprintFor = vault => !!vaultDevice && localStorage.getItem(FINGER) === vault;
export async function rememberFingerprint(vault, data) { await vaultDevice.seal({ id: vault, data }); localStorage.setItem(FINGER, vault); }
export async function openFingerprint(vault) {
  try { return (await vaultDevice.open({ id: vault })).data; } catch (e) {
    if (e.code === 'GONE') localStorage.removeItem(FINGER);
    throw e;
  }
}
export async function forgetFingerprint() { localStorage.removeItem(FINGER); await vaultDevice?.forget(); }
