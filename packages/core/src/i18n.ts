import { template } from './text.js';
import type { FindingKind, Locale } from './types.js';

type Messages = {
  waitingBefore: string;
  overrun: string;
  refocus: string;
  repeat: string;
  person: string;
  findings: Record<Exclude<FindingKind, 'plugin'>, { title: string; message: string }>;
};

const MESSAGES: Record<Locale, Messages> = {
  en: {
    waitingBefore: 'Waiting before "{activity}"',
    overrun: 'Overrun: {activity}',
    refocus: 'Refocus after interruption',
    repeat: 'Repeat: {activity}',
    person: 'Person',
    findings: {
      multiplier: {
        title: 'The process is {multiplier}× bigger than anyone thinks',
        message:
          '"{process}" is officially {official} min per {unit}, but it really consumes about {real} min. {invisible}% of the work never shows up in any report.',
      },
      'top-category': {
        title: 'Biggest hidden block: {category}',
        message:
          '{category} takes {minutes} min per {unit} on average — {share}% of all the invisible time.',
      },
      'off-system': {
        title: 'Work escapes the official systems',
        message:
          '{share}% of {unit}s need work outside the official systems ({channels}). None of it appears in the process metrics.',
      },
      'failure-demand': {
        title: '"{activity}" exists only because another step fails',
        message:
          'It happens in {withFailure}% of {unit}s where {triggerPhrase}, versus {withoutFailure}% otherwise ({lift}× more likely). It costs {minutes} min per {unit}.',
      },
      'key-person': {
        title: 'Only one person can do "{activity}"',
        message:
          '{actor} performed {share}% of the {occurrences} occurrences of "{activity}". If they are away, this work stops.',
      },
      rework: {
        title: 'Official work is done twice',
        message: '{share}% of {unit}s repeat "{activity}" — rework that the process does not count.',
      },
      interruptions: {
        title: 'People are constantly pulled off their work',
        message:
          '{count} interruptions detected: people leave one {unit} unfinished to start another, then come back. Estimated refocus cost: {minutes} min per {unit}.',
      },
      waiting: {
        title: 'Every {unit} waits {minutes} min between steps',
        message:
          'Waiting adds {minutes} min per {unit} to the lead time. {parked} {unit}s were parked for more than {max} min (not counted).',
      },
      handoffs: {
        title: 'Each {unit} changes hands {handoffs} times',
        message:
          'On average a {unit} passes through {handoffs} handoffs between people. Every handoff is a chance for delay and lost context.',
      },
      cost: {
        title: '{hours} hours a month nobody accounts for',
        message:
          'At {volume} {unit}s per month, the invisible work adds up to {hours} hours, about {currency} {cost}.',
      },
    },
  },
  es: {
    waitingBefore: 'Espera antes de "{activity}"',
    overrun: 'Exceso: {activity}',
    refocus: 'Retomar el foco tras una interrupción',
    repeat: 'Repetición: {activity}',
    person: 'Persona',
    findings: {
      multiplier: {
        title: 'El proceso es {multiplier}× más grande de lo que todos creen',
        message:
          '"{process}" oficialmente toma {official} min por {unit}, pero en realidad consume cerca de {real} min. El {invisible}% del trabajo no aparece en ningún informe.',
      },
      'top-category': {
        title: 'Mayor bloque oculto: {category}',
        message: '{category} consume {minutes} min por {unit} en promedio: el {share}% de todo el tiempo invisible.',
      },
      'off-system': {
        title: 'El trabajo se escapa de los sistemas oficiales',
        message:
          'El {share}% de los casos ({unit}) requiere trabajo fuera de los sistemas oficiales ({channels}). Nada de eso aparece en las métricas del proceso.',
      },
      'failure-demand': {
        title: '"{activity}" existe solo porque otro paso falla',
        message:
          'Ocurre en el {withFailure}% de los casos donde {triggerPhrase}, frente al {withoutFailure}% en los demás ({lift}× más probable). Cuesta {minutes} min por {unit}.',
      },
      'key-person': {
        title: 'Solo una persona sabe hacer "{activity}"',
        message:
          '{actor} realizó el {share}% de las {occurrences} veces que ocurrió "{activity}". Si no está, este trabajo se detiene.',
      },
      rework: {
        title: 'El trabajo oficial se hace dos veces',
        message: 'El {share}% de los casos ({unit}) repite "{activity}": retrabajo que el proceso no contabiliza.',
      },
      interruptions: {
        title: 'La gente es interrumpida constantemente',
        message:
          'Se detectaron {count} interrupciones: alguien deja un caso ({unit}) a medias y vuelve después. Costo estimado de retomar el foco: {minutes} min por {unit}.',
      },
      waiting: {
        title: 'Cada {unit} espera {minutes} min entre pasos',
        message:
          'Las esperas suman {minutes} min por {unit} al tiempo de ciclo. {parked} casos quedaron detenidos más de {max} min (no se cuentan).',
      },
      handoffs: {
        title: 'Cada {unit} cambia de manos {handoffs} veces',
        message:
          'En promedio cada {unit} pasa por {handoffs} traspasos entre personas. Cada traspaso es una oportunidad de demora y pérdida de contexto.',
      },
      cost: {
        title: '{hours} horas al mes que nadie contabiliza',
        message:
          'Con {volume} casos ({unit}) al mes, el trabajo invisible suma {hours} horas, cerca de {currency} {cost}.',
      },
    },
  },
};

export function messages(locale: Locale): Messages {
  return MESSAGES[locale];
}

export function formatFinding(
  locale: Locale,
  kind: Exclude<FindingKind, 'plugin'>,
  params: Record<string, string | number>,
): { title: string; message: string } {
  const entry = MESSAGES[locale].findings[kind];
  return { title: template(entry.title, params), message: template(entry.message, params) };
}

export function label(locale: Locale, key: 'waitingBefore' | 'overrun' | 'refocus' | 'repeat', params: Record<string, string> = {}): string {
  return template(MESSAGES[locale][key], params);
}

export function formatNumber(value: number, locale: Locale, decimals = 0): string {
  return value.toLocaleString(locale === 'es' ? 'es-NI' : 'en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
