import { describe, expect, it } from 'vitest'
import { JsonValue } from '../../src/index.js'

const parse = (text: string) => new JsonValue(text).readValue()

async function* byteChunks(text: string, size: number) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

describe('string escapes', () => {
    it('decodes an escaped solidus', () => {
        expect(parse('"a\\/b"')).toBe('a/b')
        expect(parse('"\\/"')).toBe('/')
    })

    it.each([
        ['"\\ud83d\\ude00"', '😀'],
        ['"\\uD83D\\uDE00"', '😀'],
        ['"x\\ud83d\\ude00y"', 'x😀y'],
        ['"\\ud834\\udd1e\\ud83d\\ude00"', '𝄞😀'],
    ])('decodes the surrogate pair %s', (text, expected) => {
        expect(parse(text)).toBe(expected)
        expect(parse(text)).toBe(JSON.parse(text))
    })

    it('decodes surrogate pairs split across chunks', async () => {
        const text = '{"a": "x\\ud83d\\ude00y", "b": "\\/"}'
        for (const size of [1, 2, 5, 7]) {
            expect(
                await new JsonValue(byteChunks(text, size)).readValueAsync(),
            ).toEqual({ a: 'x😀y', b: '/' })
        }
    })

    it('replaces lone surrogates with U+FFFD', () => {
        expect(parse('"\\ud83d"')).toBe('\ufffd')
        expect(parse('"\\ude00"')).toBe('\ufffd')
        expect(parse('"\\ud83dx"')).toBe('\ufffdx')
        // A high surrogate followed by another high surrogate is two lone ones
        expect(parse('"\\ud83d\\ud83d"')).toBe('\ufffd\ufffd')
        // A high surrogate followed by a non-surrogate escape
        expect(parse('"\\ud83d\\u0041"')).toBe('\ufffdA')
    })

    it('streams surrogate pairs through stream()', () => {
        const value = new JsonValue('"\\ud83d\\ude00\\ud83d\\ude00"').read()
        expect([...(value as any).stream(1)].join('')).toBe('😀😀')
    })
})
