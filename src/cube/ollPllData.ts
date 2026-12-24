export interface AlgCaseEntry {
  id: string;
  name: string;
  group: string;
  alg: string;
  alt?: string;
}

export const OLL_57: AlgCaseEntry[] = [
  // OCLL (Cross Solved)
  { id: 'oll-21', name: 'OLL 21 (H)', group: 'OCLL', alg: "R U2 R' U' R U R' U' R U' R'", alt: "R U R' U R U' R' U R U2 R'" },
  { id: 'oll-22', name: 'OLL 22 (Pi)', group: 'OCLL', alg: "R U2 R2 U' R2 U' R2 U2 R" },
  { id: 'oll-23', name: 'OLL 23 (Headlights)', group: 'OCLL', alg: "R2 D R' U2 R D' R' U2 R'", alt: "R2 D' R U2 R' D R U2 R" },
  { id: 'oll-24', name: 'OLL 24 (Chameleon)', group: 'OCLL', alg: "r U R' U' r' F R F'" },
  { id: 'oll-25', name: 'OLL 25 (Bowtie)', group: 'OCLL', alg: "F' r U R' U' r' F R" },
  { id: 'oll-26', name: 'OLL 26 (Antisune)', group: 'OCLL', alg: "R U2 R' U' R U' R'", alt: "R' U' R U' R' U2 R" },
  { id: 'oll-27', name: 'OLL 27 (Sune)', group: 'OCLL', alg: "R U R' U R U2 R'" },

  // Edges Only (Corners Oriented)
  { id: 'oll-28', name: 'OLL 28 (Stealth)', group: 'Edges Only', alg: "r U R' U' M U R U' R'" },
  { id: 'oll-57', name: 'OLL 57 (H-Edges)', group: 'Edges Only', alg: "R U R' U' M' U R U' r'" },

  // T-Shapes
  { id: 'oll-33', name: 'OLL 33 (Key)', group: 'T-Shape', alg: "R U R' U' R' F R F'" },
  { id: 'oll-45', name: 'OLL 45 (Suit Up)', group: 'T-Shape', alg: "F R U R' U' F'" },

  // Square Shapes
  { id: 'oll-5', name: 'OLL 5 (Left Square)', group: 'Square', alg: "r' U2 R U R' U r" },
  { id: 'oll-6', name: 'OLL 6 (Right Square)', group: 'Square', alg: "r U2 R' U' R U' r'" },

  // C-Shapes
  { id: 'oll-34', name: 'OLL 34 (City)', group: 'C-Shape', alg: "R U R2 U' R' F R U R U' F'", alt: "f R f' U' r' U' R U M'" },
  { id: 'oll-46', name: 'OLL 46 (Seein Headlights)', group: 'C-Shape', alg: "R' U' R' F R F' U R" },

  // W-Shapes
  { id: 'oll-36', name: 'OLL 36 (Wario)', group: 'W-Shape', alg: "L' U' L U' L' U L U L F' L' F", alt: "R' U' R U' R' U R U l U' R' U x" },
  { id: 'oll-38', name: 'OLL 38 (Mario)', group: 'W-Shape', alg: "R U R' U R U' R' U' R' F R F'" },

  // P-Shapes
  { id: 'oll-31', name: 'OLL 31 (Couch)', group: 'P-Shape', alg: "R' U' F U R U' R' F' R" },
  { id: 'oll-32', name: 'OLL 32 (Anti-Couch)', group: 'P-Shape', alg: "S R U R' U' R' F R f'", alt: "L U F' U' L' U L F L'" },
  { id: 'oll-43', name: 'OLL 43 (Anti-P)', group: 'P-Shape', alg: "R' U' F' U F R", alt: "f' L' U' L U f" },
  { id: 'oll-44', name: 'OLL 44 (P)', group: 'P-Shape', alg: "f R U R' U' f'" },

  // Fish Shapes
  { id: 'oll-9', name: 'OLL 9 (Kite)', group: 'Fish', alg: "R U R' U' R' F R2 U R' U' F'" },
  { id: 'oll-10', name: 'OLL 10 (Anti-Kite)', group: 'Fish', alg: "R U R' U R' F R F' R U2 R'" },
  { id: 'oll-35', name: 'OLL 35 (Fish Salad)', group: 'Fish', alg: "R U2 R2 F R F' R U2 R'" },
  { id: 'oll-37', name: 'OLL 37 (Mounted Fish)', group: 'Fish', alg: "F R' F' R U R U' R'" },

  // Small Lightning Bolts
  { id: 'oll-7', name: 'OLL 7 (Wide Sune)', group: 'Lightning', alg: "r U R' U R U2 r'" },
  { id: 'oll-8', name: 'OLL 8 (Wide Antisune)', group: 'Lightning', alg: "r' U' R U' R' U2 r" },
  { id: 'oll-11', name: 'OLL 11 (Downstairs)', group: 'Lightning', alg: "r' R2 U R' U R U2 R' U M'" },
  { id: 'oll-12', name: 'OLL 12 (Upstairs)', group: 'Lightning', alg: "M' R' U' R U' R' U2 R U' R r'", alt: "r R2 U' R U' R' U2 R U' M" },

  // Big Lightning Bolts
  { id: 'oll-39', name: 'OLL 39 (Fung)', group: 'Lightning', alg: "R U R' F' U' F U R U2 R'", alt: "L F' L' U' L U F U' L'" },
  { id: 'oll-40', name: 'OLL 40 (Anti-Fung)', group: 'Lightning', alg: "R' F R U R' U' F' U R" },

  // Knight Move Shapes
  { id: 'oll-13', name: 'OLL 13 (Gun)', group: 'Knight', alg: "F U R U' R2 F' R U R U' R'" },
  { id: 'oll-14', name: 'OLL 14 (Anti-Gun)', group: 'Knight', alg: "R' F R U R' F' R F U' F'" },
  { id: 'oll-15', name: 'OLL 15 (Squeegee)', group: 'Knight', alg: "r' U' r R' U' R U r' U r" },
  { id: 'oll-16', name: 'OLL 16 (Anti-Squeegee)', group: 'Knight', alg: "r U r' R U R' U' r U' r'" },

  // Small L-Shapes
  { id: 'oll-47', name: 'OLL 47 (Anti-Breakneck)', group: 'Small L', alg: "R' U' R' F R F' R' F R F' U R", alt: "F' L' U' L U L' U' L U F" },
  { id: 'oll-48', name: 'OLL 48 (Breakneck)', group: 'Small L', alg: "F R U R' U' R U R' U' F'" },
  { id: 'oll-49', name: 'OLL 49 (Right Back Squeezy)', group: 'Small L', alg: "r U' r2 U r2 U r2 U' r" },
  { id: 'oll-50', name: 'OLL 50 (Right Front Squeezy)', group: 'Small L', alg: "r' U r2 U' r2 U' r2 U r'" },
  { id: 'oll-53', name: 'OLL 53 (Frying Pan)', group: 'Small L', alg: "r' U2 R U R' U' R U R' U r" },
  { id: 'oll-54', name: 'OLL 54 (Anti-Frying Pan)', group: 'Small L', alg: "r U2 R' U' R U R' U' R U' r'" },

  // Line / I-Shapes
  { id: 'oll-51', name: 'OLL 51 (Bottlecap)', group: 'Line', alg: "f R U R' U' R U R' U' f'" },
  { id: 'oll-52', name: 'OLL 52 (Rice Cooker)', group: 'Line', alg: "R' F' U' F U' R U R' U R", alt: "R U R' U R U' B U' B' R'" },
  { id: 'oll-55', name: 'OLL 55 (Highway)', group: 'Line', alg: "r U2 R2 F R F' U2 r' F R F'", alt: "R' F R U R U' R2 F' R2 U' R' U R U R'" },
  { id: 'oll-56', name: 'OLL 56 (Streetlights)', group: 'Line', alg: "r U r' U R U' R' U R U' R' r U' r'" },

  // Awkward Shapes
  { id: 'oll-29', name: 'OLL 29 (Spotted Chameleon)', group: 'Awkward', alg: "R U R' U' R U' R' F' U' F R U R'", alt: "r2 D' r U r' D r2 U' r' U' r" },
  { id: 'oll-30', name: 'OLL 30 (Anti-Spotted)', group: 'Awkward', alg: "F U R U2 R' U' R U2 R' U' F'", alt: "f R U R2 U' R' U R2 U' R' f'" },
  { id: 'oll-41', name: 'OLL 41 (Dalmatian)', group: 'Awkward', alg: "R U R' U R U2 R' F R U R' U' F'" },
  { id: 'oll-42', name: 'OLL 42 (Lefty Dalmatian)', group: 'Awkward', alg: "R' U' R U' R' U2 R F R U R' U' F'" },

  // Dot Cases
  { id: 'oll-1', name: 'OLL 1 (Runway)', group: 'Dot', alg: "R U2 R2 F R F' U2 R' F R F'" },
  { id: 'oll-2', name: 'OLL 2 (Zamboni)', group: 'Dot', alg: "r U r' U2 r U2 R' U2 R U' r'", alt: "F R U R' U' F' f R U R' U' f'" },
  { id: 'oll-3', name: 'OLL 3 (Anti-Mouse)', group: 'Dot', alg: "f R U R' U' f' U' F R U R' U' F'", alt: "r' R2 U R' U r U2 r' U M'" },
  { id: 'oll-4', name: 'OLL 4 (Mouse)', group: 'Dot', alg: "f R U R' U' f' U F R U R' U' F'", alt: "M U' r U2 r' U' R U' R' M'" },
  { id: 'oll-17', name: 'OLL 17 (Slash)', group: 'Dot', alg: "R U R' U R' F R F' U2 R' F R F'" },
  { id: 'oll-18', name: 'OLL 18 (Crown)', group: 'Dot', alg: "r U R' U R U2 r2 U' R U' R' U2 r" },
  { id: 'oll-19', name: 'OLL 19 (Bunny)', group: 'Dot', alg: "S' R U R' S U' R' F R F'", alt: "r' R U R U R' U' M' R' F R F'" },
  { id: 'oll-20', name: 'OLL 20 (X-Checkers)', group: 'Dot', alg: "r U R' U' M2 U R U' R' U' M'", alt: "S' R U R' S U' M' U R U' r'" },
];

