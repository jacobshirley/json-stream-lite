import { ByteBuffer } from './byte-buffer.js'
import {
    jsonStreamStringify,
    jsonStreamStringifyAsync,
    jsonStreamStringifyBytes,
    jsonStreamStringifyBytesAsync,
    jsonLinesStringify,
    jsonLinesStringifyAsync,
    jsonLinesStringifyBytes,
    jsonLinesStringifyBytesAsync,
    JsonStreamStringifyOptions,
} from './stringify.js'
import {
    ByteStream,
    JsonKeyValuePair,
    JsonPrimitive,
    StreamInput,
} from './types.js'
import { byteArrayToString, bytesToString } from './utils.js'

/**
 * Sets an own, enumerable property. Plain assignment would treat a member
 * named `__proto__` as the prototype setter instead of creating a property.
 */
function setOwnProperty(obj: object, key: string, value: unknown): void {
    if (key === '__proto__') {
        Object.defineProperty(obj, key, {
            value,
            writable: true,
            enumerable: true,
            configurable: true,
        })
    } else {
        ;(obj as Record<string, unknown>)[key] = value
    }
}

/**
 * Chunk size used when JsonString.readAsync() streams a string. When more
 * input is needed, at most this much of the string is parsed again.
 */
const ASYNC_READ_CHUNK_SIZE = 16 * 1024

/** Marks the end of a container's items in the async read loops below. */
const END = Symbol('end')

/**
 * Map of character names to their byte values for JSON parsing.
 * Contains commonly used characters in JSON syntax.
 */
const BYTE_MAP = {
    quotes: 34,
    a: 97,
    n: 110,
    t: 116,
    f: 102,
    u: 117,
    r: 114,
    l: 108,
    s: 115,
    b: 98,
    zero: 48,
    nine: 57,
    minus: 45,
    dot: 46,
    plus: 43,
    e: 101,
    E: 69,
    space: 32,
    tab: 9,
    carriageReturn: 13,
    lineFeed: 10,
    leftBrace: 123,
    rightBrace: 125,
    leftSquare: 91,
    rightSquare: 93,
    comma: 44,
    colon: 58,
    backslash: 92,
    formFeed: 12,
    backspace: 8,
    slash: 47,
    asterisk: 42,
}

/**
 * Checks if a byte represents a whitespace character.
 *
 * @param byte - The byte to check
 * @returns True if the byte is a space, tab, carriage return, or line feed
 */
const isWhitespace = (byte: number | null): boolean => {
    return (
        byte === BYTE_MAP.space ||
        byte === BYTE_MAP.tab ||
        byte === BYTE_MAP.carriageReturn ||
        byte === BYTE_MAP.lineFeed
    )
}

/**
 * Checks if a byte represents a digit (0-9).
 *
 * @param byte - The byte to check
 * @returns True if the byte is a digit
 */
const isDigit = (byte: number | null): boolean => {
    return byte !== null && byte >= BYTE_MAP.zero && byte <= BYTE_MAP.nine
}

/**
 * Checks if a byte can start a JSON number (digit or minus sign).
 *
 * @param byte - The byte to check
 * @returns True if the byte can start a number
 */
const isNumberStart = (byte: number | null): boolean => {
    return (
        byte === BYTE_MAP.minus ||
        (byte !== null && byte >= BYTE_MAP.zero && byte <= BYTE_MAP.nine)
    )
}

/**
 * Checks if a byte is part of a numeric value (digit, dot, e, E, minus, or plus).
 *
 * @param byte - The byte to check
 * @returns True if the byte is part of a numeric representation
 */
const isNumeric = (byte: number | null): boolean => {
    return (
        isDigit(byte) ||
        byte === BYTE_MAP.dot || // .
        byte === BYTE_MAP.e || // e
        byte === BYTE_MAP.E || // E
        byte === BYTE_MAP.minus || // -
        byte === BYTE_MAP.plus // +
    )
}

/**
 * Abstract base class for all JSON entities.
 * Provides common functionality for parsing, reading, and consuming JSON values.
 *
 * @typeParam T - The type of value this entity represents
 */
export abstract class JsonEntity<T> {
    consumed: boolean = false

    protected buffer: ByteBuffer

    /**
     * Creates a new JSON entity.
     *
     * @param buffer - Optional ByteBuffer or ByteStream to read from
     */
    constructor(buffer?: ByteBuffer | ByteStream) {
        this.buffer =
            buffer instanceof ByteBuffer ? buffer : new ByteBuffer(buffer)
    }

    /**
     * Sets the end-of-file (EOF) state of the buffer, indicating whether no more data will be added.
     */
    set eof(value: boolean) {
        this.buffer.eof = value
    }

    /**
     * Skips whitespace and yields any comments encountered.
     */
    private *getComments(): Generator<JsonComment> {
        while (true) {
            this.skipWhitespace()
            if (this.buffer.peek() === BYTE_MAP.colon) {
                this.buffer.next() // consume :
            }
            this.skipWhitespace()

            const byte = this.buffer.peek()
            if (byte === BYTE_MAP.slash) {
                const next = this.buffer.peek(1)
                if (next === BYTE_MAP.slash || next === BYTE_MAP.asterisk) {
                    const comment = new JsonComment(this.buffer)
                    yield comment
                    comment.consume()
                    continue
                }
            }
            break
        }
    }

    /**
     * Asynchronously skips whitespace and yields any comments encountered, waiting for more data if needed.
     */
    private async *getCommentsAsync(): AsyncGenerator<JsonComment> {
        while (true) {
            const comments = this.getComments()
            const comment = this.tryParse(() => comments.next())
            if (comment === undefined) {
                await this.buffer.readStreamAsync()
                continue
            }
            if (comment.done) {
                break
            }
            yield comment.value
        }
    }

    /**
     * Generators for pre-comments. In JSONC, comments can appear before or after any value.
     */
    get preComments(): Generator<JsonComment> {
        return this.getComments()
    }

    /**
     * Generators for post-comments. In JSONC, comments can appear before or after any value.
     */
    get postComments(): Generator<JsonComment> {
        return this.getComments()
    }

    /**
     * Async generators for pre-comments. In JSONC, comments can appear before or after any value.
     */
    get preCommentsAsync(): AsyncGenerator<JsonComment> {
        return this.getCommentsAsync()
    }

    /**
     * Async generators for post-comments. In JSONC, comments can appear before or after any value.
     */
    get postCommentsAsync(): AsyncGenerator<JsonComment> {
        return this.getCommentsAsync()
    }

    /**
     * Convenience getters to read all pre comments as strings. Consumes the comments in the process.
     */
    get preCommentStrings(): string[] {
        const strings: string[] = []
        for (const comment of this.preComments) {
            strings.push(comment.read())
        }
        return strings
    }

    /**
     * Convenience getters to read all post comments as strings. Consumes the comments in the process.
     */
    get postCommentStrings(): string[] {
        const strings: string[] = []
        for (const comment of this.postComments) {
            strings.push(comment.read())
        }
        return strings
    }

    /**
     * Convenience getter to read a single pre comment as a string. Returns null if no comments are present. Consumes the comment in the process.
     */
    get singlePreCommentString(): string | null {
        const preComments = this.preComments
        const first = preComments.next()
        if (first.done) {
            return null
        }

        return first.value.read()
    }

    /**
     * Convenience getter to read a single post comment as a string. Returns null if no comments are present. Consumes the comment in the process.
     */
    get singlePostCommentString(): string | null {
        const postComments = this.postComments
        const first = postComments.next()
        if (first.done) {
            return null
        }
        return first.value.read()
    }

    /**
     * Gets the type name of this entity.
     *
     * @returns The constructor name of this entity
     */
    get entityType() {
        return this.constructor.name
    }

    /**
     * Sets whether to allow exceeding the buffer size temporarily. Default is true.
     *
     * @param value - True to allow exceeding the buffer size, false to enforce the limit
     */
    set allowBufferToBeExceeded(value: boolean) {
        this.buffer.allowBufferToBeExceeded = value
    }

