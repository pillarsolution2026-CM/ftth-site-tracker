import { describe, expect, it } from 'vitest';
import { boxLgxPorts, boxOdf2Ports, crossConnectionFileName } from './cross-connection.js';

describe('cross-connection ports', () => {
  it('gives LGX and ODF1 in sequence', () => {
    expect(boxLgxPorts(8, 8)).toEqual({ lgxNo: 1, lgxPort: 8, odf1Cassette: 1, odf1Port: 1 });
    expect(boxLgxPorts(17, 8)).toEqual({ lgxNo: 3, lgxPort: 1, odf1Cassette: 1, odf1Port: 3 });
    expect(boxLgxPorts(97, 8)).toEqual({ lgxNo: 13, lgxPort: 1, odf1Cassette: 2, odf1Port: 1 });
  });

  it('gives ODF2 cassette and ports in sequence', () => {
    expect(boxOdf2Ports(1, 4)).toEqual({ cassette: 1, port: 1, lastPort: 4 });
    expect(boxOdf2Ports(3, 4)).toEqual({ cassette: 1, port: 9, lastPort: 12 });
    expect(boxOdf2Ports(20, 4)).toEqual({ cassette: 7, port: 5, lastPort: 8 });
    expect(boxOdf2Ports(2, 8)).toEqual({ cassette: 2, port: 1, lastPort: 8 });
    expect(boxOdf2Ports(1, 36)).toBeNull();
  });

  it('keeps the file name ASCII', () => {
    expect(crossConnectionFileName('CAB(1-4)')).toBe('cross-connection-CAB_1-4_.xlsx');
  });
});