export const PLL_21: AlgCaseEntry[] = [
  // Adjacent Corner Swaps
  { id: 'pll-t', name: 'T Perm', group: 'Adj', alg: "R U R' U' R' F R2 U' R' U' R U R' F'" },
  { id: 'pll-jb', name: 'Jb Perm', group: 'Adj', alg: "R U R' F' R U R' U' R' F R2 U' R'" },
  { id: 'pll-ja', name: 'Ja Perm', group: 'Adj', alg: "x R2 F R F' R U2 r' U r U2 x'", alt: "L' U' L F L' U' L U L F' L2 U L" },
  { id: 'pll-aa', name: 'Aa Perm', group: 'Adj', alg: "x R' U R' D2 R U' R' D2 R2 x'" },
  { id: 'pll-ab', name: 'Ab Perm', group: 'Adj', alg: "x R2 D2 R U R' D2 R U' R x'" },
  { id: 'pll-f', name: 'F Perm', group: 'Adj', alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R" },
  { id: 'pll-ra', name: 'Ra Perm', group: 'Adj', alg: "R U' R' U' R U R D R' U' R D' R' U2 R'" },
  { id: 'pll-rb', name: 'Rb Perm', group: 'Adj', alg: "R' U2 R U2 R' F R U R' U' R' F' R2" },

  // Edge-Only PLLs (EPLL)
  { id: 'pll-ua', name: 'Ua Perm', group: 'EPLL', alg: "R U' R U R U R U' R' U' R2", alt: "M2 U M U2 M' U M2" },
  { id: 'pll-ub', name: 'Ub Perm', group: 'EPLL', alg: "R2 U R U R' U' R' U' R' U R'", alt: "M2 U' M U2 M' U' M2" },
  { id: 'pll-h', name: 'H Perm', group: 'EPLL', alg: "M2 U M2 U2 M2 U M2" },
  { id: 'pll-z', name: 'Z Perm', group: 'EPLL', alg: "M' U M2 U M2 U M' U2 M2", alt: "M2 U M2 U M' U2 M2 U2 M'" },

  // Diagonal Corner Swaps
  { id: 'pll-y', name: 'Y Perm', group: 'Diag', alg: "F R U' R' U' R U R' F' R U R' U' R' F R F'" },
  { id: 'pll-v', name: 'V Perm', group: 'Diag', alg: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2" },
  { id: 'pll-e', name: 'E Perm', group: 'Diag', alg: "x' R U' R' D R U R' D' R U R' D R U' R' D' x" },
  { id: 'pll-na', name: 'Na Perm', group: 'Diag', alg: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'" },
  { id: 'pll-nb', name: 'Nb Perm', group: 'Diag', alg: "R' U R U' R' F' U' F R U R' F R' F' R U' R" },

  // G-Perms (Modern RUD Fingertricks)
  { id: 'pll-ga', name: 'Ga Perm', group: 'G-Perm', alg: "R2 U R' U R' U' R U' R2 U' D R' U R D'" },
  { id: 'pll-gb', name: 'Gb Perm', group: 'G-Perm', alg: "R' U' R U D' R2 U R' U R U' R U' R2 D" },
  { id: 'pll-gc', name: 'Gc Perm', group: 'G-Perm', alg: "R2 U' R U' R U R' U R2 U D' R U' R' D" },
  { id: 'pll-gd', name: 'Gd Perm', group: 'G-Perm', alg: "R U R' U' D R2 U' R U' R' U R' U R2 D'" },
];
