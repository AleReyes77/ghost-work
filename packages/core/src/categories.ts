import type { GhostCategory, Locale, WorkCategory } from './types.js';

interface CategoryInfo {
  label: Record<Locale, string>;
  description: Record<Locale, string>;
}

export const CATEGORY_INFO: Record<WorkCategory, CategoryInfo> = {
  official: {
    label: { en: 'Official work', es: 'Trabajo oficial' },
    description: {
      en: 'The work the organization counts and plans for.',
      es: 'El trabajo que la organización contabiliza y planifica.',
    },
  },
  preparation: {
    label: { en: 'Preparation', es: 'Preparación' },
    description: {
      en: 'Getting ready before the official step can even start.',
      es: 'Alistar todo antes de que el paso oficial pueda empezar.',
    },
  },
  search: {
    label: { en: 'Searching for missing information', es: 'Buscar información faltante' },
    description: {
      en: 'Hunting down data that should have arrived with the case.',
      es: 'Conseguir datos que deberían haber llegado con el caso.',
    },
  },
  correction: {
    label: { en: 'Corrections & rework', es: 'Correcciones y retrabajo' },
    description: {
      en: 'Fixing or redoing work that was already done once.',
      es: 'Arreglar o rehacer trabajo que ya se había hecho.',
    },
  },
  verification: {
    label: { en: 'Verification', es: 'Verificación' },
    description: {
      en: 'Double-checking because the result cannot be trusted as is.',
      es: 'Revisar dos veces porque el resultado no es confiable por sí solo.',
    },
  },
  confirmation: {
    label: { en: 'Confirming through another channel', es: 'Confirmar por otro medio' },
    description: {
      en: 'Calls, emails and chats that live outside the official system.',
      es: 'Llamadas, correos y chats que viven fuera del sistema oficial.',
    },
  },
  'duplicate-entry': {
    label: { en: 'Duplicate entry in another system', es: 'Actualizar otro sistema (doble captura)' },
    description: {
      en: 'Typing the same data again into a spreadsheet or a second system.',
      es: 'Volver a escribir los mismos datos en una hoja de cálculo u otro sistema.',
    },
  },
  'error-resolution': {
    label: { en: 'Resolving unrecorded errors', es: 'Resolver errores no registrados' },
    description: {
      en: 'Troubleshooting failures that never become a ticket.',
      es: 'Resolver fallas que nunca se convierten en un ticket.',
    },
  },
  waiting: {
    label: { en: 'Waiting', es: 'Esperas' },
    description: {
      en: 'Time the case spends blocked between steps.',
      es: 'Tiempo que el caso pasa bloqueado entre pasos.',
    },
  },
  overrun: {
    label: { en: 'Official step overrun', es: 'Exceso del paso oficial' },
    description: {
      en: 'The official step itself takes longer than its standard time.',
      es: 'El propio paso oficial tarda más que su tiempo estándar.',
    },
  },
  interruption: {
    label: { en: 'Interruptions', es: 'Interrupciones' },
    description: {
      en: 'Estimated refocus cost when people are pulled off a case and come back.',
      es: 'Costo estimado de retomar el foco cuando alguien deja un caso y vuelve.',
    },
  },
  other: {
    label: { en: 'Other unaccounted work', es: 'Otro trabajo no contabilizado' },
    description: {
      en: 'Work that is not part of the official process and fits no other bucket.',
      es: 'Trabajo que no forma parte del proceso oficial y no encaja en otra categoría.',
    },
  },
};

export const GHOST_CATEGORIES: readonly GhostCategory[] = [
  'preparation',
  'search',
  'correction',
  'verification',
  'confirmation',
  'duplicate-entry',
  'error-resolution',
  'waiting',
  'overrun',
  'interruption',
  'other',
];

export const WORK_CATEGORIES: readonly WorkCategory[] = ['official', ...GHOST_CATEGORIES];

export function isWorkCategory(value: unknown): value is WorkCategory {
  return typeof value === 'string' && (WORK_CATEGORIES as readonly string[]).includes(value);
}

export function categoryLabel(category: WorkCategory, locale: Locale): string {
  return CATEGORY_INFO[category].label[locale];
}

