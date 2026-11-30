import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Logger } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import type {
  DocumentPdfConverter,
  PdfSourceExtension,
} from '../application/certificate-document.ports.js';

const TIMEOUT_MS = 60_000;

const unavailable = (why: string) =>
  new AppError(
    'INTERNAL',
    'The server cannot convert the document to PDF',
    { reason: 'CONVERTER_UNAVAILABLE', why },
    503,
  );

/**
 * ADR-064: Word (and, ADR-063 part 6, Excel) to PDF with LibreOffice headless. One conversion at a time (a queue in this
 * process), each in its own temporary directory and fresh profile, killed after 60 seconds.
 * No binary, a failure or a timeout is 503 CONVERTER_UNAVAILABLE.
 */
export class SofficePdfConverter implements DocumentPdfConverter {
  private readonly logger = new Logger(SofficePdfConverter.name);
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly binary: string = 'soffice',
    private readonly timeoutMs: number = TIMEOUT_MS,
  ) {}

  toPdf(file: Buffer, extension: PdfSourceExtension = 'docx'): Promise<Buffer> {
    const run = this.tail.then(() => this.convert(file, extension));
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async convert(file: Buffer, extension: PdfSourceExtension): Promise<Buffer> {
    const dir = await mkdtemp(join(tmpdir(), 'ftth-pdf-'));
    try {
      const input = join(dir, `document.${extension}`);
      const outDir = join(dir, 'out');
      await writeFile(input, file);
      await this.run([
        '--headless',
        '--norestore',
        '--nologo',
        `-env:UserInstallation=${pathToFileURL(join(dir, 'profile')).href}`,
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        input,
      ]);
      const pdf = await readFile(join(outDir, 'document.pdf')).catch(() => {
        throw unavailable('no output');
      });
      if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') throw unavailable('bad output');
      return pdf;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private run(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      let stderr = '';
      let failed = false;
      const child = spawn(this.binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(unavailable('timeout'));
      }, this.timeoutMs);
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 4000) stderr += chunk.toString();
      });
      child.on('error', (error) => {
        failed = true;
        clearTimeout(timer);
        this.logger.error(`soffice could not start: ${error.message}`);
        reject(unavailable('spawn'));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (failed) return;
        if (code === 0) {
          resolve();
        } else {
          this.logger.error(`soffice exited with ${String(code)}: ${stderr}`);
          reject(unavailable('exit'));
        }
      });
    });
  }
}
