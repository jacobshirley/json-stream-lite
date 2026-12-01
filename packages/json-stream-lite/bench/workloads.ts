/**
 * Benchmark workloads shared by the benchmark script (`pnpm bench`) and the
 * scaling test (test/unit/scaling.test.ts).
 *
 * Besides time, each run measures how much work the parser did relative to
 * the input size, by counting ByteBuffer activity:
 *
 * - `parseRatio`: bytes consumed with `next()` per input byte. A parser that
 *   reads its input once has a ratio near 1; one that re-parses after every
 *   refill grows with the input size.
 * - `copyRatio`: bytes copied by `compact()` per input byte. Compacting too
 *   often copies the unread part of the buffer again and again.
 * - `peakBuffer`: the largest buffer seen after a refill, in bytes. Streaming
 *   reads should keep this near `maxBufferSize`, not grow with the input.
 *
 * These counts are deterministic, so tests can assert on them without timing.
 * Only the standard library and the package's own source are used, so this
 * module runs in Node and in the browser.
 */
import {
    JsonArray,
    JsonKeyValueParser,
    JsonLines,
    JsonObject,
    JsonValue,
    jsonLinesStringify,
    jsonStreamStringify,
} from '../src/index.js'
import { ByteBuffer } from '../src/byte-buffer.js'

const encoder = new TextEncoder()

export type Counters = {
    /** Bytes consumed through ByteBuffer.next() */
    consumed: number
    /** Bytes copied by ByteBuffer.compact() */
    copied: number
    /** ByteBuffer.readStreamAsync() calls */
    refills: number
    /** Largest ByteBuffer length seen after a refill or feed */
    peakBuffer: number
}

export type RunResult = Counters & {
    /** Wall-clock time in milliseconds */
    ms: number
    /** Input (or output, for stringify) size in bytes */
    bytes: number
    /** Items read or written, as a sanity check */
    items: number
}

let counters: Counters | undefined

/**
 * Wraps the ByteBuffer methods that do the work, counting into the active
 * counters. Returns a function that removes the wrappers.
 */
export function instrumentByteBuffer(): () => void {
    const proto = ByteBuffer.prototype
    const { next, compact, readStreamAsync, feed } = proto

    proto.next = function (this: ByteBuffer) {
        if (counters) counters.consumed++
        return next.call(this)
    }
    proto.compact = function (this: ByteBuffer) {
        if (counters && !this.locked && this.bufferIndex > 0) {
            counters.copied += this.length - this.bufferIndex
        }
        return compact.call(this)
    }
    proto.readStreamAsync = async function (this: ByteBuffer) {
        await readStreamAsync.call(this)
        if (counters) {
            counters.refills++
            counters.peakBuffer = Math.max(counters.peakBuffer, this.length)
        }
    }
    proto.feed = function (this: ByteBuffer, ...input) {
        feed.apply(this, input)
        if (counters) {
            counters.peakBuffer = Math.max(counters.peakBuffer, this.length)
        }
    }

    return () => {
        Object.assign(proto, { next, compact, readStreamAsync, feed })
    }
}

/** How the input is delivered */
export type Delivery =
    | { kind: 'string' }
    | { kind: 'chunks'; chunkSize: number }

export function deliveryLabel(delivery: Delivery): string {
    if (delivery.kind === 'string') return 'string'
    if (delivery.chunkSize >= 1 << 30) return 'one chunk'
    return delivery.chunkSize >= 1024
        ? `${delivery.chunkSize / 1024} KB chunks`
        : `${delivery.chunkSize} B chunks`
}

/** Splits bytes into chunks up front, so timing excludes encoding */
function splitBytes(bytes: Uint8Array, chunkSize: number): Uint8Array[] {
    const chunks: Uint8Array[] = []
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(bytes.subarray(i, i + chunkSize))
    }
    return chunks
}

async function* fromChunks(chunks: Uint8Array[]) {
    yield* chunks
}

// ─── Inputs ──────────────────────────────────────────────────────────────────

/** Builds roughly `size` bytes of JSON from repeated items */
function repeat(size: number, item: (i: number) => string, sep: string) {
    const parts: string[] = []
    let length = 0
    for (let i = 0; length < size; i++) {
        const part = item(i)
        parts.push(part)
        length += part.length + sep.length
    }
    return parts
}

const record = (i: number) =>
    `{"id":${i},"name":"item ${i}","tags":["a","b"],"score":${i / 4},"ok":true}`

export const inputs = {
    /** A top-level array of small objects */
    array: (size: number) => `[${repeat(size, record, ',').join(',')}]`,
    /** A top-level object with one member per record */
    object: (size: number) =>
        `{${repeat(size, (i) => `"k${i}":${record(i)}`, ',').join(',')}}`,
    /** One long string with some escapes */
    string: (size: number) =>
        JSON.stringify('lorem ipsum "quoted" é\n'.repeat(Math.ceil(size / 24))),
    /** JSON Lines: one record per line */
    lines: (size: number) => repeat(size, record, '\n').join('\n') + '\n',
}

