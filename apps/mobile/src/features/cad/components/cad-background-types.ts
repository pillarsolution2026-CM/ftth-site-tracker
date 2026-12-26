import type { HandleLook } from '@ftth/shared';
import type { CadMode } from '@ftth/ui-tokens';
import type { DrawingScene } from '../../drawings/model/drawing-viewer';
import type { Viewport } from '../model/viewport';

export interface CadBackgroundProps {
  /** The drawing placed in the project CRS (`placeView`), ready to draw (`buildScene`). */
  scene: DrawingScene;
  viewport: Viewport;
  mode: CadMode;
  /**
   * ADR-097: how the As-Built scene shows each entity of the drawing by handle (faint, strong,
   * hidden). Absent: the drawing as it is. A new map means a new frame, a pan does not.
   */
  looks?: ReadonlyMap<string, HandleLook>;
}
