import { describe, expect, it } from 'vitest'
import { JsonValue } from '../../src/index.js'
import { byteArrayToString } from '../../src/utils.js'

const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const bytesOf = (text: string) => Array.from(new TextEncoder().encode(text))

describe('byteArrayToString', () => {
    it.each([
        ['empty', ''],
        ['ASCII', 'item 12, "quoted" {x}'],
        ['control characters', '\u0000\u0001\t\n\u007f'],
        ['multi-byte UTF-8', 'é 日本 😀'],
        ['ASCII then UTF-8', 'abc é'],
        ['leading U+FEFF', '﻿abc'],
        ['long ASCII (several slices)', 'abcdefgh'.repeat(5000)],
        ['long UTF-8', 'é'.repeat(20000)],
    ])('matches TextDecoder for %s', (_name, text) => {
        const bytes = bytesOf(text)
        expect(byteArrayToString(bytes)).toBe(text)
        expect(byteArrayToString(bytes)).toBe(
            decoder.decode(new Uint8Array(bytes)),
        )
    })

    it('replaces invalid UTF-8 like TextDecoder', () => {
        const bytes = [0x61, 0xff, 0x62, 0xc3]
        expect(byteArrayToString(bytes)).toBe(
            decoder.decode(new Uint8Array(bytes)),
        )
        expect(byteArrayToString(bytes)).toBe('a�b�')
    })
})

describe('decoding through the parser', () => {
    it.each([
        ['ASCII strings and keys', '{"name": "item 1", "tags": ["a", "b"]}'],
        ['UTF-8 strings and keys', '{"名前": "é 😀", "x": ["日本"]}'],
        ['numbers', '[0, -1, 1.5, -2.25e-3, 1E10, 12345678901234567890, 0.1]'],
        ['long ASCII string', JSON.stringify({ s: 'x'.repeat(20000) })],
        ['escapes', '{"s": "a\\"b\\\\c\\n\\u0041\\u00e9"}'],
    ])('matches JSON.parse for %s', (_name, text) => {
        expect(new JsonValue(text).readValue()).toEqual(JSON.parse(text))
    })
})
