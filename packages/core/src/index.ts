/**
 * @ghost-work/core — the open engine of Ghost Work.
 *
 * Copyright (C) 2026 Alejandro Reyes
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * "Ghost Work" and its logo are trademarks of the author and are not licensed
 * under the AGPL. See TRADEMARKS.md.
 */
export { analyze, analyzeInput, pseudonymize, type AnalyzeInput } from './analyze.js';
export { buildPipeline, BUILT_IN_CLASSIFIERS, classifyCase } from './classify.js';
export {
  CATEGORY_INFO,
  categoryLabel,
  GHOST_CATEGORIES,
  isFailureStatus,
  isWorkCategory,
  KEYWORD_RULES,
  WORK_CATEGORIES,
} from './categories.js';
export { csvToObjects, parseCsv } from './csv.js';
export { formatNumber } from './i18n.js';
export { GhostWorkInputError, loadEvents, parseTimestamp, type LoadOptions, type LoadResult } from './load.js';
export { toMarkdown } from './markdown.js';
export { normalizeProcess } from './process.js';
export { normalizeKey } from './text.js';
export { ENGINE_VERSION } from './version.js';
export type * from './types.js';
