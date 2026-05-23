import { converter } from 'culori';
const toRgb = converter('rgb');
const c = toRgb('oklch(95.31% 0.0055 286.29)');
console.log(c);
