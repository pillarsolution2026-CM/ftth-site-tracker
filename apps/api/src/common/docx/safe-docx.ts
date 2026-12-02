import { assertPlainXml, isCustomXml, relationshipsOf } from '../xlsx/plain-xml.js';
import { readSafeZip, UnsafeFileError, yieldToLoop } from '../xlsx/safe-zip.js';

/** The file is a package, but not a Word document (the caller maps it to its NOT_DOCX error). */
export class NotDocxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotDocxError';
  }
}

const active = (message: string) => new UnsafeFileError('ACTIVE_CONTENT', message);

const MAIN_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';

/** Parts of other formats and of active content: never in a Word file the platform accepts. */
const ACTIVE_NAME =
  /(^|\/)vbaproject|^word\/(embeddings|activex)\/|^mimetype$|^content\.xml$|^meta-inf\/manifest\.xml$/i;
const ACTIVE_RELATIONSHIP =
  /(vbaProject|oleObject|ddeLink|oleLink|activeX|\/package$|\/control$|aFChunk|\/subDocument$)/i;
const DOCTYPE = Buffer.from('<!DOCTYPE');
const ENTITY = Buffer.from('<!ENTITY');

/** Instructions that read another file, run a program or talk to another application. */
const DANGEROUS_FIELD = /^[\s"']*(DDEAUTO|DDE|INCLUDETEXT|INCLUDEPICTURE|LINK|IMPORT|INCLUDE)\b/i;

/** Parts whose text may hold fields. */
const FIELD_PARTS = /^word\/[^/]+\.xml$/i;

function checkFields(name: string, xml: string): void {
  // One entry per open field: its instruction so far, and whether it is still being written.
  const stack: { text: string; open: boolean }[] = [];
  const tokens =
    /<w:fldChar\b([^<>]*)>|<w:instrText\b[^<>]*>([^<]*)<\/w:instrText>|<w:fldSimple\b([^<>]*)>/g;
  const check = (text: string): void => {
    if (text.includes('&#')) throw active(`${name} holds a field written in an unusual way`);
    if (DANGEROUS_FIELD.test(text)) throw active(`${name} holds a ${fieldName(text)} field`);
  };
  for (const match of xml.matchAll(tokens)) {
    const [, charAttrs, instruction, simpleAttrs] = match;
    if (simpleAttrs !== undefined) {
      check(/\bw:instr="([^"]*)"/.exec(simpleAttrs)?.[1] ?? '');
    } else if (instruction !== undefined) {
      const top = stack[stack.length - 1];
      if (top?.open) top.text += instruction;
    } else if (charAttrs !== undefined) {
      const type = /\bw:fldCharType="(begin|separate|end)"/.exec(charAttrs)?.[1];
      if (type === 'begin') {
        stack.push({ text: '', open: true });
      } else if (type === 'separate') {
        const top = stack[stack.length - 1];
        if (top?.open) check(top.text);
        if (top) top.open = false;
      } else if (type === 'end') {
        const top = stack.pop();
        if (top?.open) check(top.text);
      }
    }
  }
}

const fieldName = (text: string): string => (/[A-Za-z]+/.exec(text)?.[0] ?? 'field').toUpperCase();

/** Removes the `attachedTemplate` link (an external template path) of the settings part. */
function stripAttachedTemplate(files: Map<string, Buffer>): void {
  const rels = files.get('word/_rels/settings.xml.rels');
  if (rels === undefined) return;
  const xml = rels.toString('utf8');
  const ids: string[] = [];
  const kept = xml.replace(/<Relationship\b[^<>]*>/g, (tag: string) => {
    if (!/\bType="[^"]*\/attachedTemplate"/i.test(tag)) return tag;
    const id = /\bId="([^"]*)"/.exec(tag)?.[1];
    if (id !== undefined) ids.push(id);
    return '';
  });
  if (ids.length === 0) return;
  files.set('word/_rels/settings.xml.rels', Buffer.from(kept));
  const settings = files.get('word/settings.xml');
  if (settings === undefined) return;
  files.set(
    'word/settings.xml',
    Buffer.from(
      settings
        .toString('utf8')
        .replace(/<w:attachedTemplate\b[^<>]*\/>/g, (tag: string) =>
          ids.some((id) => tag.includes(`"${id}"`)) ? '' : tag,
        ),
    ),
  );
}

/**
 * Checks a .docx and returns its entries (ADR-069): unpacked within the budgets, the Word main
 * content type present, no macros, embedded objects, other formats, altChunk, DTD, external
 * relationships other than hyperlinks, or DDE / include fields. The external template link that
 * real Word files carry (`attachedTemplate`) is allowed but removed from the returned copy.
 * Throws UnsafeFileError, NotDocxError, or a plain Error for a file that is not a package.
 */
export async function readSafeDocx(file: Buffer): Promise<Map<string, Buffer>> {
  const files = await readSafeZip(file);
  const types = files.get('[Content_Types].xml')?.toString('utf8');
  if (types === undefined || !files.has('word/document.xml')) {
    throw new NotDocxError('The package has no Word document');
  }
  if (/macroEnabled|vbaProject|activeX|oleObject/i.test(types)) {
    throw active('The document is macro-enabled or holds embedded objects');
  }
  const mainType = [...types.matchAll(/<Override\b[^<>]*>/g)].some(
    (tag) => tag[0].includes('PartName="/word/document.xml"') && tag[0].includes(MAIN_TYPE),
  );
  if (!mainType) throw new NotDocxError('The main part is not a Word document');

  for (const name of [...files.keys()]) {
    const data = files.get(name) as Buffer;
    if (ACTIVE_NAME.test(name)) throw active(`The document holds ${name}`);
    if (/\.(xml|rels|vml)$/i.test(name) && (data.includes(DOCTYPE) || data.includes(ENTITY))) {
      throw active(`${name} declares a DTD`);
    }
    if (/\.(xml|rels)$/i.test(name) && !isCustomXml(name)) await assertPlainXml(name, data);
    if (/\.rels$/i.test(name)) {
      const isSettings = name === 'word/_rels/settings.xml.rels';
      for (const { type, target, external } of relationshipsOf(name, data.toString('utf8'))) {
        if (ACTIVE_RELATIONSHIP.test(type)) throw active(`${name} links an embedded object`);
        // The reader must open the very part that is checked.
        if (/\/officeDocument$/i.test(type) && !/^\/?word\/document\.xml$/.test(target)) {
          throw active(`${name} opens another part`);
        }
        if (!external) continue;
        const allowed =
          /\/hyperlink$/i.test(type) || (isSettings && /\/attachedTemplate$/i.test(type));
        if (!allowed) throw active(`${name} links an external resource`);
      }
    } else if (FIELD_PARTS.test(name)) {
      const xml = data.toString('utf8');
      if (xml.includes('<w:altChunk'))
        throw active('The document includes another file (altChunk)');
      checkFields(name, xml);
      await yieldToLoop();
    }
  }
  stripAttachedTemplate(files);
  return files;
}
