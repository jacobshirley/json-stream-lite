import { afterEach, describe, expect, it, vi } from 'vitest'
import { JsonArray, JsonObject } from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'

// ~400 KB, well past the default 100 KB buffer, delivered in small chunks
const n = 4000
const value = 'x'.repeat(100)
const arrayChunks = Array.from(
    { length: n },
    (_, i) => `${i ? ',' : '['}"${value}"`,
).concat(']')
const objectChunks = Array.from(
    { length: n },
    (_, i) => `${i ? ',' : '{'}"k${i}":"${value}"`,
).concat('}')

async function* chunks(parts: string[]) {
    yield* parts
}

describe('async reads of large documents', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    // readAsync() re-parses the whole document after every refill, so the
    // number of refills must not grow with the number of chunks
    it('reads a large array with few refills', async () => {
        const refills = vi.spyOn(ByteBuffer.prototype, 'readStreamAsync')
        const result = (await new JsonArray(
            chunks(arrayChunks),
        ).readAsync()) as string[]
        expect(result).toHaveLength(n)
        expect(result[n - 1]).toBe(value)
        expect(refills.mock.calls.length).toBeLessThan(10)
    })

    it('reads a large object with few refills', async () => {
        const refills = vi.spyOn(ByteBuffer.prototype, 'readStreamAsync')
        const result = (await new JsonObject(
            chunks(objectChunks),
        ).readAsync()) as Record<string, string>
        expect(Object.keys(result)).toHaveLength(n)
        expect(result[`k${n - 1}`]).toBe(value)
        expect(refills.mock.calls.length).toBeLessThan(10)
    })

    it('keeps the buffer bounded when iterating items', async () => {
        const array = new JsonArray(chunks(arrayChunks))
        let count = 0
        let maxBuffer = 0
        for await (const item of array) {
            expect(await item.readValueAsync()).toBe(value)
            maxBuffer = Math.max(maxBuffer, array.bufferLength)
            count++
        }
        expect(count).toBe(n)
        expect(maxBuffer).toBeLessThan(300 * 1024)
    })
})
