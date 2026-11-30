# Methodology

Ghost Work answers one question: **how much work does a process really consume, compared with what the
organization believes?** It reconstructs that work from authorized event logs, explains each piece, and is honest
about what is measured and what is estimated.

## Definitions

- **Official time** of a case: the sum of the standard minutes of the official steps that occurred (first occurrence).
- **Ghost time:** every other minute of effort in the case — preparation, searching, corrections, verification,
  confirmations, duplicate entry, error resolution, overruns of official steps and interruptions.
- **Waiting:** idle gaps between consecutive steps longer than `minWait` and up to `maxWait`. Waiting adds to lead
  time, not to effort, and is excluded from the cost projection by default.
- **Parked time:** gaps longer than `maxWait`. Not counted at all; reported as a count.
- **Real time** = official + ghost + waiting. **Multiplier** = real / official. **Invisible share** = (ghost + waiting) / real.

## How work is classified

A pipeline of explainable rules (see [ARCHITECTURE.md](ARCHITECTURE.md)). Each piece of work records the rule, a
reason in plain language and a confidence:

| Rule | Confidence | Example reason |
| --- | ---: | --- |
| Category in the source data | 1.00 | "Category provided by the source data." |
| Explicit mapping in the process | 0.95 | "Mapped explicitly in the process definition." |
| Official step repeated in a case | 0.90 | "Official step repeated in the same case (occurrence #2): rework." |
| Keywords (English and Spanish) | 0.70 | "Activity name contains "correct"." |
| Channel outside official systems | 0.60 | "Happens in "WhatsApp" (phone/chat), outside the official systems." |
| Before the first official step | 0.50 | "Happens before the first official step of the case." |
| Fallback | 0.30 | "Not part of the official process and no rule recognized it." |

The report's **reconstruction confidence** is the minutes-weighted average over all hidden time. When it is low, add
`activityCategories` to the process definition or a `category` column to the data.

## Detectors

- **Overrun:** an official step that takes at least 0.5 min longer than its standard.
- **Interruptions:** a person leaves case A for case B while still having pending work on A, then comes back.
  Each return is charged `switchCostMinutes` (an estimate, confidence 0.4).
- **Failure demand:** for each failing step T (status `error`, `rejected`… or an error-resolution activity) and each
  hidden activity G, compare P(G after T fails) with P(G when T did not fail). G is failure demand when it happens in
  at least 50% of failing cases, in at most 20% of the others, at least 3 times and with a lift of 3 or more.
- **Key-person dependency:** an activity with at least 5 occurrences where one person performs 80% or more, in data
  with at least 3 people.
- **Handoffs:** changes of actor between consecutive steps of a case.

## Limits

- Ghost Work sees only what some source recorded. Work that leaves no trace at all (a hallway conversation) needs a
  source such as a short time diary; the format accepts it like any other log.
- Keyword rules can be wrong for unusual names. Every classification is visible and overridable.
- Interruption costs and monthly projections are estimates and are labeled as such.
- Correlation is not causation: failure demand shows a strong, explainable association, which should be confirmed
  with the people who do the work.

## Ethics

Ghost Work measures **processes, not people**. Names are pseudonymized by default, findings talk about activities,
and the project does not accept features that rank or monitor individual workers. Hidden work is usually a symptom
of a broken process, and the people doing it are the ones keeping the process alive.
