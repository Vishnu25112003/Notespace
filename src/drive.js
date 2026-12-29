// Reads and writes files in the app's own hidden folder in the user's Google Drive
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const LARGE = 5 * 1024 * 1024; // above this Google wants the upload in two steps

// Failures carry a `code`: OFFLINE, SIGN_IN, FULL (the Google storage), GONE (no such file) or DRIVE
const failure = (code, message) => Object.assign(new Error(message), { code });

// `google` is the phone's side of the sign-in: getToken() and forgetToken({ token })
export function createDrive(google) {
  async function call(url, options = {}, again = true) {
    const { token } = await google.getToken();
    let res;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(120_000), ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
    } catch {
      throw failure('OFFLINE', 'No answer from Google Drive');
    }
    if (res.ok) return res;
    if (res.status === 401) {
      await google.forgetToken({ token });
      if (again) return call(url, options, false);
      throw failure('SIGN_IN', 'Google did not accept the sign-in');
    }
    if (res.status === 404) throw failure('GONE', 'The file is not in Google Drive');
    const { error } = await res.json().catch(() => ({}));
    const full = error?.errors?.some(e => e.reason === 'storageQuotaExceeded');
    throw failure(full ? 'FULL' : 'DRIVE', error?.message || `Google Drive answered ${res.status}`);
  }
  // An answer can also break off in the middle
  const body = async (res, as) => { try { return await res[as](); } catch { throw failure('OFFLINE', 'The answer from Google Drive broke off'); } };

  return {
    // The name and address of the Google account in use
    async account() {
      const { user } = await body(await call(`${API}/about?fields=user(displayName,emailAddress)`), 'json');
      return { name: user.displayName, email: user.emailAddress };
    },

    // All files as { id, name }
    async list() {
      const all = [];
      let pageToken;
      do {
        const params = new URLSearchParams({ spaces: 'appDataFolder', pageSize: 1000, fields: 'nextPageToken,files(id,name)', ...(pageToken && { pageToken }) });
        const page = await body(await call(`${API}/files?${params}`), 'json');
        all.push(...page.files);
        pageToken = page.nextPageToken;
      } while (pageToken);
      return all;
    },

    read: async (id, as = 'json') => body(await call(`${API}/files/${id}?alt=media`), as),

    async add(name, blob) {
      const metadata = JSON.stringify({ name, parents: ['appDataFolder'] });
      if (blob.size > LARGE) {
        const res = await call(`${UPLOAD}?uploadType=resumable`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type }, body: metadata });
        await call(res.headers.get('Location'), { method: 'PUT', body: blob });
        return;
      }
      const form = new FormData();
      form.append('metadata', new Blob([metadata], { type: 'application/json' }));
      form.append('file', blob);
      await call(`${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', body: form });
    },

    // For good: files in the hidden folder have no trash
    remove: id => call(`${API}/files/${id}`, { method: 'DELETE' }).catch(e => { if (e.code !== 'GONE') throw e; }),
  };
}
