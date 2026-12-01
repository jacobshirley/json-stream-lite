/**
 * Benchmarks json-stream-lite's read and write paths across input sizes and
 * chunk sizes.
 *
 * Usage (from packages/json-stream-lite):
 *
 *   pnpm bench                          # 1 MB and 10 MB inputs
 *   pnpm bench --sizes 0.5,2            # input sizes in MB
 *   pnpm bench --filter readValueAsync  # only matching workloads
 *   pnpm bench --runs 5                 # best of 5 (default 3)
 *   pnpm bench --json out.json          # also save the results
 *   pnpm bench --compare out.json       # show time changes against a saved run
 *
 * See bench/workloads.ts for what parse×, copy× and peak buffer mean.
 */
import fs from 'node:fs'
import {
    deliveryLabel,
    inputs,
    instrumentByteBuffer,
    runStringify,
    runWorkload,
    stringifyWorkloads,
    workloads,
    type RunResult,
} from './workloads.js'

function option(name: string): string | undefined {
    const index = process.argv.indexOf(`--${name}`)
    return index === -1 ? undefined : process.argv[index + 1]
}

const sizes = (option('sizes') ?? '1,10').split(',').map(Number)
const filter = option('filter')
const runs = Number(option('runs') ?? 3)
const jsonPath = option('json')
const comparePath = option('compare')

type Row = {
    workload: string
    delivery: string
    sizeMB: number
    ms: number
    mbPerSecond: number
    parseRatio?: number
    copyRatio?: number
    refills?: number
    peakBufferKB?: number
    /** Set when the workload threw instead of finishing */
    error?: string
}

const baseline = new Map<string, number>()
if (comparePath) {
    for (const row of JSON.parse(
        fs.readFileSync(comparePath, 'utf-8'),
    ) as Row[]) {
        baseline.set(`${row.workload}|${row.delivery}|${row.sizeMB}`, row.ms)
    }
}

const MB = 1024 * 1024
const rows: Row[] = []

function best(results: RunResult[]): RunResult {
    return results.reduce((a, b) => (b.ms < a.ms ? b : a))
}

for (const sizeMB of sizes) {
    const texts = new Map<string, string>()
    const textFor = (name: keyof typeof inputs) => {
        if (!texts.has(name)) texts.set(name, inputs[name](sizeMB * MB))
        return texts.get(name)!
    }

    for (const workload of workloads) {
        if (filter && !workload.name.includes(filter)) continue
        const text = textFor(workload.input)

        for (const delivery of workload.deliveries) {
            const results: RunResult[] = []
            let error: string | undefined
            let counted: RunResult | undefined
            try {
                // Timed runs use the plain ByteBuffer: the counting wrappers
                // run once per byte and would slow parsing down
                for (let i = 0; i < runs; i++) {
                    results.push(await runWorkload(workload, text, delivery))
                }
                // One more run, instrumented, for the work counters
                const restore = instrumentByteBuffer()
                try {
                    counted = await runWorkload(workload, text, delivery)
                } finally {
                    restore()
                }
            } catch (e) {
                // Report the failure and carry on with the other workloads
                error = e instanceof Error ? e.message : String(e)
            }
            if (error !== undefined) {
                rows.push({
                    workload: workload.name,
                    delivery: deliveryLabel(delivery),
                    sizeMB,
                    ms: NaN,
                    mbPerSecond: NaN,
                    error,
                })
                continue
            }
            const r = best(results)
            const c = counted!
            rows.push({
                workload: workload.name,
                delivery: deliveryLabel(delivery),
                sizeMB,
                ms: r.ms,
                mbPerSecond: r.bytes / MB / (r.ms / 1000),
                parseRatio: c.consumed / c.bytes,
                copyRatio: c.copied / c.bytes,
                refills: delivery.kind === 'string' ? undefined : c.refills,
                peakBufferKB: c.peakBuffer / 1024,
            })
        }
    }

    for (const workload of stringifyWorkloads) {
        if (filter && !workload.name.includes(filter)) continue
        const value = workload.build(sizeMB * MB)
        let fastest = { ms: Infinity, bytes: 0 }
        for (let i = 0; i < runs; i++) {
            const r = runStringify(workload, value)
            if (r.ms < fastest.ms) fastest = r
        }
        rows.push({
            workload: workload.name,
            delivery: 'generator',
            sizeMB,
            ms: fastest.ms,
            mbPerSecond: fastest.bytes / MB / (fastest.ms / 1000),
        })
    }
}

const fixed = (n: number | undefined, digits: number) =>
    n === undefined ? '' : n.toFixed(digits)

const header = [
    'Workload',
    'Input',
    'Size (MB)',
    'Time (ms)',
    'MB/s',
    'parse×',
    'copy×',
    'Refills',
    'Peak buffer (KB)',
]
if (comparePath) header.push('vs baseline')

const lines = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
]
for (const row of rows) {
    if (row.error !== undefined) {
        const cells = [row.workload, row.delivery, String(row.sizeMB)]
        cells.push(`**error:** ${row.error.slice(0, 60)}`)
        while (cells.length < header.length) cells.push('')
        lines.push(`| ${cells.join(' | ')} |`)
        continue
    }
    const cells = [
        row.workload,
        row.delivery,
        String(row.sizeMB),
        fixed(row.ms, 0),
        fixed(row.mbPerSecond, 1),
        fixed(row.parseRatio, 2),
        fixed(row.copyRatio, 2),
        row.refills === undefined ? '' : String(row.refills),
        fixed(row.peakBufferKB, 0),
    ]
    if (comparePath) {
        const before = baseline.get(
            `${row.workload}|${row.delivery}|${row.sizeMB}`,
        )
        cells.push(
            before === undefined
                ? ''
                : `${(((row.ms - before) / before) * 100).toFixed(0)}%`,
        )
    }
    lines.push(`| ${cells.join(' | ')} |`)
}

console.log(
    `json-stream-lite benchmarks: best of ${runs}, Node ${process.version}\n`,
)
console.log(lines.join('\n'))

if (jsonPath) {
    fs.writeFileSync(jsonPath, JSON.stringify(rows, null, 2) + '\n')
    console.log(`\nSaved results to ${jsonPath}`)
}
