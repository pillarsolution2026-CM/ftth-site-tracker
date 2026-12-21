import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * A small line-icon set drawn with react-native-svg (already in the app, so no new native
 * module: it ships as an over-the-air update and works on the web build). 24 × 24, 2 px strokes.
 */
export type IconName =
  | 'check'
  | 'brand'
  | 'checkCircle'
  | 'upload'
  | 'alert'
  | 'refresh'
  | 'layers'
  | 'moon'
  | 'sun'
  | 'fit'
  | 'expand'
  | 'collapse'
  | 'pencil'
  | 'pin'
  | 'camera'
  | 'chevronForward'
  | 'chevronBack'
  | 'chevronDown'
  | 'logout'
  | 'globe'
  | 'folder'
  | 'user'
  | 'clock'
  | 'close'
  | 'plus'
  | 'minus'
  | 'download'
  | 'route'
  | 'send'
  | 'map'
  | 'wifiOff'
  | 'mail'
  | 'lock'
  | 'list'
  | 'ruler'
  | 'settings'
  | 'more'
  | 'home'
  | 'users'
  | 'money'
  | 'search';

const PATHS: Record<IconName, string[]> = {
  /** The «مستخلصي» mark: the progress line of the app icon. */
  brand: ['M3 12h4l3-8 4 16 3-8h4'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  checkCircle: ['M8 12.5l3 3 5-6', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'],
  upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 20h16'],
  alert: [
    'M12 8v5',
    'M12 16.5v.5',
    'M10.3 3.9L2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  ],
  refresh: [
    'M20 11a8 8 0 0 0-14.6-4.5L4 8',
    'M4 4v4h4',
    'M4 13a8 8 0 0 0 14.6 4.5L20 16',
    'M20 20v-4h-4',
  ],
  layers: ['M12 3l9 5-9 5-9-5 9-5z', 'M3 13l9 5 9-5'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  sun: [
    'M12 3v2',
    'M12 19v2',
    'M3 12h2',
    'M19 12h2',
    'M5.6 5.6l1.4 1.4',
    'M17 17l1.4 1.4',
    'M5.6 18.4L7 17',
    'M17 7l1.4-1.4',
  ],
  /** Full screen: two arrows going out to the corners. */
  expand: ['M14 4h6v6', 'M20 4l-6 6', 'M10 20H4v-6', 'M4 20l6-6'],
  /** Leave full screen: two arrows coming in from the corners. */
  collapse: ['M20 10h-6V4', 'M14 10l6-6', 'M4 14h6v6', 'M10 14l-6 6'],
  fit: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M16.2 16.2L20 20'],
  pencil: ['M4 20h4L19 9l-4-4L4 16v4z', 'M13.5 6.5l4 4'],
  pin: ['M12 21s7-6.1 7-11.5a7 7 0 0 0-14 0C5 14.9 12 21 12 21z'],
  camera: ['M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z'],
  chevronForward: ['M9 5l7 7-7 7'],
  chevronBack: ['M15 5l-7 7 7 7'],
  chevronDown: ['M6 9l6 6 6-6'],
  logout: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 8l-4 4 4 4', 'M6 12h10'],
  globe: [
    'M3 12h18',
    'M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  ],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z'],
  user: ['M4 20a8 8 0 0 1 16 0'],
  clock: ['M12 7v5l3 2'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  download: ['M12 4v12', 'M7 11l5 5 5-5', 'M4 20h16'],
  route: [
    'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6',
  ],
  send: ['M21 3L10 14', 'M21 3l-7 18-4-7-7-4 18-7z'],
  map: ['M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4L15 6.5 9 4z', 'M9 4v13.5', 'M15 6.5V20'],
  wifiOff: [
    'M3 3l18 18',
    'M8.5 16.5a5 5 0 0 1 7 0',
    'M5 12.5a10 10 0 0 1 5-2.6',
    'M14 9.9a10 10 0 0 1 5 2.6',
    'M12 20h.01',
  ],
  mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
  lock: ['M8 11V8a4 4 0 0 1 8 0v3'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  ruler: ['M3 17L17 3l4 4L7 21l-4-4z', 'M7 13l2 2', 'M10 10l2 2', 'M13 7l2 2'],
  settings: [
    'M12 3v2.5',
    'M12 18.5V21',
    'M3 12h2.5',
    'M18.5 12H21',
    'M5.6 5.6l1.8 1.8',
    'M16.6 16.6l1.8 1.8',
    'M5.6 18.4l1.8-1.8',
    'M16.6 7.4l1.8-1.8',
  ],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  home: ['M4 11l8-7 8 7', 'M6 9.5V20h12V9.5', 'M10 20v-5h4v5'],
  users: ['M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5', 'M15.5 14.8c2.9.2 5.5 1.9 5.5 4.7'],
  money: ['M3 6h18v12H3z', 'M6 9v.01', 'M18 15v.01'],
};

export function Icon({
  name,
  size = 22,
  color,
  strokeWidth = 2,
}: {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      accessible={false}
      // Never squeezed by a neighbour that grows (an input on the web).
      style={{ flexShrink: 0 }}
    >
      {name === 'user' ? (
        <Circle cx={12} cy={8} r={4} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {name === 'settings' || name === 'money' ? (
        <Circle
          cx={12}
          cy={12}
          r={name === 'settings' ? 3.5 : 2.5}
          stroke={color}
          strokeWidth={strokeWidth}
        />
      ) : null}
      {name === 'users' ? (
        <>
          <Circle cx={9} cy={8} r={3.2} stroke={color} strokeWidth={strokeWidth} />
          <Circle cx={16.5} cy={9} r={2.5} stroke={color} strokeWidth={strokeWidth} />
        </>
      ) : null}
      {name === 'clock' ? (
        <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {name === 'globe' ? (
        <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {name === 'pin' ? (
        <Circle cx={12} cy={9.5} r={2.5} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {name === 'camera' ? (
        <Circle cx={12} cy={13.5} r={3.5} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {name === 'lock' ? (
        <Rect x={5} y={11} width={14} height={10} rx={2} stroke={color} strokeWidth={strokeWidth} />
      ) : null}
      {PATHS[name].map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}
