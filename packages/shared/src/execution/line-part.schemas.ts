import { z } from 'zod';
import { ProjectXYSchema } from '../common/project-xy.js';
import type { FeatureType } from '../design/feature-types.js';

/**
 * The part of a route a works line was done on (ADR-097, owner 2026-12-26: «أول نقطة وآخر نقطة، أو
 * المسار كله»). It says WHERE only: the typed quantity is what counts, whatever the part measures.
 *
 * - `between`: the first and last point the supervisor marked, metres in the project CRS.
 * - `whole`: the whole route.
 * - `point`: a line that sits at one place (a connector in the middle of the route).
 *
 * Kept by its points, never by measures, so it is placed again on the shape the route has now. The
 * parts of one element add up.
 */
export const LinePartSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('whole') }),
  z
    .strictObject({ kind: z.literal('between'), from: ProjectXYSchema, to: ProjectXYSchema })
    .refine(({ from, to }) => from[0] !== to[0] || from[1] !== to[1], {
      message: 'The two ends are the same point',
      path: ['to'],
    }),
  z.strictObject({ kind: z.literal('point'), at: ProjectXYSchema }),
]);
export type LinePart = z.infer<typeof LinePartSchema>;

/** Only a route has parts: every other element is one place. */
export const takesPart = (featureType: FeatureType | null): boolean => featureType === 'route';

/**
 * Technical (ADR-097). A marked point farther than this from every shape the route has had is shown
 * to the reviewer (`PART_OFF_ROUTE`), never refused (ADR-024) and never moved in silence.
 */
export const PART_OFF_ROUTE_M = 2;
/** A stretch this short between two parts is a finger's width on the screen, not work left out. */
export const PART_GAP_M = 2;
