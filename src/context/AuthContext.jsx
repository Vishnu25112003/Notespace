import { createContext, useContext, useState } from 'react';
import { drive, signIn as askGoogle } from '../google.js';
import { eraseNotes, openNotes } from '../data.js';
import { forgetReminders } from '../reminders.js';
import { lockSignedIn } from '../lib/lock.js';
import { forgetFingerprint } from '../vault/lib/device.js';

const AuthContext = createContext(null);
const ACCOUNT = 'ns_account'; // the Google address whose notes are on this phone

export const signedInAccount = () => localStorage.getItem(ACCOUNT);

export function AuthProvider({ children }) {
  // Someone who signed in before goes straight to the notes on the phone, with or without internet
  const [account, setAccount] = useState(() => {
    const known = signedInAccount();
    if (known) openNotes(known);
    return known;
  });

  async function signIn() {
    await askGoogle();
    const { email } = await drive.account();
    await lockSignedIn();
    localStorage.setItem(ACCOUNT, email);
    openNotes(email);
    setAccount(email);
  }

  async function signOut() {
    await forgetFingerprint().catch(() => {}); // what it opens is erased next
    await eraseNotes(account);
    await forgetReminders(); // last, so nothing can set them again
    localStorage.removeItem(ACCOUNT);
    setAccount(null);
  }

  return <AuthContext.Provider value={{ account, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
