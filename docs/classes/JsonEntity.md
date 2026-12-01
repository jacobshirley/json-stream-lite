[**json-stream-lite**](../README.md)

---

[json-stream-lite](../packages.md) / JsonEntity

# Abstract Class: JsonEntity\<T\>

Abstract base class for all JSON entities.
Provides common functionality for parsing, reading, and consuming JSON values.

## Extended by

- [`JsonComment`](JsonComment.md)
- [`JsonString`](JsonString.md)
- [`JsonNumber`](JsonNumber.md)
- [`JsonBoolean`](JsonBoolean.md)
- [`JsonNull`](JsonNull.md)
- [`JsonValue`](JsonValue.md)
- [`JsonObject`](JsonObject.md)
- [`JsonArray`](JsonArray.md)
- [`JsonLines`](JsonLines.md)
- [`JsonKeyValueParser`](JsonKeyValueParser.md)

## Type Parameters

### T

`T`

The type of value this entity represents

## Constructors

### Constructor

> **new JsonEntity**\<`T`\>(`buffer?`): `JsonEntity`\<`T`\>

Creates a new JSON entity.

#### Parameters

##### buffer?

Optional ByteBuffer or ByteStream to read from

[`ByteStream`](../type-aliases/ByteStream.md) | `ByteBuffer`

#### Returns

`JsonEntity`\<`T`\>

## Properties

### buffer

> `protected` **buffer**: `ByteBuffer`

---

### consumed

> **consumed**: `boolean` = `false`

## Accessors

### allowBufferToBeExceeded

#### Set Signature

> **set** **allowBufferToBeExceeded**(`value`): `void`

Sets whether to allow exceeding the buffer size temporarily. Default is true.

##### Parameters

###### value

`boolean`

True to allow exceeding the buffer size, false to enforce the limit

##### Returns

`void`

---

### bufferLength

#### Get Signature

> **get** **bufferLength**(): `number`

Gets the current length of the buffer.

##### Returns

`number`

The number of bytes in the buffer

---

### entityType

#### Get Signature

> **get** **entityType**(): `string`

Gets the type name of this entity.

##### Returns

`string`

The constructor name of this entity

---

### eof

#### Set Signature

> **set** **eof**(`value`): `void`

Sets the end-of-file (EOF) state of the buffer, indicating whether no more data will be added.

##### Parameters

###### value

`boolean`

##### Returns

`void`

---

### maxBufferSize

#### Set Signature

> **set** **maxBufferSize**(`size`): `void`

Sets the maximum buffer size before compaction occurs. Defaults to 100 KB.
NOTE: The buffer size may be exceeded temporarily during reads. For example, if a large string is read that exceeds the max size.
If this is not desired, set `allowBufferToBeExceeded` to false (default is true).

##### Parameters

###### size

`number`

The maximum buffer size in bytes

##### Returns

`void`

---

### postComments

#### Get Signature

> **get** **postComments**(): `Generator`\<[`JsonComment`](JsonComment.md)\>

Generators for post-comments. In JSONC, comments can appear before or after any value.

##### Returns

`Generator`\<[`JsonComment`](JsonComment.md)\>

---

### postCommentsAsync

#### Get Signature

> **get** **postCommentsAsync**(): `AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

Async generators for post-comments. In JSONC, comments can appear before or after any value.

##### Returns

`AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

---

### postCommentStrings

#### Get Signature

> **get** **postCommentStrings**(): `string`[]

Convenience getters to read all post comments as strings. Consumes the comments in the process.

##### Returns

`string`[]

---

### preComments

#### Get Signature

> **get** **preComments**(): `Generator`\<[`JsonComment`](JsonComment.md)\>

Generators for pre-comments. In JSONC, comments can appear before or after any value.

##### Returns

`Generator`\<[`JsonComment`](JsonComment.md)\>

---

### preCommentsAsync

#### Get Signature

> **get** **preCommentsAsync**(): `AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

Async generators for pre-comments. In JSONC, comments can appear before or after any value.

##### Returns

`AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

---

### preCommentStrings

#### Get Signature

> **get** **preCommentStrings**(): `string`[]

Convenience getters to read all pre comments as strings. Consumes the comments in the process.

##### Returns

`string`[]

---

### singlePostCommentString

#### Get Signature

> **get** **singlePostCommentString**(): `string` \| `null`

Convenience getter to read a single post comment as a string. Returns null if no comments are present. Consumes the comment in the process.

##### Returns

`string` \| `null`

---

### singlePreCommentString

#### Get Signature

> **get** **singlePreCommentString**(): `string` \| `null`

Convenience getter to read a single pre comment as a string. Returns null if no comments are present. Consumes the comment in the process.

##### Returns

`string` \| `null`

## Methods

### consume()

> **consume**(): `void`

Consumes the entity by reading it if not already consumed.

#### Returns

`void`

---

### consumeAsync()

> **consumeAsync**(): `Promise`\<`void`\>

