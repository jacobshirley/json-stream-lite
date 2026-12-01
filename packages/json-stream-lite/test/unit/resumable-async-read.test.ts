import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    JsonArray,
    JsonObject,
    JsonString,
    JsonValue,
} from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'

const encoder = new TextEncoder()

/** Splits text into byte chunks of the given size (so UTF-8 sequences split too) */
async function* byteChunks(text: string, size: number) {
    const bytes = encoder.encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

async function* chunks(parts: string[]) {
    yield* parts
}

const documents: [string, string][] = [
    ['flat object', '{"a": 1, "b": "two", "c": true, "d": null, "e": -1.5e3}'],
    [
        'nested',
        '{"a": {"b": [1, [2, [3, {"c": "d"}]], {}], "e": []}, "f": [{}]}',
    ],
    ['top-level array', '[1, "x", [true, false], {"k": null}, [], {}]'],
    ['empty object', '{}'],
    ['empty array', '[ ]'],
    ['escapes', '{"s": "q\\"b\\\\n\\n\\t\\r\\b\\f\\u0041\\u00e9\\u4e2d/"}'],
    ['multi-byte UTF-8', '{"日本": "語 😀 Zoë", "list": ["é", "😀😀"]}'],
    ['whitespace', ' \n\t{ "a" :\n [ 1 ,\t2 ] ,"b" : { } } \n'],
    ['long string', JSON.stringify({ s: 'ab\\"é'.repeat(20000) })],
    [
        'many items',
        JSON.stringify(
            Array.from({ length: 500 }, (_, i) => ({ i, s: `v${i}` })),
        ),
    ],
]

describe('readAsync resumes instead of restarting', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    for (const [name, text] of documents) {
        it(`matches JSON.parse for ${name} in any chunking`, async () => {
            const expected = JSON.parse(text)
            for (const size of [1, 2, 3, 7, 64]) {
                const value = new JsonValue(byteChunks(text, size))
                expect(await value.readValueAsync()).toEqual(expected)
            }
        })
    }

    it('reads JsonObject, JsonArray and JsonString directly', async () => {
        expect(
            await new JsonObject(
                byteChunks('{"a": [1, {"b": "c"}]}', 3),
            ).readAsync(),
        ).toEqual({ a: [1, { b: 'c' }] })
        expect(
            await new JsonArray(
                byteChunks('[{"a": 1}, "é", []]', 2),
            ).readAsync(),
        ).toEqual([{ a: 1 }, 'é', []])
        expect(
            await new JsonString(byteChunks('"a\\u00e9😀"', 1)).readAsync(),
        ).toBe('aé😀')
        expect(await new JsonString(byteChunks('""', 1)).readAsync()).toBe('')
    })

    it('rejects truncated input', async () => {
        for (const text of [
            '{"a": [1, 2',
            '{"a": "abc',
            '["x", {"b": ',
            '"abc',
        ]) {
            for (const size of [1, 4]) {
                await expect(
                    new JsonValue(byteChunks(text, size)).readValueAsync(),
                ).rejects.toThrow()
            }
        }
    })

    it('rejects reading an entity twice', async () => {
        const array = new JsonArray(chunks(['[1]']))
        await array.readAsync()
        await expect(array.readAsync()).rejects.toThrow(/already been consumed/)
    })

    // ~400 KB delivered one element per chunk, past the default 100 KB buffer
    const n = 4000
    const item = 'x'.repeat(100)
    const arrayParts = Array.from(
        { length: n },
        (_, i) => `${i ? ',' : '['}"${item}"`,
    ).concat(']')
    const objectParts = Array.from(
        { length: n },
        (_, i) => `${i ? ',' : '{'}"k${i}":"${item}"`,
    ).concat('}')

    it('reads a large array without buffering all of it', async () => {
        const array = new JsonArray(chunks(arrayParts))
        let peak = 0
        const refill = ByteBuffer.prototype.readStreamAsync
        vi.spyOn(ByteBuffer.prototype, 'readStreamAsync').mockImplementation(
            async function (this: ByteBuffer) {
                peak = Math.max(peak, this.length)
                return refill.call(this)
            },
        )
        const result = await array.readAsync()
        expect(result).toHaveLength(n)
        expect(result[n - 1]).toBe(item)
        expect(peak).toBeLessThan(300 * 1024)
    })

    it('reads a large object without buffering all of it', async () => {
        const object = new JsonObject(chunks(objectParts))
        let peak = 0
        const refill = ByteBuffer.prototype.readStreamAsync
        vi.spyOn(ByteBuffer.prototype, 'readStreamAsync').mockImplementation(
            async function (this: ByteBuffer) {
                peak = Math.max(peak, this.length)
                return refill.call(this)
            },
        )
        const result = (await object.readAsync()) as Record<string, string>
        expect(Object.keys(result)).toHaveLength(n)
        expect(result[`k${n - 1}`]).toBe(item)
        expect(peak).toBeLessThan(300 * 1024)
    })

    it('reads a long string split into many chunks', async () => {
        const long = 'y'.repeat(400 * 1024)
        const parts = [`"`, ...long.match(/.{1,100}/g)!, `"`]
        expect(await new JsonString(chunks(parts)).readAsync()).toBe(long)
    })
})
