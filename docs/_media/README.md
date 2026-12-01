**[Examples](./EXAMPLES.md)** | **[Documentation](https://jacobshirley.github.io/json-stream-lite/v1)**

# json-stream-lite

A lightweight, memory-efficient, zero-dependency streaming JSON parser and stringifier written in TypeScript. Process large JSON files without loading them entirely into memory.

[![npm version](https://img.shields.io/npm/v/json-stream-lite.svg)](https://www.npmjs.com/package/json-stream-lite)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Features

- 🚀 **Stream parsing**: Parse JSON incrementally as data arrives
- 💾 **Memory efficient**: Process large JSON files without loading them entirely into memory
- 🔄 **Bidirectional**: Both parse and stringify JSON in streaming fashion
- 🎯 **Type-safe**: Full TypeScript support with comprehensive type definitions
- 🔌 **Flexible input**: Support for sync/async iterables, ReadableStreams, strings, and byte arrays
- 🎨 **Key-value extraction**: Flatten nested JSON structures into key-value pairs
- ⚡ **Zero dependencies**: Minimal footprint with no external runtime dependencies

## Installation

```bash
npm install json-stream-lite
```

```bash
pnpm add json-stream-lite
```

```bash
yarn add json-stream-lite
```

## Quick Start

### Parsing JSON

#### Parse a complete JSON object

```typescript
import { JsonObject } from 'json-stream-lite'

const json = '{"name": "Alice", "age": 30, "active": true}'
const parser = new JsonObject()

// Feed bytes into the parser
parser.feed(...new TextEncoder().encode(json))

// Read the complete object
const result = parser.read()
console.log(result) // { name: 'Alice', age: 30, active: true }
```

#### Stream through object members incrementally

```typescript
import { JsonObject } from 'json-stream-lite'

const json = '{"name": "Alice", "age": 30, "city": "NYC"}'
const parser = new JsonObject()
parser.feed(...new TextEncoder().encode(json))

// Iterate through key-value pairs without loading the entire object
for (const { key: keyEntity, value: valueEntity } of parser) {
    const key = keyEntity.read()
    const value = valueEntity.read().read()
    console.log(`${key}: ${value}`)
}
// Output:
// name: Alice
// age: 30
// city: NYC
```

#### Parse JSON arrays incrementally

```typescript
import { JsonArray } from 'json-stream-lite'

const json = '[1, 2, 3, 4, 5]'
const parser = new JsonArray()
parser.feed(...new TextEncoder().encode(json))

// Process each item individually
for (const item of parser.items()) {
    console.log(item.read())
}
// Output: 1, 2, 3, 4, 5
```

### Async Streaming

Process JSON from async sources like HTTP responses or file streams:

```typescript
import { JsonObject } from 'json-stream-lite'

async function processStream(stream: ReadableStream<Uint8Array>) {
    const parser = new JsonObject(stream)

    // Asynchronously iterate through members
    for await (const { key: keyEntity, value: valueEntity } of parser) {
        // If you want to read the key, make sure you call .read() before you read the value
        const key = await keyEntity.readAsync()
        const value = await valueEntity.readValueAsync()
        console.log(`${key}: ${value}`)
    }
}

// Example with fetch
const response = await fetch('https://api.example.com/data.json')
await processStream(response.body!)
```

### Controlling Buffer Size

Limit memory usage by setting a maximum buffer size:

```typescript
import { JsonObject } from 'json-stream-lite'

const parser = new JsonObject()
parser.maxBufferSize = 1024 * 1024 // 1 MB

// Feed data into the parser
parser.feed('...large JSON data...')
const result = parser.read()
console.log(result)
```

### Key-Value Extraction

Flatten nested JSON structures into dot-notation key-value pairs:

```typescript
import { jsonKeyValueParser } from 'json-stream-lite'

const json = '{"user": {"name": "Alice", "scores": [95, 87, 92]}}'

for (const [key, value] of jsonKeyValueParser(json)) {
    console.log(`${key} = ${value}`)
}
// Output:
// user.name = Alice
// user.scores[0] = 95
// user.scores[1] = 87
// user.scores[2] = 92
```

#### Async key-value extraction

```typescript
import { jsonKeyValueParserAsync } from 'json-stream-lite'

async function extractKeyValues(stream: ReadableStream) {
    for await (const [key, value] of jsonKeyValueParserAsync(stream)) {
        console.log(`${key} = ${value}`)
    }
}
```

### Stringifying JSON

Convert JavaScript objects to JSON strings in a streaming fashion:

```typescript
import { jsonStreamStringify } from 'json-stream-lite'

const data = {
    name: 'Alice',
    scores: [95, 87, 92],
    metadata: { verified: true },
}

// Generate JSON in chunks
for (const chunk of jsonStreamStringify(data, null, 2)) {
    process.stdout.write(chunk)
}
```

#### Stringify to bytes

```typescript
import { jsonStreamStringifyBytes } from 'json-stream-lite'

const data = { name: 'Alice', age: 30 }

// Example with a hypothetical writeToFile function
declare function writeToFile(data: Uint8Array): Promise<void>

for (const bytes of jsonStreamStringifyBytes(data)) {
    // bytes is a Uint8Array
    await writeToFile(bytes)
}
```

#### Control chunk size

```typescript
import { jsonStreamStringify } from 'json-stream-lite'

const data = { longString: 'x'.repeat(10000) }

// Control how strings are chunked (default: 1024 bytes)
for (const chunk of jsonStreamStringify(data, null, 0, {
    stringChunkSize: 512,
})) {
    console.log(chunk.length) // Chunks will be ~512 bytes
}
```

## RFC 8259 Conformance Notes

json-stream-lite reads and writes JSON as defined by [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259). Like `JSON.parse`, it accepts any value at the top level (not only objects and arrays) and treats only space, tab, line feed and carriage return as whitespace. To stream without validating every byte, the parser is lenient in some places. The writer follows `JSON.stringify` with a few differences.

### Parser leniencies

- **Comments and trailing commas**: JSONC comments (`//` and `/* */`) are accepted around values and before a closing bracket, and so is a trailing comma after the last item or member (`[1, 2,]`). The same parser reads JSON and JSONC, including the stringifier's `jsonc: true` output.
- **Byte order mark**: a UTF-8 BOM at the very start of the input is ignored, as RFC 8259 section 8.1 allows.
- **Separators**: commas and colons are not validated. Missing, leading or repeated commas (`[1 2]`, `[,1]`, `[1,,2]`) and a missing colon (`{"a" 1}`) are accepted.
- **Trailing content**: only the first value is read. Anything after it is not checked (`{} x` reads `{}`, and `truex` reads `true`).
- **Numbers**: the number grammar is not enforced. Leading zeros (`01`) and a trailing decimal point (`1.`) are accepted, and malformed numbers such as `-` or `1e` read as `NaN`. Numbers are JavaScript numbers, so integers beyond 2^53 lose precision and exponents that overflow become `Infinity`, as with `JSON.parse`.
- **Strings**: unescaped control characters (such as a raw tab or newline) are accepted. Unknown escapes (`\x`) are dropped, and a `\u` escape is not checked for valid hex digits. Invalid UTF-8 and lone surrogate escapes (`\ud800`) are replaced with U+FFFD.
- **Duplicate keys**: the last member with a given name wins, as with `JSON.parse`. RFC 8259 leaves the behaviour undefined.
- **Nesting**: parsing is recursive. Thousands of levels of nesting work, but extremely deep input (around 10,000 levels) throws a `RangeError`, as `JSON.parse` does.

### Writer defaults

- **Escaping**: `"`, `\\` and control characters are escaped (using `\n`, `\t` and so on where available, otherwise `\u00XX`). `/` and non-ASCII characters, including U+2028 and U+2029, are written as-is.
- **Lone surrogates**: unpaired surrogates in strings are written as-is, and `jsonStreamStringifyBytes` encodes them as U+FFFD. `JSON.stringify` escapes them (`\ud800`) instead.
- **Values with no JSON representation**: as with `JSON.stringify`, `NaN` and `±Infinity` are written as `null`. `undefined`, functions and symbols are left out of objects and written as `null` in arrays, and at the top level produce no output. A BigInt throws a `TypeError` unless `toJSON` or the replacer converts it.
- **Replacer**: as with `JSON.stringify`, a function is called with each key and value (with the containing object as `this`) after `toJSON`, and an array lists the object properties to write.
- **`toJSON` and `toString`**: a `toJSON()` method is used when present. Otherwise an object with its own `toString()` (anything but the default `Object` and `Array` ones) is written as that string, for example class instances and boxed numbers (`new Number(5)` gives `"5"`). `JSON.stringify` would write their properties or the number.
- **Indentation**: `indent` is a number of spaces. Strings such as `'\t'` are not supported.
- **JSONC**: `jsonc: true` adds a trailing comma after the last item of every object and array, which is not valid JSON, and `comments` writes comments when indenting.
- **Circular references**: these are not detected and overflow the stack (`RangeError`). `JSON.stringify` throws a `TypeError`.

## API Reference

See [docs](https://jacobshirley.github.io/json-stream-lite/v1).

### JSON Lines (JSONL / NDJSON)

```typescript
import { JsonLines } from 'json-stream-lite'

// Parse lazily, one value per line (blank lines are skipped)
for (const line of new JsonLines('{"a":1}\n{"a":2}\n')) {
    console.log(line.readValue())
}

// Async streaming from any byte/string stream
const response = await fetch('https://api.example.com/data.jsonl')
for await (const line of new JsonLines(response.body!)) {
    console.log(await line.readValueAsync())
}

// Stringify: one compact value per line, newline-terminated
// (values with no JSON representation, e.g. undefined, are written as null)
for (const chunk of JsonLines.stringify([{ a: 1 }, { a: 2 }])) {
    process.stdout.write(chunk)
}
```

By default the parser is lenient: blank lines are ignored and several values may share a line. Set `lines.strict = true` on a `JsonLines` instance to reject both, as the [JSON Lines](https://jsonlines.org/) format requires.

Also available: `JsonLines.stringifyBytes`, `JsonLines.stringifyAsync` (accepts sync or async iterables) and `JsonLines.stringifyBytesAsync`, plus the equivalent standalone functions `jsonLinesStringify`, `jsonLinesStringifyBytes`, `jsonLinesStringifyAsync` and `jsonLinesStringifyBytesAsync`.

## Advanced Usage

### Processing Large Files

```typescript
import { createReadStream } from 'fs'
import { JsonObject } from 'json-stream-lite'

// Example processing function
declare function processRecord(key: string, value: unknown): Promise<void>

async function processLargeFile(filePath: string) {
    const stream = createReadStream(filePath)
    const parser = new JsonObject(stream)

    for await (const { key: keyEntity, value: valueEntity } of parser) {
        const key = await keyEntity.readAsync()
        const value = await valueEntity.readValueAsync()

        // Process each key-value pair without loading entire file
        await processRecord(key, value)
    }
}
```

### Handling Nested Structures

```typescript
import { JsonObject, JsonArray } from 'json-stream-lite'

const json = '{"users": [{"name": "Alice"}, {"name": "Bob"}]}'
const parser = new JsonObject()
parser.feed(...new TextEncoder().encode(json))

for (const { key: keyEntity, value: valueEntity } of parser) {
    const key = keyEntity.read()
    const value = valueEntity.read()

    if (key === 'users' && value instanceof JsonArray) {
        for (const userEntity of value.items()) {
            const user = userEntity.read()
            console.log(user) // Each user object
        }
    }
}
```

### Incremental Feeding

```typescript
import { JsonObject } from 'json-stream-lite'

const parser = new JsonObject()

// Feed data incrementally as it arrives
parser.feed(123) // {
parser.feed(34, 110, 97, 109, 101, 34) // "name"
parser.feed(58, 34, 65, 108, 105, 99, 101, 34) // :"Alice"
parser.feed(125) // }

const result = parser.read()
console.log(result) // { name: 'Alice' }
```

### Stream Strings

See [string streaming](./EXAMPLES.md#streaming-json-strings-advanced-usage) for advanced string handling.

## Use Cases

### 1. Processing API Responses

```typescript
import { JsonObject } from 'json-stream-lite'

async function processApiResponse(url: string) {
    const response = await fetch(url)
    const parser = new JsonObject(response.body!)

    for await (const { key: keyEntity, value: valueEntity } of parser) {
        const key = await keyEntity.readAsync()
        const value = await valueEntity.readValueAsync()
        console.log(`Processing ${key}:`, value)
    }
}
```

### 2. Log File Analysis

```typescript
import { jsonKeyValueParserAsync } from 'json-stream-lite'

async function analyzeLogFile(stream: ReadableStream) {
    const metrics: Record<string, number> = {}

    for await (const [key, value] of jsonKeyValueParserAsync(stream)) {
        if (typeof value === 'number') {
            metrics[key] = (metrics[key] || 0) + value
        }
    }

    return metrics
}
```

### 3. Generating Large JSON Files

```typescript
import { jsonStreamStringifyBytes } from 'json-stream-lite'
import { createWriteStream } from 'fs'

async function generateLargeFile(data: unknown, outputPath: string) {
    const writeStream = createWriteStream(outputPath)

    for (const chunk of jsonStreamStringifyBytes(data, null, 2)) {
        writeStream.write(chunk)
    }

    writeStream.end()
}
```

### 4. Database Export

```typescript
import { jsonStreamStringify } from 'json-stream-lite'

async function* exportDatabase(
    query: string,
    db: { query: (sql: string) => Promise<unknown[]> },
) {
    const records = await db.query(query)

    for (const chunk of jsonStreamStringify(records, null, 2)) {
        yield chunk
    }
}

// Example usage with Express-like server
declare const db: { query: (sql: string) => Promise<unknown[]> }
declare const app: any

app.get('/export', async (req: any, res: any) => {
    res.setHeader('Content-Type', 'application/json')
    for await (const chunk of exportDatabase('SELECT * FROM users', db)) {
        res.write(chunk)
    }
    res.end()
})
```

## Performance Tips

1. **Use async methods** for I/O-bound operations
2. **Set appropriate buffer limits** with `maxBufferSize`
3. **Stream member-by-member** instead of calling `read()` on large objects
4. **Control chunk size** in stringify operations for optimal throughput
5. **Avoid reading entire objects** when you only need specific fields

## Browser Support

Works in all modern browsers and Node.js environments that support:

- ES2015+ features
- Generators and async generators
- TextEncoder/TextDecoder (for string conversion)
- ReadableStream (for stream processing)

## TypeScript Support

Full TypeScript definitions included. All types are exported:

```typescript
import type {
    JsonPrimitive,
    JsonKeyValuePair,
    JsonValueType,
    JsonPrimitiveType,
    JsonStreamStringifyOptions,
} from 'json-stream-lite'
```

## License

MIT

## Contributing

Contributions welcome! Please ensure:

- All tests pass: `pnpm test`
- Code compiles: `pnpm compile`
- Coverage maintained: `pnpm test -- --coverage`

For more details, see [CONTRIBUTING.md](./CONTRIBUTING.md).
