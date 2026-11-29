import { INVOICE_TEMPLATE_MAX_BYTES } from '@ftth/shared';

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type TemplateFileProblem = 'type' | 'size' | null;

/** Client-side check before the upload (the API checks again): .xlsx only, within the limit. */
export function templateFileProblem(
  file: Pick<File, 'name' | 'type' | 'size'>,
): TemplateFileProblem {
  if (!/\.xlsx$/i.test(file.name)) return 'type';
  if (file.type !== '' && file.type !== XLSX_CONTENT_TYPE) return 'type';
  if (file.size > INVOICE_TEMPLATE_MAX_BYTES) return 'size';
  return null;
}
