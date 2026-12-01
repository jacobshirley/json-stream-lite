import { describe, expect, it } from 'vitest'
import { ByteBuffer } from '../../src/byte-buffer.js'
import {
    BufferSizeExceededError,
    EofReachedError,
    NoMoreTokensError,
} from '../../src/errors.js'

const encoder = new TextEncoder()

/** Reads every remaining byte */
function drain(buffer: ByteBuffer): number[] {
    const out: number[] = []
    while (buffer.peek() !== null) out.push(buffer.next())
    return out
}

describe('ByteBuffer', () => {
    it('reads strings, Uint8Arrays, number arrays and single bytes in order', () => {
        const buffer = new ByteBuffer()
        buffer.feed('ab', encoder.encode('cd'), [0x65, 0x66], 0x67)
        buffer.eof = true
        expect(String.fromCharCode(...drain(buffer))).toBe('abcdefg')
    })

    it('grows past its initial capacity', () => {
        const text = 'x'.repeat(5000) + 'é'.repeat(3000)
        const buffer = new ByteBuffer()
        for (let i = 0; i < text.length; i += 700)
            buffer.feed(text.slice(i, i + 700))
        buffer.eof = true
        expect(buffer.length).toBe(encoder.encode(text).length)
        expect(new TextDecoder().decode(new Uint8Array(drain(buffer)))).toBe(
            text,
        )
    })

    it('keeps unread bytes when compacting, in place or after a large burst', () => {
        for (const size of [300, 300_000]) {
            const bytes = Array.from({ length: size }, (_, i) => i % 256)
            const buffer = new ByteBuffer()
            buffer.maxBufferSize = 100
            buffer.feed(new Uint8Array(bytes))
            buffer.eof = true

            const consumed = Math.floor(size * 0.6)
            for (let i = 0; i < consumed; i++) buffer.next()
            expect(buffer.canCompact()).toBe(true)
            buffer.compact()

            expect(buffer.bufferIndex).toBe(0)
            expect(buffer.length).toBe(size - consumed)
            expect(drain(buffer)).toEqual(bytes.slice(consumed))
        }
    })

    it('does not compact while locked', () => {
        const buffer = new ByteBuffer()
        buffer.feed('abcdef')
        buffer.next()
        buffer.next()
        buffer.locked = true
        buffer.compact()
        expect(buffer.bufferIndex).toBe(2)
        expect(buffer.length).toBe(6)
    })

    it('fills up to maxBufferSize, then throws, without allowBufferToBeExceeded', () => {
        for (const input of [
            'abcdefgh',
            encoder.encode('abcdefgh'),
            [97, 98, 99, 100, 101, 102, 103, 104],
        ]) {
            const buffer = new ByteBuffer()
            buffer.maxBufferSize = 5
            buffer.allowBufferToBeExceeded = false
            expect(() => buffer.feed(input)).toThrow(BufferSizeExceededError)
            expect(buffer.length).toBe(5)
            buffer.eof = true
            expect(String.fromCharCode(...drain(buffer))).toBe('abcde')
        }
    })

    it('drops a byte order mark split across chunks', () => {
        const buffer = new ByteBuffer(
            (function* () {
                yield new Uint8Array([0xef])
                yield new Uint8Array([0xbb, 0xbf, 0x61])
                yield 'b'
            })(),
        )
        expect(String.fromCharCode(...drain(buffer))).toBe('ab')
    })

    it('signals missing input and end of input', () => {
        const buffer = new ByteBuffer()
        buffer.feed('a')
        expect(buffer.next()).toBe(0x61)
        expect(() => buffer.peek()).toThrow(NoMoreTokensError)
        buffer.eof = true
        expect(buffer.peek()).toBeNull()
        expect(() => buffer.next()).toThrow(EofReachedError)
    })

    it('describes its contents in toString()', () => {
        const buffer = new ByteBuffer()
        buffer.feed('abc')
        buffer.next()
        const text = buffer.toString()
        expect(text).toContain('buffer: [97, 98, 99]')
        expect(text).toContain('as string: abc')
        expect(text).toContain('as string from bufferIndex: bc')
    })
})
