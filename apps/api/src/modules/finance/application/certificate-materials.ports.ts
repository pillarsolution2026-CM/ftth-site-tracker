import type { CertificateMaterialRow } from '@ftth/shared';

export interface MaterialsSheetHeader {
  contractNumber: string;
  contractTitle: string;
  workOrderNumber: string;
  certificateNumber: number;
  version: number;
  central: string;
  /** «الكابينة»: `scopeText`. */
  cabinets: string;
  sites: string;
  issueDate: string;
}

export interface MaterialsSheetWorkbook {
  write(rows: readonly CertificateMaterialRow[], header: MaterialsSheetHeader): Promise<Buffer>;
}
