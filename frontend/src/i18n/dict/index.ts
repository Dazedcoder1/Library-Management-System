import type { Row } from '../translate'
import { COMMON } from './common'
import { READER } from './reader'
import { STAFF } from './staff'

export const ROWS: readonly Row[] = [...COMMON, ...READER, ...STAFF]
