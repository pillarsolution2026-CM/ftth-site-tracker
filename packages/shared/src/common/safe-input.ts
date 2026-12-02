import { z } from 'zod';

/** A UUID from a request in one canonical case: ids that differ only in case are the same id. */
export const IdInputSchema = z.uuid().toLowerCase();

/** PostgreSQL text takes neither U+0000 nor a lone surrogate. */
export const isStorableText = (text: string): boolean =>
  !text.includes('\u0000') && !/\p{Cs}/u.test(text);

/** A trimmed free text (notes, reasons) the database can store. */
export const freeText = (max: number) =>
  z.string().trim().min(1).max(max).refine(isStorableText, 'Invalid character');

/** A one-line fact printed on documents (number, central, governorate): no control characters. */
export const isPrintableLine = (text: string): boolean => !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(text);

/** A calendar day a person may mean. */
export const DateInputSchema = z.iso
  .date()
  .refine((day) => day >= '2000-01-01' && day <= '2099-12-31', 'Out of range');
