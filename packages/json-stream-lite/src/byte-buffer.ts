import { DEFAULT_MAX_BUFFER_SIZE } from './defaults.js'
import {
    BufferSizeExceededError,
    EofReachedError,
    NoMoreTokensError,
} from './errors.js'
import type { ByteStream, StreamInput } from './types.js'
import { bytesToString, stringToBytes } from './utils.js'

/** Initial capacity of a ByteBuffer, in bytes */
const INITIAL_CAPACITY = 1024

/**
 * Converts a ReadableStream into an AsyncIterable.
 *
 * @param stream - The ReadableStream to convert
 * @returns An AsyncIterable that yields items from the stream
 */
function readableStreamToAsyncIterable<T extends StreamInput>(
    stream: ReadableStream<T>,
): AsyncIterable<T> {
    const reader = stream.getReader()

    return {
        async *[Symbol.asyncIterator]() {
            while (true) {
                const { done, value } = await reader.read()
                if (done) {
                    break
                }
                yield value
            }
        },
    }
}

/**
 * A buffer for managing byte-level input with support for async streams.
 * Provides lookahead, consumption tracking, and buffer compaction capabilities.
 */
export class ByteBuffer {
    /** Maximum size of the buffer before compaction */
    maxBufferSize: number = DEFAULT_MAX_BUFFER_SIZE
    /** Whether end of file has been signaled */
    eof: boolean = false
    /** Current position in the buffer */
    bufferIndex: number = 0
    /** Whether the buffer is locked against compaction */
    locked: boolean = false
    /** Whether to allow exceeding the buffer size temporarily */
    allowBufferToBeExceeded: boolean = true
    /** Current position in the input stream */
    protected inputOffset: number = 0
    /** Number of outputs generated */
    protected outputOffset: number = 0
    /**
     * Bytes held in the buffer. Only the first `size` bytes are in use; the
     * rest is spare capacity, so feeding a chunk is a single copy.
     */
    protected buffer: Uint8Array = new Uint8Array(INITIAL_CAPACITY)
    /** Number of bytes in use at the start of `buffer` */
    protected size: number = 0
    /** Whether the start of the input has been checked for a byte order mark */
    private bomChecked: boolean = false
    /** Optional async iterable input source */
    protected asyncIterable?: ByteStream
    /** Cached sync iterator */
    private syncIterator?: Iterator<StreamInput>
    /** Cached async iterator */
    private asyncIterator?: AsyncIterator<StreamInput>

    /**
     * Creates a new ByteBuffer instance.
     *
     * @param asyncIterable - Optional async iterable source for streaming input
     */
    constructor(asyncIterable?: ByteStream) {
        this.asyncIterable =
            asyncIterable instanceof ReadableStream
                ? readableStreamToAsyncIterable(asyncIterable)
                : typeof asyncIterable === 'string'
                  ? (function* () {
                        yield* [asyncIterable]
                    })()
                  : asyncIterable
    }

    /**
     * Reads data from the stream into the buffer.
     * Reads up to maxBufferSize bytes at a time.
     */
    readStream(): boolean {
        if (!this.asyncIterable || !(Symbol.iterator in this.asyncIterable)) {
            return false
        }

        if (!this.syncIterator) {
            this.syncIterator = this.asyncIterable[Symbol.iterator]()
        }

        let processed = false
        while (this.length < this.maxBufferSize || !processed) {
            const next = this.syncIterator.next()
            processed = true

            if (next.done) {
                this.eof = true

                break
            }

            const value = next.value
            this.feed(value)
        }

        return processed
    }

    /**
     * Reads data from the sync or async stream into the buffer.
     * Reads up to maxBufferSize bytes at a time.
     */
    async readStreamAsync(): Promise<void> {
        this.readStream()

        if (
            !this.asyncIterable ||
            !(Symbol.asyncIterator in this.asyncIterable)
        ) {
            return
        }

        if (!this.asyncIterator) {
            this.asyncIterator = this.asyncIterable[Symbol.asyncIterator]()
        }

        // Everything from bufferIndex on is parsed again after this read; when
        // readAsync() retries a whole document that is all of it. Reading at
        // least that many new bytes grows the buffer geometrically, so a large
        // document is re-parsed O(log n) times instead of once per chunk.
        const pending = this.length - this.bufferIndex
        const target = this.allowBufferToBeExceeded
            ? Math.max(this.maxBufferSize, this.length + pending)
            : this.maxBufferSize

        let processed = false
        while (this.length < target || !processed) {
            processed = true
            const next = await this.asyncIterator.next()

            if (next.done) {
                this.eof = true
                return
            }

            const value = next.value
            this.feed(value)
        }
    }

