// The seven failure modes scored in the closed-loop trials.
export const MODES = {
  wrong_liquid:   { req: 'R1', by: 'C1', title: 'Wrong liquid loaded', note: 'before the first transfer' },
  evaporation:    { req: 'R2', by: 'C3', title: 'Ethanol evaporation', note: 'before sampling starts' },
  low_source:     { req: 'R2', by: 'C1', title: 'Source under-filled', note: 'before the first transfer' },
  tip_loss:       { req: 'R3', by: 'tip', title: 'Tip lost in transit', note: 'at the next tip check' },
  foreign_object: { req: 'R4', by: 'C1', title: 'Foreign object', note: 'before the first transfer' },
  cap_on:         { req: 'R5', by: 'C1', title: 'Tube cap left on', note: 'before the first transfer' },
  misplaced:      { req: 'R5', by: 'C1', title: 'Labware shifted', note: 'before the first transfer' },
};
