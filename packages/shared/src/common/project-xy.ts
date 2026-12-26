import { z } from 'zod';

/** |x| and |y| in project-CRS metres (UTM eastings/northings are well below). */
export const MAX_ABS_COORDINATE_M = 100_000_000;

const Coordinate = z
  .number()
  .refine(Number.isFinite, 'Coordinate must be finite')
  .refine((v) => Math.abs(v) <= MAX_ABS_COORDINATE_M, 'Coordinate out of range');
/** One position in project-CRS metres. */
export const ProjectXYSchema = z.tuple([Coordinate, Coordinate]);
export type ProjectXY = z.infer<typeof ProjectXYSchema>;
