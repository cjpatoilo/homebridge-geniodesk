import { describe, expect, it } from 'vitest';

import { redactObject, redactString } from '../src/redact.js';

describe('redaction', () => {
  it('removes every occurrence of known secrets', () => {
    expect(redactString('key=abcd1234 again abcd1234', ['abcd1234'])).toBe('key=*** again ***');
  });

  it('ignores empty or very short secrets', () => {
    expect(redactString('a b c', ['', undefined, 'a'])).toBe('a b c');
  });

  it('masks sensitive keys in nested objects without mutating the input', () => {
    const input = { result: { access_token: 'tok', refresh_token: 'ref', uid: 'u1', nested: [{ local_key: 'lk', name: 'Desk' }] } };
    const output = redactObject(input);
    expect(output).toEqual({
      result: { access_token: '***', refresh_token: '***', uid: '***', nested: [{ local_key: '***', name: 'Desk' }] },
    });
    expect(input.result.access_token).toBe('tok');
  });
});