    /**
     * Sets the maximum buffer size before compaction occurs. Defaults to 100 KB.
     * NOTE: The buffer size may be exceeded temporarily during reads. For example, if a large string is read that exceeds the max size.
     * If this is not desired, set `allowBufferToBeExceeded` to false (default is true).
     *
     * @param size - The maximum buffer size in bytes
     */
    set maxBufferSize(size: number) {
        this.buffer.maxBufferSize = size
    }

    /**
     * Gets the current length of the buffer.
     *
     * @returns The number of bytes in the buffer
     */
    get bufferLength(): number {
        return this.buffer.length
    }

    /**
     * Feeds input data into the buffer.
     *
     * @param input - One or more strings, numbers, arrays of numbers, or Uint8Arrays to add to the buffer
     */
    feed(...input: StreamInput[]): void {
        for (const item of input) {
            this.buffer.feed(item)
        }
    }

    /**
     * Abstract method that subclasses must implement to parse their specific type.
     *
     * @returns The parsed value of type T
     */
    protected abstract parse(): T

    /**
     * Skips whitespace characters (and comments when JSONC is enabled) in the buffer.
     */
    protected skipWhitespace(): void {
        while (isWhitespace(this.buffer.peek())) {
            this.buffer.next()
        }
    }

    /**
     * If only whitespace and comments stand between the current position and
     * `close` (a closing bracket), consumes up to and including `close`.
     * Otherwise consumes nothing, so comments before a value stay available
     * through its `preComments`.
     *
     * This lets a collection end after a trailing comma (JSONC) or a comment.
     *
     * @param close - The closing bracket byte
     * @returns True if the closing bracket was consumed
     */
    protected consumeClosing(close: number): boolean {
        return consumeClosingIn(this.buffer, close)
    }

    /**
     * Reads and parses the entity, consuming it in the process.
     *
     * @returns The parsed value
     * @throws Error if the entity has already been consumed
     */
    read(): T {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        for (const _ of this.preComments) {
        }
        const read = this.parse()

        this.consumed = true

        if (this.buffer.canCompact()) this.buffer.compact()

        return read
    }

    /**
     * Asynchronously reads and parses the entity from a stream.
     *
     * @returns A promise that resolves to the parsed value
     * @throws Error if the entity has already been consumed
     */
    async readAsync(): Promise<T> {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        while (!this.buffer.atEof()) {
            const res = this.tryParse(() => this.read())
            if (res !== undefined) {
                return res
            }
            await this.buffer.readStreamAsync()
        }

        return this.read()
    }

    /**
     * Consumes the entity by reading it if not already consumed.
     */
    consume(): void {
        if (!this.consumed) {
            this.read()
        }
    }

    /**
     * Asynchronously consumes the entity by reading it if not already consumed.
     */
    async consumeAsync(): Promise<void> {
        if (!this.consumed) {
            await this.readAsync()
        }
    }

    /**
     * Advances a restartable item generator (such as `items()` or
     * `members()`), reading more input until the next item has started.
     *
     * @param generator - The generator to advance
     * @param restart - Creates a fresh generator after a failed attempt; the
     * buffer has been rewound to the same item boundary
     * @returns The generator's next result
     */
    protected async nextAsync<I>(
        generator: Generator<I>,
        restart: () => Generator<I>,
    ): Promise<IteratorResult<I>> {
        while (true) {
            const next = this.tryParse(() => generator.next())
            if (next !== undefined) {
                return next
            }
            if (this.buffer.atEof()) {
                // Let the synchronous parser raise the usual error
                return restart().next()
            }
            await this.buffer.readStreamAsync()
            generator = restart()
        }
    }

    /**
     * Attempts to parse by executing a callback, reverting buffer state on failure.
     *
     * @typeParam T - The return type of the callback
     * @param cb - The callback function to execute
     * @returns The result of the callback, or undefined if parsing needs more data
     * @throws Error if the entity has already been consumed
     */
    tryParse<T = this>(cb: (entity: this) => T): T | undefined {
        this.buffer.locked = true
        return this.buffer.resetOnFail(
            () => {
                const res = cb(this)
                this.buffer.locked = false
                return res
            },
            () => {
                this.buffer.locked = false
            },
        )
    }

    /**
     * Serializes a value into a JSON string using json-stream-lite.
     * See `jsonStreamStringify` for more details.
     * @returns A generator yielding JSON string chunks
     */
    static stringify(
        value: unknown,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): Generator<string> {
        return jsonStreamStringify(value, replacer, indent, options)
    }

    /**
     * Serializes a value into JSON as Uint8Array byte chunks using json-stream-lite.
     * See `jsonStreamStringifyBytes` for more details.
     * @returns A generator yielding JSON byte chunks
     */
    static stringifyBytes(
        value: unknown,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): Generator<Uint8Array> {
        return jsonStreamStringifyBytes(value, replacer, indent, options)
    }

    /**
     * Asynchronously serializes a value into a JSON string using json-stream-lite.
     * See `jsonStreamStringifyAsync` for more details.
     * @returns An async generator yielding JSON string chunks
     * */
    static stringifyAsync(
        value: AsyncIterable<unknown> | Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): AsyncGenerator<string> {
        return jsonStreamStringifyAsync(value, replacer, indent, options)
    }

    /**
     * Asynchronously serializes a value into JSON as Uint8Array byte chunks using json-stream-lite.
     * See `jsonStreamStringifyBytesAsync` for more details.
     * @returns An async generator yielding JSON byte chunks
     * */
    static stringifyBytesAsync(
        value: AsyncIterable<unknown> | Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): AsyncGenerator<Uint8Array> {
        return jsonStreamStringifyBytesAsync(value, replacer, indent, options)
    }
}

/**
 * Represents a JSON string value.
 * Parses and stores string data from the buffer.
 *
 * @typeParam T - The specific string type (defaults to string)
 */
/**
 * Represents a JSONC comment (single-line or block).
 * Extends JsonEntity so it can be yielded alongside other entities in JSONC containers.
 */
/**
 * Represents a JSONC comment (single-line or block).
 * Parses lazily from the buffer — the comment text is only decoded when read().
 */
/**
 * If `charCode` is a high surrogate and the next six bytes are a `\uXXXX`
 * escape for a low surrogate, returns that low surrogate without
 * consuming anything.
 */
function peekLowSurrogateEscape(
    buffer: ByteBuffer,
    charCode: number,
): number | undefined {
    if (charCode < 0xd800 || charCode > 0xdbff) return undefined
    if (buffer.peek() !== BYTE_MAP.backslash || buffer.peek(1) !== BYTE_MAP.u) {
        return undefined
    }

    let hex = ''
    for (let i = 2; i < 6; i++) {
        const byte = buffer.peek(i)
        if (byte === null) return undefined
        hex += String.fromCharCode(byte)
    }
    if (!/^[0-9a-fA-F]{4}$/.test(hex)) return undefined

    const low = parseInt(hex, 16)
    return low >= 0xdc00 && low <= 0xdfff ? low : undefined
}

/**
 * Decodes the escape sequence after a backslash in a JSON string, appending
 * its UTF-8 bytes to `bytes`. Shared by JsonString and readDirectValue().
 */
