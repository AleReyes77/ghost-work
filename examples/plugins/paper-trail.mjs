/**
 * Example community plugin for Ghost Work.
 *
 * Detects "paper trail" work — printing, scanning, signing and filing — and
 * adds a finding with its cost. Load it with:
 *
 *   ghostwork analyze examples/order-processing --plugin ./examples/plugins/paper-trail.mjs
 *
 * Premium plugins use exactly this interface; they are simply distributed
 * privately and loaded on the server (see docs/OPEN-CORE.md).
 */
const PAPER = /\b(print\w*|scan\w*|sign\w*|fil(e|ing) (the )?paper\w*|fax\w*|imprim\w*|escane\w*|firm(a|ar)\w*|archiv\w*)\b/;

function normalize(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** @type {import('@ghost-work/core').GhostWorkPlugin} */
const paperTrail = {
  name: 'paper-trail',
  version: '1.0.0',
  tier: 'community',
  classifiers: [
    {
      id: 'paper-trail',
      priority: 45, // after official steps, before the built-in keyword rules
      classify({ key }) {
        const match = PAPER.exec(normalize(key));
        if (!match) return null;
        return {
          category: 'duplicate-entry',
          reason: `Paper handling ("${match[0]}").`,
          confidence: 0.75,
          ruleId: 'paper-trail',
        };
      },
    },
  ],
  findings(report, { locale }) {
    const rows = report.activities.filter((a) => a.reason.startsWith('Paper handling'));
    const minutes = rows.reduce((acc, r) => acc + r.minutesPerCase, 0);
    if (minutes < 0.5) return [];
    const value = minutes.toFixed(1);
    return [
      {
        id: 'paper',
        kind: 'plugin',
        severity: 3,
        title: locale === 'es' ? 'El papel sigue consumiendo tiempo' : 'Paper still eats time',
        message:
          locale === 'es'
            ? `Imprimir, escanear y firmar consume ${value} min por caso.`
            : `Printing, scanning and signing take ${value} min per case.`,
        evidence: { minutesPerCase: Number(value) },
      },
    ];
  },
};

export default paperTrail;
