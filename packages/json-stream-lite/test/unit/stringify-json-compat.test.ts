import { describe, expect, it } from 'vitest'
import {
    jsonStreamStringify,
    jsonStreamStringifyAsync,
} from '../../src/index.js'

const ours = (value: unknown, replacer?: any, indent = 0) =>
    [...jsonStreamStringify(value, replacer, indent)].join('')

/** JSON.stringify returns undefined where we produce no output */
const native = (value: unknown, replacer?: any, indent = 0) =>
    JSON.stringify(value, replacer, indent) ?? ''

const nested = {
    a: 1,
    b: [1, 'two', { c: true, d: null }],
    e: { f: 'g', h: [] },
}

describe('matches JSON.stringify', () => {
    describe('replacer functions', () => {
        const cases: [
            string,
            unknown,
            (this: any, k: string, v: any) => any,
        ][] = [
            ['drops a key', nested, (k, v) => (k === 'f' ? undefined : v)],
            [
                'transforms numbers',
                nested,
                (_k, v) => (typeof v === 'number' ? v * 10 : v),
            ],
            [
                'replaces the root',
                nested,
                (k, v) => (k === '' ? { root: true } : v),
            ],
            [
                'undefined in an array becomes null',
                [1, 2, 3],
                (k, v) => (k === '1' ? undefined : v),
            ],
            [
                'returns a function for a member',
                { a: 1, b: 2 },
                (k, v) => (k === 'a' ? () => 1 : v),
            ],
        ]
        for (const [name, value, replacer] of cases) {
            it(name, () => {
                expect(ours(value, replacer)).toBe(native(value, replacer))
                expect(ours(value, replacer, 2)).toBe(
                    native(value, replacer, 2),
                )
            })
        }

        it('passes the key and the holder object as this', () => {
            const seen: string[] = []
            const replacer = function (this: any, key: string, value: any) {
                seen.push(
                    `${key}:${Array.isArray(this) ? 'array' : typeof this}`,
                )
                return value
            }
            ours({ a: [1], b: { c: 2 } }, replacer)
            const expected: string[] = []
            JSON.stringify({ a: [1], b: { c: 2 } }, function (key, value) {
                expected.push(
                    `${key}:${Array.isArray(this) ? 'array' : typeof this}`,
                )
                return value
            })
            expect(seen).toEqual(expected)
        })

        it('calls toJSON before the replacer', () => {
            const value = {
                d: new Date(0),
                n: { toJSON: (key: string) => `key=${key}` },
            }
            const replacer = (_k: string, v: unknown) =>
                typeof v === 'string' ? v.toUpperCase() : v
            expect(ours(value, replacer)).toBe(native(value, replacer))
        })
    })

    describe('replacer arrays', () => {
        it.each<[string, unknown, (string | number)[]]>([
            [
                'keeps listed keys in list order',
                { b: 1, a: 2, c: 3 },
                ['c', 'a'],
            ],
            [
                'applies at every level, not to arrays',
                { a: { a: 1, b: 2 }, b: [{ a: 1, b: 2 }] },
                ['a', 'b'],
            ],
            [
                'accepts numbers and drops duplicates',
                { 1: 'one', 2: 'two' },
                [2, 1, '2'],
            ],
            ['skips missing keys', { a: 1 }, ['a', 'z']],
        ])('%s', (_name, value, replacer) => {
            expect(ours(value, replacer)).toBe(native(value, replacer))
            expect(ours(value, replacer, 2)).toBe(native(value, replacer, 2))
        })
    })

    describe('values with no JSON representation', () => {
        const sym = Symbol('s')
        it.each<[string, unknown]>([
            ['symbol member', { a: sym, b: 1 }],
            ['symbol item', [sym, 1]],
            ['symbol key', { [sym]: 1, b: 2 }],
            ['only symbol members', { a: sym }],
            [
                'undefined and function members',
                { a: undefined, b: () => 1, c: 1 },
            ],
        ])('%s', (_name, value) => {
            expect(ours(value)).toBe(native(value))
            expect(ours(value, null, 2)).toBe(native(value, null, 2))
        })

        it('writes nothing for a top-level symbol, like JSON.stringify', () => {
            expect(ours(Symbol('x'))).toBe('')
            expect(JSON.stringify(Symbol('x'))).toBeUndefined()
        })
    })

    describe('BigInt', () => {
        it.each<[string, unknown]>([
            ['at the root', 10n],
            ['as a member', { a: 10n }],
            ['as an item', [1, 10n]],
        ])('throws a TypeError %s', (_name, value) => {
            expect(() => native(value)).toThrow(TypeError)
            expect(() => ours(value)).toThrow(TypeError)
        })

        it('uses BigInt.prototype.toJSON when defined', () => {
            const proto = BigInt.prototype as any
            proto.toJSON = function () {
                return this.toString()
            }
            try {
                expect(ours({ a: 10n })).toBe(native({ a: 10n }))
            } finally {
                delete proto.toJSON
            }
        })

        it('can be replaced by a replacer', () => {
            const replacer = (_k: string, v: unknown) =>
                typeof v === 'bigint' ? `${v}n` : v
            expect(ours({ a: 10n }, replacer)).toBe(
                native({ a: 10n }, replacer),
            )
        })
    })

    it('writes null for items with no JSON representation in async output', async () => {
        let out = ''
        for await (const chunk of jsonStreamStringifyAsync([
            1,
            undefined,
            Symbol('s'),
            () => 1,
            2,
        ])) {
            out += chunk
        }
        expect(out).toBe('[1,null,null,null,2]')
        expect(JSON.parse(out)).toEqual([1, null, null, null, 2])
    })

    it('gives the async replacer each item index as its key', async () => {
        const keys: string[] = []
        let out = ''
        for await (const chunk of jsonStreamStringifyAsync(
            ['a', 'b'],
            (key: string, value: unknown) => {
                keys.push(key)
                return value
            },
        )) {
            out += chunk
        }
        expect(keys).toEqual(['0', '1'])
        expect(out).toBe('["a","b"]')
    })
})
