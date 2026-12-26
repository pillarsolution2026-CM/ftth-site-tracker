import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { G, Path, Text as SvgText } from 'react-native-svg';
import type { Frame } from '../../drawings/model/drawing-viewer';
import { FRAME_MARGIN, frameTransform } from '../model/background';
import { useBackgroundFrame } from '../hooks/useBackgroundFrame';
import type { CadBackgroundProps } from './cad-background-types';

/** The frame's shapes; kept as they are while only the transform around them changes. */
const FrameShapes = memo(function FrameShapes({ frame }: { frame: Frame }) {
  return (
    <>
      {frame.strokes.map((stroke) => (
        <Path
          key={`${stroke.color}|${stroke.alpha ?? 1}`}
          d={stroke.d}
          stroke={stroke.color}
          strokeOpacity={stroke.alpha ?? 1}
          strokeWidth={1}
          strokeLinejoin="round"
          fill="none"
          testID={`background-stroke-${stroke.color}`}
        />
      ))}
      {frame.texts.map((text, index) => (
        <SvgText
          key={`t-${index}`}
          x={text.x}
          y={text.y}
          fill={text.color}
          fillOpacity={text.alpha ?? 1}
          fontSize={text.size}
          transform={
            text.rotation !== 0 ? `rotate(${-text.rotation} ${text.x} ${text.y})` : undefined
          }
          testID={`background-text-${index}`}
        >
          {text.text}
        </SvgText>
      ))}
    </>
  );
});

/**
 * The drawing itself under the features of «خريطة الموقع» on Android (react-native-svg, no new
 * APK): one path per colour, the readable texts. Between rebuilds the last frame is only moved
 * and scaled with one transform, so a pan does not redraw thousands of shapes.
 */
export const CadBackground = memo(function CadBackground({
  scene,
  viewport,
  mode,
  looks,
}: CadBackgroundProps) {
  const placed = useBackgroundFrame(scene, viewport, mode, looks);
  if (!placed) return null;
  const { k, tx, ty } = frameTransform(placed.at, viewport);
  // The canvas reaches past the screen on every side (the frame's window), so a live pan, which
  // only moves this picture until the finger lifts, shows drawing instead of an empty edge.
  const ox = (viewport.widthPx * (FRAME_MARGIN - 1)) / 2;
  const oy = (viewport.heightPx * (FRAME_MARGIN - 1)) / 2;
  return (
    <View
      style={[
        styles.window,
        {
          left: -ox,
          top: -oy,
          width: viewport.widthPx * FRAME_MARGIN,
          height: viewport.heightPx * FRAME_MARGIN,
        },
      ]}
      pointerEvents="none"
      testID="cad-background"
    >
      <Svg width={viewport.widthPx * FRAME_MARGIN} height={viewport.heightPx * FRAME_MARGIN}>
        <G transform={`translate(${tx + ox} ${ty + oy}) scale(${k})`}>
          <FrameShapes frame={placed.frame} />
        </G>
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({ window: { position: 'absolute' } });
