import type { AlgCaseEntry } from './ollPllData';

// Complete 41 standard F2L cases (FR slot), prioritized for modern rotationless fingertricks
export const F2L_41: AlgCaseEntry[] = [
  // Basic Inserts (1-4)
  { id: 'f2l-01', name: 'F2L 1 · Right Insert', group: 'Basic Inserts', alg: "U R U' R'", alt: "R' F R F'" },
  { id: 'f2l-02', name: 'F2L 2 · Front Insert', group: 'Basic Inserts', alg: "U' F' U F", alt: "y' U' R' U R" },
  { id: 'f2l-03', name: 'F2L 3 · Front Pair', group: 'Basic Inserts', alg: "F' U' F", alt: "y' R' U' R" },
  { id: 'f2l-04', name: 'F2L 4 · Right Pair', group: 'Basic Inserts', alg: "R U R'" },

  // Split & Separated Pairs (5-10)
  { id: 'f2l-05', name: 'F2L 5 · Split RU', group: 'Split Pairs', alg: "U' R U R' U2 R U' R'" },
  { id: 'f2l-06', name: 'F2L 6 · Wide Split', group: 'Split Pairs', alg: "U' r U' R' U R U r'", alt: "y' U R' U' R U2 R' U R" },
  { id: 'f2l-07', name: 'F2L 7 · Far Split RU', group: 'Split Pairs', alg: "U' R U2 R' U2 R U' R'" },
  { id: 'f2l-08', name: 'F2L 8 · Wide Far Split', group: 'Split Pairs', alg: "r' U2 R2 U R2 U r", alt: "y' U R' U2 R U2 R' U R" },
  { id: 'f2l-09', name: 'F2L 9 · Opp Split Front', group: 'Split Pairs', alg: "U' R U' R' U F' U' F", alt: "y' U R' U' R U' R' U' R" },
  { id: 'f2l-10', name: 'F2L 10 · Opp Split Right', group: 'Split Pairs', alg: "U' R U R' U R U R'" },

  // Connected Pairs (11-16)
  { id: 'f2l-11', name: 'F2L 11 · Flipped Adjacent F', group: 'Connected Pairs', alg: "U' R U2 R' U F' U' F", alt: "y' R U2 R2 U' R2 U' R'" },
  { id: 'f2l-12', name: 'F2L 12 · Flipped Adjacent R', group: 'Connected Pairs', alg: "R' U2 R2 U R2 U R", alt: "R U' R' U R U' R' U2 R U' R'" },
  { id: 'f2l-13', name: 'F2L 13 · Connected Front', group: 'Connected Pairs', alg: "U F' U F U' F' U' F", alt: "y' U R' U R U' R' U' R" },
  { id: 'f2l-14', name: 'F2L 14 · Connected Right', group: 'Connected Pairs', alg: "U' R U' R' U R U R'" },
  { id: 'f2l-15', name: 'F2L 15 · Twisted Pair F', group: 'Connected Pairs', alg: "F' U F U2 R U R'", alt: "R U R' U2 R U' R' U R U' R'" },
  { id: 'f2l-16', name: 'F2L 16 · Twisted Pair R', group: 'Connected Pairs', alg: "R U' R' U2 F' U' F" },

  // White Up (17-24)
  { id: 'f2l-17', name: 'F2L 17 · White Up Right', group: 'White Up', alg: "R U2 R' U' R U R'" },
  { id: 'f2l-18', name: 'F2L 18 · White Up Front', group: 'White Up', alg: "F' U2 F U F' U' F", alt: "y' R' U2 R U R' U' R" },
  { id: 'f2l-19', name: 'F2L 19 · White Up Split R', group: 'White Up', alg: "U R U2 R' U R U' R'" },
  { id: 'f2l-20', name: 'F2L 20 · White Up Split F', group: 'White Up', alg: "U' F' U2 F U' F' U F", alt: "y' U' R' U2 R U' R' U R" },
  { id: 'f2l-21', name: 'F2L 21 · White Up Far R', group: 'White Up', alg: "U2 R U R' U R U' R'", alt: "R U' R' U2 R U R'" },
  { id: 'f2l-22', name: 'F2L 22 · White Up Wide', group: 'White Up', alg: "r U' r' U2 r U r'", alt: "U2 F' U' F U' F' U F" },
  { id: 'f2l-23', name: 'F2L 23 · White Up Connected R', group: 'White Up', alg: "U2 R2 U2 R' U' R U' R2", alt: "R U R' U2 R U R' U' R U R'" },
  { id: 'f2l-24', name: 'F2L 24 · White Up Connected F', group: 'White Up', alg: "U2 F2 U2 F U F' U F2", alt: "y' U2 R2 U2 R U R' U R2" },

  // Corner in Slot (25-30)
  { id: 'f2l-25', name: 'F2L 25 · Corner Solved (F)', group: 'Corner in Slot', alg: "U' F' U F U R U' R'", alt: "U' R' F R F' R U R'" },
  { id: 'f2l-26', name: 'F2L 26 · Corner Solved (R)', group: 'Corner in Slot', alg: "U R U' R' U' F' U F" },
  { id: 'f2l-27', name: 'F2L 27 · Corner Front Twist R', group: 'Corner in Slot', alg: "R U' R' U R U' R'" },
  { id: 'f2l-28', name: 'F2L 28 · Corner Right Twist F', group: 'Corner in Slot', alg: "F' U F U' F' U F", alt: "y' R' U R U' R' U R" },
  { id: 'f2l-29', name: 'F2L 29 · Corner Front Twist F', group: 'Corner in Slot', alg: "F' U' F U F' U' F", alt: "y' R' U' R U R' U' R" },
  { id: 'f2l-30', name: 'F2L 30 · Corner Right Twist R', group: 'Corner in Slot', alg: "R U R' U' R U R'" },

  // Edge in Slot (31-36)
  { id: 'f2l-31', name: 'F2L 31 · Edge Flipped White Up', group: 'Edge in Slot', alg: "U' R' F R F' R U' R'" },
  { id: 'f2l-32', name: 'F2L 32 · Triple Sexy', group: 'Edge in Slot', alg: "R U R' U' R U R' U' R U R'" },
  { id: 'f2l-33', name: 'F2L 33 · Edge Solved White F', group: 'Edge in Slot', alg: "U' R U' R' U2 R U' R'" },
  { id: 'f2l-34', name: 'F2L 34 · Edge Solved White R', group: 'Edge in Slot', alg: "U R U R' U2 R U R'" },
  { id: 'f2l-35', name: 'F2L 35 · Edge Flipped White F', group: 'Edge in Slot', alg: "U' R U R' U F' U' F" },
  { id: 'f2l-36', name: 'F2L 36 · Edge Flipped White R', group: 'Edge in Slot', alg: "U F' U' F U' R U R'" },

  // Both in Slot (37-41)
  { id: 'f2l-37', name: 'F2L 37 · Flipped Edge in Slot', group: 'Both in Slot', alg: "R2 U2 F R2 F' U2 R' U R'" },
  { id: 'f2l-38', name: 'F2L 38 · Twisted Corner F (Solved E)', group: 'Both in Slot', alg: "R U' R' U' R U R' U2 R U' R'" },
  { id: 'f2l-39', name: 'F2L 39 · Twisted Corner R (Solved E)', group: 'Both in Slot', alg: "R U' R' U R U2 R' U R U' R'" },
  { id: 'f2l-40', name: 'F2L 40 · Twisted Corner F (Flipped E)', group: 'Both in Slot', alg: "R U' R' U' R U' R' U F' U' F" },
  { id: 'f2l-41', name: 'F2L 41 · Twisted Corner R (Flipped E)', group: 'Both in Slot', alg: "F' U F U' R U R' U R U R'" },
];
