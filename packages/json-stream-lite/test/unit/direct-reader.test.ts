import { describe, expect, it } from 'vitest'
import { JsonArray, JsonObject, JsonValue } from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'

/**
 * readValue() and the containers' read() build plain values directly. This
 * checks them against walking the same input through the entity API
 * (members(), items() and each entity's read()), which is how they used to
 * work, on hand-picked and generated input, including lenient and broken
 * JSON: results and error messages must match.
 */

/** Reads a value the old way: one entity per value */
function entityWalk(value: JsonValue): unknown {
    const entity = value.read()
    // Containers as read() drove them: its preComments, the member loop, then
    // marking the entity read
    if (entity instanceof JsonObject) {
        const obj: Record<string, unknown> = {}
        for (const _ of entity.preComments) {
        }
        for (const { key, value: member } of entity.members()) {
            const k = key.read()
            const v = entityWalk(member)
            if (k === '__proto__') {
                Object.defineProperty(obj, k, {
                    value: v,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                })
            } else {
                obj[k] = v
            }
        }
        entity.consumed = true
        return obj
    }
    if (entity instanceof JsonArray) {
        const values: unknown[] = []
        for (const _ of entity.preComments) {
        }
        for (const item of entity.items()) values.push(entityWalk(item))
        entity.consumed = true
        return values
    }
    return entity.read()
}

/** Exact serialisation: NaN, -0, own __proto__ and prototypes count */
function show(v: unknown): string {
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v)
    if (typeof v === 'string') return JSON.stringify(v)
    if (v === null || typeof v !== 'object') return String(v)
    if (Array.isArray(v)) return `[${v.map(show).join(',')}]`
    const proto =
        Object.getPrototypeOf(v) === Object.prototype
            ? ''
            : `!proto:${show(Object.getPrototypeOf(v))}`
    return `{${Object.keys(v)
        .map(
            (k) =>
                `${JSON.stringify(k)}:${show((v as Record<string, unknown>)[k])}`,
        )
        .join(',')}}${proto}`
}
const outcome = (f: () => unknown) => {
    try {
        return 'ok ' + show(f())
    } catch (e) {
        return `error ${(e as Error).constructor.name}: ${(e as Error).message}`
    }
}

// Deterministic generator of lenient and broken JSON
let seed = 20261202
const random = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const pick = <T>(xs: T[]): T => xs[Math.floor(random() * xs.length)]
const ws = () => pick(['', '', ' ', '\n', '\t', ' \r\n ', '  '])
const junk = () =>
    pick([
        '',
        '',
        '',
        '',
        ws(),
        '// c\n',
        '/* b */',
        ',',
        ':',
        ' // x\r',
        '/*/ */',
    ])
const strings = [
    '"a"',
    '""',
    '"x y"',
    '"é😀"',
    '"q\\"b"',
    '"\\n\\t\\/\\\\"',
    '"\\u0041\\u00e9"',
    '"\\ud83d\\ude00"',
    '"\\ud83d"',
    '"\\x"',
    '"\\u12G4"',
    '"__proto__"',
    '"a\tb"',
    'abc',
    '"unterminated',
]
const numbers = [
    '0',
    '1',
    '-1',
    '1.5',
    '-2.5e-3',
    '1E10',
    '01',
    '1.',
    '-',
    '1e',
    '0x10',
    '12345678901234567890',
    '1e400',
    '-0',
]
const literals = [
    'true',
    'false',
    'null',
    'truex',
    'tru',
    'nul',
    'True',
    'fals',
]
function generate(depth: number): string {
    const r = random()
    if (depth > 3 || r < 0.35)
        return pick([
            ...strings,
            ...numbers,
            ...literals,
            ...strings,
            ...numbers,
        ])
    const n = Math.floor(random() * 4)
    if (r < 0.65) {
        const items = Array.from(
            { length: n },
            () => junk() + ws() + generate(depth + 1) + ws(),
        )
        return (
            '[' +
            ws() +
            items.join(pick([',', ',', ',', ', ', '', ',,'])) +
            pick(['', '', ',', junk()]) +
            ws() +
            pick([']', ']', ']', ''])
        )
    }
    const members = Array.from(
        { length: n },
        () =>
            junk() +
            ws() +
            pick([...strings.slice(0, 8), '"k"', '"__proto__"', 'k']) +
            ws() +
            pick([':', ':', ':', '', '::']) +
            ws() +
            junk() +
            generate(depth + 1) +
            ws(),
    )
    return (
        '{' +
        ws() +
        members.join(pick([',', ',', ', ', '', ',,'])) +
        pick(['', '', ',', junk()]) +
        ws() +
        pick(['}', '}', '}', ''])
    )
}

