import { stringToBytes } from './utils.js'

/**
 * Comment entry for JSONC stringification.
 */
export type JsoncStringifyComment =
    | string
    | { text: string; style?: 'line' | 'block' }

/**
 * Options for JSON streaming stringification.
 */
export type JsonStreamStringifyOptions = {
    /** Maximum size of string chunks when yielding formatted strings */
    stringChunkSize?: number
    /** Enable JSONC output (trailing commas after last items) */
    jsonc?: boolean
    /** Comments to emit, keyed by dot-notation path. Only emitted when indent > 0. */
    comments?: Record<string, JsoncStringifyComment | JsoncStringifyComment[]>
}

/**
 * Formats a string value for JSON output, escaping special characters.
 * Yields the formatted string in chunks for memory efficiency.
 *
 * @param str - The string to format
 * @param chunkSize - Maximum size of each yielded chunk (default: 1024)
 * @yields Formatted string chunks with proper JSON escaping
 */
function* formatString(
    str: string,
    chunkSize: number = 1024,
): Iterable<string> {
    if (str.length === 0) {
        yield '""'
        return
    }
    const parts = ['"']
    for (let i = 0; i < str.length; i++) {
        const char = str[i]
        const charCode = str.charCodeAt(i)

        switch (char) {
            case '\\':
                parts.push('\\\\')
                break
            case '"':
                parts.push('\\"')
                break
            case '\n':
                parts.push('\\n')
                break
            case '\r':
                parts.push('\\r')
                break
            case '\t':
                parts.push('\\t')
                break
            case '\b':
                parts.push('\\b')
                break
            case '\f':
                parts.push('\\f')
                break
            default:
                // Escape control characters (0x00-0x1F) as \uXXXX
                if (charCode < 0x20) {
                    parts.push('\\u' + charCode.toString(16).padStart(4, '0'))
                } else {
                    parts.push(char)
                }
        }
    }
    parts.push('"')
    const formatted = parts.join('')
    let i = 0
    const len = formatted.length

    while (i < len) {
        const chunk = formatted.slice(i, i + chunkSize)
        yield chunk
        i += chunkSize
    }
}

/**
 * How a replacer argument applies, as in `JSON.stringify`: a function
 * transforms each value, an array lists the object properties to include.
 */
type StringifyContext = {
    replacerFn?: (this: unknown, key: string, value: unknown) => unknown
    propertyList?: string[]
    options?: JsonStreamStringifyOptions
}

function createContext(
    replacer: unknown,
    options: JsonStreamStringifyOptions | undefined,
): StringifyContext {
    if (typeof replacer === 'function') {
        return {
            replacerFn: replacer as StringifyContext['replacerFn'],
            options,
        }
    }
    if (Array.isArray(replacer)) {
        // Strings and numbers (or their wrapper objects) name properties
        const propertyList: string[] = []
        for (const item of replacer) {
            if (
                typeof item === 'string' ||
                typeof item === 'number' ||
                item instanceof String ||
                item instanceof Number
            ) {
                const key = String(item)
                if (!propertyList.includes(key)) propertyList.push(key)
            }
        }
        return { propertyList, options }
    }
    return { options }
}

/**
 * Whether a value has no JSON representation (undefined, functions and
 * symbols). Such values are left out of objects and written as `null` in
 * arrays.
 *
 * @param value - The value to check
 * @returns True if the value has no JSON representation
 */
function hasNoJsonValue(value: unknown): boolean {
    return (
        value === undefined ||
        typeof value === 'function' ||
        typeof value === 'symbol'
    )
}

/**
 * Works out the value to write for `holder[key]`, in the same order as
 * `JSON.stringify`: `toJSON(key)` first, then the replacer function (called
 * with `holder` as `this`). An object with its own `toString()` is then
 * written as that string.
 */
