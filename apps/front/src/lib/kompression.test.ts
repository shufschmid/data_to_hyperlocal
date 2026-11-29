import { KOMPRESSION_AB_BYTES, sollKomprimieren } from './kompression'

describe('gzip im Proxy', () => {
  it('komprimiert, wo der Browser gzip annimmt und der Körper gross genug ist', () => {
    expect(sollKomprimieren('gzip, deflate, br, zstd', 5_000_000)).toBe(true)
    expect(sollKomprimieren('br;q=1.0, GZIP;q=0.8', KOMPRESSION_AB_BYTES)).toBe(true)
    expect(sollKomprimieren('*', 2048)).toBe(true)
  })

  it('lässt es, wo gzip fehlt, abgelehnt ist oder der Körper klein', () => {
    expect(sollKomprimieren(null, 5_000_000)).toBe(false)
    expect(sollKomprimieren('identity', 5_000_000)).toBe(false)
    expect(sollKomprimieren('br, gzip;q=0', 5_000_000)).toBe(false)
    expect(sollKomprimieren('gzip', KOMPRESSION_AB_BYTES - 1)).toBe(false)
  })
})
