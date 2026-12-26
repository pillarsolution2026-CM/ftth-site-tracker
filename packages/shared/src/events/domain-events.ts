/**
 * `events.entity` / `events.type` values introduced in Phase 1a. Payloads carry money and
 * quantities as decimal strings and, for updates, `{ before, after }` of the changed fields only.
 */
export const EVENT_ENTITIES = {
  workOrder: 'work_order',
  workOrderItem: 'work_order_item',
  workOrderAttachment: 'work_order_attachment',
  cadFile: 'cad_file',
  /** ADR-049 part B: rows of `site_drawings`. */
  siteDrawing: 'site_drawing',
  cadMapping: 'cad_mapping',
  gpsProposal: 'gps_proposal',
  drawingCorrection: 'drawing_correction',
  /** ADR-042 part D: rows of `cad_file_installation_answers` / `cad_file_trench_marks`. */
  installationAnswer: 'installation_answer',
  trenchMark: 'trench_mark',
  /** ADR-043: rows of `cad_file_box_type_choices`. */
  boxTypeChoice: 'box_type_choice',
  designRevision: 'design_revision',
  textLink: 'text_link',
  executionUpdate: 'execution_update',
  executionPhoto: 'execution_photo',
  contract: 'contract',
  contractItem: 'contract_item',
  contractAttachment: 'contract_attachment',
  asBuiltEdit: 'asbuilt_edit',
  asBuiltExport: 'asbuilt_export',
  /** ADR-097: rows of `element_stage_states` («خلص»). */
  elementState: 'element_state',
  contractor: 'contractor',
  contractorRegistration: 'contractor_registration',
  contractorLine: 'contractor_line',
  /** ADR-063: one line of an execution update (review decisions and corrections). */
  executionUpdateLine: 'execution_update_line',
  updateMaterial: 'update_material',
  certificate: 'certificate',
  contractorCertificate: 'contractor_certificate',
} as const;

