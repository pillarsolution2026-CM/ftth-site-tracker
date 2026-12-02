/** Excel files parsed in memory (BOQ, work order, contractors, materials): 10 MB each. */
export const XLSX_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Who a queued operation belongs to (ADR-069). `sync/push` and the photo routes refuse it with
 * 409 CONFLICT, `details.reason` SESSION_CHANGED, when it is not the signed-in user: another
 * person signed in on the same browser. Optional: the phone does not send it.
 */
export const EXPECTED_USER_HEADER = 'x-expected-user';
export const SESSION_CHANGED = 'SESSION_CHANGED';

/** `details.reason` of 422 / 415 for a file whose content is refused before it is read. */
export const UNSAFE_FILE_REASONS = ['FILE_TOO_COMPLEX', 'ACTIVE_CONTENT'] as const;
export type UnsafeFileReason = (typeof UNSAFE_FILE_REASONS)[number];
