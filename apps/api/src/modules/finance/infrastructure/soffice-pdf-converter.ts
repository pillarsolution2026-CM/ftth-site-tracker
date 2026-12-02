import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Logger } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { prepareXlsx, unsafeFileAppError } from '../../../common/xlsx/safe-xlsx.js';
import { UnsafeFileError } from '../../../common/xlsx/safe-zip.js';
import type {
  DocumentPdfConverter,
  PdfSourceExtension,
} from '../application/certificate-document.ports.js';
import { cleanDocxCopy } from './jszip-word-documents.js';

const TIMEOUT_MS = 60_000;
/** One conversion runs, this many may wait; the next one is told the converter is busy. */
export const MAX_WAITING = 5;

const unavailable = (why: string) =>
  new AppError(
    'INTERNAL',
    'The server cannot convert the document to PDF',
    { reason: 'CONVERTER_UNAVAILABLE', why },
    503,
  );

/** The filter is named, so the file's own claim about its format is not trusted. */
const INPUT_FILTER: Record<PdfSourceExtension, string> = {
  docx: 'MS Word 2007 XML',
  xlsx: 'Calc MS Excel 2007 XML',
};

/**
 * The profile of every conversion starts from these settings (ADR-069): macros off, documents
 * from other places treated as untrusted, no link or field update when a file is opened.
 */
export const HARDENED_PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="CheckDocumentEvents" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Field" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Chart" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
`;

/** Only what LibreOffice needs: none of the API's secrets (database, JWT, S3 keys) reach it. */
function minimalEnv(dir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: dir,
    TMPDIR: dir,
    LANG: process.env['LANG'] ?? 'C.UTF-8',
  };
  if (process.platform === 'win32') {
    env['SystemRoot'] = process.env['SystemRoot'] ?? 'C:\\Windows';
    env['TEMP'] = dir;
    env['TMP'] = dir;
  }
  return env;
}

/**
 * ADR-064: Word (and, ADR-063 part 6, Excel) to PDF with LibreOffice headless. One conversion at a
 * time (a queue in this process, at most MAX_WAITING behind it), each in its own temporary
 * directory and fresh hardened profile, started with a minimal environment, the input format
 * named, and killed with its whole process group after 60 seconds. The file is checked again
 * and cleaned just before (ADR-069). No binary, a failure, a timeout or a full queue is 503
 * CONVERTER_UNAVAILABLE.
 */
export class SofficePdfConverter implements DocumentPdfConverter {
  private readonly logger = new Logger(SofficePdfConverter.name);
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;

  constructor(
    private readonly binary: string = 'soffice',
    private readonly timeoutMs: number = TIMEOUT_MS,
  ) {}

  async toPdf(file: Buffer, extension: PdfSourceExtension = 'docx'): Promise<Buffer> {
    const clean = await this.clean(file, extension);
    if (this.pending > MAX_WAITING) throw unavailable('busy'); // 1 running + MAX_WAITING waiting
    this.pending += 1;
    const run = this.tail.then(() => this.convert(clean, extension));
    const settled = run.catch(() => undefined);
    this.tail = settled;
    try {
      return await run;
    } finally {
      this.pending -= 1;
    }
  }

  /** The conversion copy: no external template link, nothing the checks refuse. */
  private async clean(file: Buffer, extension: PdfSourceExtension): Promise<Buffer> {
    if (extension === 'docx') return cleanDocxCopy(file);
    try {
      return await prepareXlsx(file);
    } catch (error) {
      if (error instanceof UnsafeFileError) throw unsafeFileAppError(error);
      throw new AppError('UNSUPPORTED_FILE', 'The file is not a readable .xlsx workbook', {
        reason: 'NOT_XLSX',
      });
    }
  }

  private async convert(file: Buffer, extension: PdfSourceExtension): Promise<Buffer> {
    const dir = await mkdtemp(join(tmpdir(), 'ftth-pdf-'));
    try {
      const input = join(dir, `document.${extension}`);
      const outDir = join(dir, 'out');
      const profile = join(dir, 'profile');
      await mkdir(join(profile, 'user'), { recursive: true });
      await writeFile(join(profile, 'user', 'registrymodifications.xcu'), HARDENED_PROFILE);
      await writeFile(input, file);
      await this.run(
        [
          '--headless',
          '--norestore',
          '--nologo',
          '--nolockcheck',
          `-env:UserInstallation=${pathToFileURL(profile).href}`,
          `--infilter=${INPUT_FILTER[extension]}`,
          '--convert-to',
          'pdf',
          '--outdir',
          outDir,
          input,
        ],
        dir,
      );
      const pdf = await readFile(join(outDir, 'document.pdf')).catch(() => {
        throw unavailable('no output');
      });
      if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') throw unavailable('bad output');
      return pdf;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Settles only after the process has closed, so nothing is still writing when the directory goes. */
  private run(args: string[], dir: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let stderr = '';
      let failure: AppError | null = null;
      const group = process.platform !== 'win32';
      const child = spawn(this.binary, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: minimalEnv(dir),
        cwd: dir,
        detached: group, // its own process group, so the whole tree can be killed
      });
      const killTree = (): void => {
        try {
          if (group && child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      };
      const timer = setTimeout(() => {
        failure = unavailable('timeout');
        killTree();
      }, this.timeoutMs);
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 4000) stderr += chunk.toString();
      });
      child.on('error', (error) => {
        failure = unavailable('spawn');
        this.logger.error(`soffice could not start: ${error.message}`);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (group) killTree(); // helpers that outlived the leader
        if (failure) {
          reject(failure);
        } else if (code === 0) {
          resolve();
        } else {
          this.logger.error(`soffice exited with ${String(code)}: ${stderr}`);
          reject(unavailable('exit'));
        }
      });
    });
  }
}
