import { z } from 'zod';

/**
 * «خلص» (ADR-097): what the supervisor says about an element, apart from the work recorded on it.
 *
 * - `finished`: «المدني خلص» / «التركيبات خلصت» on an element the drawing cannot tell is finished: a
 *   route of the General, a cabinet's installations, a room, a joint. The ways to the boxes of a
 *   Secondary need no tick: their recorded parts say it. Civil always comes before installations.
 * - `sharedDig`: «الحفر مشترك مع مسار تاني»: the route was laid in a trench recorded on another one.
 *   It stands apart from `finished`: a single of a Secondary has no «خلص» of its own, so it is sent
 *   with `finished: false`.
 *
 * Every tick is an immutable record; the last one the server received for the element and stage
 * counts, and taking a tick back is a new record.
 */
export const ELEMENT_STAGES = ['civil', 'installation'] as const;
export const ElementStageSchema = z.enum(ELEMENT_STAGES);
export type ElementStage = z.infer<typeof ElementStageSchema>;

export const SetElementStatePayloadSchema = z
  .strictObject({
    featureId: z.uuid(),
    /** The published revision the supervisor was looking at. */
    designRevisionId: z.uuid(),
    stage: ElementStageSchema,
    finished: z.boolean(),
    sharedDig: z.boolean().default(false),
  })
  .refine((payload) => payload.stage === 'civil' || !payload.sharedDig, {
    message: 'Digging belongs to the civil stage',
    path: ['sharedDig'],
  });
export type SetElementStatePayload = z.infer<typeof SetElementStatePayloadSchema>;

export const SetElementStateOpSchema = z.object({
  kind: z.literal('element_state.set'),
  clientOpId: z.uuid(),
  /** Device clock when saved; evidence only. */
  capturedAt: z.iso.datetime({ offset: true }),
  payload: SetElementStatePayloadSchema,
});
export type SetElementStateOp = z.infer<typeof SetElementStateOpSchema>;

/** The tick in force of one element and stage. */
export const ElementStageTickSchema = z.object({
  featureId: z.uuid(),
  stage: ElementStageSchema,
  finished: z.boolean(),
  sharedDig: z.boolean(),
  byName: z.string(),
  at: z.iso.datetime({ offset: true }),
});
export type ElementStageTick = z.infer<typeof ElementStageTickSchema>;