export const EVENT_TYPES = {
  workOrderCreated: 'work_order.created',
  /** Created by an Excel import; payload includes file sha256, sheet, mapping, row counts. */
  workOrderImported: 'work_order.imported',
  workOrderUpdated: 'work_order.updated',
  /** Sites of the work order replaced (ADR-049); payload: before and after names with ids. */
  workOrderSitesChanged: 'work_order.sites_changed',
  /** Payload is a full snapshot of the header and items (the rows are hard-deleted). */
  workOrderDeleted: 'work_order.deleted',
  workOrderItemAdded: 'work_order_item.added',
  workOrderItemUpdated: 'work_order_item.updated',
  workOrderItemRemoved: 'work_order_item.removed',
  workOrderAttachmentAdded: 'work_order_attachment.added',
  workOrderAttachmentRemoved: 'work_order_attachment.removed',
  /** ADR-049 part B. Payload: { siteId, kind, ordinal }. */
  siteDrawingCreated: 'site_drawing.created',
  /** ADR-049 part B. Payload: { siteId, siteName }. */
  siteDrawingAssigned: 'site_drawing.assigned',
  /** ADR-049 part B, a drawing never published. Payload: { siteId, kind, ordinal }. */
  siteDrawingWithdrawn: 'site_drawing.withdrawn',
  cadFileUploaded: 'cad_file.uploaded',
  cadFileQueued: 'cad_file.queued',
  /** Written by the worker (actor_id NULL). */
  cadFileProcessingStarted: 'cad_file.processing_started',
  cadFileProcessed: 'cad_file.processed',
  cadFileFailed: 'cad_file.failed',
  /** Written by the CAD worker (ADR-039), no actor. */
  cadFileViewRendered: 'cad_file.view_rendered',
  cadFileViewFailed: 'cad_file.view_failed',
  /** Payload: version, crsEpsg, drawingUnit, rule count. */
  cadMappingSaved: 'cad_mapping.saved',
  gpsProposalReceived: 'gps_proposal.received',
  gpsProposalAccepted: 'gps_proposal.accepted',
  gpsProposalRejected: 'gps_proposal.rejected',
  drawingCorrectionAdded: 'drawing_correction.added',
  drawingCorrectionWithdrawn: 'drawing_correction.withdrawn',
  /** ADR-042. Payload: { cadFileId, answer, previousAnswer (null the first time) }. */
  installationAnswered: 'installation_answer.answered',
  /** ADR-042. Payload: { cadFileId, routeHandle, lengthM }. */
  trenchMarkAdded: 'trench_mark.added',
  /** ADR-042. Payload: { cadFileId, routeHandle, lengthM }. */
  trenchMarkWithdrawn: 'trench_mark.withdrawn',
  /**
   * ADR-043, one per row written. Payload: { cadFileId, shape, workOrderLineId (null = cleared),
   * previousWorkOrderLineId (null the first time), fromPreviousVersion: boolean }.
   */
  boxTypeChosen: 'box_type_choice.chosen',
  designRevisionQueued: 'design_revision.queued',
  /** Written by the worker (actor_id NULL). */
  designRevisionBuildStarted: 'design_revision.build_started',
  designRevisionBuilt: 'design_revision.built',
  designRevisionFailed: 'design_revision.failed',
  designRevisionPublished: 'design_revision.published',
  designRevisionDiscarded: 'design_revision.discarded',
  /** ADR-034. Payload: { code, handle, layer, acceptResponsibility: true }. */
  designRevisionProblemIgnored: 'design_revision.problem_ignored',
  /** Payload: { before: {status, featureId}, after: {status, featureId} }. */
  textLinkReviewed: 'text_link.reviewed',
  /** Payload: clientOpId, deviceId, featureId, lines, flags (Phase 3). */
  executionUpdateRecorded: 'execution_update.recorded',
  /** Payload: updateId, sha256, sizeBytes. */
  executionPhotoStored: 'execution_photo.stored',
  /** Phase 2 (ADR-027). Contract events have project_id NULL: a contract sits above projects. */
  contractCreated: 'contract.created',
  contractUpdated: 'contract.updated',
  /** BOQ replaced by an Excel import; payload: file sha256, sheet, mapping, item/heading counts, total. */
  contractImported: 'contract.imported',
  /** Payload: full snapshot of the approved BOQ (lines, total). */
  contractApproved: 'contract.approved',
  /** Payload: the template row (file name, size, sha256, found / missing labels), ADR-063 part 5-A. */
  contractInvoiceTemplateUploaded: 'contract.invoice_template_uploaded',
  /** ADR-064: a Word template of a certificate document type (type, file, sha256, found / missing). */
  contractDocumentTemplateUploaded: 'contract.document_template_uploaded',
  /** ADR-064: an edited Word of a certificate document uploaded (certificateId, version, type, sha256). */
  certificateDocumentEdited: 'certificate.document_edited',
  /** ADR-064: a PDF frozen (certificateId, version, type, sha256, fromEdited). */
  certificateDocumentPdfFrozen: 'certificate.document_pdf_frozen',
  contractItemAdded: 'contract_item.added',
  contractItemUpdated: 'contract_item.updated',
  contractItemRemoved: 'contract_item.removed',
  /** ADR-048. Payload: itemId, code, before {main, sub} | null, after {main, sub} | null (null = back to the rule). */
  contractItemGroupSet: 'contract_item.group_set',
  /** ADR-056: the admin replaced an element's main groups. */
  elementGroupsChanged: 'element_groups.changed',
  contractAttachmentAdded: 'contract_attachment.added',
  contractAttachmentRemoved: 'contract_attachment.removed',
  /** Phase 4 (ADR-030). Payload: clientOpId, deviceId, featureId, kind, baseVersion, geometry, label, lengthM, flags. */
  asBuiltEditRecorded: 'asbuilt_edit.recorded',
  /** Payload: featureId, kind, approvedVersion, lengthM. */
  asBuiltEditApproved: 'asbuilt_edit.approved',
  /** Payload: featureId, kind, reason. */
  asBuiltEditRejected: 'asbuilt_edit.rejected',
  /** ADR-097. Payload: clientOpId, deviceId, featureId, stage, finished, sharedDig. */
  elementStateSet: 'element_state.set',
  asBuiltExportRequested: 'asbuilt_export.requested',
  /** Written by the worker (actor_id NULL). Payload: stats, sizeBytes. */
  asBuiltExportDone: 'asbuilt_export.done',
  asBuiltExportFailed: 'asbuilt_export.failed',
  /** Phase 2 subcontractors (ADR-036). Contractor list events have project_id NULL. */
  contractorCreated: 'contractor.created',
  contractorUpdated: 'contractor.updated',
  /** Payload: contractorId, registeredOn, lines (workOrderItemId, quantity, unitPrice). */
  contractorRegistered: 'contractor_registration.registered',
  /** Payload: full snapshot of the registration (lines and price history); rows are deleted. */
  contractorRegistrationRemoved: 'contractor_registration.removed',
  contractorLineAdded: 'contractor_line.added',
  /** Payload: { before, after } quantity. */
  contractorLineUpdated: 'contractor_line.updated',
  /** Payload: snapshot of the line and its prices. */
  contractorLineRemoved: 'contractor_line.removed',
  /** Payload: effectiveFrom, unitPrice, previous price. */
  contractorPriceAdded: 'contractor_line.price_added',
  /** ADR-063. Payload: updateId, lineNo, decisionNo, decision, reason, previous status. */
  executionLineDecided: 'execution_update_line.decided',
  /** ADR-063, the supervisor on the web. Payload: updateId, lineNo, correctionNo, quantity before / after, dimensions, note. */
  executionLineCorrected: 'execution_update_line.corrected',
  /** ADR-063. Payload: scope. */
  certificateCreated: 'certificate.created',
  /** Payload: { before, after } scope (drafts). */
  certificateDraftChanged: 'certificate.draft_changed',
  /** Payload: snapshot of the deleted draft (drafts only; an issued certificate is never removed). */
  certificateDraftDeleted: 'certificate.draft_deleted',
  /** Payload: number, issueDate, version 1 snapshot (lines + totals). */
  certificateIssued: 'certificate.issued',
  /** Payload: version, reason, snapshot of the new version. */
  certificateRevised: 'certificate.revised',
  /** Payload: approvedOn, client quantity and cut per item, note. */
  certificateClientApproved: 'certificate.client_approved',
  contractorCertificateCreated: 'contractor_certificate.created',
  contractorCertificateDraftChanged: 'contractor_certificate.draft_changed',
  contractorCertificateDraftDeleted: 'contractor_certificate.draft_deleted',
  contractorCertificateIssued: 'contractor_certificate.issued',
  contractorCertificateRevised: 'contractor_certificate.revised',
  /** ADR-069. Payload: number, version, sizeBytes, sha256 (the version's stored PDF, made once). */
  contractorCertificatePdfFrozen: 'contractor_certificate.pdf_frozen',
  /** ADR-065. Payload: key, name, before / after {kind, specs, main} | null (null = back to the rule). */
  materialChoiceSet: 'material.choice_set',
  /** ADR-065. Payload: key, name, unit, active. */
  materialBaseChanged: 'material.base_changed',
  /** ADR-065. Payload: fileName, sha256, rowCount. */
  contractMaterialsUploaded: 'contract.materials_uploaded',
  /** ADR-065. The contract goes back to the base list. Payload: fileName, sha256 of the sheet left. */
  contractMaterialsRemoved: 'contract.materials_removed',
  /** ADR-065 7-B. Payload: updateId, saveNo, added, changed, removed (id, name, quantity, details). */
  updateMaterialsSaved: 'update_materials.saved',
  /** No longer written since ADR-066 (a material follows its line). */
  updateMaterialDecided: 'update_material.decided',
} as const;
export type EventType = (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES];