export type InputName = keyof typeof inputs

// ─── Workloads ───────────────────────────────────────────────────────────────

export type Workload = {
    /** Short name, e.g. "array: readValueAsync" */
    name: string
    input: InputName
    deliveries: Delivery[]
    /** Runs the workload, returning the number of items read */
    run: (source: string | AsyncIterable<Uint8Array>) => Promise<number>
}

/** Chunk sizes for async workloads: one chunk, network-sized, small */
const asyncDeliveries: Delivery[] = [
    { kind: 'chunks', chunkSize: 1 << 30 },
    { kind: 'chunks', chunkSize: 64 * 1024 },
    { kind: 'chunks', chunkSize: 128 },
]

const length = (value: unknown) =>
    Array.isArray(value)
        ? value.length
        : typeof value === 'string'
          ? 1
          : Object.keys(value as object).length

export const workloads: Workload[] = [
    {
        name: 'array: readValue (sync)',
        input: 'array',
        deliveries: [{ kind: 'string' }],
        run: async (source) =>
            length(new JsonValue(source as string).readValue()),
    },
    {
        name: 'array: readValueAsync',
        input: 'array',
        deliveries: asyncDeliveries,
        run: async (source) =>
            length(await new JsonValue(source).readValueAsync()),
    },
    {
        name: 'array: itemsAsync',
        input: 'array',
        deliveries: asyncDeliveries,
        run: async (source) => {
            let count = 0
            for await (const item of new JsonArray(source)) {
                await item.readValueAsync()
                count++
            }
            return count
        },
    },
    {
        name: 'object: readValue (sync)',
        input: 'object',
        deliveries: [{ kind: 'string' }],
        run: async (source) =>
            length(new JsonValue(source as string).readValue()),
    },
    {
        name: 'object: readValueAsync',
        input: 'object',
        deliveries: asyncDeliveries,
        run: async (source) =>
            length(await new JsonValue(source).readValueAsync()),
    },
    {
        name: 'object: membersAsync',
        input: 'object',
        deliveries: asyncDeliveries,
        run: async (source) => {
            let count = 0
            for await (const { key, value } of new JsonObject(source)) {
                await key.readAsync()
                await value.readValueAsync()
                count++
            }
            return count
        },
    },
    {
        name: 'string: readValueAsync',
        input: 'string',
        deliveries: asyncDeliveries,
        run: async (source) =>
            length(await new JsonValue(source).readValueAsync()),
    },
    {
        name: 'lines: readAsync',
        input: 'lines',
        deliveries: asyncDeliveries,
        run: async (source) => (await new JsonLines(source).readAsync()).length,
    },
    {
        name: 'array: key-value parseAsync',
        input: 'array',
        deliveries: asyncDeliveries.slice(1),
        run: async (source) => {
            let count = 0
            for await (const _ of new JsonKeyValueParser(source).parseAsync()) {
                count++
            }
            return count
        },
    },
]

/** Runs one workload once, measuring time and ByteBuffer work */
export async function runWorkload(
    workload: Workload,
    text: string,
    delivery: Delivery,
): Promise<RunResult> {
    const bytes = encoder.encode(text)
    const source =
        delivery.kind === 'string'
            ? text
            : fromChunks(splitBytes(bytes, delivery.chunkSize))

    counters = { consumed: 0, copied: 0, refills: 0, peakBuffer: 0 }
    const start = performance.now()
    try {
        const items = await workload.run(source)
        const ms = performance.now() - start
        return { ...counters, ms, bytes: bytes.length, items }
    } finally {
        counters = undefined
    }
}

// ─── Stringify ───────────────────────────────────────────────────────────────

export type StringifyWorkload = {
    name: string
    /** Builds a value whose JSON output is roughly `size` bytes */
    build: (size: number) => unknown
    /** Writes the value, returning the output length in characters */
    run: (value: unknown) => number
}

const records = (size: number) =>
    JSON.parse(inputs.array(size)) as Record<string, unknown>[]

export const stringifyWorkloads: StringifyWorkload[] = [
    {
        name: 'stringify: array',
        build: records,
        run: (value) => {
            let n = 0
            for (const chunk of jsonStreamStringify(value)) n += chunk.length
            return n
        },
    },
    {
        name: 'stringify: array, indent 2',
        build: records,
        run: (value) => {
            let n = 0
            for (const chunk of jsonStreamStringify(value, null, 2)) {
                n += chunk.length
            }
            return n
        },
    },
    {
        name: 'stringify: JSON Lines',
        build: records,
        run: (value) => {
            let n = 0
            for (const chunk of jsonLinesStringify(value as unknown[])) {
                n += chunk.length
            }
            return n
        },
    },
]

/** Runs one stringify workload once */
export function runStringify(
    workload: StringifyWorkload,
    value: unknown,
): { ms: number; bytes: number } {
    const start = performance.now()
    const bytes = workload.run(value)
    return { ms: performance.now() - start, bytes }
}
