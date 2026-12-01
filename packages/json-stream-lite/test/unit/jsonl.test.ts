import { describe, it, expect } from 'vitest'
import {
    JsonLines,
    jsonLinesStringify,
    jsonLinesStringifyAsync,
    jsonLinesStringifyBytes,
} from '../../src/index.js'
import { ByteBuffer } from '../../src/byte-buffer.js'
import { afterEach, vi } from 'vitest'

const doc = '{"a":1}\n[1,2]\n"hi"\n\n42\ntrue\nnull\n'
const expected = [{ a: 1 }, [1, 2], 'hi', 42, true, null]
const text = [...jsonLinesStringify(expected)].join('')

describe('JsonLines', () => {
    it('reads all lines', () => {
        expect(new JsonLines(doc).read()).toEqual(expected)
    })

    it('iterates lazily without trailing newline and with CRLF', () => {
        const out: unknown[] = []
        for (const v of new JsonLines('{"a":1}\r\n{"a":2}'))
            out.push(v.readValue())
        expect(out).toEqual([{ a: 1 }, { a: 2 }])
    })

    it('handles empty input', () => {
        expect(new JsonLines('').read()).toEqual([])
        expect(new JsonLines('\n\n').read()).toEqual([])
    })

    it('streams async across arbitrary chunk boundaries', async () => {
        for (const size of [1, 2, 3, 5, 100]) {
            async function* chunks() {
                for (let i = 0; i < doc.length; i += size)
                    yield doc.slice(i, i + size)
            }
            const out: unknown[] = []
            for await (const v of new JsonLines(chunks())) {
                out.push(await v.readValueAsync())
            }
            expect(out).toEqual(expected)
        }
    })

    it('stringifies to JSONL', async () => {
        expect(text).toBe('{"a":1}\n[1,2]\n"hi"\n42\ntrue\nnull\n')
        let s = ''
        for await (const c of jsonLinesStringifyAsync(expected)) s += c
        expect(s).toBe(text)
        expect([...jsonLinesStringifyBytes([1])][0]).toBeInstanceOf(Uint8Array)
    })

    it('writes one line per value, even for non-JSON values', () => {
        const out = [...jsonLinesStringify([1, undefined, () => 1, 'a\nb'])]
        expect(out.join('')).toBe('1\nnull\nnull\n"a\\nb"\n')
    })

    it('rejects malformed lines', async () => {
        expect(() => new JsonLines('{"a":1}\nxyz\n').read()).toThrow()
        expect(() => new JsonLines('{"a":1}\n{"a":').read()).toThrow()
        async function* chunks() {
            yield '{"a":1}\n{"a"'
            yield ':'
        }
        await expect(new JsonLines(chunks()).readAsync()).rejects.toThrow()
    })

    it('strict mode enforces the JSON Lines format', async () => {
        const strict = (input: string) => {
            const lines = new JsonLines(input)
            lines.strict = true
            return lines.read()
        }
        expect(strict('1\n{"a":2}\n')).toEqual([1, { a: 2 }])
        expect(strict('1\r\n {"a":2} ')).toEqual([1, { a: 2 }])
        expect(strict('')).toEqual([])
        expect(strict(text)).toEqual(expected)
        expect(() => strict('1\n\n2\n')).toThrow(/Blank line/)
        expect(() => strict('\n1\n')).toThrow(/Blank line/)
        expect(() => strict('1\n\n')).toThrow(/Blank line/)
        expect(() => strict('1\n \n2')).toThrow(/Blank line/)
        expect(() => strict('{"a":1}{"a":2}')).toThrow(/Multiple values/)
        expect(() => strict('1 2')).toThrow(/Multiple values/)

        const stream = (input: string) => {
            async function* chunks() {
                yield* input
            }
            const lines = new JsonLines(chunks())
            lines.strict = true
            return lines.readAsync()
        }
        expect(await stream(text)).toEqual(expected)
        await expect(stream('1\n\n2\n')).rejects.toThrow(/Blank line/)
        await expect(stream('[1] [2]')).rejects.toThrow(/Multiple values/)
    })

    it('never writes JSONC, so each line stays valid JSON', () => {
        const out = [...jsonLinesStringify([{ a: [1] }], null, { jsonc: true })]
        expect(out.join('')).toBe('{"a":[1]}\n')
    })

    it('has static stringify helpers that write JSONL, not a JSON array', async () => {
        expect([...JsonLines.stringify(expected)].join('')).toBe(text)

        const times10 = (_key: string, v: unknown) =>
            typeof v === 'number' ? v * 10 : v
        const replaced = [...JsonLines.stringify([{ a: 1 }, 2], times10)]
        expect(replaced.join('')).toBe(
            [{ a: 1 }, 2]
                .map((v) => JSON.stringify(v, times10) + '\n')
                .join(''),
        )

        // Same parameters as JsonEntity.stringify; indent and jsonc are
        // ignored so every line stays compact, plain JSON
        const plain = JsonLines.stringify([{ a: [1] }], null, 2, {
            jsonc: true,
        })
        expect([...plain].join('')).toBe('{"a":[1]}\n')

        const decoder = new TextDecoder()
        const bytes = [...JsonLines.stringifyBytes(expected)]
        expect(bytes[0]).toBeInstanceOf(Uint8Array)
        expect(bytes.map((b) => decoder.decode(b)).join('')).toBe(text)

        async function* values() {
            yield* expected
        }
        let s = ''
        for await (const c of JsonLines.stringifyAsync(values())) s += c
        expect(s).toBe(text)

        let b = ''
        for await (const c of JsonLines.stringifyBytesAsync(expected)) {
            expect(c).toBeInstanceOf(Uint8Array)
            b += decoder.decode(c)
        }
        expect(b).toBe(text)
    })

    it('round-trips', () => {
        expect(new JsonLines(text).read()).toEqual(expected)
    })

    describe('readAsync on large or slowly arriving input', () => {
        afterEach(() => {
            vi.restoreAllMocks()
        })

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

        const strictText = '{"a":1}\n[1,2]\n"hi"\n42\ntrue\nnull\n'
        const largeText =
            Array.from(
                { length: 3000 },
                (_, i) => `{"id":${i},"v":"${'x'.repeat(80)}"}`,
            ).join('\n') + '\n'

        // readAsync() used to retry the whole document after each refill,
        // re-running the strict checks with a stale line count
        it('reads a large file in strict mode', async () => {
            for (const size of [64 * 1024, 16 * 1024]) {
                const lines = new JsonLines(byteChunks(largeText, size))
                lines.strict = true
                const values = await lines.readAsync()
                expect(values).toHaveLength(3000)
                expect(values[2999]).toEqual({ id: 2999, v: 'x'.repeat(80) })
            }
        })

        it('matches the sync parser in any chunking', async () => {
            for (const size of [1, 3, 7]) {
                expect(
                    await new JsonLines(smallBuffer(doc, size)).readAsync(),
                ).toEqual(expected)

                const strict = new JsonLines(smallBuffer(strictText, size))
                strict.strict = true
                expect(await strict.readAsync()).toEqual(expected)
            }
        })

        it('still enforces strict mode when retrying', async () => {
            for (const [input, error] of [
                ['1\n\n2\n', /Blank line/],
                ['\n1\n', /Blank line/],
                ['1 2\n', /Multiple values/],
            ] as const) {
                const lines = new JsonLines(smallBuffer(input, 1))
                lines.strict = true
                await expect(lines.readAsync()).rejects.toThrow(error)
            }
        })

        it('keeps the buffer small for a large file', async () => {
            let peak = 0
            const refill = ByteBuffer.prototype.readStreamAsync
            vi.spyOn(
                ByteBuffer.prototype,
                'readStreamAsync',
            ).mockImplementation(async function (this: ByteBuffer) {
                await refill.call(this)
                peak = Math.max(peak, this.length)
            })
            const lines = largeText.split(/(?<=\n)/)
            async function* perLine() {
                yield* lines
            }
            expect(await new JsonLines(perLine()).readAsync()).toHaveLength(
                3000,
            )
            expect(peak).toBeLessThan(150 * 1024)
        })
    })
})
