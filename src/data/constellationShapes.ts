/** A few well-known shapes, as lines from star to star (Hipparcos numbers). */
export const SHAPES: { name: string; lines: number[][] }[] = [
  { name: 'Big Dipper', lines: [[67301, 65378, 62956, 59774, 54061, 53910, 58001, 59774]] },
  { name: 'Cassiopeia', lines: [[746, 3179, 4427, 6686, 8886]] },
  { name: 'Leo', lines: [[57632, 54872, 50583, 49583, 49669, 54879, 57632], [54872, 54879], [50583, 50335, 48455, 47908]] },
  { name: 'Orion', lines: [[27989, 26727, 27366, 24436, 25930, 25336, 26207, 27989, 25336], [26727, 26311, 25930]] },
  { name: 'Southern Cross', lines: [[60718, 61084], [62434, 59747]] },
];
