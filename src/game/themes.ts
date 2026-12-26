/*
 * Car themes are colour palettes, not printed artwork. Each one was distilled
 * from an illustrated reference: Frost Dragon, King Cobra, Wildfire, Blue
 * Velocity, Iron Man, Captain America and Doctor Doom. Only the palette and
 * theme id travel over the network, so every client matches without images.
 */
export interface CarTheme {
  id: string;
  name: string;
  /** Bodywork base colour. */
  base: string;
  /** Secondary panels, engine cover and wheel accents. */
  second: string;
  /** Pinstripes, wing tips, helmet and UI accent. */
  accent: string;
  /** UI and boost-trail glow. */
  glow: string;
  /** Readable sponsor ink on the base colour. */
  ink: string;
}

export const THEMES: CarTheme[] = [
  { id: 'dragon', name: 'Frost Dragon', base: '#c2c9d1', second: '#1b1e24', accent: '#f59e0b', glow: '#ff9f1c', ink: '#14161a' },
  { id: 'cobra', name: 'King Cobra', base: '#14161a', second: '#08090b', accent: '#e0a33c', glow: '#f0b44a', ink: '#f3efe6' },
  { id: 'fire', name: 'Wildfire', base: '#1b0f0b', second: '#7c2410', accent: '#ff7a1a', glow: '#ff8c2a', ink: '#ffe7d1' },
  { id: 'velocity', name: 'Blue Velocity', base: '#0b2f9e', second: '#050d2e', accent: '#38dcff', glow: '#4fd8ff', ink: '#eaf6ff' },
  { id: 'iron', name: 'Iron Man', base: '#b3121f', second: '#4a0a0e', accent: '#f2b42e', glow: '#ffc94d', ink: '#fff6e3' },
  { id: 'shield', name: 'Captain America', base: '#16305f', second: '#b31d30', accent: '#eef3fb', glow: '#7fb6ff', ink: '#f6f9ff' },
  { id: 'doom', name: 'Doctor Doom', base: '#0d5c3d', second: '#14181a', accent: '#b9c0c6', glow: '#8fd7bd', ink: '#eef2f4' },
];

export type ThemeId = CarTheme['id'] | 'none';
export const themeFor = (id?: ThemeId) => THEMES.find(t => t.id === id);
