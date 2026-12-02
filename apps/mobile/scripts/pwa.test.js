const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listFiles, serviceWorkerSource, writeServiceWorker } = require('./pwa');

function exportDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

describe('pwa service worker (ADR-072)', () => {
  it('lists every file of the export under the base URL, without maps, metadata or itself', () => {
    const dir = exportDir({
      'index.html': '<html>',
      '_expo/static/js/web/entry-abc.js': 'x',
      '_expo/static/js/web/entry-abc.js.map': 'm',
      'metadata.json': '{}',
      'sw.js': 'old',
      'icons/icon-192.png': 'png',
    });
    expect(listFiles(dir, '/field').map((f) => f.url)).toEqual([
      '/field/_expo/static/js/web/entry-abc.js',
      '/field/icons/icon-192.png',
      '/field/index.html',
    ]);
  });

  it('changes its version when a file changes, keeps it when nothing does', () => {
    const dir = exportDir({ 'index.html': 'a', 'app.js': 'one' });
    const first = writeServiceWorker(dir, '/field').version;
    expect(writeServiceWorker(dir, '/field').version).toBe(first);
    fs.writeFileSync(path.join(dir, 'app.js'), 'two');
    expect(writeServiceWorker(dir, '/field').version).not.toBe(first);
  });

  it('caches its own files only and answers an offline page with the app shell', () => {
    const source = serviceWorkerSource({
      version: 'v1',
      baseUrl: '/field',
      urls: ['/field/index.html'],
    });
    expect(source).toContain("const CACHE = 'ftth-field-v1'");
    expect(source).toContain('url.origin !== self.location.origin');
    expect(source).toContain("request.mode === 'navigate'");
    expect(source).toContain('caches.match(SHELL)');
    // The API and every write go straight to the network.
    expect(source).toContain("if (request.method !== 'GET') return;");
  });
});
