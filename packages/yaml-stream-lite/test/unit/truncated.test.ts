import { describe, expect, it } from 'vitest'
import { YamlDocument } from '../../src/index.js'
import { YamlStreamLiteError } from '../../src/errors.js'

describe('truncated input', () => {
    it.each([
        ['a: "abc', /Unterminated double-quoted scalar/],
        ['a: "ab\\', /Unterminated double-quoted scalar/],
        ["a: 'abc", /Unterminated single-quoted scalar/],
        ["a: 'it''", /Unterminated single-quoted scalar/],
    ])(
        'rejects %j with a descriptive error (no stack overflow)',
        (input, msg) => {
            const read = () => new YamlDocument(input).read()
            expect(read).toThrow(YamlStreamLiteError)
            expect(read).toThrow(msg)
        },
    )

    it('rejects an unterminated quoted scalar when streaming', async () => {
        async function* chunks() {
            yield 'a: "ab'
            yield 'c'
        }
        await expect(new YamlDocument(chunks()).readAsync()).rejects.toThrow(
            /Unterminated double-quoted scalar/,
        )
    })

    it('still reads quoted scalars split across chunks', async () => {
        async function* chunks() {
            yield 'a: "ab'
            yield 'c"\nb: \'x'
            yield "y'\n"
        }
        expect(await new YamlDocument(chunks()).readAsync()).toEqual({
            a: 'abc',
            b: 'xy',
        })
    })
})