function readEscape(buffer: ByteBuffer, bytes: number[]): void {
    switch (buffer.peek()) {
        case BYTE_MAP.quotes:
            bytes.push(BYTE_MAP.quotes) // quotes
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.backslash:
            bytes.push(BYTE_MAP.backslash) // backslash
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.b:
            bytes.push(BYTE_MAP.backspace) // backspace
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.f:
            bytes.push(BYTE_MAP.formFeed) // form feed
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.n:
            bytes.push(BYTE_MAP.lineFeed) // line feed
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.r:
            bytes.push(BYTE_MAP.carriageReturn) // carriage return
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.t:
            bytes.push(BYTE_MAP.tab) // tab
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.slash:
            bytes.push(BYTE_MAP.slash) // solidus
            buffer.next() // consume escaped character
            break
        case BYTE_MAP.u:
            // Unicode escape sequence \uXXXX
            buffer.next() // consume 'u'
            const hex1 = buffer.next()
            const hex2 = buffer.next()
            const hex3 = buffer.next()
            const hex4 = buffer.next()

            // Convert 4 hex digits to a character code
            const hexString = String.fromCharCode(hex1, hex2, hex3, hex4)
            const charCode = parseInt(hexString, 16)

            if (!isNaN(charCode)) {
                // For characters that fit in a single byte, push the byte
                // For multi-byte UTF-8, we need to encode properly
                if (charCode < 0x80) {
                    bytes.push(charCode)
                } else {
                    // A high surrogate followed by a \u low
                    // surrogate escape is one character outside
                    // the BMP (e.g. "\ud83d\ude00"); decoding
                    // the halves separately gives two U+FFFD.
                    const low = peekLowSurrogateEscape(buffer, charCode)
                    let char = String.fromCharCode(charCode)
                    if (low !== undefined) {
                        for (let i = 0; i < 6; i++) buffer.next()
                        char = String.fromCharCode(charCode, low)
                    }
                    // UTF-8 encode the character
                    const encoded = new TextEncoder().encode(char)
                    bytes.push(...encoded)
                }
            }
            break
        default:
            // Unknown escape sequence - consume it
            buffer.next()
            break
    }
}

export class JsonComment extends JsonEntity<string> {
    /** The comment style: 'line' for //, 'block' for /* * / */
    style: 'line' | 'block' = 'line'

    protected parse(): string {
        this.skipWhitespace()

        if (this.buffer.peek() === BYTE_MAP.colon) {
            this.buffer.next() // consume :
        }

        this.skipWhitespace()

        if (this.buffer.peek() !== BYTE_MAP.slash) {
            return ''
        }

        // Consume opening //  or /*
        this.buffer.next() // consume /
        const second = this.buffer.next()
        const bytes: number[] = []

        if (second === BYTE_MAP.slash) {
            this.style = 'line'
            while (true) {
                const byte = this.buffer.peek()
                if (
                    byte === null ||
                    byte === BYTE_MAP.lineFeed ||
                    byte === BYTE_MAP.carriageReturn
                ) {
                    if (byte === BYTE_MAP.carriageReturn) {
                        this.buffer.next()
                        if (this.buffer.peek() === BYTE_MAP.lineFeed) {
                            this.buffer.next()
                        }
                    } else if (byte === BYTE_MAP.lineFeed) {
                        this.buffer.next()
                    }
                    break
                }
                bytes.push(this.buffer.next())
            }
        } else {
            // asterisk — block comment
            this.style = 'block'
            while (true) {
                const byte = this.buffer.peek()
                if (byte === null) break
                if (
                    byte === BYTE_MAP.asterisk &&
                    this.buffer.peek(1) === BYTE_MAP.slash
                ) {
                    this.buffer.next() // *
                    this.buffer.next() // /
                    break
                }
                bytes.push(this.buffer.next())
            }
        }

        const commentString = byteArrayToString(bytes).trim()

        return commentString
    }

    override get preComments(): Generator<JsonComment> {
        return (function* () {})()
    }

    override get postComments(): Generator<JsonComment> {
        return (function* () {})()
    }
}

export class JsonString<T extends string = string> extends JsonEntity<T> {
    private midString: boolean = false

    /**
     * Parses a JSON string from the buffer.
     *
     * @returns The parsed string value
     */
    protected parse(): T {
        const chunks = this.streamByteArrays(Number.MAX_SAFE_INTEGER)
        return byteArrayToString(chunks.next().value ?? []) as T
    }

    /**
     * Generator that yields the string content as raw byte chunks.
     * Handles escape sequences by converting them to their actual byte values.
     *
     * @param chunkSize - The maximum size of each yielded byte array chunk (defaults to 1024)
     * @yields Uint8Array chunks containing the unescaped string bytes
     */
    *streamBytes(chunkSize: number = 1024): Generator<Uint8Array> {
        for (const bytes of this.streamByteArrays(chunkSize)) {
            yield new Uint8Array(bytes)
        }
    }

    /**
     * Like {@link streamBytes}, yielding the unescaped bytes as plain arrays
     * so callers that decode them need not copy them into a Uint8Array.
     */
    private *streamByteArrays(chunkSize: number): Generator<number[]> {
        // streamBytesAsync restarts this generator mid-string once a chunk has
        // been yielded; from then on a quote is the closing one.
        if (!this.midString && this.buffer.peek() === BYTE_MAP.quotes) {
            this.buffer.next() // consume quotes
        }

        let bytes: number[] = []
        while (true) {
            // peek() is null only at the end of the input. Checking atEof()
            // first could miss the end when peek() reads the last chunk,
            // and next() would then throw EofReachedError.
            const peeked = this.buffer.peek()
            if (peeked === null || peeked === BYTE_MAP.quotes) break
            const byte = this.buffer.next()

            if (byte === BYTE_MAP.backslash) {
                readEscape(this.buffer, bytes)
            } else {
                bytes.push(byte)
            }

            if (bytes.length >= chunkSize) {
                const result = bytes
                bytes = []
                yield result
            }
        }

        if (this.buffer.peek() !== BYTE_MAP.quotes) {
            throw new Error('Unterminated string in JSON input.')
        }
        this.buffer.next() // consume quotes

        // The whole string (including the closing quote) has been read, so
        // containers must not try to consume it a second time.
        this.consumed = true

        if (bytes.length > 0) {
            yield bytes
        }
    }

    /**
     * Async generator that yields the string content as raw byte chunks from a stream.
     * Handles escape sequences by converting them to their actual byte values.
     * Waits for more data from the stream when needed.
     *
     * @param chunkSize - The maximum size of each yielded byte array chunk (defaults to 1024)
     * @yields Uint8Array chunks containing the unescaped string bytes
     */
    async *streamBytesAsync(
        chunkSize: number = 1024,
    ): AsyncGenerator<Uint8Array> {
        while (!this.buffer.atEof()) {
            const stream = this.streamBytes(chunkSize)

            while (true) {
                const next = this.tryParse(() => stream.next())

                if (next === undefined) {
                    await this.buffer.readStreamAsync()
                    break
                }

                if (next.done) {
                    return
                }

                this.midString = true
                yield next.value
            }
        }
    }

    /**
     * Asynchronously reads the string from a stream.
     *
     * Reads through {@link streamBytesAsync}, which resumes mid-string when
     * more input is needed, so a long string split across many chunks is
     * not re-parsed from its opening quote on every refill.
     *
     * @returns A promise that resolves to the parsed string value
     */
    async readAsync(): Promise<T> {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        // Fast path: the whole string is already buffered
        const whole = this.tryParse(() => this.read())
        if (whole !== undefined) {
            return whole
        }

        for await (const _ of this.preCommentsAsync) {
        }

        const chunks: Uint8Array[] = []
        let length = 0
        for await (const chunk of this.streamBytesAsync(
            ASYNC_READ_CHUNK_SIZE,
        )) {
            chunks.push(chunk)
            length += chunk.length
        }

        if (!this.consumed) {
            // The input ended before the string started: let the synchronous
            // parser raise the usual error.
            return this.read()
        }

        const bytes = new Uint8Array(length)
        let offset = 0
        for (const chunk of chunks) {
            bytes.set(chunk, offset)
            offset += chunk.length
        }
        return bytesToString(bytes) as T
    }

    /**
     * Generator that yields the string content as chunks of strings.
     *
     * @param chunkSize - The maximum size of each yielded string chunk (defaults to 1024)
     * @yields Chunks of the string content
     */
    *stream(chunkSize: number = 1024): Generator<string> {
        // A streaming decoder buffers incomplete multi-byte sequences between
        // chunks, so characters split across chunk boundaries decode correctly.
        const decoder = new TextDecoder()
        for (const chunk of this.streamBytes(chunkSize)) {
            const text = decoder.decode(chunk, { stream: true })
            if (text) yield text
        }
        const rest = decoder.decode()
        if (rest) yield rest
    }

