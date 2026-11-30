import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    YamlDocument,
    YamlMapping,
    YamlSequence,
    YamlStream,
} from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'
import type { ByteStream } from '../../src/types.js'

/** Splits text into byte chunks of the given size (so UTF-8 sequences split too) */
async function* byteChunks(text: string, size: number) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

/** A tiny buffer, so more input is needed at almost every position */
function smallBuffer(source: ByteStream): ByteBuffer {
    const buffer = new ByteBuffer(source)
    buffer.maxBufferSize = 16
    return buffer
}

const documents: [string, string][] = [
    ['flat mapping', 'a: 1\nb: two\nc: true\nd: null\ne: 1.5\n'],
    ['nested mapping', 'a:\n  b:\n    c: 1\n    d: x\n  e: 2\nf: 3\n'],
    ['block sequence', '- 1\n- two\n- true\n'],
    ['sequence of mappings', '- a: 1\n  b: 2\n- a: 3\n  b: 4\n'],
    ['nested sequences', '- - 1\n  - 2\n- - 3\n'],
    ['flow mapping', '{a: 1, b: [1, 2], c: {d: e}}\n'],
    ['flow sequence', '[1, "two", [3, 4], {a: b}]\n'],
    ['flow with spaced commas', '{a: 1 , b: [1 , 2 ] , c: x}\n'],
    ['flow in block', 'a: [1, 2, 3]\nb: {x: 1, y: 2}\nc: []\nd: {}\n'],
    ['quoted scalars', 'a: "x\\ny \\"q\\""\nb: \'it\'\'s\'\nc: "é😀"\n'],
    [
        'block scalars',
        'lit: |\n  line 1\n  line 2\nfold: >\n  a\n  b\nafter: 1\n',
    ],
    ['comments', '# head\na: 1 # trailing\n# middle\nb:\n  # inner\n  c: 2\n'],
    ['document markers', '---\na: 1\n...\n'],
    ['top-level scalar', 'just a string\n'],
    ['empty document', '# only a comment\n'],
    [
        'many items',
        Array.from(
            { length: 200 },
            (_, i) => `k${i}:\n  v: ${i}\n  s: [${i}, x]\n`,
        ).join(''),
    ],
]

describe('readAsync resumes instead of restarting', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    for (const [name, text] of documents) {
        it(`matches the sync parser for ${name} in any chunking`, async () => {
            const expected = new YamlDocument(text).read()
            for (const size of [1, 2, 3, 7, 64]) {
                const doc = new YamlDocument(
                    smallBuffer(byteChunks(text, size)),
                )
                expect(await doc.readAsync()).toEqual(expected)
                // and with the default buffer size
                expect(
                    await new YamlDocument(byteChunks(text, size)).readAsync(),
                ).toEqual(expected)
            }
        })
    }

    it('iterates members and items correctly when input arrives mid-collection', async () => {
        const flow = '{a: 1 , b: [1 , 2 ] , c: x}\n'
        for (const size of [1, 3]) {
            const members: Record<string, unknown> = {}
            const mapping = new YamlMapping(
                smallBuffer(byteChunks(flow, size)),
                -1,
                'flow',
            )
            for await (const { key, value } of mapping) {
                members[String(await key.readAsync())] =
                    await value.readValueAsync()
            }
            expect(members).toEqual({ a: 1, b: [1, 2], c: 'x' })
        }

        const seq = '- a: 1\n  b: 2\n  c: 3\n- a: 4\n  b: 5\n'
        for (const size of [1, 3]) {
            const out: unknown[] = []
            const sequence = new YamlSequence(
                smallBuffer(byteChunks(seq, size)),
            )
            for await (const item of sequence) {
                const inner = (await item.readAsync()) as YamlMapping
                const obj: Record<string, unknown> = {}
                for await (const { key, value } of inner) {
                    obj[String(await key.readAsync())] =
                        await value.readValueAsync()
                }
                out.push(obj)
            }
            expect(out).toEqual([
                { a: 1, b: 2, c: 3 },
                { a: 4, b: 5 },
            ])
        }
    })

    it('reads a multi-document stream', async () => {
        const text = 'a: 1\n---\nb: [2]\n---\n- x\n'
        for (const size of [1, 4]) {
            expect(
                await new YamlStream(
                    smallBuffer(byteChunks(text, size)),
                ).readAsync(),
            ).toEqual([{ a: 1 }, { b: [2] }, ['x']])
        }
    })

    it('rejects truncated input', async () => {
        for (const text of ['a: [1, 2', 'a: {b: 1', 'a: "abc']) {
            await expect(
                new YamlDocument(smallBuffer(byteChunks(text, 2))).readAsync(),
            ).rejects.toThrow()
        }
    })

    it('rejects reading an entity twice', async () => {
        const doc = new YamlDocument(byteChunks('a: 1\n', 2))
        await doc.readAsync()
        await expect(doc.readAsync()).rejects.toThrow(/already been consumed/)
    })

    // ~800 KB delivered one line per chunk, well past the 100 KB buffer
    const n = 10000
    const sequenceOfMappings = Array.from(
        { length: n },
        (_, i) => `- id: ${i}\n  name: item ${i}\n  tags: [a, b]\n`,
    )
    const blockMapping = Array.from(
        { length: n },
        (_, i) => `key${i}:\n  value: ${'x'.repeat(40)}\n`,
    )
    async function* chunks(parts: string[]) {
        yield* parts
    }

    function trackPeakBuffer(): () => number {
        let peak = 0
        const refill = ByteBuffer.prototype.readStreamAsync
        vi.spyOn(ByteBuffer.prototype, 'readStreamAsync').mockImplementation(
            async function (this: ByteBuffer) {
                await refill.call(this)
                peak = Math.max(peak, this.length)
            },
        )
        return () => peak
    }

    it('reads a large sequence without buffering all of it', async () => {
        const peak = trackPeakBuffer()
        const result = (await new YamlDocument(
            chunks(sequenceOfMappings),
        ).readAsync()) as { id: number }[]
        expect(result).toHaveLength(n)
        expect(result[n - 1]).toEqual({
            id: n - 1,
            name: `item ${n - 1}`,
            tags: ['a', 'b'],
        })
        expect(peak()).toBeLessThan(300 * 1024)
    })

    it('reads a large mapping without buffering all of it', async () => {
        const peak = trackPeakBuffer()
        const result = (await new YamlDocument(
            chunks(blockMapping),
        ).readAsync()) as Record<string, { value: string }>
        expect(Object.keys(result)).toHaveLength(n)
        expect(result[`key${n - 1}`].value).toBe('x'.repeat(40))
        expect(peak()).toBeLessThan(300 * 1024)
    })

    it('reads a large block scalar split into many chunks', async () => {
        const text =
            'text: |\n' +
            Array.from({ length: 20000 }, (_, i) => `  line ${i}\n`).join('')
        const result = (await new YamlDocument(
            byteChunks(text, 50),
        ).readAsync()) as { text: string }
        expect(result.text.split('\n')).toHaveLength(20001)
    })
})
