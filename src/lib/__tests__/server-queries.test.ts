import { describe, it, expect, vi, beforeEach } from 'vitest'

const servers = [
  ...Array.from({ length: 3 }, (_, i) => ({ id: `u${i}`, source: 'user' })),
  ...Array.from({ length: 2 }, (_, i) => ({ id: `o${i}`, source: 'official' })),
  ...Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, source: 'registry' })),
]

vi.mock('@/lib/db', () => ({
  prisma: {
    server: {
      groupBy: vi.fn(async () => [
        { source: 'registry', _count: 10 },
        { source: 'user', _count: 3 },
        { source: 'official', _count: 2 },
      ]),
      findMany: vi.fn(async ({ where, skip = 0, take }: { where: { source: unknown }; skip?: number; take: number }) =>
        servers.filter((s) => s.source === where.source).slice(skip, skip + take)
      ),
    },
  },
}))

vi.mock('@/lib/cache', () => ({
  getCache: vi.fn(async () => null),
  setCache: vi.fn(),
  getCacheKey: (...parts: string[]) => parts.join(':'),
  SERVER_LIST_CACHE_NAMESPACE: 'servers',
}))

vi.mock('@/lib/mcp-registry', () => ({ syncRegistry: vi.fn() }))

import { queryServers, getHotServers, getMostStarredUserServers } from '@/lib/server-queries'
import { prisma } from '@/lib/db'

describe('queryServers default ordering', () => {
  beforeEach(() => {
    vi.mocked(prisma.server.findMany).mockClear()
  })

  it('returns user, then official, then registry servers across a page boundary', async () => {
    const result = await queryServers({ page: 1, limit: 4 })
    expect(result.servers.map((s) => s.id)).toEqual(['u0', 'u1', 'u2', 'o0'])
    expect(result.total).toBe(15)
    expect(result.totalPages).toBe(4)
  })

  it('offsets into later segments for later pages', async () => {
    const result = await queryServers({ page: 2, limit: 4 })
    expect(result.servers.map((s) => s.id)).toEqual(['o1', 'r0', 'r1', 'r2'])
  })

  it('only queries the segments a page overlaps', async () => {
    const result = await queryServers({ page: 4, limit: 4 })
    expect(result.servers.map((s) => s.id)).toEqual(['r7', 'r8', 'r9'])
    expect(prisma.server.findMany).toHaveBeenCalledOnce()
  })
})

describe('getHotServers', () => {
  beforeEach(() => {
    vi.mocked(prisma.server.findMany).mockClear()
  })

  it('lists user servers first and only fetches official ones to fill the rest', async () => {
    const hot = await getHotServers(4)
    expect(hot.map((s) => s.id)).toEqual(['u0', 'u1', 'u2', 'o0'])
    const calls = vi.mocked(prisma.server.findMany).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[1][0]).toMatchObject({ where: { source: 'official' }, take: 1 })
  })

  it('skips the official query when user servers fill the list', async () => {
    const hot = await getHotServers(2)
    expect(hot.map((s) => s.id)).toEqual(['u0', 'u1'])
    expect(prisma.server.findMany).toHaveBeenCalledOnce()
  })
})

describe('getMostStarredUserServers', () => {
  const starred = (id: string, userId: string | null, authorUsername: string | null = null) =>
    ({ id, source: 'user', userId, authorUsername }) as never

  beforeEach(() => {
    vi.mocked(prisma.server.findMany).mockClear()
  })

  it('queries only user servers with stars, most starred first', async () => {
    vi.mocked(prisma.server.findMany).mockResolvedValueOnce([])
    expect(await getMostStarredUserServers(8)).toEqual([])
    expect(vi.mocked(prisma.server.findMany).mock.calls[0][0]).toMatchObject({
      where: { source: 'user', githubStars: { gt: 0 } },
      orderBy: [{ githubStars: 'desc' }, { createdAt: 'desc' }],
    })
  })

  it('keeps at most two servers per author and respects the limit', async () => {
    vi.mocked(prisma.server.findMany).mockResolvedValueOnce([
      starred('a1', 'a'), starred('a2', 'a'), starred('a3', 'a'),
      starred('b1', 'b'), starred('c1', 'c'), starred('d1', 'd'),
    ])
    const result = await getMostStarredUserServers(4)
    expect(result.map((s) => s.id)).toEqual(['a1', 'a2', 'b1', 'c1'])
  })

  it('does not group servers whose author is unknown', async () => {
    vi.mocked(prisma.server.findMany).mockResolvedValueOnce([
      starred('x1', null), starred('x2', null), starred('x3', null),
    ])
    expect(await getMostStarredUserServers(4)).toHaveLength(3)
  })
})
