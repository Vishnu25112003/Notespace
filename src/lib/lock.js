import { registerPlugin } from '@capacitor/core';
import { isAndroid } from './platform.js';

// The app lock: the phone's own fingerprint or PIN (AppLock.java). A browser on the PC has none.
const none = async () => ({ available: false, enabled: false, locked: false, minutes: 5 });
const AppLock = isAndroid ? registerPlugin('AppLock') : { status: none, unlock: none, configure: none, signedIn: none };

export const lockStatus = () => AppLock.status();
export const unlock = () => AppLock.unlock();
export const configureLock = options => AppLock.configure(options);
export const lockSignedIn = () => AppLock.signedIn();