/**
 * Keyword rules, evaluated in order against the normalized activity name
 * (lower-case, no accents). English and Spanish vocabulary. Order matters:
 * the first match wins, so more specific intents come first.
 */
export const KEYWORD_RULES: readonly { category: GhostCategory; pattern: RegExp }[] = [
  {
    category: 'waiting',
    pattern: /\b(wait\w*|on hold|queued?|idle|esper\w*|en espera|en cola)\b/,
  },
  // "Correct errors" is a correction; "Resolve sync error" is error resolution.
  {
    category: 'correction',
    pattern:
      /\b(correct\w*|fix\w*|amend\w*|rework\w*|redo|re-do|adjust\w*|repair\w*|undo|revert\w*|correg\w*|correcc\w*|arregl\w*|rehac\w*|ajust\w*|enmend\w*|subsan\w*|repar\w*)\b/,
  },
  {
    category: 'error-resolution',
    pattern:
      /\b(errors?|exceptions?|incidents?|bugs?|failures?|failed|crash\w*|troubleshoot\w*|resolv\w*|resolve|incidencias?|fallas?|fallos?|excepcion\w*)\b/,
  },
  {
    category: 'verification',
    pattern:
      /\b(verif\w*|check\w*|review\w*|validat\w*|inspect\w*|audit\w*|reconcil\w*|compar\w*|revis\w*|valid\w*|comprob\w*|cotej\w*|concili\w*|chequ\w*)\b/,
  },
  {
    category: 'search',
    pattern:
      /\b(search\w*|look(ing)? up|lookup|find\w*|locat\w*|hunt\w*|missing|request\w* info\w*|ask\w* for|gather\w* info\w*|busc\w*|consult\w*|localiz\w*|faltant\w*|falta\w*|averigu\w*|pedir|solicit\w* (info\w*|datos))\b/,
  },
  {
    category: 'confirmation',
    pattern:
      /\b(confirm\w*|call\w*|phone\w*|e-?mail\w*|mail\w*|whatsapp|chat\w*|sms|text message|messag\w*|follow[- ]?up|llam\w*|telefon\w*|correo\w*|mensaj\w*|seguimiento|avis\w*)\b/,
  },
  {
    category: 'duplicate-entry',
    pattern:
      /\b(re-?enter\w*|re-?key\w*|re-?typ\w*|cop(y|ies|ied|ying)|transcrib\w*|past(e|ing)|spreadsheets?|excel|sheets?|updat\w*|sync\w* manual\w*|manual\w* sync\w*|captur\w*|transcrib\w*|copi\w*|digit\w*|hojas?|planillas?|actualiz\w*|registr\w* en|pasar a)\b/,
  },
  {
    category: 'preparation',
    pattern:
      /\b(prepar\w*|setup|set up|gather\w*|collect\w*|print\w*|download\w*|open\w*|log ?in|organi[sz]\w*|alist\w*|reun\w*|recopil\w*|imprim\w*|descarg\w*|abrir|organiz\w*)\b/,
  },
];

/** Systems/channels that, when not official, reveal the kind of ghost work. */
export const CHANNEL_RULES: readonly { category: GhostCategory; pattern: RegExp; channel: string }[] = [
  { category: 'confirmation', pattern: /\b(e-?mail|mail|outlook|gmail|correo)\b/, channel: 'email' },
  {
    category: 'confirmation',
    pattern: /\b(phone|call|telefono|whatsapp|chat|teams|slack|sms|llamada)\b/,
    channel: 'phone/chat',
  },
  {
    category: 'duplicate-entry',
    pattern: /\b(excel|spreadsheet|sheets?|csv|hoja|planilla|paper|papel|notebook|cuaderno)\b/,
    channel: 'spreadsheet/paper',
  },
];

const FAILURE_STATUS = new Set([
  'error',
  'failed',
  'fail',
  'failure',
  'rejected',
  'exception',
  'ko',
  'invalid',
  'fallido',
  'fallo',
  'falla',
  'rechazado',
  'rechazada',
  'invalido',
]);

export function isFailureStatus(status: string | undefined): boolean {
  return status !== undefined && FAILURE_STATUS.has(status);
}