    /**
     * Async generator that yields the string content as chunks of strings.
     * @param chunkSize - The maximum size of each yielded string chunk (defaults to 1024)
     * @yields Chunks of the string content
     */
    async *streamAsync(chunkSize: number = 1024): AsyncGenerator<string> {
        const decoder = new TextDecoder()
        for await (const chunk of this.streamBytesAsync(chunkSize)) {
            const text = decoder.decode(chunk, { stream: true })
            if (text) yield text
        }
        const rest = decoder.decode()
        if (rest) yield rest
    }

    /**
     * Returns an iterator for string chunks.
     * Enables use of for...of loops on JsonString.
     * @yields Chunks of the string content
     */
    [Symbol.iterator]() {
        return this.stream()
    }

    /**
     * Returns an async iterator for string chunks.
     * Enables use of for await...of loops on JsonString.
     * @yields Chunks of the string content
     */
    [Symbol.asyncIterator]() {
        return this.streamAsync()
    }
}

/**
 * Represents a JSON number value.
 * Parses numeric data including integers, floats, and scientific notation.
 *
 * @typeParam T - The specific number type (defaults to number)
 */
export class JsonNumber<T extends number = number> extends JsonEntity<T> {
    /**
     * Parses a JSON number from the buffer.
     *
     * @returns The parsed number value
     */
    protected parse(): T {
        const numberBytes: number[] = []

        while (isNumeric(this.buffer.peek())) {
            numberBytes.push(this.buffer.next())
        }

        // Number characters are ASCII
        const result = Number(String.fromCharCode.apply(null, numberBytes))
        return result as T
    }
}

/**
 * Represents a JSON boolean value (true or false).
 *
 * @typeParam T - The specific boolean type (defaults to boolean)
 */
export class JsonBoolean<T extends boolean = boolean> extends JsonEntity<T> {
    /**
     * Parses a JSON boolean from the buffer.
     *
     * @returns The parsed boolean value (true or false)
     */
    protected parse(): T {
        const next = this.buffer.next()

        if (next === BYTE_MAP.t) {
            this.buffer.expect(BYTE_MAP.r) // r
            this.buffer.expect(BYTE_MAP.u) // u
            this.buffer.expect(BYTE_MAP.e) // e
            return true as T
        } else {
            this.buffer.expect(BYTE_MAP.a) // a
            this.buffer.expect(BYTE_MAP.l) // l
            this.buffer.expect(BYTE_MAP.s) // s
            this.buffer.expect(BYTE_MAP.e) // e
            return false as T
        }
    }
}

/**
 * Represents a JSON null value.
 */
export class JsonNull extends JsonEntity<null> {
    /**
     * Parses a JSON null from the buffer.
     *
     * @returns null
     */
    protected parse(): null {
        this.buffer.expect(BYTE_MAP.n) // n
        this.buffer.expect(BYTE_MAP.u) // u
        this.buffer.expect(BYTE_MAP.l) // l
        this.buffer.expect(BYTE_MAP.l) // l
        return null
    }
}

/**
 * Union type representing all JSON primitive entity types.
 */
export type JsonPrimitiveType = JsonString | JsonNumber | JsonBoolean | JsonNull

/**
 * Converts a standard JS primitive type into a json-stream-lite parser type
 *
 * @typeParam T - The expected type of the value
 */
export type JsonValueType<T = any> = T extends string
    ? JsonString<Extract<T, string>>
    : T extends number
      ? JsonNumber<Extract<T, number>>
      : T extends boolean
        ? JsonBoolean<Extract<T, boolean>>
        : T extends null
          ? JsonNull
          : T extends (infer K)[]
            ? JsonArray<K>
            : T extends object
              ? JsonObject<Extract<T, object>>
              :
                    | JsonString
                    | JsonNumber
                    | JsonBoolean
                    | JsonNull
                    | JsonArray
                    | JsonObject

// ─── Direct value reading ────────────────────────────────────────────────────
//
// readValue() and the whole-container parse() methods used to build a
// JsonValue, a typed entity, generators and comment generators for every
// value. These functions read the same bytes in the same order, with the
// same leniencies and errors, but build plain JavaScript values directly.
// Each mirrors the entity method named in its comment; keep them in step.

function skipWhitespaceIn(buffer: ByteBuffer): void {
    while (isWhitespace(buffer.peek())) {
        buffer.next()
    }
}

/** Mirrors JsonEntity.consumeClosing(). */
function consumeClosingIn(buffer: ByteBuffer, close: number): boolean {
    let offset = 0
    while (true) {
        const byte = buffer.peek(offset)

        if (isWhitespace(byte)) {
            offset++
            continue
        }

        if (byte === BYTE_MAP.slash) {
            const next = buffer.peek(offset + 1)
            if (next === BYTE_MAP.slash) {
                // Line comment: runs to the end of the line
                offset += 2
                let b = buffer.peek(offset)
                while (b !== null && b !== BYTE_MAP.lineFeed) {
                    b = buffer.peek(++offset)
                }
                continue
            }
            if (next === BYTE_MAP.asterisk) {
                // Block comment: runs to the closing */
                offset += 2
                while (
                    !(
                        buffer.peek(offset) === BYTE_MAP.asterisk &&
                        buffer.peek(offset + 1) === BYTE_MAP.slash
                    )
                ) {
                    if (buffer.peek(offset) === null) return false
                    offset++
                }
                offset += 2
                continue
            }
        }

        if (byte !== close) {
            return false
        }

        for (let i = 0; i <= offset; i++) {
            buffer.next()
        }
        return true
    }
}

/** Mirrors JsonComment.parse(), discarding the text. */
function skipComment(buffer: ByteBuffer): void {
    skipWhitespaceIn(buffer)
    if (buffer.peek() === BYTE_MAP.colon) buffer.next()
    skipWhitespaceIn(buffer)
    if (buffer.peek() !== BYTE_MAP.slash) return

    buffer.next() // consume /
    const second = buffer.next()
    if (second === BYTE_MAP.slash) {
        while (true) {
            const byte = buffer.peek()
            if (byte === null) break
            if (byte === BYTE_MAP.carriageReturn) {
                buffer.next()
                if (buffer.peek() === BYTE_MAP.lineFeed) buffer.next()
                break
            }
            if (byte === BYTE_MAP.lineFeed) {
                buffer.next()
                break
            }
            buffer.next()
        }
    } else {
        while (true) {
            const byte = buffer.peek()
            if (byte === null) break
            if (
                byte === BYTE_MAP.asterisk &&
                buffer.peek(1) === BYTE_MAP.slash
            ) {
                buffer.next() // *
                buffer.next() // /
                break
            }
            buffer.next()
        }
    }
}

/** Mirrors JsonEntity.getComments() (the preComments read() skips). */
function skipComments(buffer: ByteBuffer): void {
    while (true) {
        skipWhitespaceIn(buffer)
        if (buffer.peek() === BYTE_MAP.colon) buffer.next()
        skipWhitespaceIn(buffer)

        if (buffer.peek() === BYTE_MAP.slash) {
            const next = buffer.peek(1)
            if (next === BYTE_MAP.slash || next === BYTE_MAP.asterisk) {
                skipComment(buffer)
                if (buffer.canCompact()) buffer.compact()
                continue
            }
        }
        return
    }
}

/** Mirrors JsonString.parse() (after its preComments). */
function readStringContent(buffer: ByteBuffer): string {
    if (buffer.peek() === BYTE_MAP.quotes) {
        buffer.next() // consume quotes
    }

    const bytes: number[] = []
    while (true) {
        const peeked = buffer.peek()
        if (peeked === null || peeked === BYTE_MAP.quotes) break
        const byte = buffer.next()
        if (byte === BYTE_MAP.backslash) {
            readEscape(buffer, bytes)
        } else {
            bytes.push(byte)
        }
    }

    if (buffer.peek() !== BYTE_MAP.quotes) {
        throw new Error('Unterminated string in JSON input.')
    }
    buffer.next() // consume quotes

    return byteArrayToString(bytes)
}

