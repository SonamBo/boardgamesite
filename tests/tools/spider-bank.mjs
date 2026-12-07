// Finds solver-won Spider deals for the bank (spider-bank.js): node spider-bank.mjs <suits> <level> <count> <out.txt>
// Each line is a deal: the 104 card ids in order, base64.
import { findDeal } from '../../public/assets/js/spider-solver.js';
import { appendFileSync } from 'fs';
const [suits, level, n, out] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4]), process.argv[5]];
for (let i = 0; i < n; i++) { const ids = findDeal(level, suits); if (ids) appendFileSync(out, Buffer.from(ids).toString('base64') + '\n'); }
