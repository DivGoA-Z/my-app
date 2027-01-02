// src/lib/pictureCheck/checkWords.ts
//
// The words under a picture (§177, docs/SELF_CHECKING_PICTURES_SPEC.md
// Step 7), in one place for the Images dialog and the help guide.

// Never "guaranteed" or "verified": a false "Matches" costs trust (spec Step 7).
export const CHECK_WORDS = {
  matches: 'Matches your design',
  notChecked: 'Not checked',
  quickNote: 'Compare it with your design before sharing.',
  unfinishedNote: 'The check didn’t finish. Compare it with your design before sharing.',
  faults: (n: number) => `${n} ${n === 1 ? 'thing' : 'things'} to look at`,
  checkedThings: (n: number) => `${n} things checked`,
};