const handPicked = [
    '',
    ' ',
    '{}',
    '[]',
    '[ ]',
    '{"a":1}',
    '[1,2,]',
    '{"a":1,}',
    '[,1]',
    '[1 2]',
    '{"a" 1}',
    '{a:1}',
    '{"a":{}, "b":[]}',
    '// c\n{"a":/*x*/1} // t',
    '{"a":1 // c\n}',
    '[1 /* c */ ]',
    '"abc',
    '[1,2',
    '{"a":1',
    'truex',
    '{} x',
    '﻿{"a":1}',
    '{"__proto__":{"x":1}}',
    '[[[[[]]]]]',
    '{"a":[{"b":[{"c":null}]}]}',
    ': [1]',
    ', 1',
    '[: 1]',
    '{:"a":1}',
]
const generated = Array.from({ length: 2000 }, () => {
    let text = generate(0)
    if (random() < 0.15)
        text = text.slice(0, Math.floor(random() * text.length))
    return ws() + junk() + text + ws()
})

describe('direct value reading', () => {
    it('matches reading through entities, on hand-picked and generated input', () => {
        const mismatches: string[] = []
        for (const text of [...handPicked, ...generated]) {
            const expected = outcome(() => entityWalk(new JsonValue(text)))
            const actual = outcome(() => new JsonValue(text).readValue())
            if (actual !== expected)
                mismatches.push(
                    `${JSON.stringify(text)}\n  entities: ${expected}\n  direct:   ${actual}`,
                )
        }
        expect(mismatches.slice(0, 5)).toEqual([])
    })

    it('reads JsonObject and JsonArray the same way as readValue()', () => {
        for (const text of [...handPicked, ...generated.slice(0, 500)]) {
            const viaValue = outcome(() => new JsonValue(text).readValue())
            const trimmed = text.trimStart()
            if (trimmed.startsWith('{'))
                expect(outcome(() => new JsonObject(text).read())).toBe(
                    viaValue,
                )
            if (trimmed.startsWith('['))
                expect(outcome(() => new JsonArray(text).read())).toBe(viaValue)
        }
    })

    it('matches readValue() when reading asynchronously in small chunks', async () => {
        for (const text of [...handPicked, ...generated.slice(0, 500)]) {
            const expected = outcome(() => new JsonValue(text).readValue())
            for (const size of [1, 3]) {
                const buffer = new ByteBuffer(
                    (function* () {
                        const bytes = new TextEncoder().encode(text)
                        for (let i = 0; i < bytes.length; i += size)
                            yield bytes.slice(i, i + size)
                    })(),
                )
                buffer.maxBufferSize = 8
                let actual: string
                try {
                    actual =
                        'ok ' +
                        show(await new JsonValue(buffer).readValueAsync())
                } catch (e) {
                    actual = `error ${(e as Error).constructor.name}: ${(e as Error).message}`
                }
                expect(
                    actual,
                    `${JSON.stringify(text)} in ${size}-byte chunks`,
                ).toBe(expected)
            }
        }
    })

    it('reports a truncated string as unterminated, however the input arrives', async () => {
        // Checking atEof() before peek() read the last chunk used to throw
        // EofReachedError instead
        const text = '{"a": "abc'
        const buffer = new ByteBuffer(
            (function* () {
                for (const byte of new TextEncoder().encode(text))
                    yield new Uint8Array([byte])
            })(),
        )
        buffer.maxBufferSize = 8
        await expect(new JsonValue(buffer).readValueAsync()).rejects.toThrow(
            'Unterminated string in JSON input.',
        )
        expect(() => new JsonValue(text).readValue()).toThrow(
            'Unterminated string in JSON input.',
        )
    })
})