/** Mirrors JsonNumber.parse(). */
function readNumber(buffer: ByteBuffer): number {
    const bytes: number[] = []
    while (isNumeric(buffer.peek())) {
        bytes.push(buffer.next())
    }
    // Number characters are ASCII
    return Number(String.fromCharCode.apply(null, bytes))
}

/** Mirrors JsonBoolean.parse(). */
function readBoolean(buffer: ByteBuffer): boolean {
    if (buffer.next() === BYTE_MAP.t) {
        buffer.expect(BYTE_MAP.r)
        buffer.expect(BYTE_MAP.u)
        buffer.expect(BYTE_MAP.e)
        return true
    }
    buffer.expect(BYTE_MAP.a)
    buffer.expect(BYTE_MAP.l)
    buffer.expect(BYTE_MAP.s)
    buffer.expect(BYTE_MAP.e)
    return false
}

/** Mirrors JsonNull.parse(). */
function readNull(buffer: ByteBuffer): null {
    buffer.expect(BYTE_MAP.n)
    buffer.expect(BYTE_MAP.u)
    buffer.expect(BYTE_MAP.l)
    buffer.expect(BYTE_MAP.l)
    return null
}

/**
 * Mirrors JsonValue.readValue() from after its preComments and key: the
 * separator skipping and type dispatch of JsonValue.parse(), then the
 * entity's own read() (its preComments and parse()).
 */
function readDirectValueBody(buffer: ByteBuffer): unknown {
    skipWhitespaceIn(buffer)
    if (buffer.peek() === BYTE_MAP.colon) {
        buffer.next() // consume :
        skipWhitespaceIn(buffer)
    }
    if (buffer.peek() === BYTE_MAP.comma) {
        buffer.next() // consume ,
        skipWhitespaceIn(buffer)
    }

    const next = buffer.peek()
    let value: unknown

    if (next === BYTE_MAP.quotes) {
        skipComments(buffer)
        value = readStringContent(buffer)
    } else if (isNumberStart(next)) {
        skipComments(buffer)
        value = readNumber(buffer)
    } else if (next === BYTE_MAP.t || next === BYTE_MAP.f) {
        skipComments(buffer)
        value = readBoolean(buffer)
    } else if (next === BYTE_MAP.n) {
        skipComments(buffer)
        value = readNull(buffer)
    } else if (next === BYTE_MAP.leftBrace) {
        skipComments(buffer)
        value = readObjectBody(buffer)
    } else if (next === BYTE_MAP.leftSquare) {
        skipComments(buffer)
        value = readArrayBody(buffer)
    } else {
        throw new Error(
            'Unexpected token while parsing JSON value: ' +
                String.fromCharCode(next ?? 0) +
                ` (${next})`,
        )
    }

    if (buffer.canCompact()) buffer.compact()
    return value
}

/** Mirrors a key-less JsonValue's readValue(): preComments, then the body. */
function readDirectValue(buffer: ByteBuffer): unknown {
    skipComments(buffer)
    return readDirectValueBody(buffer)
}

/** Mirrors JsonObject.members() as driven by JsonObject.parse(). */
function readObjectBody(buffer: ByteBuffer): Record<string, unknown> {
    const obj: Record<string, unknown> = {}

    skipWhitespaceIn(buffer)
    if (buffer.peek() === BYTE_MAP.leftBrace) {
        buffer.next() // consume {
    }
    skipWhitespaceIn(buffer)

    if (buffer.peek() === BYTE_MAP.rightBrace) {
        buffer.next() // consume }
        return obj
    }

    while (buffer.peek() !== BYTE_MAP.rightBrace) {
        skipWhitespaceIn(buffer)
        if (buffer.peek() === BYTE_MAP.comma) {
            buffer.next() // consume ,
            skipWhitespaceIn(buffer)
        }

        // A trailing comma (JSONC) or a comment before the closing brace
        if (consumeClosingIn(buffer, BYTE_MAP.rightBrace)) {
            return obj
        }

        if (buffer.peek() === null) {
            throw new Error('Unterminated object in JSON input.')
        }

        // key.read(): its preComments, then the string
        skipComments(buffer)
        const key = readStringContent(buffer)
        if (buffer.canCompact()) buffer.compact()

        // value.readValue(): preComments; the key is already read
        skipComments(buffer)
        setOwnProperty(obj, key, readDirectValueBody(buffer))

        skipWhitespaceIn(buffer)
        if (buffer.peek() === BYTE_MAP.comma) {
            buffer.next() // consume ,
            skipWhitespaceIn(buffer)
        }
    }

    buffer.expect(BYTE_MAP.rightBrace)
    return obj
}

/** Mirrors JsonArray.items() as driven by JsonArray.parse(). */
function readArrayBody(buffer: ByteBuffer): unknown[] {
    const values: unknown[] = []

    skipWhitespaceIn(buffer)
    if (buffer.peek() === BYTE_MAP.leftSquare) {
        buffer.next() // consume [
    }
    skipWhitespaceIn(buffer)

    if (buffer.peek() === BYTE_MAP.rightSquare) {
        buffer.next() // consume ]
        return values
    }

    while (buffer.peek() !== BYTE_MAP.rightSquare) {
        skipWhitespaceIn(buffer)
        if (buffer.peek() === BYTE_MAP.comma) {
            buffer.next() // consume ,
            skipWhitespaceIn(buffer)
        }

        // A trailing comma (JSONC) or a comment before the closing bracket
        if (consumeClosingIn(buffer, BYTE_MAP.rightSquare)) {
            return values
        }

        values.push(readDirectValue(buffer))
        skipWhitespaceIn(buffer)
    }

    buffer.expect(BYTE_MAP.rightSquare)
    return values
}

/**
 * Represents any JSON value (primitive, object, or array).
 * Provides lazy evaluation and type detection for JSON values.
 *
 * @typeParam T - The expected type of the value
 * @typeParam K - The key type for object properties (defaults to string)
 */
export class JsonValue<T = any, K extends string = string> extends JsonEntity<
    JsonValueType<T>
