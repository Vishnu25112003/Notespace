import { registerPlugin } from '@capacitor/core';
import { createDrive } from './drive.js';

// android/app/src/main/java/com/notespace/app/GoogleDrive.java
const google = registerPlugin('GoogleDrive', { web: () => window.testGoogle }); // the tests bring their own

export const signIn = () => google.getToken({ ask: true }); // may open Google's own screens
export const drive = createDrive(google);

const MESSAGES = {
  OFFLINE: 'No internet connection. Connect and try again.',
  CANCELLED: 'Sign-in was cancelled. Try again when you are ready.',
  NOT_ALLOWED: 'Notespace needs its own private Drive folder to keep your notes. Sign in again and allow it.',
  OTHER: 'Google is signed in with a different account than these notes.',
  SIGN_IN: 'Google needs you to sign in again.',
  FULL: 'Your Google storage is full. Your notes are safe on this phone and will be sent when there is space.',
};
export const explain = e => MESSAGES[e.code] || `Google reported a problem: ${e.message}`;
