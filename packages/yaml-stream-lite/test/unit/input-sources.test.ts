import { describe, expect, it } from 'vitest'
import { YamlDocument } from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'
import type { ByteStream } from '../../src/types.js'

const lines = Array.from(
    { length: 200 },
    (_, i) => `k${i}: ${'x'.repeat(20)}\n`,
)

// A small buffer forces several reads from the source, which is where a
// re-iterable input used to restart from the beginning
function smallBuffer(source: ByteStream): YamlDocument {
    const buffer = new ByteBuffer(source)
    buffer.maxBufferSize = 256
    return new YamlDocument(buffer)
}

describe('input sources', () => {
    it('does not restart a re-iterable sync input between buffer refills', () => {
        const doc = smallBuffer({
            [Symbol.iterator]: function* () {
                yield* lines
            },
        } as any).read() as Record<string, string>
        expect(Object.keys(doc)).toHaveLength(lines.length)
    })

    it('does not restart a re-iterable async input between buffer refills', async () => {
        const doc = (await smallBuffer({
            [Symbol.asyncIterator]: async function* () {
                yield* lines
            },
        } as any).readAsync()) as Record<string, string>
        expect(Object.keys(doc)).toHaveLength(lines.length)
    })

    it('reads an array input across buffer refills', () => {
        const doc = smallBuffer(lines).read() as Record<string, string>
        expect(Object.keys(doc)).toHaveLength(lines.length)
        expect(doc.k199).toBe('x'.repeat(20))
    })
})
