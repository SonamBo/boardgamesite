// Brazilian Checkers (damas brasileiras): flying kings, men capturing backwards, the law of the majority, and
// no crowning in the middle of a capture. See checkers-flying.js.
import { makeRules } from './checkers-flying.js';

export const { YOU, CPU, isDark, startBoard, legalMoves, crowns, applyMove, countPieces, LEVELS, pickComputerMove, analysePosition } = makeRules('brazilian');
