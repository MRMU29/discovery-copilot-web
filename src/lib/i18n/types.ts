import type { zhHans } from './dictionaries/zh-Hans'

/**
 * Dictionary shape contract: every locale dictionary is typed against the base
 * zh-Hans object. Kept in its own module so the seven lazy dictionaries never
 * import the runtime store (`index.ts`) just for a type.
 */
export type Dict = typeof zhHans
