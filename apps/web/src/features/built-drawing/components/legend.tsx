'use client';

import { useI18n } from '@/shared/i18n/locale-provider';

/** One sample of each look, in the canvas's own marks: shape and dash first, colour only helps. */
const W = 44;
const H = 18;
const GREY = '#9aa0a6';

function Sample({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width={W}
      height={H}
      aria-hidden="true"
      direction="ltr"
      className="shrink-0 rounded-sm"
      style={{ background: '#000' }}
    >
      {children}
    </svg>
  );
}

const line = (extra: React.SVGProps<SVGLineElement>) => (
  <line x1={3} x2={W - 3} y1={9} y2={9} stroke="#ff4d4d" {...extra} />
);

const SAMPLES = {
  faint: <Sample>{line({ strokeWidth: 2, opacity: 0.5 })}</Sample>,
  strong: <Sample>{line({ strokeWidth: 4 })}</Sample>,
  waiting: (
    <Sample>
      {line({ strokeWidth: 4, strokeDasharray: '8 4' })}
      <text x={W - 14} y={8} fontSize={9} fill="#ffb300">
        ⏳
      </text>
    </Sample>
  ),
  dug: (
    <Sample>
      {line({ strokeWidth: 2, opacity: 0.5 })}
      {[10, 34].map((x) => (
        <g key={x} stroke="#fff" strokeWidth={2}>
          <line x1={x - 2} x2={x - 2} y1={3} y2={15} />
          <line x1={x + 2} x2={x + 2} y1={3} y2={15} />
        </g>
      ))}
    </Sample>
  ),
  connector: (
    <Sample>
      {line({ strokeWidth: 4 })}
      <circle cx={W / 2} cy={9} r={4} fill="#fff" />
    </Sample>
  ),
  ring: (
    <Sample>
      <line x1={3} x2={30} y1={9} y2={9} stroke="#ff4d4d" strokeWidth={2} />
      <line x1={30} x2={30} y1={2} y2={16} stroke="#fff" strokeWidth={2} />
    </Sample>
  ),
  cancelled: (
    <Sample>
      {line({ strokeWidth: 1.5, opacity: 0.5, strokeDasharray: '5 4' })}
      <path d="M17 4l10 10M27 4L17 14" stroke={GREY} strokeWidth={2} />
    </Sample>
  ),
  plan: <Sample>{line({ strokeWidth: 1.5, opacity: 0.45, strokeDasharray: '5 4' })}</Sample>,
  removed: (
    <Sample>
      {line({ strokeWidth: 2, opacity: 0.7, strokeDasharray: '5 4' })}
      <text x={W / 2 - 3} y={8} fontSize={12} fontWeight="bold" fill={GREY}>
        !
      </text>
    </Sample>
  ),
} as const;

const ORDER = [
  'faint',
  'strong',
  'waiting',
  'dug',
  'connector',
  'ring',
  'cancelled',
  'plan',
  'removed',
] as const;

/** The legend of the drawing; it can be folded. */
export function BuiltLegend() {
  const { t } = useI18n();
  return (
    <details className="rounded-md border border-(--color-border) p-3" data-testid="built-legend">
      <summary className="min-h-11 cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)">
        {t('builtDrawing.legend.title')}
      </summary>
      <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
        {ORDER.map((key) => (
          <li key={key} className="flex items-center gap-2" data-legend={key}>
            {SAMPLES[key]}
            <span>{t(`builtDrawing.legend.${key}`)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
