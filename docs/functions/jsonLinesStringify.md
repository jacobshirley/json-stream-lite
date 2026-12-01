[**json-stream-lite**](../README.md)

---

[json-stream-lite](../packages.md) / jsonLinesStringify

# Function: jsonLinesStringify()

> **jsonLinesStringify**(`values`, `replacer?`, `options?`): `Generator`\<`string`\>

Serializes values as JSON Lines (JSONL / NDJSON): one compact JSON value per
line, each terminated by a newline. Values with no JSON representation
(undefined, functions) are written as `null`. The `jsonc` option is ignored.

## Parameters

### values

`Iterable`\<`unknown`\>

The values to serialize, one per line

### replacer?

`any`

Optional replacer function or array

### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

Additional stringification options

## Returns

`Generator`\<`string`\>

Generator yielding string chunks
