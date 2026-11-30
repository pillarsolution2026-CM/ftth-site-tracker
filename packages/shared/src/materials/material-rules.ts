import { z } from 'zod';
import { GROUP_NAME_MAX, groupTextKey } from '../contracts/item-groups.js';

/**
 * Materials (المهمات), ADR-065, owner 2026-11-27 / 28. Like the BOQ groups (ADR-048), the system
 * reads a material's KIND and SPECS from its name (Arabic or English), and each kind is linked to
 * a works main group. One rule for every contract. The material is the physical capacity (ODF 144,
 * box of 24); what is spliced is the works line, so neither is derived from the other.
 *
 * A name the rule cannot read is never guessed: the admin sets it once, for all contracts.
 */

/** Spec values are plain strings, so a new capacity of a known kind needs no change. */
export const MATERIAL_SPEC_KEYS = [
  /** Tubes of a bundle: «24». */
  'ways',
  /** Tube size, larger first: «7/3.5», «16/12»; a single number when the name gives one. */
  'size',
  'cores',
  /** Splitter outputs: «4» = 1:4; «0» = a box with no splitter. */
  'splitter',
  /** Box: its maximum capacity. */
  'capacity',
  'heightU',
  'diameterMm',
  'lengthM',
] as const;
export const MaterialSpecKeySchema = z.enum(MATERIAL_SPEC_KEYS);
export type MaterialSpecKey = z.infer<typeof MaterialSpecKeySchema>;

const SpecValueSchema = z.string().regex(/^\d{1,5}(\.\d{1,3})?(\/\d{1,5}(\.\d{1,3})?)?$/);
export const MaterialSpecsSchema = z.partialRecord(MaterialSpecKeySchema, SpecValueSchema);
export type MaterialSpecs = z.infer<typeof MaterialSpecsSchema>;

export const MATERIAL_KINDS = [
  'bundle',
  'single_microduct',
  'abf',
  'fiber_cable',
  'gas_block',
  'joint',
  'odf',
  'box',
  'box_riser',
  'box_splitter',
  'cabinet_splitter',
  'patch_cord',
  'rack',
  'cabinet',
  'end_cap',
  'connector',
  'pipe',
  /** A kind the system does not know: set by the admin only, with its works main group. */
  'other',
] as const;
export const MaterialKindSchema = z.enum(MATERIAL_KINDS);
export type MaterialKind = z.infer<typeof MaterialKindSchema>;

interface KindInfo {
  required: readonly MaterialSpecKey[];
  optional: readonly MaterialSpecKey[];
  /** Works main group (ADR-048 name exactly); null for `other`. */
  main: string | null;
  /** Where a splitter group is worked: the same works group sits on the cabinet and on the box. */
  place: 'cabinet' | 'box' | null;
}

const kind = (
  main: string | null,
  required: readonly MaterialSpecKey[] = [],
  optional: readonly MaterialSpecKey[] = [],
  place: KindInfo['place'] = null,
): KindInfo => ({ main, required, optional, place });

export const MATERIAL_KIND_INFO: Readonly<Record<MaterialKind, KindInfo>> = {
  bundle: kind('بنادل', ['ways', 'size']),
  // Owner 2026-11-27: a bundle of one single duct, not SUBDUCT.
  single_microduct: kind('بنادل', ['size']),
  abf: kind('أعمال الدفع الهوائي', ['cores']),
  fiber_cable: kind('كابلات ألياف ضوئية', ['cores']),
  gas_block: kind('مانع تسريب', ['size']),
  joint: kind('لحام في الغرف', ['cores']),
  odf: kind('ODF', ['cores']),
  box: kind('BOX', ['capacity', 'splitter']),
  box_riser: kind('BOX'),
  box_splitter: kind('مقسم اشارة', ['splitter'], [], 'box'),
  cabinet_splitter: kind('مقسم اشارة', ['splitter'], [], 'cabinet'),
  patch_cord: kind('مقسم اشارة', [], ['lengthM'], 'cabinet'),
  rack: kind('RACK', ['heightU']),
  cabinet: kind('كابينه', ['heightU']),
  end_cap: kind('طبات', ['size']),
  connector: kind('كونيكتور', ['size']),
  pipe: kind('مواسير', ['diameterMm'], ['lengthM']),
  other: kind(null),
};

/** True when `specs` has exactly what the kind asks for (its optional specs may be missing). */
export function specsFitKind(materialKind: MaterialKind, specs: MaterialSpecs): boolean {
  const info = MATERIAL_KIND_INFO[materialKind];
  const keys = Object.keys(specs) as MaterialSpecKey[];
  return (
    info.required.every((key) => specs[key] !== undefined) &&
    keys.every((key) => info.required.includes(key) || info.optional.includes(key))
  );
}

