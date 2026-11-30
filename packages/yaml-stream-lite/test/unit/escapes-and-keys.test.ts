import { describe, expect, it } from 'vitest'
import { YamlDocument } from '../../src/index.js'

const parse = (text: string) => new YamlDocument(text).read()

async function* byteChunks(text: string, size: number) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

describe('surrogate pair escapes', () => {
    it.each([
        ['a: "\\ud83d\\ude00"\n', '😀'],
        ['a: "\\uD83D\\uDE00"\n', '😀'],
        ['a: "x\\ud83d\\ude00y"\n', 'x😀y'],
        ['a: "\\ud834\\udd1e\\ud83d\\ude00"\n', '𝄞😀'],
        ['a: "\\U0001F600"\n', '😀'],
    ])('decodes %j', (text, expected) => {
        expect(parse(text)).toEqual({ a: expected })
    })

    it('decodes surrogate pairs split across chunks', async () => {
        const text = 'a: "x\\ud83d\\ude00y"\nb: [ "\\ud83d\\ude00" ]\n'
        for (const size of [1, 2, 5]) {
            expect(
                await new YamlDocument(byteChunks(text, size)).readAsync(),
            ).toEqual({ a: 'x😀y', b: ['😀'] })
        }
    })

    it('replaces lone surrogates with U+FFFD', () => {
        expect(parse('a: "\\ud83d"\n')).toEqual({ a: '\ufffd' })
        expect(parse('a: "\\ude00"\n')).toEqual({ a: '\ufffd' })
        expect(parse('a: "\\ud83d\\u0041"\n')).toEqual({ a: '\ufffdA' })
    })
})

describe('__proto__ keys', () => {
    it.each([
        ['block mapping', '__proto__:\n  polluted: true\nb: 2\n'],
        ['flow mapping', '{__proto__: {polluted: true}, b: 2}\n'],
    ])('keeps __proto__ as an own key in a %s', (_name, text) => {
        const obj = parse(text) as any
        expect(Object.getPrototypeOf(obj)).toBe(Object.prototype)
        expect(Object.keys(obj)).toEqual(['__proto__', 'b'])
        expect(obj.polluted).toBeUndefined()
        expect(
            Object.getOwnPropertyDescriptor(obj, '__proto__')?.value,
        ).toEqual({ polluted: true })
    })

    it('keeps __proto__ when reading asynchronously', async () => {
        const text = '__proto__:\n  polluted: true\nb: 2\n'
        const obj = (await new YamlDocument(
            byteChunks(text, 3),
        ).readAsync()) as any
        expect(Object.getPrototypeOf(obj)).toBe(Object.prototype)
        expect(Object.keys(obj)).toEqual(['__proto__', 'b'])
    })

    it('does not pollute Object.prototype', () => {
        parse('__proto__:\n  polluted2: true\n')
        expect(({} as any).polluted2).toBeUndefined()
    })
})
