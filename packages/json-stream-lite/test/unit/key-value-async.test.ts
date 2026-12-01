import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    JsonArray,
    JsonKeyValueParser,
    JsonObject,
    JsonValue,
    jsonKeyValueParserAsync,
} from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'

async function* byteChunks(text: string, size: number) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

/** A tiny buffer, so more input is needed at almost every position */
function smallBuffer(text: string, size: number): ByteBuffer {
    const buffer = new ByteBuffer(byteChunks(text, size))
    buffer.maxBufferSize = 16
    return buffer
}

async function collect(parser: JsonKeyValueParser) {
    const pairs: [string, unknown][] = []
    for await (const pair of parser.parseAsync()) pairs.push(pair)
    return pairs
}

const documents: [string, string][] = [
    [
        'nested object',
        '{"user": {"name": "Ann", "roles": ["admin", "dev"], "age": 30}, "ok": true}',
    ],
    [
        'array of objects',
        '[{"id": 1, "tags": ["a", "b"]}, {"id": 2, "tags": []}, {"id": 3}]',
    ],
    ['deep nesting', '{"a": [[1, [2, {"b": [3, {"c": null}]}]], {"d": "e"}]}'],
    [
        'escapes and unicode',
        '{"s": "q\\"\\n\\u00e9😀", "k\\"ey": [1.5e3, -2, false]}',
    ],
    ['empty containers', '{"a": {}, "b": [], "c": [{}, []], "d": 1}'],
    [
        'many records',
        JSON.stringify(
            Array.from({ length: 300 }, (_, i) => ({
                id: i,
                name: `item ${i}`,
                tags: ['a', 'b'],
            })),
        ),
    ],
]

describe('JsonKeyValueParser.parseAsync', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    for (const [name, text] of documents) {
        it(`matches parse() for ${name} in any chunking`, async () => {
            const expected = [...new JsonKeyValueParser(text).parse()]
            for (const size of [1, 2, 3, 7, 64]) {
                expect(
                    await collect(
                        new JsonKeyValueParser(smallBuffer(text, size)),
                    ),
                ).toEqual(expected)
                expect(
                    await collect(
                        new JsonKeyValueParser(byteChunks(text, size)),
                    ),
                ).toEqual(expected)
            }
        })
    }

    // This threw "Unexpected token while parsing JSON value: }" once a
    // refill was needed inside a nested object (also in v1.3.2)
    it('reads large nested input arriving in chunks', async () => {
        const records = Array.from({ length: 4000 }, (_, i) => ({
            id: i,
            name: `item ${i}`,
            tags: ['a', 'b'],
            score: i / 4,
        }))
        const text = JSON.stringify(records)
        for (const size of [64 * 1024, 1024, 128]) {
            let count = 0
            let last: [string, unknown] | undefined
            for await (const pair of new JsonKeyValueParser(
                byteChunks(text, size),
            ).parseAsync()) {
                count++
                last = pair
            }
            expect(count).toBe(4000 * 5)
            expect(last).toEqual(['[3999].score', 999.75])
        }
    })

    it('reads each byte about once and keeps the buffer small', async () => {
        const text = JSON.stringify(
            Array.from({ length: 6000 }, (_, i) => ({
                id: i,
                v: { name: `item ${i}`, tags: ['a', 'b'] },
            })),
        )
        let consumed = 0
        let peak = 0
        const { next, readStreamAsync } = ByteBuffer.prototype
        vi.spyOn(ByteBuffer.prototype, 'next').mockImplementation(function (
            this: ByteBuffer,
        ) {
            consumed++
            return next.call(this)
        })
        vi.spyOn(ByteBuffer.prototype, 'readStreamAsync').mockImplementation(
            async function (this: ByteBuffer) {
                await readStreamAsync.call(this)
                peak = Math.max(peak, this.length)
            },
        )

        let count = 0
        for await (const _ of new JsonKeyValueParser(
            byteChunks(text, 128),
        ).parseAsync())
            count++

        expect(count).toBe(6000 * 4)
        expect(consumed / new TextEncoder().encode(text).length).toBeLessThan(
            1.6,
        )
        expect(peak).toBeLessThan(300 * 1024)
    })

    it('still rejects a non-composite top-level value', async () => {
        await expect(
            collect(new JsonKeyValueParser(byteChunks('42', 1))),
        ).rejects.toThrow(/composite type/)
    })

    it('works through jsonKeyValueParserAsync', async () => {
        const text = '{"a": {"b": [1, 2]}, "c": "d"}'
        const pairs: [string, unknown][] = []
        for await (const pair of jsonKeyValueParserAsync(text)) pairs.push(pair)
        expect(pairs).toEqual([
            ['a.b[0]', 1],
            ['a.b[1]', 2],
            ['c', 'd'],
        ])
    })

    describe('empty nested containers', () => {
        // members()/items() returned early for {} and [] without marking
        // the container read, so the parent read past it
        const text = '{"a": {}, "b": [], "c": [{}, []], "d": 1}'

        it('are skipped by the sync key-value parser', () => {
            expect([...new JsonKeyValueParser(text).parse()]).toEqual([
                ['d', 1],
            ])
            expect([...new JsonKeyValueParser('[[], {}, 1]').parse()]).toEqual([
                ['[2]', 1],
            ])
        })

        it('do not end async iteration of their parent early', async () => {
            async function* chunks() {
                yield* text
            }
            const keys: string[] = []
            const object = (await new JsonValue(
                chunks(),
            ).readAsync()) as JsonObject
            for await (const { key, value } of object.membersAsync()) {
                keys.push(await key.readAsync())
                const inner = await value.readAsync()
                if (inner instanceof JsonArray) {
                    for await (const item of inner.itemsAsync()) {
                        await item.readAsync()
                    }
                }
            }
            expect(keys).toEqual(['a', 'b', 'c', 'd'])
        })
    })
})
