// Grey canvas with white surfaces floating on it; one PASS red for action and selection.
// Text contrast: text 15:1, muted ≥ 5:1 on white and canvas, primary 5.4:1 on white, 4.8:1 on tint.
export const colors = {
  background: '#F2F4F6',
  text: '#191F28',
  muted: '#5E6876',
  subtle: '#8B95A1',
  white: '#FFFFFF',
  segment: '#EDEFF2',
  border: '#E5E8EB',
  primary: '#BF3B27',
  pressed: '#A4301F',
  tint: '#FDEFEC',
  image: '#F2F4F6',
};
export const fonts = {
  regular: 'NotoSansKR_400Regular',
  medium: 'NotoSansKR_500Medium',
  bold: 'NotoSansKR_700Bold',
};
// Three radii, by size: page sections, cards inside them, controls.
export const radius = { section: 24, card: 16, control: 12 };
// At this width the bottom tab bar becomes a side menu and pages use the extra room.
export const WIDE = 768;
