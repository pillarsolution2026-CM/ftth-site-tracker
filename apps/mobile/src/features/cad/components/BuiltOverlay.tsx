import { memo, useMemo } from 'react';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { MessageKey } from '@ftth/i18n';
import {
  sceneMarkScale,
  sceneSymbolPx,
  type DrawingScene as BuiltScene,
  type DrawingState,
} from '@ftth/shared';
import { cadPalette, type CadMode } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import {
  LINE_STYLE,
  PLAN_DASH,
  WAITING_DASH,
  colorResolver,
  labelBlocks,
  placeBlocks,
  projectLines,
  projectMarks,
  projectSymbols,
  type LabelBlock,
  type ScreenMark,
  type ScreenSymbol,
} from '../model/built-scene';
import type { DrawingScene as ViewerScene } from '../../drawings/model/drawing-viewer';
import type { Viewport } from '../model/viewport';

interface BuiltOverlayProps {
  /** `buildDrawingScene(source, state)`: what is executed, moved, cancelled, added (ADR-097). */
  scene: BuiltScene;
  state: DrawingState;
  /** The original drawing, for the colour of each line (null: no original on the phone). */
  viewer: ViewerScene | null;
  viewport: Viewport;
  mode: CadMode;
  /** The element the supervisor picked: its text always shows. */
  selectedId: string | null;
}

type MarkColors = Record<ScreenMark['look'], string>;
/** Seen on the background of each mode: a white ✕ would be lost on the day's white. */
const markColors = (mode: CadMode): MarkColors => ({
  strong: cadPalette[mode].text,
  faint: mode === 'day' ? '#5f6368' : '#9aa0a6',
  waiting: cadPalette[mode].asbuiltPending,
});
const WAIT = '⏳';

/**
 * The As-Built scene over the faded original (ADR-097, part 4), one SVG for Android and the iPhone
 * web app. Executed work and installed symbols in the original's strong colour, the rest faint;
 * moved elements with the place the design had them faint and dashed; cancelled ones dashed with ✕;
 * the T end of a رينج, connector dots, elements added; «waiting» with ⏳ and a dash, never colour
 * alone. Texts from the scene's labels are placed beside their element at a zoom where they read.
 * It is drawn when the camera stops; while a finger moves, the screen only moves this picture.
 */
export const BuiltOverlay = memo(function BuiltOverlay({
  scene,
  state,
  viewer,
  viewport,
  mode,
  selectedId,
}: BuiltOverlayProps) {
  const { t } = useI18n();
  const palette = cadPalette[mode];
  const resolve = useMemo(() => colorResolver(viewer, mode), [viewer, mode]);
  // The words and the blocks change with the state and the language, never with the camera.
  const blocks = useMemo(() => labelBlocks(scene, state), [scene, state]);
  const lines = projectLines(scene, viewport, resolve);
  const symbols = projectSymbols(scene, viewport, resolve);
  const marks = projectMarks(scene, viewport);
  const placed = placeBlocks(blocks, viewport, selectedId, (key) => t(key).length * 7.2);
  const colors = markColors(mode);
  return (
    <Svg
      width={viewport.widthPx}
      height={viewport.heightPx}
      pointerEvents="none"
      testID="built-overlay"
    >
      {lines.map((group) => {
        const style = LINE_STYLE[group.role];
        const dashed = group.waiting ? WAITING_DASH : style.dashed ? PLAN_DASH : undefined;
        return (
          <Path
            key={group.key}
            d={group.d}
            stroke={group.color}
            strokeWidth={group.waiting ? style.widthPx + 1 : style.widthPx}
            strokeOpacity={style.alpha}
            strokeDasharray={dashed}
            strokeLinejoin="round"
            fill="none"
            testID={`built-line-${group.role}${group.waiting ? '-waiting' : ''}`}
          />
        );
      })}
      {symbols.map((symbol) => (
        <SymbolShape
          key={symbol.key}
          symbol={symbol}
          sizePx={sceneSymbolPx(viewport.metresPerPixel)}
          waitFill={colors.waiting}
        />
      ))}
      {marks.map((mark) => (
        <MarkShape
          key={mark.key}
          mark={mark}
          scale={sceneMarkScale(viewport.metresPerPixel)}
          colors={colors}
        />
      ))}
      {placed.map((item) => (
        <LabelView
          key={`${item.block.elementId}-${item.left}-${item.top}`}
          block={item.block}
          left={item.left}
          top={item.top}
          width={item.width}
          height={item.height}
          background={palette.background}
          text={palette.text}
          waitFill={colors.waiting}
          t={t}
        />
      ))}
    </Svg>
  );
});