    /**
     * Gets the current length of the buffer.
     *
     * @returns The number of bytes in the buffer
     */
    get length(): number {
        return this.size
    }

    /** Makes room for `needed` bytes in total, growing geometrically. */
    private ensureCapacity(needed: number): void {
        if (needed <= this.buffer.length) return
        const grown = new Uint8Array(Math.max(needed, this.buffer.length * 2))
        grown.set(this.buffer.subarray(0, this.size))
        this.buffer = grown
    }

    /**
     * Appends bytes in one copy. Without `allowBufferToBeExceeded`, appends
     * as many as fit in `maxBufferSize` and then throws, as push() does.
     */
    private append(bytes: Uint8Array): void {
        if (!this.allowBufferToBeExceeded) {
            const room = Math.max(0, this.maxBufferSize - this.size)
            if (bytes.length > room) {
                this.append(bytes.subarray(0, room))
                throw new BufferSizeExceededError(
                    'Buffer size exceeded maximum limit',
                )
            }
        }
        this.ensureCapacity(this.size + bytes.length)
        this.buffer.set(bytes, this.size)
        this.size += bytes.length
    }

    /**
     * Feeds input items into the parser buffer.
     *
     * @param input - Input items to add to the buffer
     */
    feed(...input: StreamInput[]): void {
        for (const item of input) {
            if (Array.isArray(item)) {
                for (const subItem of item) {
                    this.push(subItem)
                }

                continue
            } else if (item instanceof Uint8Array) {
                this.append(item)
                continue
            } else if (typeof item === 'string') {
                this.append(stringToBytes(item))
                continue
            }

            this.push(item)
        }
    }

    push(byte: number): void {
        if (!this.allowBufferToBeExceeded && this.size >= this.maxBufferSize) {
            throw new BufferSizeExceededError(
                'Buffer size exceeded maximum limit',
            )
        }
        this.ensureCapacity(this.size + 1)
        this.buffer[this.size++] = byte
    }

    /**
     * Checks if the buffer has been fully consumed.
     * @returns True if buffer index is at or beyond the end of the buffer
     *       */
    atEnd(): boolean {
        return this.bufferIndex >= this.size
    }

    /**
     * Checks if end of file has been reached and buffer is exhausted.
     *
     * @returns True if no more input is available
     */
    atEof(): boolean {
        return this.eof && this.atEnd()
    }

    /**
     * Drops a UTF-8 byte order mark (EF BB BF) from the very start of the
     * input. RFC 8259 section 8.1 lets parsers ignore one.
     *
     * @throws NoMoreTokensError if the input might start with a byte order mark
     * but too few bytes have arrived to tell
     */
    private skipByteOrderMark(): void {
        const BOM = [0xef, 0xbb, 0xbf]

        while (this.size < BOM.length && !this.eof) {
            if (!this.readStream()) break
        }

        for (let i = 0; i < BOM.length; i++) {
            if (i >= this.size) {
                if (this.eof) break
                throw new NoMoreTokensError('No more items available')
            }
            if (this.buffer[i] !== BOM[i]) {
                this.bomChecked = true
                return
            }
        }

        if (this.size >= BOM.length) {
            this.buffer.copyWithin(0, BOM.length, this.size)
            this.size -= BOM.length
        }
        this.bomChecked = true
    }

    /**
     * Peeks at an item in the buffer without consuming it.
     *
     * @param ahead - Number of positions to look ahead (default: 0)
     * @returns The item at the peek position, or null if at EOF
     * @throws NoMoreTokensError if more input is needed and EOF not signaled
     */
    peek(ahead: number = 0): number | null {
        if (!this.bomChecked) this.skipByteOrderMark()
        const index = this.bufferIndex + ahead
        if (index >= this.size) {
            if (!this.eof) {
                if (!this.readStream()) {
                    throw new NoMoreTokensError('No more items available')
                } else {
                    return this.peek(ahead)
                }
            }
            return null
        }
        return this.buffer[index]
    }

