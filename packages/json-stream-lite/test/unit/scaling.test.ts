import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
    deliveryLabel,
    inputs,
    instrumentByteBuffer,
    runWorkload,
    workloads,
    type InputName,
} from '../../bench/workloads.js'

/**
 * Guards against work that grows faster than the input, using the same
 * workloads as `pnpm bench`. The checks count ByteBuffer activity rather
 * than timing, so they are deterministic:
 *
 * - parse×: bytes consumed per input byte. Structured input is read once
 *   (1.00); a long string may re-read part of one chunk (~1.3). Retrying the
 *   whole document after each refill, as readAsync() once did, gave 2.4–2.8
 *   at this size even with geometric refills, and hundreds without them.
 * - copy×: bytes copied by compaction per input byte. Compacting once the
 *   consumed part is at least half the buffer copies at most what was
 *   consumed (< 1); compacting every maxBufferSize bytes gave 2.07 here and
 *   grows with the input size.
 * - peak buffer: streamed input must not be held in the buffer whole.
 */

// Several times the default 100 KB buffer, so reads need refills mid-document
const SIZE = 512 * 1024

/** Known failures, each tracked separately */
const knownFailures = new Set([
    // JsonKeyValueParser.parseAsync() throws on nested input once a refill is
    // needed mid-document (also in v1.3.2)
    'array: key-value parseAsync',
])

const texts = new Map<InputName, string>()
const textFor = (name: InputName) => {
    if (!texts.has(name)) texts.set(name, inputs[name](SIZE))
    return texts.get(name)!
}

let restore: () => void
beforeAll(() => {
    restore = instrumentByteBuffer()
})
afterAll(() => {
    restore()
})

describe('parsing work stays linear in the input size', () => {
    for (const workload of workloads) {
        for (const delivery of workload.deliveries) {
            const name = `${workload.name} (${deliveryLabel(delivery)})`
            const test = knownFailures.has(workload.name) ? it.fails : it

            test(name, async () => {
                const r = await runWorkload(
                    workload,
                    textFor(workload.input),
                    delivery,
                )

                expect(r.items).toBeGreaterThan(0)
                expect(r.consumed / r.bytes).toBeLessThan(1.6)
                expect(r.copied / r.bytes).toBeLessThan(1.2)

                const streamed =
                    delivery.kind === 'chunks' && delivery.chunkSize < SIZE
                if (streamed) {
                    expect(r.peakBuffer).toBeLessThan(300 * 1024)
                }
            })
        }
    }
})
