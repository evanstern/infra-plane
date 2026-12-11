// state-rules.mjs — the pure state-table rules of the Signal gate (spec 002, spec 031).
//
// checkStateRules(states, spec) returns an array of failure messages (empty when the table is
// sound). `states` is the STATES array from lib/states.ts; `spec` is contrast-pairs.json.
//
//   entries: duplicate entries, a missing label, a missing icon;
//   rule 1: every family uses at least two rungs;
//   rule 2: no rung holds more than three states of one family;
//   rule 3: states of one family that share a rung differ in icon;
//   rule 4: reserved hues: only listed states use a reserved hue, and listed destructive
//           states must use the warn hue;
//   rule 5: within each declared view set, no two states on the solid rung from different
//           families share an icon unless they also share a hue.

export function checkStateRules(states, spec) {
  const problems = [];
  const fail = (msg) => problems.push(msg);

  const familyRungs = new Map();
  const seen = new Set();
  for (const s of states) {
    const key = `${s.family}:${s.state}`;
    if (seen.has(key)) fail(`state table: duplicate entry ${key}`);
    seen.add(key);
    if (!s.label?.trim()) fail(`state table: ${key} has no label`);
    if (!s.icon) fail(`state table: ${key} has no icon`);

    const rungs = familyRungs.get(s.family) ?? new Map();
    const onRung = rungs.get(s.rung) ?? [];
    onRung.push(s);
    rungs.set(s.rung, onRung);
    familyRungs.set(s.family, rungs);
  }

  for (const [family, rungs] of familyRungs) {
    // Rule 1: at least two rungs per family.
    if (rungs.size < 2) fail(`state table rule 1: family ${family} uses only ${rungs.size} rung`);
    for (const [rung, list] of rungs) {
      // Rule 2: no rung holds more than three states of one family.
      if (list.length > 3) {
        fail(`state table rule 2: family ${family} has ${list.length} states on the ${rung} rung`);
      }
      // Rule 3: states that share a rung differ in icon.
      const byIcon = new Map();
      for (const s of list) {
        byIcon.set(s.icon, [...(byIcon.get(s.icon) ?? []), s.state]);
      }
      for (const [icon, names] of byIcon) {
        if (names.length > 1) {
          fail(
            `state table rule 3: ${family} states ${names.join(", ")} share the ${rung} rung and the icon ${icon}`,
          );
        }
      }
    }
  }

  // Rule 4: reserved hues.
  const reserved = spec.reservedHues ?? {};
  for (const [hue, { states: allowed }] of Object.entries(reserved)) {
    for (const s of states) {
      if (s.hue === hue && !allowed.includes(s.state)) {
        fail(`state table rule 4: ${s.family}:${s.state} uses the reserved ${hue} hue`);
      }
    }
  }
  if (reserved.warn) {
    for (const s of states) {
      if (reserved.warn.states.includes(s.state) && s.hue !== "warn") {
        fail(`state table rule 4: ${s.family}:${s.state} is destructive and must use the warn hue`);
      }
    }
  }

  // Rule 5: solid-rung icons shown together do not clash across families on different hues.
  for (const view of spec.viewSets ?? []) {
    const inView = new Set(view.families);
    const byIcon = new Map();
    for (const s of states) {
      if (s.rung !== "solid" || !inView.has(s.family)) continue;
      byIcon.set(s.icon, [...(byIcon.get(s.icon) ?? []), s]);
    }
    for (const [icon, list] of byIcon) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (a.family !== b.family && a.hue !== b.hue) {
            fail(
              `state table rule 5: view ${view.name}: ${a.family}:${a.state} (${a.hue}) and ${b.family}:${b.state} (${b.hue}) share the solid rung and the icon ${icon}`,
            );
          }
        }
      }
    }
  }

  return problems;
}