const pair = (a: string, b: string): string => (Number(a) >= Number(b) ? `${a}/${b}` : `${b}/${a}`);

/**
 * The comparison form of a name: the same material written with other spaces, letter forms, the
 * typo «بسبلتير» or «3.5\7» for «7\3.5» has one key. Admin choices are kept by this key.
 */
export function materialNameKey(name: string): string {
  return groupTextKey(name.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' '))
    .replace(/بسبلتير/g, 'بسبليتر')
    .replace(/\\/g, '/')
    .replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, (_, a: string, b: string) => pair(a, b))
    .replace(/\s*:\s*/g, ':')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MaterialReading {
  kind: MaterialKind;
  specs: MaterialSpecs;
}

const first = (text: string, ...patterns: RegExp[]): string | undefined => {
  for (const pattern of patterns) {
    const value = pattern.exec(text)?.[1];
    if (value !== undefined) return value;
  }
  return undefined;
};
const has = (text: string, ...words: string[]): boolean => words.some((w) => text.includes(w));
const hasWord = (text: string, word: string): boolean =>
  new RegExp(`(?<!\\p{L})(?:${word})(?!\\p{L})`, 'u').test(text);

const sizeOf = (t: string) => first(t, /(\d+(?:\.\d+)?\/\d+(?:\.\d+)?)/);
const ratioOf = (t: string) => first(t, /(?<!\d)1:(\d+)(?!\d)/);
const CORES = /(?<![\d.:/])(\d+)\s*(?:فرعه|فرع|شعره|فتله|cores?|fibers?|fo|f)(?!\p{L})/u;
/** «144 فرعه» anywhere, else the number right after the kind's word («ODF 144»). */
const coresOf = (t: string, word: string) =>
  first(
    t,
    CORES,
    new RegExp(`(?:${word})(?:\\s+(?:closure|فيبر|fiber|كابل|سعه))*\\s*(\\d+)(?![\\d.:/])`),
  );
const unitsOf = (t: string) => first(t, /(\d+)\s*u(?![a-z])/, /(?<![a-z])u\s*(\d+)/);

interface Rule {
  kind: MaterialKind;
  matches: (text: string) => boolean;
  read: (text: string) => Partial<Record<MaterialSpecKey, string | undefined>>;
}

const BOX_START = /^(?:بوكس|box|termination box)(?: فيبر| fiber)? (\d+)(?![\d.:/])/;