function SymbolShape({
  symbol,
  sizePx: r,
  waitFill,
}: {
  symbol: ScreenSymbol;
  /** Half its size on screen. */
  sizePx: number;
  waitFill: string;
}) {
  const { sx, sy, color, role, waiting } = symbol;
  const opacity = role === 'strong' ? 1 : role === 'plan' ? 0.4 : 0.55;
  const common = {
    stroke: color,
    strokeOpacity: opacity,
    strokeWidth: role === 'strong' ? 2.5 : 1.5,
    strokeDasharray: role === 'plan' || waiting ? '4 3' : undefined,
    fill: 'none',
  } as const;
  const testID = `built-symbol-${symbol.elementId}-${role}`;
  let shape;
  switch (symbol.type) {
    case 'box':
      shape = (
        <>
          <Rect x={sx - r} y={sy - r} width={2 * r} height={2 * r} {...common} />
          <Circle cx={sx} cy={sy} r={r / 3.6} fill={color} fillOpacity={opacity} />
        </>
      );
      break;
    case 'cabinet':
      shape = (
        <Path
          d={`M${sx - r - 3} ${sy - r}h${2 * r + 6}v${2 * r}h${-(2 * r + 6)}z M${sx} ${sy - r}V${sy + r}`}
          {...common}
        />
      );
      break;
    case 'joint':
      shape = (
        <Path
          d={`M${sx} ${sy - r - 1}L${sx + r + 1} ${sy + r}L${sx - r - 1} ${sy + r}z`}
          {...common}
        />
      );
      break;
    case 'mh':
      shape = (
        <>
          <Circle cx={sx} cy={sy} r={r} {...common} />
          <Path d={`M${sx - r} ${sy}H${sx + r}M${sx} ${sy - r}V${sy + r}`} {...common} />
        </>
      );
      break;
    default:
      shape = <Circle cx={sx} cy={sy} r={r} {...common} />;
  }
  return (
    <G testID={testID}>
      {shape}
      {waiting ? (
        <SvgText x={sx + r + 4} y={sy - r - 2} fill={waitFill} fontSize={13}>
          {WAIT}
        </SvgText>
      ) : null}
    </G>
  );
}

function MarkShape({
  mark,
  scale,
  colors,
}: {
  mark: ScreenMark;
  scale: number;
  colors: MarkColors;
}) {
  const { sx, sy, dx, dy } = mark;
  const color = colors[mark.look];
  const opacity = mark.look === 'faint' ? 0.75 : 1;
  const nx = -dy;
  const ny = dx;
  const stroke = { stroke: color, strokeOpacity: opacity, strokeWidth: 2, fill: 'none' } as const;
  let shape = null;
  switch (mark.kind) {
    case 'cancelled': {
      const r = 6;
      shape = (
        <Path
          d={`M${sx - r} ${sy - r}L${sx + r} ${sy + r}M${sx + r} ${sy - r}L${sx - r} ${sy + r}`}
          {...stroke}
        />
      );
      break;
    }
    case 'ring': {
      // The T: a bar across the direction the single arrives from, and a short stem.
      const bar = 8 * scale;
      shape = (
        <Path
          d={`M${sx + nx * bar} ${sy + ny * bar}L${sx - nx * bar} ${sy - ny * bar}M${sx} ${sy}L${sx - dx * bar} ${sy - dy * bar}`}
          {...stroke}
        />
      );
      break;
    }
    case 'connector':
      shape = <Circle cx={sx} cy={sy} r={4 * scale} fill={color} fillOpacity={opacity} />;
      break;
    case 'dug_end': {
      // Two short ticks across the line.
      const tick = (along: number) =>
        `M${sx + dx * along + nx * 6} ${sy + dy * along + ny * 6}L${sx + dx * along - nx * 6} ${sy + dy * along - ny * 6}`;
      shape = <Path d={`${tick(-2)}${tick(2)}`} {...stroke} />;
      break;
    }
    case 'removed':
      shape = (
        <SvgText x={sx + 4} y={sy - 4} fill={color} fontSize={13}>
          !
        </SvgText>
      );
      break;
  }
  return (
    <G testID={`built-mark-${mark.kind}-${mark.look}`}>
      {shape}
      {mark.look === 'waiting' ? (
        <SvgText x={sx + 7} y={sy - 7} fill={colors.waiting} fontSize={13}>
          {WAIT}
        </SvgText>
      ) : null}
    </G>
  );
}

function LabelView({
  block,
  left,
  top,
  width,
  height,
  background,
  text,
  waitFill,
  t,
}: {
  block: LabelBlock;
  left: number;
  top: number;
  width: number;
  height: number;
  background: string;
  text: string;
  waitFill: string;
  t: (key: MessageKey) => string;
}) {
  const lines: { text: string; muted?: boolean; bold?: boolean }[] = [
    ...(block.title === null ? [] : [{ text: block.title, bold: true }]),
    ...block.above.map((line) => ({ text: line })),
    ...block.below.map((line) => ({ text: line, bold: true })),
    ...block.plan.map((line) => ({ text: line, muted: true })),
    ...block.items.map((item) => ({ text: `${item.waiting ? `${WAIT} ` : ''}${item.text}` })),
  ];
  return (
    <G testID={`built-label-${block.elementId}`}>
      <Rect
        x={left}
        y={top}
        width={width}
        height={height}
        rx={4}
        fill={background}
        fillOpacity={0.78}
      />
      {lines.map((line, index) => (
        <SvgText
          key={`${index}-${line.text}`}
          x={left + 6}
          y={top + 15 + index * 16}
          fill={text}
          fillOpacity={line.muted ? 0.6 : 1}
          fontSize={12}
          fontWeight={line.bold ? '700' : '400'}
        >
          {line.text}
        </SvgText>
      ))}
      {block.chips.map((chip, index) => (
        <SvgText
          key={chip.kind}
          x={left + 6}
          y={top + 15 + lines.length * 16 + index * 22 + 10}
          fill={chip.kind === 'waiting' || chip.kind === 'cancelWaiting' ? waitFill : text}
          fontSize={12}
          fontWeight="700"
          testID={`built-chip-${chip.kind}`}
        >
          {`${chip.icon} ${t(chip.key)}`}
        </SvgText>
      ))}
    </G>
  );
}
