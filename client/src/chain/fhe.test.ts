import { describe, expect, it } from 'vitest';
import { retryAcl } from './fhe';

const aclLag = () => Object.assign(new Error('Public decryption failed'), { code: 'DECRYPTION_FAILED' });

describe('retryAcl', () => {
  it('retries a lagging ACL check until the handle is allowed', async () => {
    let calls = 0;
    const v = await retryAcl(async () => { if (++calls < 3) throw aclLag(); return 'ok'; }, 6, 1);
    expect(v).toBe('ok');
    expect(calls).toBe(3);
  });
  it('gives up after the last try and rethrows', async () => {
    let calls = 0;
    await expect(retryAcl(async () => { calls++; throw aclLag(); }, 3, 1)).rejects.toThrow('Public decryption failed');
    expect(calls).toBe(3);
  });
  it('does not retry other errors', async () => {
    let calls = 0;
    await expect(retryAcl(async () => { calls++; throw new Error('relayer down'); }, 6, 1)).rejects.toThrow('relayer down');
    expect(calls).toBe(1);
  });
});
