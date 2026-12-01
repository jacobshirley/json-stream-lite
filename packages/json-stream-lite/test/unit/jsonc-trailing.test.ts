import { describe, expect, it } from 'vitest'
import { JsonValue, jsonStreamStringify } from '../../src/index.js'

const parse = (text: string) => new JsonValue(text).readValue()

async function* byteChunks(text: string, size: number) {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += size) {
        yield bytes.slice(i, i + size)
    }
}

const cases: [string, unknown][] = [
    ['[1,2,]', [1, 2]],
    ['[1,2, ]', [1, 2]],
    ['[1,2,\n]', [1, 2]],
    ['[[1,],]', [[1]]],
    ['[{"a":1,},]', [{ a: 1 }]],
    ['{"a":[1,],}', { a: [1] }],
    ['[1,2 // c\n]', [1, 2]],
    ['[1,2, // c\n]', [1, 2]],
    ['[1, /* c */ ]', [1]],
    ['[1 /* c */ ]', [1]],
    ['[ /* empty */ ]', []],
    ['{"a":1, // c\n}', { a: 1 }],
    ['{"a":1 // c\n}', { a: 1 }],
    ['{ /* empty */ }', {}],
    ['[1, /* * / */ 2]', [1, 2]],
]

describe('JSONC: trailing commas and comments before a closing bracket', () => {
    it.each(cases)('parses %j', (text, expected) => {
        expect(parse(text)).toEqual(expected)
    })

    it.each(cases)(
        'parses %j when streamed byte by byte',
        async (text, expected) => {
            for (const size of [1, 2]) {
                expect(
                    await new JsonValue(
                        byteChunks(text, size),
                    ).readValueAsync(),
                ).toEqual(expected)
            }
        },
    )

    it('reads back its own JSONC output, with comments', () => {
        const value = { a: [1, { b: [] }, [2]], c: {}, d: 'x' }
        const jsonc = [
            ...jsonStreamStringify(value, null, 2, {
                jsonc: true,
                comments: { a: 'first', 'a[1]': 'second', d: 'last' },
            }),
        ].join('')
        expect(jsonc).toMatch(/,\n\s*\]/)
        expect(parse(jsonc)).toEqual(value)
    })

    it('still exposes comments before a value as preComments', () => {
        const array = new JsonValue('[1, /* note */ 2]').read() as any
        const comments: string[] = []
        for (const item of array) {
            for (const comment of item.preComments) {
                comments.push(comment.read())
            }
            item.readValue()
        }
        expect(comments).toEqual(['note'])
    })

    it('still rejects a value missing after a comma in strict positions', () => {
        expect(() => parse('[1, /* unterminated')).toThrow()
    })
})