> {
    private key?: JsonString<K>
    private value?: JsonValueType<T>
    public hasReadValue: boolean = false

    /**
     * Creates a new JsonValue entity.
     *
     * @param buffer - Optional ByteBuffer or ByteStream to read from
     * @param key - Optional key associated with this value (for object members)
     */
    constructor(buffer?: ByteBuffer | ByteStream, key?: JsonString<K>) {
        super(buffer)
        this.key = key
    }

    /**
     * Parses the value, determining its type and creating the appropriate entity.
     *
     * @returns The parsed JSON entity (primitive, object, or array)
     */
    protected parse(): JsonValueType<T> {
        this.key?.consume()

        this.skipWhitespace()
        if (this.buffer.peek() === BYTE_MAP.colon) {
            this.buffer.next() // consume :
            this.skipWhitespace()
        }

        if (this.buffer.peek() === BYTE_MAP.comma) {
            this.buffer.next() // consume ,
            this.skipWhitespace()
        }

        const next = this.buffer.peek()

        if (next === BYTE_MAP.quotes) {
            return new JsonString(this.buffer) as JsonValueType<T>
        } else if (isNumberStart(next)) {
            return new JsonNumber(this.buffer) as JsonValueType<T>
        } else if (next === BYTE_MAP.t || next === BYTE_MAP.f) {
            return new JsonBoolean(this.buffer) as JsonValueType<T>
        } else if (next === BYTE_MAP.n) {
            return new JsonNull(this.buffer) as JsonValueType<T>
        } else if (next === BYTE_MAP.leftBrace) {
            return new JsonObject<any>(this.buffer) as JsonValueType<T>
        } else if (next === BYTE_MAP.leftSquare) {
            return new JsonArray<any>(this.buffer) as JsonValueType<T>
        } else {
            throw new Error(
                'Unexpected token while parsing JSON value: ' +
                    String.fromCharCode(next ?? 0) +
                    ` (${next})`,
            )
        }
    }

    /**
     * Reads the value entity without reading its contents.
     * Allows for lazy evaluation of the actual value.
     *
     * @returns The JSON entity representing this value
     */
    read(): JsonValueType<T> {
        if (this.value) {
            return this.value
        }

        this.value = super.read()
        this.consumed = false
        this.hasReadValue = true
        return this.value
    }

    /**
     * Reads and fully evaluates the value.
     *
     * @returns The actual JavaScript value (string, number, boolean, null, object, or array)
     */
    readValue(): T {
        if (this.value || this.consumed) {
            const value = this.read()
            return value.read() as T
        }

        // Read the whole value directly, without entity objects. Same steps
        // as read() followed by the entity's read().
        skipComments(this.buffer)
        this.key?.consume()
        const result = readDirectValueBody(this.buffer) as T
        this.consumed = true
        this.hasReadValue = true
        return result
    }

    /**
     * Asynchronously reads and fully evaluates the value.
     *
     * @returns A promise that resolves to the actual JavaScript value
     */
    async readValueAsync(): Promise<T> {
        // Fast path: the whole value is already buffered. Skipped when a key
        // is still unread, as a failed attempt would leave it marked read.
        if (!this.value && !this.consumed && (!this.key || this.key.consumed)) {
            const direct = this.tryParse(() => ({ value: this.readValue() }))
            if (direct !== undefined) return direct.value
        }

        const value = await this.readAsync()
        return (await value.readAsync()) as T
    }

    /**
     * Asynchronously reads the value entity from a stream.
     *
     * @returns A promise that resolves to the JSON entity representing this value
     */
    async readAsync(): Promise<JsonValueType<T>> {
        if (this.value) {
            return this.value
        }

        this.value = await super.readAsync()
        this.consumed = false
        return this.value
    }

    /**
     * Consumes the value, ensuring it is fully read.
     */
    consume(): void {
        if (this.value && !this.value.consumed) {
            this.value.consume()
        } else {
            super.consume()
            this.value?.consume()
        }
        this.consumed = true
    }

    /**
     * Asynchronously consumes the value, ensuring it is fully read.
     */
    async consumeAsync(): Promise<void> {
        if (this.value && !this.value.consumed) {
            await this.value.consumeAsync()
        } else {
            await super.consumeAsync()
            await this.value?.consumeAsync()
        }

        this.consumed = true
    }
}

/**
 * Type representing the members of a JSON object as key-value pairs.
 * Each member consists of a key of type K and a value of type T[K].
 */
export type JsonObjectMember<T extends object> = {
    [K in keyof T]: {
        key: JsonString<Extract<K, string>>
        value: JsonValue<T[K]>
    }
}[keyof T]

/**
 * Represents a JSON object.
 * Provides streaming access to object members (key-value pairs).
 *
 * @typeParam T - The expected type of the object
 */
export class JsonObject<T extends object = any> extends JsonEntity<T> {
    /**
     * Generator that yields object members as key-value pairs.
     * Allows for streaming/incremental processing of large objects.
     *
     * @yields Object containing the key and value entities for each member
     */
    *members(): Generator<JsonObjectMember<T>> {
        this.skipWhitespace()

        if (this.buffer.peek() === BYTE_MAP.leftBrace) {
            this.buffer.next() // consume {
        }

        this.skipWhitespace()

        if (this.buffer.peek() === BYTE_MAP.rightBrace) {
            this.buffer.next() // consume }
            // Mark it read, or a container consuming this value reads past it
            this.consumed = true
            return []
        }

        while (this.buffer.peek() !== BYTE_MAP.rightBrace) {
            this.skipWhitespace()

            if (this.buffer.peek() === BYTE_MAP.comma) {
                this.buffer.next() // consume ,
                this.skipWhitespace()
            }

            // A trailing comma (JSONC) or a comment before the closing brace
            if (this.consumeClosing(BYTE_MAP.rightBrace)) {
                this.consumed = true
                return
            }

            if (this.buffer.peek() === null) {
                throw new Error('Unterminated object in JSON input.')
            }

            const key = new JsonString<any>(this.buffer)
            const value = new JsonValue<any>(this.buffer, key)

            yield { key, value }

            key.consume()
            value.consume()

            this.skipWhitespace()

            if (this.buffer.peek() === BYTE_MAP.comma) {
                this.buffer.next() // consume ,
                this.skipWhitespace()
            }
        }

        this.buffer.expect(BYTE_MAP.rightBrace)
        this.consumed = true
    }

    /**
     * Async generator that yields object members from a stream.
     * Allows for asynchronous streaming/incremental processing.
     *
     * @yields Object containing the key and value entities for each member
     */
    async *membersAsync(): AsyncGenerator<JsonObjectMember<T>> {
        while (!this.buffer.atEof()) {
            const memberGen = this.members()
            let currentMember: IteratorResult<JsonObjectMember<T>> | undefined =
                undefined

            while (true) {
                currentMember = this.tryParse(() => memberGen.next())
                if (currentMember === undefined) {
                    break // Need more data
                }
                if (currentMember.done) {
                    return // No more members
                }
                yield currentMember.value

                // Make sure to consume the key and value asynchronously
                await currentMember.value.key.consumeAsync()
                await currentMember.value.value.consumeAsync()
            }

            await this.buffer.readStreamAsync()
        }
    }

    /**
     * Asynchronously reads the whole object from a stream.
     *
     * Reads member by member through {@link membersAsync}, so when more
     * input is needed only the current member is parsed again, not the
     * whole object.
     *
     * @returns A promise that resolves to the parsed object
     */
    async readAsync(): Promise<T> {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        for await (const _ of this.preCommentsAsync) {
        }

        const obj: any = {}
        let members = this.members()

        while (true) {
            // Fast path: read a whole member synchronously if it is buffered
            const member = this.tryParse(() => {
                const next = members.next()
                if (next.done) return END
                return {
                    key: next.value.key.read(),
                    value: next.value.value.readValue(),
                }
            })

            if (member === END) break
            if (member !== undefined) {
                setOwnProperty(obj, member.key, member.value)
                continue
            }

            // Not buffered yet: restart at this member and read it
            // incrementally, so only the unfinished part waits for input.
            members = this.members()
            const next = await this.nextAsync(members, () => {
                members = this.members()
                return members
            })
            if (next.done) break

            const keyString = await next.value.key.readAsync()
            setOwnProperty(
                obj,
                keyString,
                await next.value.value.readValueAsync(),
            )
        }

        this.consumed = true
        return obj
    }

    /**
     * Returns an iterator for object members.
     * Enables use of for...of loops on JsonObject.
     */
    [Symbol.iterator]() {
        return this.members()
    }

    /**
     * Returns an async iterator for object members.
     * Enables use of for await...of loops on JsonObject.
     */
    [Symbol.asyncIterator]() {
        return this.membersAsync()
    }

    /**
     * Parses the entire object into a JavaScript object.
     *
     * @returns The parsed object
     */
    protected parse(): T {
        return readObjectBody(this.buffer) as T
    }
}

/**
 * Represents a JSON array.
 * Provides streaming access to array items.
 *
 * @typeParam T - The expected type of array elements
 */
export class JsonArray<T = any> extends JsonEntity<T[]> {
    /**
     * Generator that yields array items.
     * Allows for streaming/incremental processing of large arrays.
     *
     * @yields Each item entity in the array
     */
    *items(): Generator<JsonValue<T>> {
        this.skipWhitespace()
        if (this.buffer.peek() === BYTE_MAP.leftSquare) {
            this.buffer.next() // consume [
        }
        this.skipWhitespace()

        if (this.buffer.peek() === BYTE_MAP.rightSquare) {
            this.buffer.next() // consume ]
            // Mark it read, or a container consuming this value reads past it
            this.consumed = true
            return []
        }

        while (this.buffer.peek() !== BYTE_MAP.rightSquare) {
            this.skipWhitespace()
            if (this.buffer.peek() === BYTE_MAP.comma) {
                this.buffer.next() // consume ,
                this.skipWhitespace()
            }

            // A trailing comma (JSONC) or a comment before the closing bracket
            if (this.consumeClosing(BYTE_MAP.rightSquare)) {
                this.consumed = true
                return
            }

            const valueObject = new JsonValue<T>(this.buffer)
            yield valueObject

            valueObject.consume()
            this.skipWhitespace()
        }

        this.buffer.expect(BYTE_MAP.rightSquare)
        this.consumed = true
    }

