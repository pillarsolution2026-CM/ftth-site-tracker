import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsObjectStorage } from '../storage/fs-object-storage.js';
import { receiveBufferedFile, receiveStreamedFile } from './multipart.js';

const BOUNDARY = 'xBOUNDARYx';
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function head(): string {
  return (
    'POST /up HTTP/1.1\r\nHost: x\r\n' +
    `Content-Type: multipart/form-data; boundary=${BOUNDARY}\r\n` +
    'Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n'
  );
}
const part = (name: string, body: string) =>
  `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"; filename="a.bin"\r\nContent-Type: application/octet-stream\r\n\r\n${body}\r\n`;
const closing = `--${BOUNDARY}--\r\n`;
const body = (text: string) => `${head()}${text.length.toString(16)}\r\n${text}\r\n0\r\n\r\n`;

describe('multipart upload robustness', () => {
  let server: Server;
  let port: number;
  let dir: string;
  let storage: FsObjectStorage;
  let mode: 'buffered' | 'streamed' | 'streamed-late';
  let outcomes: string[];

  beforeEach(async () => {
    dir = await mkdtemp(join(process.env.TEST_TMP ?? tmpdir(), 'mp-'));
    storage = new FsObjectStorage(dir);
    outcomes = [];
    server = createServer((request, response) => {
      const done = (status: number, text: string) => {
        outcomes.push(text);
        if (!response.headersSent) response.writeHead(status).end(text);
      };
      void (async () => {
        try {
          if (mode === 'buffered') {
            await receiveBufferedFile(request, 1000);
          } else {
            const { file } = await receiveStreamedFile(request, 1000);
            if (mode === 'streamed-late') await sleep(300);
            await storage.put('a/b', file.stream, {
              maxBytes: 1000,
              contentType: 'application/octet-stream',
            });
          }
          done(200, 'ok');
        } catch (error) {
          done(400, error instanceof Error ? error.message : 'error');
        }
      })();
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    port = (server.address() as { port: number }).port;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await rm(dir, { recursive: true, force: true });
  });

  function send(
    chunks: string[],
    options: { abort?: boolean; gap?: number } = {},
  ): Promise<string> {
    return new Promise((resolve) => {
      const socket = connect(port, '127.0.0.1');
      let received = '';
      socket.on('data', (data) => (received += data.toString()));
      socket.on('close', () => resolve(received));
      socket.on('error', () => undefined);
      socket.on('connect', () => {
        void (async () => {
          for (const chunk of chunks) {
            socket.write(chunk);
            if (options.gap) await sleep(options.gap);
          }
          if (options.abort) socket.destroy();
        })();
      });
    });
  }
  const tempFiles = () => readdir(join(dir, '.tmp')).catch(() => [] as string[]);

  it.each(['buffered', 'streamed'] as const)('%s: a missing final boundary is a 400', async (m) => {
    mode = m;
    expect(await send([body(part('file', 'abc'))])).toContain(' 400 ');
    expect(await send([body(part('file', 'abc') + closing)])).toContain(' 200 ');
  });

  it('streamed: a late consumer of a broken body gets a 400, not a hang', async () => {
    mode = 'streamed-late';
    expect(await send([body(part('file', 'abc'))])).toContain(' 400 ');
  });

  it.each(['buffered', 'streamed'] as const)('%s: no part named file is a 400', async (m) => {
    mode = m;
    expect(await send([body(part('other', 'abc') + closing)])).toContain(' 400 ');
  });

  it('streamed: an ignored extra file part never crashes the process', async () => {
    mode = 'streamed';
    expect(await send([body(part('other', 'zzz') + part('file', 'abc'))])).toContain(' 400 ');
  });

  it('streamed: an aborted request leaves no temp file and the next request works', async () => {
    mode = 'streamed';
    const first = part('file', 'abc');
    await send([head(), '40\r\n', first.slice(0, 64)], { abort: true, gap: 100 });
    await sleep(300);
    expect(await tempFiles()).toEqual([]);
    expect(outcomes.length).toBe(1);
    expect(await send([body(part('file', 'abc') + closing)])).toContain(' 200 ');
  });

  it('buffered: an aborted request settles', async () => {
    mode = 'buffered';
    await send([head(), '40\r\n', part('file', 'abc').slice(0, 64)], { abort: true, gap: 100 });
    await sleep(300);
    expect(outcomes.length).toBe(1);
  });
});
