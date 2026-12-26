import { groupTextKey, type ItemGroup } from './item-groups.js';

/**
 * What a works line does to the drawing (ADR-097), read from its ADR-048 groups and its words, so
 * the supervisor types nothing: digging and how, laying or pulling and what, the cable, the box…
 * A line it does not know is `other`: written beside the element, and it never makes a route strong.
 */
export const LINE_WORKS = [
  /** A trench, however it is dug. */
  'dig',
  /** A way through with no trench of its own: crossing, duct bank, on the wall. */
  'crossing',
  /** The bundle / subduct / pipe itself, laid in a trench. */
  'lay',
  /** The same, pulled inside existing pipes: no digging. */
  'pull',
  'connector',
  'end_cap',
  /** Fibre or copper, blown or pulled in. */
  'cable',
  'cabinet_base',
  'cabinet_body',
  'odf',
  'splitter',
  'rack',
  'box',
  'room',
  'splice',
  'other',
] as const;
export type LineWork = (typeof LINE_WORKS)[number];

export interface LineWorkReading {
  readonly work: LineWork;
  /**
   * `dig` / `crossing`: how it is written in place of a size («Micro Trench»), or null for a trench
   * with a width and depth.
   */
  readonly method: string | null;
  /** `lay` / `pull`: what is laid, as written on the drawing («7 Way», «Subduct», «Pipe 110»). */
  readonly laid: string | null;
  /** `lay` / `pull` of a bundle: its tubes (1 = a single). */
  readonly ways: number | null;
  /** `dig`: width and depth written in the line's words, metres with two decimals. */
  readonly size: { readonly widthM: string; readonly depthM: string } | null;
}

const NOTHING = { method: null, laid: null, ways: null, size: null } as const;
const work = (value: LineWork, more: Partial<LineWorkReading> = {}): LineWorkReading => ({
  work: value,
  ...NOTHING,
  ...more,
});

/** «35 × 70 سم» → 0.35 × 0.70. */
function sizeInWords(text: string): LineWorkReading['size'] {
  const found = /(\d{2,3})\s*[×x*]\s*(\d{2,3})\s*سم/.exec(text);
  if (!found) return null;
  const metres = (cm: string | undefined) => (Number(cm) / 100).toFixed(2);
  return { widthM: metres(found[1]), depthM: metres(found[2]) };
}

function crossingName(sub: string | null): string {
  switch (sub) {
    case 'HDD':
      return 'HDD';
    case 'بريمة / دفع هيدروليكي':
      return 'Boring';
    case 'Endless pipe أسفل الترعة':
      return 'Endless Pipe';
    case 'مواسير حديد معلقة':
      return 'Steel Pipe';
    default:
      return 'Crossing';
  }
}

export function lineWorkOf(line: {
  group: ItemGroup | null;
  description: string | null;
}): LineWorkReading {
  const { group } = line;
  if (group === null) return work('other');
  const words = groupTextKey(line.description);
  const sub = group.sub;
  switch (group.main) {
    case 'حفر':
      if (sub === 'بحث عن أعطال') return work('other');
      if (sub === 'ميكرو ترنش') return work('dig', { method: 'Micro Trench' });
      if (words.includes('cutter') || words.includes('المنشار')) {
        return work('dig', { method: 'Asphalt Cutter' });
      }
      return work('dig', { size: sizeInWords(words) });
    case 'تخطيات':
      return work('crossing', { method: crossingName(sub) });
    case 'عدايات':
      return work('crossing', { method: 'Duct Bank' });
    case 'H.C':
      return work('crossing', { method: 'H.C' });
    case 'بنادل': {
      const ways = sub === 'ماسورة مفردة' ? 1 : Number(/^(\d+)/.exec(sub ?? '')?.[1] ?? 0);
      if (ways < 1) return work('other');
      const pulled = words.startsWith('سحب');
      return work(pulled ? 'pull' : 'lay', { ways, laid: `${ways} Way` });
    }
    case 'SUBDUCT':
      if (sub === 'سحب تالف للخارج') return work('other');
      if (sub === 'رمي مباشر') return work('lay', { laid: 'Subduct' });
      return work('pull', {
        laid: `${/عدد (\d+) فرده/.exec(words)?.[1] ?? ''} Subduct`.trim(),
      });
    case 'مواسير': {
      if (sub !== 'تركيب مواسير جديدة') return work('other');
      const size = /قطر (\d+)/.exec(words)?.[1];
      return work('lay', { laid: size === undefined ? 'Pipe' : `Pipe ${size}` });
    }
    case 'كونيكتور':
      return work('connector');
    case 'طبات':
      return work('end_cap');
    case 'كابلات ألياف ضوئية':
    case 'كابلات نحاس':
      return work(sub === 'سحب كابل حالي للخارج' ? 'other' : 'cable');
    case 'أعمال الدفع الهوائي':
      return work('cable');
    case 'قاعدة كابينة':
      return work(sub === 'رفع منسوب قاعدة' ? 'other' : 'cabinet_base');
    case 'كابينه':
      return work('cabinet_body');
    case 'ODF':
      return work('odf');
    case 'مقسم اشارة':
      return work('splitter');
    case 'RACK':
      return work('rack');
    case 'BOX':
      return work('box');
    case 'غرف':
      return work('room');
    case 'لحام في الغرف':
      return work('splice');
    default:
      return work('other');
  }
}

/** «م.ط», «متر طولي», «م», «m»: the quantity is a length. */
export function isLinearMetreUnit(unit: string): boolean {
  const key = groupTextKey(unit).replace(/[\s./]/g, '');
  return ['مط', 'م', 'متر', 'مترطولي', 'مطولي', 'm', 'lm', 'ml', 'meter', 'metre'].includes(key);
}