    /**
     * Async generator that yields array items from a stream.
     * Allows for asynchronous streaming/incremental processing.
     *
     * @yields Each item entity in the array
     */
    async *itemsAsync(): AsyncGenerator<JsonValue<T>> {
        while (!this.buffer.atEof()) {
            const itemGen = this.items()
            let currentItem: IteratorResult<JsonValue<T>> | undefined =
                undefined

            while (true) {
                currentItem = this.tryParse(() => itemGen.next())

                if (currentItem === undefined) {
                    break // Need more data
                }
                if (currentItem.done) {
                    return // No more items
                }
                yield currentItem.value

                await currentItem.value.consumeAsync()
            }

            await this.buffer.readStreamAsync()
        }
    }

    /**
     * Asynchronously reads the whole array from a stream.
     *
     * Reads item by item through {@link itemsAsync}, so when more input is
     * needed only the current item is parsed again, not the whole array.
     *
     * @returns A promise that resolves to the parsed array
     */
    async readAsync(): Promise<T[]> {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        for await (const _ of this.preCommentsAsync) {
        }

        const values: T[] = []
        let items = this.items()

        while (true) {
            // Fast path: read a whole item synchronously if it is buffered
            const item = this.tryParse(() => {
                const next = items.next()
                return next.done ? END : { value: next.value.readValue() }
            })

            if (item === END) break
            if (item !== undefined) {
                values.push(item.value as T)
                continue
            }

            // Not buffered yet: restart at this item and read it
            // incrementally, so only the unfinished part waits for input.
            items = this.items()
            const next = await this.nextAsync(items, () => {
                items = this.items()
                return items
            })
            if (next.done) break

            values.push((await next.value.readValueAsync()) as T)
        }

        this.consumed = true
        return values
    }

    /**
     * Returns an iterator for array items.
     * Enables use of for...of loops on JsonArray.
     */
    [Symbol.iterator]() {
        return this.items()
    }

    /**
     * Returns an async iterator for array items.
     * Enables use of for await...of loops on JsonArray.
     */
    [Symbol.asyncIterator]() {
        return this.itemsAsync()
    }

    /**
     * Parses the entire array into a JavaScript array.
     *
     * @returns The parsed array
     */
    protected parse(): T[] {
        return readArrayBody(this.buffer) as T[]
    }
}

/**
 * Represents a JSON Lines (JSONL / NDJSON) document: a sequence of JSON values
 * separated by newlines. Provides streaming access to each line's value.
 *
 * @typeParam T - The expected type of each line's value
 */
export class JsonLines<T = any> extends JsonEntity<T[]> {
    private valuesRead: number = 0

    /**
     * When false (default), blank lines are silently ignored and several
     * values may share a line. When true, the input must follow the JSON Lines
     * format exactly: one value per line, no blank lines, and nothing after the
     * final line terminator. Violations throw an Error.
     */
    strict: boolean = false;

    /**
     * Generator that yields one JsonValue per line. Blank lines are skipped
     * unless `strict` is set.
     *
     * @yields Each value entity in the document
     */
    *items(): Generator<JsonValue<T>> {
        while (true) {
            let newlines = 0
            while (isWhitespace(this.buffer.peek())) {
                if (this.buffer.next() === BYTE_MAP.lineFeed) newlines++
            }

            const atEnd = this.buffer.peek() === null

            if (this.strict) {
                // Exactly one terminator between values, none before the
                // first, and at most one after the last.
                const expected = this.valuesRead === 0 ? 0 : 1
                if (newlines > expected) {
                    throw new Error(
                        `Blank line in JSON Lines input after value ${this.valuesRead}.`,
                    )
                }
                if (!atEnd && newlines < expected) {
                    throw new Error(
                        `Multiple values on one line in JSON Lines input after value ${this.valuesRead}.`,
                    )
                }
            }

            if (atEnd) {
                this.consumed = true
                return
            }

            const valueObject = new JsonValue<T>(this.buffer)
            yield valueObject

            valueObject.consume()
            this.valuesRead++
        }
    }

    /**
     * Async generator that yields one JsonValue per line from a stream.
     *
     * @yields Each value entity in the document
     */
    async *itemsAsync(): AsyncGenerator<JsonValue<T>> {
        while (!this.buffer.atEof()) {
            const itemGen = this.items()

            while (true) {
                const current = this.tryParse(() => itemGen.next())

                if (current === undefined) {
                    break // Need more data
                }
                if (current.done) {
                    return // No more lines
                }
                yield current.value

                await current.value.consumeAsync()
            }

            await this.buffer.readStreamAsync()
        }
    }

    /**
     * Enables use of for...of loops on JsonLines.
     */
    [Symbol.iterator]() {
        return this.items()
    }

    /**
     * Enables use of for await...of loops on JsonLines.
     */
    [Symbol.asyncIterator]() {
        return this.itemsAsync()
    }

    /**
     * Parses the entire document into an array of values.
     *
     * @returns The parsed values, one per line
     */
    protected parse(): T[] {
        const values: T[] = []

        for (const value of this) {
            values.push(value.readValue() as T)
        }

        return values
    }

    /**
     * Serializes values as JSON Lines (JSONL / NDJSON) using json-stream-lite.
     * See `jsonLinesStringify` for more details.
     * @param indent - Ignored: JSON Lines output is never indented
     * @returns A generator yielding JSON Lines string chunks
     */
    static stringify(
        values: Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): Generator<string> {
        return jsonLinesStringify(values, replacer, options)
    }

    /**
     * Serializes values as JSON Lines as Uint8Array byte chunks using json-stream-lite.
     * See `jsonLinesStringifyBytes` for more details.
     * @param indent - Ignored: JSON Lines output is never indented
     * @returns A generator yielding JSON Lines byte chunks
     */
    static stringifyBytes(
        values: Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): Generator<Uint8Array> {
        return jsonLinesStringifyBytes(values, replacer, options)
    }

    /**
     * Asynchronously serializes values as JSON Lines using json-stream-lite.
     * See `jsonLinesStringifyAsync` for more details.
     * @param indent - Ignored: JSON Lines output is never indented
     * @returns An async generator yielding JSON Lines string chunks
     * */
    static stringifyAsync(
        values: AsyncIterable<unknown> | Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): AsyncGenerator<string> {
        return jsonLinesStringifyAsync(values, replacer, options)
    }

    /**
     * Asynchronously serializes values as JSON Lines as Uint8Array byte chunks using json-stream-lite.
     * See `jsonLinesStringifyBytesAsync` for more details.
     * @param indent - Ignored: JSON Lines output is never indented
     * @returns An async generator yielding JSON Lines byte chunks
     * */
    static stringifyBytesAsync(
        values: AsyncIterable<unknown> | Iterable<unknown>,
        replacer?: any,
        indent: number = 0,
        options?: JsonStreamStringifyOptions,
    ): AsyncGenerator<Uint8Array> {
        return jsonLinesStringifyBytesAsync(values, replacer, options)
    }

    /**
     * Asynchronously reads the entire document into an array of values.
     *
     * Reads line by line: a value that is fully buffered is read
     * synchronously, one that is not is read incrementally, so a refill
     * re-parses at most the unfinished value and the buffer stays near
     * `maxBufferSize`. Retrying the whole document instead would re-run the
     * strict-mode checks with a stale line count.
     *
     * @returns The parsed values, one per line
     */
    async readAsync(): Promise<T[]> {
        if (this.consumed) {
            throw new Error('JSON entity has already been consumed.')
        }

        // Unlike JsonArray, leading whitespace is left to items(): skipping
        // it here would hide a blank first line from strict mode.
        const values: T[] = []
        let items = this.items()

        while (true) {
            // Fast path: read a whole value synchronously if it is buffered
            const item = this.tryParse(() => {
                const next = items.next()
                return next.done ? END : { value: next.value.readValue() }
            })

            if (item === END) break
            if (item !== undefined) {
                values.push(item.value as T)
                continue
            }

            // Not buffered yet: restart at this value and read it
            // incrementally, so only the unfinished part waits for input.
            items = this.items()
            const next = await this.nextAsync(items, () => {
                items = this.items()
                return items
            })
            if (next.done) break

            values.push((await next.value.readValueAsync()) as T)
        }

        this.consumed = true
        return values
    }

