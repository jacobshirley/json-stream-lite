import { describe, expect, it } from 'vitest'
import { JsonObject, JsonValue } from '../../src/index.js'

async function* chunks(text: string) {
    yield* text
}

describe('__proto__ member names', () => {
    const text = '{"__proto__": {"polluted": true}, "a": 1}'

    it('keeps __proto__ as an own property, like JSON.parse', () => {
        const obj = new JsonValue(text).readValue() as any
        expect(Object.keys(obj)).toEqual(['__proto__', 'a'])
        expect(Object.getPrototypeOf(obj)).toBe(Object.prototype)
        expect(obj.polluted).toBeUndefined()
        expect(
            Object.getOwnPropertyDescriptor(obj, '__proto__')?.value,
        ).toEqual({
            polluted: true,
        })
        expect(JSON.stringify(obj)).toBe(JSON.stringify(JSON.parse(text)))
    })

    it('keeps __proto__ when reading asynchronously', async () => {
        const obj = (await new JsonObject(chunks(text)).readAsync()) as any
        expect(Object.getPrototypeOf(obj)).toBe(Object.prototype)
        expect(Object.keys(obj)).toEqual(['__proto__', 'a'])
    })

    it('does not pollute Object.prototype', () => {
        new JsonValue('{"__proto__": {"polluted2": true}}').readValue()
        expect(({} as any).polluted2).toBeUndefined()
    })
})