    /**
     * Consumes and returns the next item from the buffer.
     *
     * @returns The next item
     * @throws NoMoreTokensError if more input is needed and EOF not signaled
     * @throws EofReachedError if at EOF and no more items available
     */
    next(): number {
        if (!this.bomChecked) this.skipByteOrderMark()
        if (this.bufferIndex >= this.size) {
            if (!this.eof && this.readStream()) {
                return this.next()
            }

            if (!this.eof) {
                throw new NoMoreTokensError('No more items available')
            }

            throw new EofReachedError('End of file reached')
        }
        this.inputOffset++
        return this.buffer[this.bufferIndex++]
    }

    /**
     * Consumes and validates the next item against an expected type or value.
     *
     * @typeParam T - The expected item type
     * @param itemType - Constructor or value to match against
     * @returns The consumed item cast to the expected type
     * @throws Error if the item doesn't match the expected type/value
     */
    expect<T extends number>(itemType: T): T {
        const item = this.next()
        if (item !== itemType) {
            throw new Error(`Expected ${itemType} but got ${item}`)
        }
        return itemType
    }

    /**
     * Compacts the buffer by removing consumed items
     */
    compact(): void {
        if (!this.locked && this.bufferIndex > 0) {
            const remaining = this.size - this.bufferIndex
            const capacity = Math.max(
                remaining * 2,
                this.maxBufferSize,
                INITIAL_CAPACITY,
            )
            if (this.buffer.length > capacity * 2) {
                // Release spare capacity left by a large burst of input
                const smaller = new Uint8Array(capacity)
                smaller.set(this.buffer.subarray(this.bufferIndex, this.size))
                this.buffer = smaller
            } else {
                this.buffer.copyWithin(0, this.bufferIndex, this.size)
            }
            this.size = remaining
            this.bufferIndex = 0
        }
    }

    /**
     * Override to customize when to compact the buffer
     * By default, compacts when more than maxBufferSize bytes have been consumed
     * and the consumed part is at least half the buffer
     *
     * @returns boolean indicating whether to compact the buffer
     */
    canCompact(): boolean {
        // Compacting copies everything not yet consumed, so only do it once
        // the consumed part is at least as large: otherwise a large buffered
        // input is copied again every maxBufferSize bytes (quadratic).
        return (
            this.bufferIndex > this.maxBufferSize &&
            this.bufferIndex * 2 >= this.size
        )
    }

    /**
     * Attempts to execute a function, resetting buffer position on failure.
     * Useful for speculative parsing attempts that may need to be retried.
     *
     * @typeParam T - The return type of the try function
     * @param tryFn - Function to attempt execution
     * @param onFail - Optional callback invoked on failure
     * @returns The result of tryFn if successful, undefined if NoMoreTokensError thrown
     */
    resetOnFail<T>(tryFn: () => T, onFail?: (e: Error) => void): T | undefined {
        const bufferIndex = this.bufferIndex
        try {
            const result = tryFn()
            if (this.canCompact()) {
                this.compact()
            }
            return result
        } catch (e) {
            if (e instanceof NoMoreTokensError) {
                this.bufferIndex = bufferIndex
                onFail?.(e)
            } else {
                throw e
            }
        }

        return undefined
    }

    /**
     * Returns a string representation of the buffer state for debugging.
     *
     * @returns A formatted string showing buffer contents and state
     */
    toString(): string {
        return [
            'ByteBuffer {',
            `  buffer: [${this.buffer.subarray(0, this.size).join(', ')}],`,
            `  bufferIndex: ${this.bufferIndex},`,
            `  inputOffset: ${this.inputOffset},`,
            `  outputOffset: ${this.outputOffset},`,
            `  eof: ${this.eof},`,
            `  as string: ${bytesToString(this.buffer.slice(0, this.size))}`,
            '  as string from bufferIndex: ' +
                bytesToString(this.buffer.slice(this.bufferIndex, this.size)),
            '}',
        ].join('\n')
    }
}
