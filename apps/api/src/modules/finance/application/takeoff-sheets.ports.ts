import type { DrawingNetwork, SheetBook, SheetSource } from '../domain/takeoff-sheets.js';

/** A frozen source with the revision its update was recorded on. */
export interface SheetSourceRow extends SheetSource {
  revisionId: string;
  revNo: number;
}

export interface SheetHeaderFacts {
  contractNumber: string;
  contractTitle: string;
  workOrderNumber: string;
  central: string | null;
  governorate: string | null;
  /** Every site of the work order (the sheets print the ones they use). */
  sites: { id: string; name: string }[];
}

/** Read side of the takeoff sheets (ADR-063 part 5-B). */
export interface TakeoffSheetQueries {
  /** The sources of one frozen version, with their element, drawing and cabinet. */
  sources(projectId: string, certificateId: string, version: number): Promise<SheetSourceRow[]>;
  /** The network of each revision: point elements and routes with the element at each end. */
  networks(
    projectId: string,
    revisions: readonly { drawingId: string; revisionId: string }[],
  ): Promise<DrawingNetwork[]>;
  header(projectId: string): Promise<SheetHeaderFacts | null>;
}

/** What every page header prints besides its cabinet and page number. */
export interface SheetHeader {
  certificateNumber: number;
  version: number;
  workOrderNumber: string;
  central: string;
  governorate: string;
  siteName: (siteId: string) => string;
}

export interface TakeoffSheetWorkbook {
  write(book: SheetBook, header: SheetHeader): Promise<Buffer>;
}