    /**
     * Reads the entire document into an array of values.
     *
     * @returns The parsed values, one per line
     */
    read(): T[] {
        if (this.strict && this.valuesRead === 0) {
            // The base read() skips leading whitespace, which would hide a
            // blank first line from items().
            let ahead = 0
            let byte = this.buffer.peek(ahead)
            while (isWhitespace(byte)) {
                if (byte === BYTE_MAP.lineFeed) {
                    throw new Error(
                        'Blank line in JSON Lines input after value 0.',
                    )
                }
                byte = this.buffer.peek(++ahead)
            }
        }

        return super.read()
    }
}

/**
 * Parser that flattens nested JSON structures into key-value pairs.
 * Useful for extracting specific values from complex JSON without parsing the entire structure.
 */
export class JsonKeyValueParser extends JsonEntity<
    Generator<JsonKeyValuePair>
> {
    private container: JsonObject | JsonArray | JsonValue
    private parentKey?: string

    /**
     * Creates a new key-value parser.
     *
     * @param buffer - Optional ByteBuffer or ByteStream to read from
     * @param container - The JSON container to parse (object, array, or value)
     * @param parentKey - The parent key for nested structures (used for dot notation)
     */
    constructor(
        buffer?: ByteBuffer | ByteStream,
        container?: JsonObject | JsonArray | JsonValue,
        parentKey?: string,
    ) {
        super(buffer)
        this.container = container ?? new JsonValue(this.buffer)
        this.parentKey = parentKey
    }

    /**
     * Generator that yields key-value pairs from the JSON structure.
     * Flattens nested objects and arrays using dot notation and array indices.
     *
     * @yields Key-value pairs as [key, value] tuples
     */
    *parse(): Generator<JsonKeyValuePair> {
        if (this.container instanceof JsonObject) {
            for (const { key: keyEntity, value: valueEntity } of this
                .container) {
                const key = keyEntity.read()
                const value = valueEntity.read()

                const finalKey = this.parentKey
                    ? `${this.parentKey}.${key}`
                    : key

                if (value instanceof JsonArray || value instanceof JsonObject) {
                    yield* new JsonKeyValueParser(
                        this.buffer,
                        value,
                        finalKey,
                    ).parse()
                } else {
                    yield [finalKey, value.read()]
                }
            }
        } else if (this.container instanceof JsonArray) {
            let index = 0

            for (const valueEntity of this.container) {
                const value = valueEntity.read()
                const finalKey = this.parentKey
                    ? `${this.parentKey}[${index}]`
                    : `[${index}]`

                if (value instanceof JsonArray || value instanceof JsonObject) {
                    yield* new JsonKeyValueParser(
                        this.buffer,
                        value,
                        finalKey,
                    ).parse()
                } else {
                    yield [finalKey, value.read()]
                }
                index++
            }
        } else if (this.container instanceof JsonValue) {
            const value = this.container.read()

            if (
                !(value instanceof JsonArray) &&
                !(value instanceof JsonObject)
            ) {
                throw new Error(
                    `JsonValue does not contain a composite type. ${value.entityType} found.`,
                )
            }

            yield* new JsonKeyValueParser(
                this.buffer,
                value,
                this.parentKey,
            ).parse()
        }
    }

    /**
     * Async generator that yields key-value pairs from a stream.
     *
     * Walks the structure with the containers' async iterators
     * (`membersAsync()` / `itemsAsync()`), which wait for more input in the
     * middle of a member without losing their place. Restarting `parse()`
     * after a refill would resume at the top-level container while the
     * buffer is inside a nested one.
     *
     * @yields Key-value pairs as [key, value] tuples
     */
    async *parseAsync(): AsyncGenerator<JsonKeyValuePair> {
        yield* this.pairsAsync(this.container, this.parentKey)
    }

    /**
     * Yields the key-value pairs of `container`, prefixing keys with
     * `parentKey`.
     *
     * Each member is first read synchronously, if it is fully buffered;
     * only one that is not is walked asynchronously (recursing into it), so
     * a refill re-reads at most the unfinished member.
     */
    private async *pairsAsync(
        container: JsonObject | JsonArray | JsonValue,
        parentKey: string | undefined,
    ): AsyncGenerator<JsonKeyValuePair> {
        if (container instanceof JsonObject) {
            const keyFor = (key: string) =>
                parentKey ? `${parentKey}.${key}` : key
            let members = container.members()

            while (true) {
                // Fast path: the whole member is buffered
                const member = this.tryParse(() => {
                    const next = members.next()
                    if (next.done) return END
                    const key = keyFor(next.value.key.read())
                    return this.syncPairs(next.value.value.read(), key)
                })

                if (member === END) break
                if (member !== undefined) {
                    yield* member
                    continue
                }

                // Not buffered yet: restart at this member, read it
                // incrementally
                const restart = () => (members = container.members())
                const next = await this.nextAsync(restart(), restart)
                if (next.done) break

                const key = keyFor(await next.value.key.readAsync())
                const value = await next.value.value.readAsync()
                yield* this.valuePairsAsync(value, key)
            }
        } else if (container instanceof JsonArray) {
            const keyFor = (index: number) =>
                parentKey ? `${parentKey}[${index}]` : `[${index}]`
            let items = container.items()
            let index = 0

            while (true) {
                // Fast path: the whole item is buffered
                const item = this.tryParse(() => {
                    const next = items.next()
                    if (next.done) return END
                    return this.syncPairs(next.value.read(), keyFor(index))
                })

                if (item === END) break
                if (item !== undefined) {
                    yield* item
                    index++
                    continue
                }

                // Not buffered yet: restart at this item, read it
                // incrementally
                const restart = () => (items = container.items())
                const next = await this.nextAsync(restart(), restart)
                if (next.done) break

                const value = await next.value.readAsync()
                yield* this.valuePairsAsync(value, keyFor(index))
                index++
            }
        } else {
            const value = await container.readAsync()

            if (
                !(value instanceof JsonArray) &&
                !(value instanceof JsonObject)
            ) {
                throw new Error(
                    `JsonValue does not contain a composite type. ${value.entityType} found.`,
                )
            }

            yield* this.pairsAsync(value, parentKey)
        }
    }

    /** All pairs of an already-detected value, read synchronously. */
    private syncPairs(
        value: JsonValueType<unknown>,
        key: string,
    ): JsonKeyValuePair[] {
        if (value instanceof JsonArray || value instanceof JsonObject) {
            return [...new JsonKeyValueParser(this.buffer, value, key).parse()]
        }
        return [[key, value.read() as JsonPrimitive]]
    }

    /** Yields one pair for a primitive, or the pairs of a nested container. */
    private async *valuePairsAsync(
        value: JsonValueType<unknown>,
        key: string,
    ): AsyncGenerator<JsonKeyValuePair> {
        if (value instanceof JsonArray || value instanceof JsonObject) {
            yield* this.pairsAsync(value, key)
        } else {
            yield [key, (await value.readAsync()) as JsonPrimitive]
        }
    }

    /**
     * Returns an iterator for key-value pairs.
     * Enables use of for...of loops on JsonKeyValueParser.
     */
    [Symbol.iterator]() {
        return this.parse()
    }

    /**
     * Returns an async iterator for key-value pairs.
     * Enables use of for await...of loops on JsonKeyValueParser.
     */
    [Symbol.asyncIterator]() {
        return this.parseAsync()
    }
}
