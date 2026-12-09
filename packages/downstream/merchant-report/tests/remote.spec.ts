import { describe, expect, it, vi } from 'vitest'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { mountMerchantReportRemote } from '../src/client/mount.ts'

describe('merchant report Client Remote', () => {
  it('mounts its generated contribution and withdraws it on disposal', async () => {
    const dispose = vi.fn(async () => undefined)
    const contribution: TypertRemoteContribution = {
      package: '@deepseek-ai/dsh-merchant-report',
      descriptors: [],
    }
    const mount = vi.fn(async () => dispose)

    const unmount = await mountMerchantReportRemote({ remote: { $mount: mount } }, contribution)
    expect(mount).toHaveBeenCalledWith(contribution)

    await unmount()
    expect(dispose).toHaveBeenCalledOnce()
  })
})
