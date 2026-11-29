import { describe, expect, it } from 'vitest'
import { YamlDocument } from '../../src/index.js'

describe('byte order mark', () => {
    it('ignores a leading BOM', () => {
        expect(new YamlDocument('﻿a: 1\n').read()).toEqual({ a: 1 })
    })

    it('keeps U+FEFF at the start of a quoted value', () => {
        expect(new YamlDocument('a: "﻿x"\n').read()).toEqual({
            a: '﻿x',
        })
    })
})