function resolveValue(
    holder: unknown,
    key: string,
    value: unknown,
    context: StringifyContext,
): unknown {
    if (
        (typeof value === 'object' && value !== null) ||
        typeof value === 'bigint'
    ) {
        const toJSON = (value as { toJSON?: unknown }).toJSON
        if (typeof toJSON === 'function') {
            value = toJSON.call(value, key)
        }
    }

    if (context.replacerFn) {
        value = context.replacerFn.call(holder, key, value)
    }

    if (
        value &&
        typeof value === 'object' &&
        hasCustomToStringFunction(value)
    ) {
        value = value.toString()
    }

    return value
}

/**
 * Type guard to check if an object has a custom toString method.
 * Excludes default Object and Array toString methods.
 *
 * @param value - The object to check
 * @returns True if the object has a custom toString method
 */
function hasCustomToStringFunction(
    value: object,
): value is { toString: () => string } {
    return (
        'toString' in value &&
        typeof (value as any).toString === 'function' &&
        (value as any).toString !== Object.prototype.toString &&
        (value as any).toString !== Array.prototype.toString
    )
}

/**
 * Yields comment string(s) for a given path from the comments map.
 */
function* emitComments(
    path: string,
    options: JsonStreamStringifyOptions | undefined,
    indentStr: string,
): Generator<string> {
    if (!options?.comments || !options.comments[path]) return
    const entries = options.comments[path]
    const list = Array.isArray(entries) ? entries : [entries]
    for (const entry of list) {
        const text = typeof entry === 'string' ? entry : entry.text
        const style =
            typeof entry === 'string' ? 'line' : (entry.style ?? 'line')
        if (style === 'line') {
            yield `${indentStr}// ${text}\n`
        } else {
            yield `${indentStr}/* ${text} */\n`
        }
    }
}

/**
 * Internal recursive function that stringifies an already resolved value
 * (see {@link resolveValue}) with depth tracking.
 *
 * @param value - The value to stringify
 * @param context - Replacer and options
 * @param indent - Number of spaces for indentation (0 for compact)
 * @param currentDepth - Current nesting depth for indentation
 * @param start - Indicates if this is the start of the stringification
 * @param currentPath - Current dot-notation path for comment matching
 * @yields String chunks representing the JSON output
 */
function* stringifyValue(
    value: unknown,
    context: StringifyContext,
    indent: number = 0,
    currentDepth: number = 0,
    start: boolean = true,
    currentPath: string = '',
): Generator<string> {
    const options = context.options

    // If this is the first call and indenting, add initial indentation
    if (start && indent > 0 && currentDepth > 0) {
        yield ' '.repeat(indent * currentDepth)
    }

    if (value === null) {
        yield 'null'
    } else if (typeof value === 'boolean') {
        yield value ? 'true' : 'false'
    } else if (typeof value === 'number') {
        yield Number.isFinite(value) ? value.toString() : 'null'
    } else if (typeof value === 'string') {
        yield* formatString(value, options?.stringChunkSize)
    } else if (typeof value === 'bigint') {
        // As JSON.stringify: JSON has no BigInt type
        throw new TypeError('Do not know how to serialize a BigInt')
    } else if (Array.isArray(value)) {
        const len = value.length
        const valueIndent = indent * (currentDepth + 1)
        const valueIndentStr = indent > 0 ? ' '.repeat(valueIndent) : ''
        const isJsonc = options?.jsonc === true

        yield '['

        for (let i = 0; i < len; i++) {
            const next = resolveValue(value, String(i), value[i], context)
            const isLast = i === len - 1

            if (i > 0) {
                yield ','
            }

            if (indent > 0) {
                yield '\n'
                const itemPath = currentPath ? `${currentPath}[${i}]` : `[${i}]`
                yield* emitComments(itemPath, options, valueIndentStr)
                yield valueIndentStr
            }

            if (hasNoJsonValue(next)) {
                yield 'null'
                if (isLast && isJsonc) yield ','
                continue
            }

            const itemPath = currentPath ? `${currentPath}[${i}]` : `[${i}]`
            yield* stringifyValue(
                next,
                context,
                indent > 0 ? indent : 0,
                currentDepth + 1,
                false,
                itemPath,
            )

            if (isLast && isJsonc) yield ','
        }

        if (indent > 0 && len > 0) {
            yield '\n' + ' '.repeat(indent * currentDepth)
        }

        yield ']'
    } else if (typeof value === 'object') {
        const object = value as Record<string, unknown>
        const keys = context.propertyList ?? Object.keys(object)
        const valueIndent = indent * (currentDepth + 1)
        const valueIndentStr = indent > 0 ? ' '.repeat(valueIndent) : ''
        const isJsonc = options?.jsonc === true

        let count = 0

        yield '{'

        // Members are resolved one at a time, in order, so a replacer is
        // called depth-first as with JSON.stringify.
        for (const key of keys) {
            const next = resolveValue(object, key, object[key], context)
            if (hasNoJsonValue(next)) {
                continue
            }

            if (count > 0) {
                yield ','
            }

            const memberPath = currentPath ? `${currentPath}.${key}` : key

            if (indent > 0) {
                yield '\n'
                yield* emitComments(memberPath, options, valueIndentStr)
                yield valueIndentStr
            }

            yield* formatString(key, options?.stringChunkSize)
            yield `:${indent > 0 ? ' ' : ''}`
            yield* stringifyValue(
                next,
                context,
                indent > 0 ? indent : 0,
                currentDepth + 1,
                false,
                memberPath,
            )

            count++
        }

        // JSONC: trailing comma after the last member that was written
        if (count > 0 && isJsonc) yield ','

        if (indent > 0 && count > 0) {
            yield '\n' + ' '.repeat(indent * currentDepth)
        }

        yield '}'
    }
}

