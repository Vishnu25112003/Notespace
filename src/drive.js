// Reads and writes files in the app's own hidden folder in the user's Google Drive
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

// Failures carry a `code`: OFFLINE, SIGN_IN, FULL (the Google storage) or DRIVE
const failure = (code, message) => Object.assign(new Error(message), { code });

// `google` is the phone's side of the sign-in: getToken() and forgetToken({ token })
export function createDrive(google) {
  async function call(url, options = {}, again = true) {
    const { token } = await google.getToken();
    let res;
    try {
      res = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
    } catch {
      throw failure('OFFLINE', 'No answer from Google Drive');
    }
    if (res.ok) return res;
    if (res.status === 401) {
      await google.forgetToken({ token });
      if (again) return call(url, options, false);
      throw failure('SIGN_IN', 'Google did not accept the sign-in');
    }
    const { error } = await res.json().catch(() => ({}));
    const full = error?.errors?.some(e => e.reason === 'storageQuotaExceeded');
    throw failure(full ? 'FULL' : 'DRIVE', error?.message || `Google Drive answered ${res.status}`);
  }

  async function find(name) {
    const q = `name = '${name.replace(/[\\']/g, '\\$&')}'`;
    const params = new URLSearchParams({ spaces: 'appDataFolder', q, orderBy: 'modifiedTime desc', fields: 'files(id)' });
    const { files } = await (await call(`${API}/files?${params}`)).json();
    return files[0]?.id;
  }

  return {
    // The name and address of the Google account in use
    async account() {
      const { user } = await (await call(`${API}/about?fields=user(displayName,emailAddress)`)).json();
      return { name: user.displayName, email: user.emailAddress };
    },

    async save(name, data) {
      const id = await find(name);
      const body = new FormData();
      body.append('metadata', new Blob([JSON.stringify(id ? {} : { name, parents: ['appDataFolder'] })], { type: 'application/json' }));
      body.append('file', new Blob([JSON.stringify(data)], { type: 'application/json' }));
      await call(`${UPLOAD}${id ? `/${id}` : ''}?uploadType=multipart&fields=id`, { method: id ? 'PATCH' : 'POST', body });
    },

    // null when there is no such file
    async read(name) {
      const id = await find(name);
      return id ? (await call(`${API}/files/${id}?alt=media`)).json() : null;
    },
  };
}
