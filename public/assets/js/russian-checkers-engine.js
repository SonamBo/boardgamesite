// Russian Checkers (shashki): flying kings, men capturing backwards, crowned mid-capture. See checkers-flying.js.
import { makeRules } from './checkers-flying.js';

export const { YOU, CPU, isDark, startBoard, legalMoves, crowns, applyMove, countPieces, LEVELS, pickComputerMove, analysePosition } = makeRules('russian');
