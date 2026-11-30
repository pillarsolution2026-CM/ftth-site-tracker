/** A material of a list: its name and unit, as written. */
export interface MaterialEntry {
  name: string;
  unit: string;
}

/**
 * The system's base list: the owner's `material.xlsx` (2026-11-28, units corrected by the owner),
 * names as written there. A contract with no materials sheet of its own uses this list, with the
 * admin's changes to it.
 */
export const BASE_MATERIALS: readonly MaterialEntry[] = [
  { name: 'HDPE Microduct Bundles (1x24Microduct 3.5\\7 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x12Microduct 3.5\\7 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x2Microduct 12\\16 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x2Microduct 7\\3.5 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x4Microduct 12\\16 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x4Microduct 7\\3.5 mm)', unit: 'متر' },
  { name: 'HDPE Microduct Bundles (1x7Microduct 3.5\\7 mm)', unit: 'متر' },
  { name: '3.5 HDPE Single Microduct', unit: 'متر' },
  { name: 'ABF 144', unit: 'متر' },
  { name: 'ABF 36', unit: 'متر' },
  { name: 'ABF 4', unit: 'متر' },
  { name: 'ABF 8', unit: 'متر' },
  { name: 'Gas Block 7\\3.5', unit: 'عدد' },
  { name: 'Joint 144', unit: 'عدد' },
  { name: 'Joint 36', unit: 'عدد' },
  { name: 'ODF 144', unit: 'عدد' },
  { name: 'ODF 36', unit: 'عدد' },
  { name: 'PLC splitter 1:4', unit: 'عدد' },
  { name: 'RACK 42U', unit: 'عدد' },
  { name: 'RACK 4U', unit: 'عدد' },
  { name: 'باتش كورد 2 متر', unit: 'عدد' },
  { name: 'بوكس فيبر 24 فرعه بسبلتير 1:16', unit: 'عدد' },
  { name: 'بوكس فيبر 24 فرعه بسبلتير 1:4', unit: 'عدد' },
  { name: 'بوكس فيبر 24 فرعه بسبلتير 1:8', unit: 'عدد' },
  { name: 'بوكس فيبر 4 فرعه بسبليتر 1:4', unit: 'عدد' },
  { name: 'بوكس فيبر 48 فرعه بسبلتير 1:32', unit: 'عدد' },
  { name: 'بوكس فيبر 60 فرعه بسبلتير 1:32', unit: 'عدد' },
  { name: 'بوكس فيبر 8 فرعه بدون سبليتر', unit: 'عدد' },
  { name: 'بوكس فيبر 8 فرعه بسبليتر 1:4', unit: 'عدد' },
  { name: 'طالعة بوكس', unit: 'عدد' },
  { name: 'طبة 16\\12', unit: 'عدد' },
  { name: 'طبة 7\\3.5', unit: 'عدد' },
  { name: 'كابل فيبر 144 فرعه', unit: 'متر' },
  { name: 'كابينة توزيع 22U', unit: 'عدد' },
  { name: 'كابينة توزيع 28U', unit: 'عدد' },
  { name: 'كونيكتور 16\\12', unit: 'عدد' },
  { name: 'كونيكتور 7\\3.5', unit: 'عدد' },
  { name: 'مقسم اشارة 1:16 فرعه', unit: 'عدد' },
  { name: 'مقسم اشارة 1:2 فرعه', unit: 'عدد' },
  { name: 'مقسم اشارة 1:4 فرعه', unit: 'عدد' },
  { name: 'مقسم اشارة 1:8 فرعه', unit: 'عدد' },
  { name: 'مواسير 110 مم 6 متر', unit: 'عدد' },
  { name: 'مواسير 50 مم 6 متر', unit: 'عدد' },
];
