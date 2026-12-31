// Is there a newer app on GitHub? The phone's part, Updates.java, looks, and also notifies while the app is closed.
import { useEffect, useState } from 'react';
import { registerPlugin } from '@capacitor/core';
import { isAndroid } from './lib/platform.js';

// A browser on the PC has none; the tests bring their own
const updates = isAndroid ? registerPlugin('Updates') : window.testUpdates || null;

const EVERY = 60 * 60_000;
let looked = 0;
let known = 0; // the newer version, or 0. Stays while the person moves between screens

export const openUpdate = () => updates.open().catch(e => console.error('Update:', e));

export function useUpdate() {
  const [newer, setNewer] = useState(known);
  useEffect(() => {
    if (!updates) return undefined;
    const look = async () => {
      if (document.hidden || Date.now() - looked < EVERY) return;
      looked = Date.now();
      try { known = (await updates.check()).newer; setNewer(known); } catch { looked = 0; } // offline: next time
    };
    look();
    updates.askNotifications().catch(e => console.error('Update:', e));
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return newer;
}
