[**json-stream-lite**](../README.md)

---

[json-stream-lite](../packages.md) / JsonString

# Class: JsonString\<T\>

Abstract base class for all JSON entities.
Provides common functionality for parsing, reading, and consuming JSON values.

## Extends

- [`JsonEntity`](JsonEntity.md)\<`T`\>

## Type Parameters

### T

`T` _extends_ `string` = `string`

The type of value this entity represents

## Constructors

### Constructor

> **new JsonString**\<`T`\>(`buffer?`): `JsonString`\<`T`\>

Creates a new JSON entity.

#### Parameters

##### buffer?

Optional ByteBuffer or ByteStream to read from

[`ByteStream`](../type-aliases/ByteStream.md) | `ByteBuffer`

#### Returns

`JsonString`\<`T`\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`constructor`](JsonEntity.md#constructor)

## Properties

### buffer

> `protected` **buffer**: `ByteBuffer`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`buffer`](JsonEntity.md#buffer)

---

### consumed

> **consumed**: `boolean` = `false`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`consumed`](JsonEntity.md#consumed)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`allowBufferToBeExceeded`](JsonEntity.md#allowbuffertobeexceeded)

---

### bufferLength

#### Get Signature

> **get** **bufferLength**(): `number`

Gets the current length of the buffer.

##### Returns

`number`

The number of bytes in the buffer

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`bufferLength`](JsonEntity.md#bufferlength)

---

### entityType

#### Get Signature

> **get** **entityType**(): `string`

Gets the type name of this entity.

##### Returns

`string`

The constructor name of this entity

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`entityType`](JsonEntity.md#entitytype)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`eof`](JsonEntity.md#eof)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`maxBufferSize`](JsonEntity.md#maxbuffersize)

---

### postComments

#### Get Signature

> **get** **postComments**(): `Generator`\<[`JsonComment`](JsonComment.md)\>

Generators for post-comments. In JSONC, comments can appear before or after any value.

##### Returns

`Generator`\<[`JsonComment`](JsonComment.md)\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`postComments`](JsonEntity.md#postcomments)

---

### postCommentsAsync

#### Get Signature

> **get** **postCommentsAsync**(): `AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

Async generators for post-comments. In JSONC, comments can appear before or after any value.

##### Returns

`AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`postCommentsAsync`](JsonEntity.md#postcommentsasync)

---

### postCommentStrings

#### Get Signature

> **get** **postCommentStrings**(): `string`[]

Convenience getters to read all post comments as strings. Consumes the comments in the process.

##### Returns

`string`[]

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`postCommentStrings`](JsonEntity.md#postcommentstrings)

---

### preComments

#### Get Signature

> **get** **preComments**(): `Generator`\<[`JsonComment`](JsonComment.md)\>

Generators for pre-comments. In JSONC, comments can appear before or after any value.

##### Returns

`Generator`\<[`JsonComment`](JsonComment.md)\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`preComments`](JsonEntity.md#precomments)

---

### preCommentsAsync

#### Get Signature

> **get** **preCommentsAsync**(): `AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

Async generators for pre-comments. In JSONC, comments can appear before or after any value.

##### Returns

`AsyncGenerator`\<[`JsonComment`](JsonComment.md)\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`preCommentsAsync`](JsonEntity.md#precommentsasync)

---

### preCommentStrings

#### Get Signature

> **get** **preCommentStrings**(): `string`[]

Convenience getters to read all pre comments as strings. Consumes the comments in the process.

##### Returns

`string`[]

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`preCommentStrings`](JsonEntity.md#precommentstrings)

---

### singlePostCommentString

#### Get Signature

> **get** **singlePostCommentString**(): `string` \| `null`

Convenience getter to read a single post comment as a string. Returns null if no comments are present. Consumes the comment in the process.

##### Returns

`string` \| `null`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`singlePostCommentString`](JsonEntity.md#singlepostcommentstring)

---

### singlePreCommentString

#### Get Signature

> **get** **singlePreCommentString**(): `string` \| `null`

Convenience getter to read a single pre comment as a string. Returns null if no comments are present. Consumes the comment in the process.

##### Returns

`string` \| `null`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`singlePreCommentString`](JsonEntity.md#singleprecommentstring)

## Methods

### \[asyncIterator\]()

> **\[asyncIterator\]**(): `AsyncGenerator`\<`string`, `any`, `any`\>

Returns an async iterator for string chunks.
Enables use of for await...of loops on JsonString.

#### Returns

`AsyncGenerator`\<`string`, `any`, `any`\>

#### Yields

Chunks of the string content

---

### \[iterator\]()

> **\[iterator\]**(): `Generator`\<`string`, `any`, `any`\>

Returns an iterator for string chunks.
Enables use of for...of loops on JsonString.

#### Returns

`Generator`\<`string`, `any`, `any`\>

#### Yields

Chunks of the string content

---

### consume()

> **consume**(): `void`

Consumes the entity by reading it if not already consumed.

#### Returns

`void`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`consume`](JsonEntity.md#consume)

---

### consumeAsync()

> **consumeAsync**(): `Promise`\<`void`\>

Asynchronously consumes the entity by reading it if not already consumed.

#### Returns

`Promise`\<`void`\>

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`consumeAsync`](JsonEntity.md#consumeasync)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`consumeClosing`](JsonEntity.md#consumeclosing)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`feed`](JsonEntity.md#feed)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`nextAsync`](JsonEntity.md#nextasync)

---

### parse()

> `protected` **parse**(): `T`

Parses a JSON string from the buffer.

#### Returns

`T`

The parsed string value

#### Overrides

[`JsonEntity`](JsonEntity.md).[`parse`](JsonEntity.md#parse)

---

### read()

> **read**(): `T`

Reads and parses the entity, consuming it in the process.

#### Returns

`T`

The parsed value

#### Throws

Error if the entity has already been consumed

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`read`](JsonEntity.md#read)

---

### readAsync()

> **readAsync**(): `Promise`\<`T`\>

Asynchronously reads the string from a stream.

Reads through [streamBytesAsync](#streambytesasync), which resumes mid-string when
more input is needed, so a long string split across many chunks is
not re-parsed from its opening quote on every refill.

#### Returns

`Promise`\<`T`\>

A promise that resolves to the parsed string value

#### Overrides

[`JsonEntity`](JsonEntity.md).[`readAsync`](JsonEntity.md#readasync)

---

### skipWhitespace()

> `protected` **skipWhitespace**(): `void`

Skips whitespace characters (and comments when JSONC is enabled) in the buffer.

#### Returns

`void`

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`skipWhitespace`](JsonEntity.md#skipwhitespace)

---

### stream()

> **stream**(`chunkSize`): `Generator`\<`string`\>

Generator that yields the string content as chunks of strings.

#### Parameters

##### chunkSize

`number` = `1024`

The maximum size of each yielded string chunk (defaults to 1024)

#### Returns

`Generator`\<`string`\>

#### Yields

Chunks of the string content

---

### streamAsync()

> **streamAsync**(`chunkSize`): `AsyncGenerator`\<`string`\>

Async generator that yields the string content as chunks of strings.

#### Parameters

##### chunkSize

`number` = `1024`

The maximum size of each yielded string chunk (defaults to 1024)

#### Returns

`AsyncGenerator`\<`string`\>

#### Yields

Chunks of the string content

---

### streamBytes()

> **streamBytes**(`chunkSize`): `Generator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Generator that yields the string content as raw byte chunks.
Handles escape sequences by converting them to their actual byte values.

#### Parameters

##### chunkSize

`number` = `1024`

The maximum size of each yielded byte array chunk (defaults to 1024)

#### Returns

`Generator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

#### Yields

Uint8Array chunks containing the unescaped string bytes

---

### streamBytesAsync()

> **streamBytesAsync**(`chunkSize`): `AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Async generator that yields the string content as raw byte chunks from a stream.
Handles escape sequences by converting them to their actual byte values.
Waits for more data from the stream when needed.

#### Parameters

##### chunkSize

`number` = `1024`

The maximum size of each yielded byte array chunk (defaults to 1024)

#### Returns

`AsyncGenerator`\<`Uint8Array`\<`ArrayBufferLike`\>\>

#### Yields

Uint8Array chunks containing the unescaped string bytes

---

### tryParse()

> **tryParse**\<`T`\>(`cb`): `T` \| `undefined`

Attempts to parse by executing a callback, reverting buffer state on failure.

#### Type Parameters

##### T

`T` = `JsonString`\<`T`\>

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`tryParse`](JsonEntity.md#tryparse)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`stringify`](JsonEntity.md#stringify)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`stringifyAsync`](JsonEntity.md#stringifyasync)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`stringifyBytes`](JsonEntity.md#stringifybytes)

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

#### Inherited from

[`JsonEntity`](JsonEntity.md).[`stringifyBytesAsync`](JsonEntity.md#stringifybytesasync)
