import { describe, expect, it } from 'vitest';
import { revisionFlowStates } from './revision-status';

describe('revisionFlowStates', () => {
  it('puts a draft at «review the problems»', () => {
    expect(revisionFlowStates('draft')).toEqual(['done', 'done', 'done', 'current', 'todo']);
  });
  it('shows a running or failed build on the build step', () => {
    expect(revisionFlowStates('building')?.[2]).toBe('running');
    expect(revisionFlowStates('queued')?.[2]).toBe('running');
    expect(revisionFlowStates('failed')?.[2]).toBe('failed');
  });
  it('is all done once published and has no steps once discarded', () => {
    expect(revisionFlowStates('published')).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(revisionFlowStates('discarded')).toBeNull();
  });
});
