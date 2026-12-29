import { saveFile } from '../../lib/files.js';

export const saveRecoveryKey = (account, key) => saveFile(new Blob([`Notespace Vault recovery key\nGoogle account: ${account}\nCreated: ${new Date().toLocaleString()}\n\n${key}\n\nKeep this somewhere safe, not on this phone. Together with your Google account it opens your Vault.\n`], { type: 'text/plain' }), 'notespace-recovery-key.txt');
