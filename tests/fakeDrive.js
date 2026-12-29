// A stand-in for the parts of Google Drive that src/drive.js uses. `before` and `after` let a test disturb a request:
// return { status, reason } to answer that instead, or 'cut' to break the connection.
export class FakeDrive {
  files = new Map(); // id -> { name, type, data }
  email = 'ravi@example.com';
  before = () => {};
  after = () => {};
  hidden = () => false; // is a new file missing in the list, as happens for a moment in the real one
  #next = 1;

  names(part = '') { return [...this.files.values()].map(f => f.name).filter(n => n.includes(part)); }
  json(part) { return [...this.files.values()].filter(f => f.name.includes(part)).map(f => JSON.parse(f.data.toString())); }

  // -> { status, headers, body } or 'cut'
  async handle(request) {
    const disturbed = await this.before(request);
    if (disturbed) return this.#answer(disturbed);
    const answer = this.#work(request);
    return this.#answer(await this.after(request) || answer);
  }

  #answer(a) {
    if (a === 'cut' || 'body' in a) return a;
    return this.#json({ error: { message: a.reason, errors: [{ reason: a.reason }] } }, a.status);
  }
  #json = (value, status = 200) => ({ status, headers: { 'Content-Type': 'application/json' }, body: Buffer.from(JSON.stringify(value)) });

  #work({ method, url, type, body }) {
    const { pathname, searchParams } = new URL(url, 'http://x');
    const id = pathname.match(/\/files\/(.+)$/)?.[1];
    if (pathname.endsWith('/about')) return this.#json({ user: { displayName: 'Ravi', emailAddress: this.email } });
    if (pathname.includes('/upload/')) {
      if (method === 'PUT') { Object.assign(this.files.get(id), { data: body }); return this.#json({ id }); }
      const add = file => { const key = `file${this.#next++}`; this.files.set(key, file); return key; };
      if (searchParams.get('uploadType') === 'resumable') {
        const key = add({ name: JSON.parse(body.toString()).name, type: '', data: Buffer.alloc(0) });
        return { status: 200, headers: { Location: `https://www.googleapis.com/upload/drive/v3/files/${key}` }, body: Buffer.alloc(0) };
      }
      const [metadata, file] = parts(type, body);
      return this.#json({ id: add({ name: JSON.parse(metadata.data.toString()).name, ...file }) });
    }
    if (!id) return this.#json({ files: [...this.files].filter(([key]) => !this.hidden(Number(key.slice(4)), this.#next)).map(([key, f]) => ({ id: key, name: f.name })) });
    const file = this.files.get(id);
    if (!file) return this.#json({ error: { message: 'File not found' } }, 404);
    if (method === 'DELETE') { this.files.delete(id); return { status: 204, headers: {}, body: Buffer.alloc(0) }; }
    return { status: 200, headers: { 'Content-Type': file.type }, body: file.data };
  }
}

function parts(type, body) {
  const line = Buffer.from(`--${type.match(/boundary=(.+)$/)[1]}`);
  const found = [];
  for (let at = body.indexOf(line), next; (next = body.indexOf(line, at + 1)) > 0; at = next) {
    const part = body.subarray(at + line.length + 2, next - 2);
    const head = part.indexOf('\r\n\r\n');
    found.push({ type: part.subarray(0, head).toString().match(/Content-Type: (.+)/i)?.[1].trim(), data: part.subarray(head + 4) });
  }
  return found;
}