/** Ordered: the first rule that recognises the name decides; a missing spec = not read. */
const RULES: readonly Rule[] = [
  {
    kind: 'box_riser',
    matches: (t) => /طا?لعه (?:ال)?بوكس/.test(t),
    read: () => ({}),
  },
  {
    kind: 'patch_cord',
    matches: (t) => has(t, 'باتش كورد', 'patch cord', 'patchcord'),
    read: (t) => ({ lengthM: first(t, /(\d+(?:\.\d+)?)\s*(?:متر|م|meters?|m)(?!\p{L})/u) }),
  },
  {
    kind: 'box',
    matches: (t) => BOX_START.test(t),
    read: (t) => ({
      capacity: first(t, BOX_START),
      splitter: has(t, 'بدون', 'without') ? '0' : ratioOf(t),
    }),
  },
  // Owner 2026-11-28: «PLC» = the box splitter; any other splitter is the cabinet's (LGX).
  {
    kind: 'box_splitter',
    matches: (t) => hasWord(t, 'plc'),
    read: (t) => ({ splitter: ratioOf(t) }),
  },
  {
    kind: 'cabinet_splitter',
    matches: (t) => has(t, 'مقسم اشاره', 'splitter') || hasWord(t, 'lgx'),
    read: (t) => ({ splitter: ratioOf(t) }),
  },
  {
    kind: 'single_microduct',
    matches: (t) => has(t, 'single microduct', 'ماسوره مفرده', 'باندل مفرد'),
    read: (t) => ({ size: sizeOf(t) ?? first(t, /(?<![\d.])(\d+(?:\.\d+)?)(?![\d.])/) }),
  },
  {
    kind: 'bundle',
    matches: (t) => has(t, 'bundle', 'باندل', 'بنادل', 'حزمه'),
    read: (t) => ({
      ways: first(t, /(?<!\d)1\s*[x*]\s*(\d+)/, /(\d+)\s*(?:way|microduct|واي|انبوب|انابيب)/),
      size: sizeOf(t),
    }),
  },
  {
    kind: 'gas_block',
    matches: (t) => has(t, 'gas block', 'مانع تسر'),
    read: (t) => ({ size: sizeOf(t) }),
  },
  {
    kind: 'end_cap',
    matches: (t) => hasWord(t, 'طبه|طبات|end caps?'),
    read: (t) => ({ size: sizeOf(t) }),
  },
  {
    kind: 'connector',
    matches: (t) => has(t, 'كونيكتور', 'connector'),
    read: (t) => ({ size: sizeOf(t) }),
  },
  {
    kind: 'abf',
    matches: (t) => hasWord(t, 'abf'),
    read: (t) => ({ cores: coresOf(t, 'abf') }),
  },
  {
    kind: 'joint',
    matches: (t) => hasWord(t, 'joint'),
    read: (t) => ({ cores: coresOf(t, 'joint') }),
  },
  {
    kind: 'odf',
    matches: (t) => hasWord(t, 'odf'),
    read: (t) => ({ cores: coresOf(t, 'odf') }),
  },
  {
    kind: 'rack',
    matches: (t) => hasWord(t, 'راك|rack'),
    read: (t) => ({ heightU: unitsOf(t) }),
  },
  {
    kind: 'cabinet',
    matches: (t) => has(t, 'كابينه', 'cabinet'),
    read: (t) => ({ heightU: unitsOf(t) }),
  },
  {
    kind: 'fiber_cable',
    matches: (t) => has(t, 'كابل', 'cable', 'cabel') && !has(t, 'نحاس', 'copper'),
    read: (t) => ({ cores: first(t, CORES) }),
  },
  {
    kind: 'pipe',
    matches: (t) => has(t, 'مواسير', 'ماسوره') && !has(t, 'حديد', 'steel'),
    read: (t) => ({
      diameterMm: first(t, /(?<![\d.])(\d+)\s*(?:مم|ملم|ملي|mm)/),
      lengthM: first(t, /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:متر|meters?|m(?!m))/),
    }),
  },
];

/** Kind and specs of a material by its name, or null when the name cannot be read in full. */
export function readMaterialName(name: string): MaterialReading | null {
  const text = materialNameKey(name);
  const rule = RULES.find((candidate) => candidate.matches(text));
  if (rule === undefined) return null;
  const specs: MaterialSpecs = {};
  for (const [key, value] of Object.entries(rule.read(text))) {
    if (value !== undefined) specs[key as MaterialSpecKey] = value;
  }
  return MaterialSpecsSchema.safeParse(specs).success && specsFitKind(rule.kind, specs)
    ? { kind: rule.kind, specs }
    : null;
}

/** An admin's choice for a name (latest wins); `main` replaces the kind's own works main group. */
export const MaterialChoiceSchema = z
  .strictObject({
    kind: MaterialKindSchema,
    specs: MaterialSpecsSchema,
    main: z
      .string()
      .trim()
      .min(1)
      .max(GROUP_NAME_MAX)
      .refine((name) => !/[\p{Cc}‪-‮⁦-⁩]/u.test(name), 'Invalid character')
      .nullable(),
  })
  .refine((choice) => specsFitKind(choice.kind, choice.specs), {
    message: 'Specs do not fit the kind',
    path: ['specs'],
  })
  .refine((choice) => choice.kind !== 'other' || choice.main !== null, {
    message: 'This kind needs a works main group',
    path: ['main'],
  });
export type MaterialChoice = z.infer<typeof MaterialChoiceSchema>;

export const MaterialStateSchema = z.object({
  kind: MaterialKindSchema.nullable(),
  specs: MaterialSpecsSchema,
  /** Works main group the material is recorded with; null only when `kind` is null. */
  main: z.string().nullable(),
  place: z.enum(['cabinet', 'box']).nullable(),
  source: z.enum(['rule', 'manual', 'none']),
});
export type MaterialState = z.infer<typeof MaterialStateSchema>;

/** The admin's choice first, then the rule, else nothing (a warning, never a guess). */
export function effectiveMaterial(name: string, choice: MaterialChoice | null): MaterialState {
  const reading = choice ?? readMaterialName(name);
  if (reading === null) return { kind: null, specs: {}, main: null, place: null, source: 'none' };
  const info = MATERIAL_KIND_INFO[reading.kind];
  return {
    kind: reading.kind,
    specs: reading.specs,
    main: choice?.main ?? info.main,
    place: info.place,
    source: choice ? 'manual' : 'rule',
  };
}
