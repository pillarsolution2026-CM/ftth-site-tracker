import { describe, expect, it } from 'vitest';
import { boxLgxPorts, crossConnectionFileName } from './cross-connection.js';

describe('cross-connection ports', () => {
  it('gives LGX and ODF1 in sequence', () => {
    expect(boxLgxPorts(8, 8)).toEqual({ lgxNo: 1, lgxPort: 8, odf1Cassette: 1, odf1Port: 1 });
    expect(boxLgxPorts(17, 8)).toEqual({ lgxNo: 3, lgxPort: 1, odf1Cassette: 1, odf1Port: 3 });
    expect(boxLgxPorts(97, 8)).toEqual({ lgxNo: 13, lgxPort: 1, odf1Cassette: 2, odf1Port: 1 });
  });

  it('keeps the file name ASCII', () => {
    expect(crossConnectionFileName('CAB(1-4)')).toBe('cross-connection-CAB_1-4_.xlsx');
  });
});
