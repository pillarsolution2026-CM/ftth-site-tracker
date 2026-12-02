import 'fake-indexeddb/auto';
import { deleteSecureValue, getSecureValue, setSecureValue } from './secure-kv.web';

describe('secure values on the web (ADR-072)', () => {
  it('reads null before a value is set, the value after, null after delete', async () => {
    expect(await getSecureValue('ftth.tokens')).toBeNull();
    await setSecureValue('ftth.tokens', '{"accessToken":"a"}');
    expect(await getSecureValue('ftth.tokens')).toBe('{"accessToken":"a"}');
    await deleteSecureValue('ftth.tokens');
    expect(await getSecureValue('ftth.tokens')).toBeNull();
  });
});
