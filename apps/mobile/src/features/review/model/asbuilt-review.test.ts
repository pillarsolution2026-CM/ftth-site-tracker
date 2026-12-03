import { ApiError } from '../../auth/api/api-client';
import { asBuiltRefusalOf, asBuiltReviewOptions } from './asbuilt-review';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('asBuiltReviewOptions', () => {
  it('lets a reviewer approve or reject an edit of someone else', () => {
    expect(asBuiltReviewOptions({ userId: OTHER, flags: [] }, ME)).toEqual({
      approve: true,
      reject: true,
      self: false,
      stale: false,
    });
  });

  it('never lets anyone review his own edit', () => {
    const options = asBuiltReviewOptions({ userId: ME.toUpperCase(), flags: [] }, ME);
    expect(options).toMatchObject({ approve: false, reject: false, self: true });
  });

  it('only lets an edit drawn on an outdated version be rejected', () => {
    const options = asBuiltReviewOptions({ userId: OTHER, flags: ['BASE_OUTDATED'] }, ME);
    expect(options).toMatchObject({ approve: false, reject: true, stale: true });
  });
});

describe('asBuiltRefusalOf', () => {
  it('reads the reason of a refused review', () => {
    expect(
      asBuiltRefusalOf(new ApiError('CONFLICT', 409, undefined, { reason: 'STALE_BASE' })),
    ).toBe('STALE_BASE');
    expect(
      asBuiltRefusalOf(new ApiError('FORBIDDEN', 403, undefined, { reason: 'SELF_REVIEW' })),
    ).toBe('SELF_REVIEW');
  });

  it('ignores other errors', () => {
    expect(asBuiltRefusalOf(new ApiError('NETWORK', 0))).toBeNull();
    expect(asBuiltRefusalOf(new Error('x'))).toBeNull();
  });
});