Asynchronously consumes the entity by reading it if not already consumed.

#### Returns

`Promise`\<`void`\>

---

### consumeClosing()

> `protected` **consumeClosing**(`close`): `boolean`

If only whitespace and comments stand between the current position and
`close` (a closing bracket), consumes up to and including `close`.
Otherwise consumes nothing, so comments before a value stay available
through its `preComments`.

This lets a collection end after a trailing comma (JSONC) or a comment.

#### Parameters

##### close

`number`

The closing bracket byte

#### Returns

`boolean`

True if the closing bracket was consumed

---

### feed()

> **feed**(...`input`): `void`

Feeds input data into the buffer.

#### Parameters

##### input

...[`StreamInput`](../type-aliases/StreamInput.md)[]

One or more strings, numbers, arrays of numbers, or Uint8Arrays to add to the buffer

#### Returns

`void`

---

### nextAsync()

> `protected` **nextAsync**\<`I`\>(`generator`, `restart`): `Promise`\<`IteratorResult`\<`I`, `any`\>\>

Advances a restartable item generator (such as `items()` or
`members()`), reading more input until the next item has started.

#### Type Parameters

##### I

`I`

#### Parameters

##### generator

`Generator`\<`I`\>

The generator to advance

##### restart

() => `Generator`\<`I`\>

Creates a fresh generator after a failed attempt; the
buffer has been rewound to the same item boundary

#### Returns

`Promise`\<`IteratorResult`\<`I`, `any`\>\>

The generator's next result

---

### parse()

> `abstract` `protected` **parse**(): `T`

Abstract method that subclasses must implement to parse their specific type.

#### Returns

`T`

The parsed value of type T

---

### read()

> **read**(): `T`

Reads and parses the entity, consuming it in the process.

#### Returns

`T`

The parsed value

#### Throws

Error if the entity has already been consumed

---

### readAsync()

> **readAsync**(): `Promise`\<`T`\>

Asynchronously reads and parses the entity from a stream.

#### Returns

`Promise`\<`T`\>

A promise that resolves to the parsed value

#### Throws

Error if the entity has already been consumed

---

### skipWhitespace()

> `protected` **skipWhitespace**(): `void`

Skips whitespace characters (and comments when JSONC is enabled) in the buffer.

#### Returns

`void`

---

### tryParse()

> **tryParse**\<`T`\>(`cb`): `T` \| `undefined`

Attempts to parse by executing a callback, reverting buffer state on failure.

#### Type Parameters

##### T

`T` = `JsonEntity`\<`T`\>

The return type of the callback

#### Parameters

##### cb

(`entity`) => `T`

The callback function to execute

#### Returns

`T` \| `undefined`

The result of the callback, or undefined if parsing needs more data

#### Throws

Error if the entity has already been consumed

---

### stringify()

> `static` **stringify**(`value`, `replacer?`, `indent?`, `options?`): `Generator`\<`string`\>

Serializes a value into a JSON string using json-stream-lite.
See `jsonStreamStringify` for more details.

#### Parameters

##### value

`unknown`

##### replacer?

`any`

##### indent?

`number` = `0`

##### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

#### Returns

`Generator`\<`string`\>

A generator yielding JSON string chunks

---

### stringifyAsync()

> `static` **stringifyAsync**(`value`, `replacer?`, `indent?`, `options?`): `AsyncGenerator`\<`string`\>

Asynchronously serializes a value into a JSON string using json-stream-lite.
See `jsonStreamStringifyAsync` for more details.

#### Parameters

##### value

`AsyncIterable`\<`unknown`, `any`, `any`\> | `Iterable`\<`unknown`, `any`, `any`\>

##### replacer?

`any`

##### indent?

`number` = `0`

##### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

#### Returns

`AsyncGenerator`\<`string`\>

An async generator yielding JSON string chunks

---

### stringifyBytes()

> `static` **stringifyBytes**(`value`, `replacer?`, `indent?`, `options?`): `Generator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Serializes a value into JSON as Uint8Array byte chunks using json-stream-lite.
See `jsonStreamStringifyBytes` for more details.

#### Parameters

##### value

`unknown`

##### replacer?

`any`

##### indent?

`number` = `0`

##### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

#### Returns

`Generator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

A generator yielding JSON byte chunks

---

### stringifyBytesAsync()

> `static` **stringifyBytesAsync**(`value`, `replacer?`, `indent?`, `options?`): `AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Asynchronously serializes a value into JSON as Uint8Array byte chunks using json-stream-lite.
See `jsonStreamStringifyBytesAsync` for more details.

#### Parameters

##### value

`AsyncIterable`\<`unknown`, `any`, `any`\> | `Iterable`\<`unknown`, `any`, `any`\>

##### replacer?

`any`

##### indent?

`number` = `0`

##### options?

[`JsonStreamStringifyOptions`](../type-aliases/JsonStreamStringifyOptions.md)

#### Returns

`AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

An async generator yielding JSON byte chunks
