import type { CadMode } from '@ftth/ui-tokens';
import type { DrawingScene } from '../../drawings/model/drawing-viewer';
import type { Viewport } from '../model/viewport';

export interface CadBackgroundProps {
  /** The drawing placed in the project CRS (`placeView`), ready to draw (`buildScene`). */
  scene: DrawingScene;
  viewport: Viewport;
  mode: CadMode;
}