/**
 * Converts a JavaScript value to JSON format, yielding string chunks.
 * Provides memory-efficient streaming stringification for large objects.
 *
 * @param value - The value to stringify
 * @param replacer - Optional replacer function or array for filtering/transforming values
 * @param indent - Number of spaces for indentation (0 for compact output)
 * @param options - Additional stringification options
 * @returns Generator yielding JSON string chunks
 *
 * @example
 * ```typescript
 * const data = { name: "John", age: 30 };
 * for (const chunk of jsonStreamStringify(data)) {
 *   process.stdout.write(chunk);
 * }
 * ```
 */
export function jsonStreamStringify(
    value: unknown,
    replacer?: any,
    indent: number = 0,
    options?: JsonStreamStringifyOptions,
): Generator<string> {
    return jsonStreamStringifyRoot(value, replacer, indent, options)
}

function* jsonStreamStringifyRoot(
    value: unknown,
    replacer: unknown,
    indent: number,
    options: JsonStreamStringifyOptions | undefined,
): Generator<string> {
    const context = createContext(replacer, options)
    // As JSON.stringify, the root is resolved with key '' on a wrapper object
    const resolved = resolveValue({ '': value }, '', value, context)
    // A root with no JSON representation (e.g. undefined) produces no output
    if (hasNoJsonValue(resolved)) return
    yield* stringifyValue(resolved, context, indent, 0, true)
}

/**
 * Converts a JavaScript value to JSON format, yielding Uint8Array byte chunks.
 * Provides memory-efficient streaming stringification with binary output.
 *
 * @param value - The value to stringify
 * @param replacer - Optional replacer function or array for filtering/transforming values
 * @param indent - Number of spaces for indentation (0 for compact output)
 * @param options - Additional stringification options
 * @returns Generator yielding JSON as Uint8Array chunks
 *
 * @example
 * ```typescript
 * const data = { name: "John", age: 30 };
 * for (const chunk of jsonStreamStringifyBytes(data)) {
 *   await stream.write(chunk);
 * }
 * ```
 */
export function* jsonStreamStringifyBytes(
    value: unknown,
    replacer?: any,
    indent: number = 0,
    options?: JsonStreamStringifyOptions,
): Generator<Uint8Array> {
    const stringGenerator = jsonStreamStringify(
        value,
        replacer,
        indent,
        options,
    )

    for (const chunk of stringGenerator) {
        yield stringToBytes(chunk)
    }
}

