[**json-stream-lite**](../README.md)

---

[json-stream-lite](../packages.md) / jsonLinesStringifyBytesAsync

# Function: jsonLinesStringifyBytesAsync()

> **jsonLinesStringifyBytesAsync**(`values`, `replacer?`, `options?`): `AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Asynchronously serializes values as JSON Lines, yielding Uint8Array chunks.
See [jsonLinesStringify](jsonLinesStringify.md).

## Parameters

### values

`AsyncIterable`\<`unknown`, `any`, `any`\> | `Iterable`\<`unknown`, `any`, `any`\>

### replacer?

`any`

### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

## Returns

`AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>
