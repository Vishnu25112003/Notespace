import { useAuth } from '../../context/AuthContext.jsx';
import { useVault } from '../VaultContext.jsx';
import Icon from './Icon.jsx';
import { useToast } from './Toast.jsx';
import { copySecret, CLIPBOARD_SECONDS } from '../lib/clipboard.js';
import { saveRecoveryKey } from '../lib/recoveryFile.js';

// The key itself, with ways to keep it outside this phone
export default function RecoveryKey({ text }) {
  const { account } = useAuth();
  const { duringCeremony } = useVault();
  const toast = useToast();
  return (
    <>
      <div className="v-recovery" role="group" aria-label="Recovery key">{text.split('-').map((g, i) => <span key={i}>{g}</span>)}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="v-btn" onClick={() => duringCeremony(() => saveRecoveryKey(account, text)).catch(() => toast("Couldn't save it"))}><Icon name="download" size={16} /> Save or print</button>
        <button type="button" className="v-btn" onClick={() => copySecret(text).then(() => toast(`Copied. Clipboard clears in ${CLIPBOARD_SECONDS} s`), () => toast("Couldn't copy"))}><Icon name="copy" size={16} /> Copy</button>
      </div>
    </>
  );
}
