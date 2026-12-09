import { memo } from 'react';
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';
import { CANVAS_BG, markerStyle, type DrawingCanvasProps } from './drawing-canvas-types';

/**
 * «عارض الرسومات» on Android (ADR-077): one frame drawn with react-native-svg, which the app
 * already has (no new APK). One path per colour, the readable texts, and the problem rings.
 */
export const DrawingCanvas = memo(function DrawingCanvas({
  frame,
  size,
  focused,
}: DrawingCanvasProps) {
  return (
    <Svg width={size.width} height={size.height} testID="drawing-viewer-canvas">
      <Rect width={size.width} height={size.height} fill={CANVAS_BG} />
      {frame.strokes.map((stroke) => (
        <Path
          key={stroke.color}
          d={stroke.d}
          stroke={stroke.color}
          strokeWidth={1}
          strokeLinejoin="round"
          fill="none"
          testID={`viewer-stroke-${stroke.color}`}
        />
      ))}
      {frame.texts.map((text, index) => (
        <SvgText
          key={`t-${index}`}
          x={text.x}
          y={text.y}
          fill={text.color}
          fontSize={text.size}
          transform={
            text.rotation !== 0 ? `rotate(${-text.rotation} ${text.x} ${text.y})` : undefined
          }
          testID={`viewer-text-${index}`}
        >
          {text.text}
        </SvgText>
      ))}
      {frame.markers.map((marker) => {
        const style = markerStyle(marker.blocking, marker.index === focused);
        return (
          <Circle
            key={`m-${marker.index}`}
            cx={marker.x}
            cy={marker.y}
            r={style.radius}
            stroke={style.color}
            strokeWidth={style.width}
            fill="none"
            testID={`viewer-marker-${marker.index}`}
          />
        );
      })}
    </Svg>
  );
});
