export type TimeMode = 'default' | 'day';

export interface Theme {
  /** Light strip on the left-hand wall. */
  a: string;
  /** Light strip on the right-hand wall. */
  b: string;
  fog: string;
  skyLow: string;
  skyHigh: string;
  winWarm: string;
  winCool: string;
  lamp: string;
  haze: string;
  /** Key light colour. Cool white at night, low amber at dusk. */
  sun: string;
}

export interface LevelDef {
  id: number;
  name: string;
  blurb: string;
  /**
   * Corners in map view (x to the right, z up the page): x, z, height, corner radius.
   * The road runs straight between corners, like a real circuit.
   */
  points: [number, number, number, number][];
  /** Start line position, in metres along the first straight. */
  start: number;
  /** Half the road width in metres. */
  hw: number;
  laps: number;
  rivals: number;
  /** 1 = dry. Lower would be standing water. */
  grip: number;
  /** Added to rival pace. */
  pace: number;
  theme: Theme;
  seed: number;
  /** Covered sections, as fractions of a lap. */
  tunnels: [number, number][];
  /** City towers, dark forest, lakeside cabins, or snowy mountains. */
  biome: 'city' | 'forest' | 'shore' | 'winter';
  /** Warm evening light instead of night. */
  dusk: number;
  /** Direction toward the sun, for evening light. */
  sunDir?: [number, number, number];
  /** Dirt surface instead of asphalt. */
  mud: number;
  /** Open water beyond this line, in map view (normal x, normal z, offset). */
  water?: [number, number, number];
  /** Storm spire in map view (x, z, radius), if the circuit has one. */
  spire?: [number, number, number];
}

export const LEVELS: LevelDef[] = [
  {
    id: 0,
    name: 'Harbour Loop',
    blurb: 'Wet harbour streets, long bends. Good first circuit.',
    points: [
      [0, -300, 14, 70], [0, 320, 14, 75], [230, 400, 16, 70], [300, 170, 19, 60],
      [560, 200, 20, 70], [600, -120, 18, 55], [330, -60, 16, 70], [230, -330, 14, 60],
    ],
    start: 200,
    hw: 11, laps: 2, rivals: 5, grip: 1, pace: 0,
    theme: {
      a: '#26c6ff', b: '#ff9a1f', fog: '#0a1524', skyLow: '#1b3a5c', skyHigh: '#050a14',
      winWarm: '#ffc98a', winCool: '#a9dcff', lamp: '#dcecff', haze: '#1c6fa8', sun: '#bfd0ff',
    },
    biome: 'city', dusk: 0, mud: 0, seed: 11,
    tunnels: [],
    water: [-1, 0, 90],
  },
  {
    id: 1,
    name: 'Winter Pass',
    blurb: 'Ice road through green, snow-capped mountains.',
    points: [
      [0, -330, 13, 45], [0, 330, 14, 45], [260, 380, 23, 50], [290, 130, 32, 32],
      [-230, 150, 33, 50], [-290, -90, 26, 60], [-130, -170, 20, 30], [-190, -350, 15, 34],
    ],
    start: 175,
    hw: 10, laps: 2, rivals: 6, grip: 0.88, pace: 0.018,
    theme: {
      a: '#6fb7d9', b: '#6fbf7a', fog: '#101a22', skyLow: '#33506b', skyHigh: '#081018',
      winWarm: '#d9e8f2', winCool: '#b9d7ea', lamp: '#d7e6f2', haze: '#5f7f95', sun: '#dceeff',
    },
    biome: 'winter', dusk: 0, mud: 0, seed: 43,
    tunnels: [],
  },
  {
    id: 2,
    name: 'Blackpine Forest',
    blurb: 'A narrow road through dark pines. Storm overhead.',
    points: [
      [0, -330, 16, 40], [0, 180, 16, 36], [150, 300, 20, 44], [260, 180, 26, 30],
      [420, 240, 32, 34], [470, 420, 36, 40], [660, 430, 38, 32], [700, 220, 34, 55],
      [600, 60, 30, 34], [660, -120, 26, 32], [560, -300, 22, 36], [380, -220, 20, 30],
      [300, -360, 18, 30], [140, -300, 16, 30],
    ],
    start: 170,
    hw: 10, laps: 2, rivals: 5, grip: 0.96, pace: 0.02,
    theme: {
      a: '#3dff8a', b: '#ffb13d', fog: '#07120d', skyLow: '#0f2e22', skyHigh: '#030805',
      winWarm: '#ffd9a0', winCool: '#a9ffd4', lamp: '#e8fff2', haze: '#0e5c3a', sun: '#cfe8ff',
    },
    biome: 'forest', dusk: 0, mud: 0, seed: 104,
    tunnels: [[0.55, 0.6]],
  },
  {
    id: 3,
    name: 'Ember Lake',
    blurb: 'Evening sun, dirt surface, water on the fast side.',
    points: [
      [-40, -360, 10, 34], [-40, -40, 10, 50], [-10, 220, 11, 36], [120, 280, 12, 32],
      [170, 150, 12, 30], [120, 10, 11, 32], [150, -160, 11, 30], [60, -300, 10, 32],
    ],
    start: 160,
    hw: 10.5, laps: 2, rivals: 5, grip: 0.9, pace: 0.015,
    theme: {
      a: '#ff7a3d', b: '#37d6ff', fog: '#241019', skyLow: '#6e2f3a', skyHigh: '#0a0a18',
      winWarm: '#ffc27a', winCool: '#ff9db0', lamp: '#ffe6c8', haze: '#8a3a2a', sun: '#ff9a4d',
    },
    biome: 'shore', dusk: 1, mud: 1, seed: 118, sunDir: [-0.55, 0.13, 0.35],
    tunnels: [],
    water: [1, 0, 200],
  },
];

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface DifficultyDef {
  id: Difficulty;
  name: string;
  detail: string;
  /** Cornering pace, 1 = theoretical limit. */
  corner: number;
  power: number;
  top: number;
  /** Bots spend stored charge on boost. */
  boost: number;
  /** How strongly the pack waits for, or chases, the player. */
  elastic: number;
  scoreMul: number;
  steerHelp: number;
  brakeHelp: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  easy: {
    id: 'easy', name: 'Easy', detail: 'Bots lift early. You get steering and braking help.',
    corner: 0.8, power: 0.82, top: 78, boost: 0, elastic: 0.1, scoreMul: 1, steerHelp: 1, brakeHelp: 1,
  },
  medium: {
    id: 'medium', name: 'Medium', detail: 'Bots race for position. Light steering help only.',
    corner: 0.89, power: 0.92, top: 86, boost: 0.4, elastic: 0.05, scoreMul: 1.5, steerHelp: 0.45, brakeHelp: 0,
  },
  hard: {
    id: 'hard', name: 'Hard', detail: 'Bots brake late and use boost. You are on your own.',
    corner: 0.965, power: 1, top: 92, boost: 1, elastic: 0.02, scoreMul: 2.2, steerHelp: 0, brakeHelp: 0,
  },
};

/** Palette used when a circuit runs in Light (Day) mode. */
export const DAY_THEME: Theme = {
  a: '#2ec4ff',
  b: '#ff9d2e',
  fog: '#8fc5f5',
  skyLow: '#8fc8ff',
  skyHigh: '#2d7ff0',
  winWarm: '#f4f8ff',
  winCool: '#e8f4ff',
  lamp: '#ffffff',
  haze: '#d4eaff',
  sun: '#fff5e6',
};
