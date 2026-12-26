import saira from '@fontsource-variable/saira/files/saira-latin-wdth-normal.woff2?url';
import sairaItalic from '@fontsource-variable/saira/files/saira-latin-wdth-italic.woff2?url';
import michroma from '@fontsource/michroma/files/michroma-latin-400-normal.woff2?url';
import racing from '@fontsource/racing-sans-one/files/racing-sans-one-latin-400-normal.woff2?url';
import krona from '@fontsource/krona-one/files/krona-one-latin-400-normal.woff2?url';
import comfortaa from '@fontsource/comfortaa/files/comfortaa-latin-700-normal.woff2?url';
import marcellus from '@fontsource/marcellus/files/marcellus-latin-400-normal.woff2?url';
import yellowtail from '@fontsource/yellowtail/files/yellowtail-latin-400-normal.woff2?url';
import syncopate from '@fontsource/syncopate/files/syncopate-latin-700-normal.woff2?url';
import goldman from '@fontsource/goldman/files/goldman-latin-700-normal.woff2?url';
import monoton from '@fontsource/monoton/files/monoton-latin-400-normal.woff2?url';
import bungee from '@fontsource/bungee/files/bungee-latin-400-normal.woff2?url';

const wide: FontFaceDescriptors = { weight: '100 900', stretch: '50% 125%' };
const FACES: [string, string, FontFaceDescriptors?][] = [
  ['Saira', saira, wide],
  ['Saira', sairaItalic, { ...wide, style: 'italic' }],
  ['Michroma', michroma],
  ['Racing Sans One', racing],
  ['Krona One', krona],
  ['Comfortaa', comfortaa, { weight: '700' }],
  ['Marcellus', marcellus],
  ['Yellowtail', yellowtail],
  ['Syncopate', syncopate, { weight: '700' }],
  ['Goldman', goldman, { weight: '700' }],
  ['Monoton', monoton],
  ['Bungee', bungee],
];

let pending: Promise<void> | null = null;

/** The files are bundled, so this works offline. Logos are drawn to canvas and need them ready. */
export function loadFonts() {
  pending ??= Promise.all(
    FACES.map(async ([name, url, desc]) => {
      try {
        const face = new FontFace(name, `url(${url})`, desc);
        document.fonts.add(await face.load());
      } catch {
        /* A missing face falls back to the system font. */
      }
    }),
  ).then(() => undefined);
  return pending;
}