export async function* jsonStreamStringifyAsync(
    value: AsyncIterable<unknown> | Iterable<unknown>,
    replacer?: any,
    indent: number = 0,
    options?: JsonStreamStringifyOptions,
): AsyncGenerator<string> {
    const context = createContext(replacer, options)

    yield '['
    if (indent > 0) yield '\n'

    let isFirst = true
    let index = 0
    for await (const item of value) {
        // Each item is resolved as an array element, with its index as key.
        // There is no array to pass as the replacer's `this`.
        const resolved = resolveValue(undefined, String(index++), item, context)
        const stringGenerator = hasNoJsonValue(resolved)
            ? (function* () {
                  if (indent > 0) yield ' '.repeat(indent)
                  yield 'null'
              })()
            : stringifyValue(resolved, context, indent, 1, true)

        if (!isFirst) {
            yield ','

            if (indent > 0) yield '\n'
        } else {
            isFirst = false
        }

        for (const chunk of stringGenerator) {
            yield chunk
        }
    }
    if (indent > 0) yield '\n'
    yield ']'
}

export async function* jsonStreamStringifyBytesAsync(
    value: AsyncIterable<unknown> | Iterable<unknown>,
    replacer?: any,
    indent: number = 0,
    options?: JsonStreamStringifyOptions,
): AsyncGenerator<Uint8Array> {
    for await (const chunk of jsonStreamStringifyAsync(
        value,
        replacer,
        indent,
        options,
    )) {
        yield stringToBytes(chunk)
    }
}

/**
 * Serializes a single JSON Lines record. Values with no JSON representation
 * (undefined, functions) are written as `null` so every input value produces
 * exactly one line.
 */
function* jsonLinesStringifyLine(
    value: unknown,
    replacer: any,
    options: JsonStreamStringifyOptions | undefined,
): Generator<string> {
    let empty = true
    // Every line must be a plain JSON value, so JSONC output is never used.
    const lineOptions = options?.jsonc ? { ...options, jsonc: false } : options
    for (const chunk of jsonStreamStringify(value, replacer, 0, lineOptions)) {
        empty = false
        yield chunk
    }
    yield empty ? 'null\n' : '\n'
}

/**
 * Serializes values as JSON Lines (JSONL / NDJSON): one compact JSON value per
 * line, each terminated by a newline. Values with no JSON representation
 * (undefined, functions) are written as `null`. The `jsonc` option is ignored.
 *
 * @param values - The values to serialize, one per line
 * @param replacer - Optional replacer function or array
 * @param options - Additional stringification options
 * @returns Generator yielding string chunks
 */
export function* jsonLinesStringify(
    values: Iterable<unknown>,
    replacer?: any,
    options?: JsonStreamStringifyOptions,
): Generator<string> {
    for (const value of values) {
        yield* jsonLinesStringifyLine(value, replacer, options)
    }
}

/**
 * Serializes values as JSON Lines, yielding Uint8Array chunks.
 * See {@link jsonLinesStringify}.
 */
export function* jsonLinesStringifyBytes(
    values: Iterable<unknown>,
    replacer?: any,
    options?: JsonStreamStringifyOptions,
): Generator<Uint8Array> {
    for (const chunk of jsonLinesStringify(values, replacer, options)) {
        yield stringToBytes(chunk)
    }
}

/**
 * Asynchronously serializes values (sync or async iterable) as JSON Lines.
 * See {@link jsonLinesStringify}.
 */
export async function* jsonLinesStringifyAsync(
    values: AsyncIterable<unknown> | Iterable<unknown>,
    replacer?: any,
    options?: JsonStreamStringifyOptions,
): AsyncGenerator<string> {
    for await (const value of values) {
        yield* jsonLinesStringifyLine(value, replacer, options)
    }
}

/**
 * Asynchronously serializes values as JSON Lines, yielding Uint8Array chunks.
 * See {@link jsonLinesStringify}.
 */
export async function* jsonLinesStringifyBytesAsync(
    values: AsyncIterable<unknown> | Iterable<unknown>,
    replacer?: any,
    options?: JsonStreamStringifyOptions,
): AsyncGenerator<Uint8Array> {
    for await (const chunk of jsonLinesStringifyAsync(
        values,
        replacer,
        options,
    )) {
        yield stringToBytes(chunk)
    }
}
