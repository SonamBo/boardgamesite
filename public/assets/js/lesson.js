// The lesson player on /learn/<game>/<lesson> pages.
// The page holds <div id="lesson" data-course="chess" data-lesson="how-the-knight-moves"></div>;
// the course comes from /assets/learn/<game>.json (built from src/courses/<game>.json by build.py).
//
// Step types (see src/courses/README.md for the full format):
//   info    explanation with a board to look at
//   tap     tap every target square (or, with "pick": true, the one right answer)
//   move    make the right move: "accept" (move names), "goal" (check, mate, capture, castle, promote, king, again)
//           or "line" (a sequence: your move, the reply, your move…)
//           or "points" (Letter Tiles: a play that scores at least this many)
//           "free": true lets the person make any moves until the goal is met, with Hint and Start over;
//           "max" is the most slides it may take (Sliding Tiles); a card or tile game with no moves left starts over
//   choice  a multiple-choice question
import { makeBoard, readyBoard } from './learn-boards.js';
import { complete, isDone } from './learn-progress.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { confetti, countUp } from './confetti.js';

const root = document.getElementById('lesson');
if (root) start(root);

async function start(el) {
  const game = el.dataset.course, slug = el.dataset.lesson;
  let course;
  try {
    course = await (await fetch('/assets/learn/' + game + '.json')).json();
    await readyBoard(course.board);
  } catch (e) {
    el.innerHTML = '<p class="muted">The interactive lesson couldn’t load. Check your connection and refresh.</p>';
    return;
  }
  const flat = course.units.flatMap((u) => u.lessons.map((l) => ({ ...l, unit: u })));
  const at = flat.findIndex((l) => l.slug === slug);
  if (at < 0) return;
  runLesson(el, course, flat[at], flat[at + 1] || null, at);
}

// opts.finish(card, mistakes): replaces the normal end-of-lesson card (daily puzzles, jump tests).
// opts.autoFinish: finish straight after the last step is solved, with no Continue button (daily puzzles).
export function runLesson(el, course, lesson, next, index, opts = {}) {
  // The lesson written out (and the quiz answers) stays open without JavaScript; with the board running it
  // folds into a closed "Read this lesson as text" disclosure, so the answers aren't on show
  document.querySelectorAll('details.lesson-text').forEach((d) => { d.open = false; });
  el.innerHTML = `
  <div class="lp">
    <div class="lp-top">
      ${opts.finish ? '' : '<a class="lp-x" href="/learn/' + course.game + '/path" aria-label="Back to the ' + course.name + ' path">✕</a>'}
      <div class="lp-bar" aria-hidden="true"><span></span></div>
      <span class="lp-count"></span>
    </div>
    <div class="lp-main">
      <div class="lp-board-wrap"><div class="lp-board-el"></div></div>
      <div class="lp-card card">
        <div class="lp-head"><img class="lp-fox" src="/assets/img/fox-face-think.webp" alt="" width="64" height="64"><p class="lp-kicker"></p></div>
        <div class="lp-text"></div>
        <p class="lp-task" id="lp-task" hidden></p>
        <div class="lp-choices" role="group" aria-labelledby="lp-task"></div>
        <div class="lp-pips" aria-hidden="true"></div>
        <div class="lp-sheet">
          <div class="lp-sheet-msg"><span class="lp-mark" aria-hidden="true"></span><div><b class="lp-verdict"></b><p class="lp-feedback" role="status" aria-live="polite"></p></div></div>
          <div class="lp-actions">
            <button type="button" class="btn btn-outline lp-retry" hidden>Start over</button>
            <button type="button" class="btn btn-outline lp-hint" hidden>Hint</button>
            <button type="button" class="btn btn-gold lp-next" disabled>Continue</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
  const $ = (s) => el.querySelector(s);
  if (opts.autoFinish) $('.lp').classList.add('lp-puzzle');
  if (!opts.finish) document.body.classList.add('in-lesson');   // full-screen lesson on phones: no tab bar   // a puzzle finishes by itself: no Continue button
  const boardWrap = $('.lp-board-wrap');
  const board = makeBoard(course.board, $('.lp-board-el'));
  const steps = lesson.steps;
  let k = 0, tries = 0, mistakes = 0, firstTry = 0, started = false;
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  const kicker = opts.kicker || lesson.unit.name + ' · Lesson ' + (lesson.unit.lessons.indexOf(lesson.unit.lessons.find((l) => l.slug === lesson.slug)) + 1);
  $('.lp-kicker').textContent = kicker;

  function setProgress() {
    $('.lp-bar span').style.width = Math.round((k / steps.length) * 100) + '%';
    $('.lp-count').textContent = (k + 1) + ' / ' + steps.length;
  }
  // the fox reacts: surprised at something new, thinking while you work, laughing when you get it, sad on a miss
  function face(mood) {
    const img = $('.lp-fox');
    if (!img || img.dataset.mood === mood) return;
    img.dataset.mood = mood;
    img.src = '/assets/img/fox-face-' + mood + '.webp';
    img.classList.remove('react'); void img.offsetWidth; img.classList.add('react');
  }
  // The feedback sheet: neutral (the prompt), green when right, red on a miss. Fixed to the bottom on phones.
  const CHEERS = ['Nice!', 'Great move!', 'Correct!', 'You got it!', 'Spot on!', 'Brilliant!'];
  const MISSES = ['Not quite', 'Almost!', 'Try again'];
  function feedback(text, kind) {
    const f = $('.lp-feedback');
    f.textContent = text || '';
    f.className = 'lp-feedback' + (kind ? ' ' + kind : '');
    const sheet = $('.lp-sheet');
    sheet.classList.toggle('good', kind === 'good');
    sheet.classList.toggle('bad', kind === 'bad');
    $('.lp-verdict').textContent = kind === 'good' ? CHEERS[Math.floor(Math.random() * CHEERS.length)] : kind === 'bad' ? MISSES[Math.floor(Math.random() * MISSES.length)] : '';
    if (kind) face(kind === 'good' ? 'laugh' : 'sad');
  }
  function ready(text) {
    if (!tries) firstTry++;   // an interactive step solved without a mistake
    feedback(text || 'Well done.', 'good');
    board.interactive(false);
    board.onTap(null);
    freeTools(false);
    const n = $('.lp-next');
    n.disabled = false;
    n.textContent = k === steps.length - 1 ? 'Finish lesson' : 'Continue';
    n.focus({ preventScroll: true });
    // a daily puzzle goes straight to its result card
    if (opts.autoFinish && k === steps.length - 1) { n.disabled = true; later(finish, 900); }
    if (!started && !opts.finish) { started = true; track('lesson_start', { game: course.game, lesson: lesson.slug }); }
  }

  // Scroll so the whole board is visible between the top of the window and the instruction sheet (fixed at
  // the bottom on phones). A board taller than that space is lined up with its marked squares, or its top.
  function reveal() {
    const sheet = $('.lp-sheet'), fixed = getComputedStyle(sheet).position === 'fixed';
    const bottom = window.innerHeight - (fixed ? sheet.getBoundingClientRect().height : 0) - 8;
    // on phones the site's header stays at the top of the window, over the page
    const head = document.querySelector('.sidebar'), hr = head && head.getBoundingClientRect();
    const from = fixed && hr && ['sticky', 'fixed'].includes(getComputedStyle(head).position) ? hr.height + 8 : 8;
    const r = boardWrap.getBoundingClientRect();
    let by;
    if (fixed && steps[k].type === 'choice') {
      // a question on a phone: the question and all its options above the sheet (with room for the sheet to
      // grow when it answers), and as much of the board as fits above them
      const ask = $('.lp-task').getBoundingClientRect(), end = $('.lp-choices').getBoundingClientRect().bottom;
      const low = Math.min(bottom, window.innerHeight - 140);
      const top = boardWrap.hidden ? ask.top : Math.min(r.top, ask.top);
      if (top >= from && end <= low) return;
      by = Math.min(end - low, ask.top - from);
      if (by < 0) by = Math.max(by, top - from);
    } else if (r.top >= from && r.bottom <= bottom) return;
    else if (r.height <= bottom - from) by = r.top < from ? r.top - from : r.bottom - bottom;
    else {
      const marked = [...boardWrap.querySelectorAll('[data-mark]:not([data-mark=""])')].map((x) => x.getBoundingClientRect());
      const top = marked.length ? Math.min(...marked.map((x) => x.top)) : r.top, end = marked.length ? Math.max(...marked.map((x) => x.bottom)) : r.top + bottom - from - 8;
      by = top < from || end > bottom ? Math.min(top - from, end - bottom + Math.max(0, (bottom - from - (end - top)) / 2)) : 0;
      if (top - by < from) by = top - from;
    }
    if (Math.abs(by) < 2) return;
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.anim !== 'off';
    window.scrollBy({ top: by, behavior: smooth ? 'smooth' : 'auto' });
  }

  // Hint and Start over, on a step where any moves are allowed until the goal is met
  function freeTools(on) {
    $('.lp-retry').hidden = $('.lp-hint').hidden = !on;
    $('.lp-sheet').classList.toggle('free', on);
  }

  function freeMove(s) {
    let used = 0;
    // on a wide screen the task line carries the message, on phones the bottom sheet does
    const note = (text) => { feedback(text); $('.lp-task').textContent = text; };
    const again = () => { used = 0; board.set(s.position); board.mark(s.marks || {}); };
    freeTools(true);
    $('.lp-retry').onclick = () => { again(); note(s.prompt); };
    $('.lp-hint').onclick = () => {
      const name = board.hint && board.hint();
      if (name) { board.mark(Object.fromEntries(name.split('+').map((n) => [n, 'hint']))); note(board.hintText ? board.hintText(name) : 'Slide the marked tile.'); } else note(board.hintText ? 'It can’t be cleared from here any more. Start over and try another way.' : 'You’re a long way from the goal now. Start over and try a shorter way.');
    };
    board.interactive(true);
    board.onMove((name, facts) => {
      used += facts.slides || 1;
      if (facts[s.goal] && !(s.max && used > s.max)) { ready(s.done); return true; }
      if ((s.max && used >= s.max) || facts.stuck) {
        tries++; mistakes++;
        play('error');
        feedback(s.wrong || (facts.stuck ? 'No moves left. Try again from the start.' : 'That’s ' + s.max + ' slides, and it isn’t done yet. Try again from the start.'), 'bad');
        board.interactive(false);
        later(() => { again(); $('.lp-task').textContent = s.prompt; board.interactive(true); }, facts.stuck ? 1800 : 900);
        return true;
      }
      note(s.max ? used + ' of ' + s.max + ' slides used.' : s.prompt);
      return true;
    });
  }

  function show() {
    const s = steps[k];
    timers.forEach(clearTimeout);
    timers = [];
    setProgress();
    tries = 0;
    $('.lp-text').innerHTML = s.text;
    $('.lp-choices').innerHTML = '';
    $('.lp-pips').innerHTML = '';
    freeTools(false);
    $('.lp-next').disabled = s.type !== 'info';
    $('.lp-next').textContent = k === steps.length - 1 ? 'Finish lesson' : 'Continue';
    // the task sits on its own line under the text, and a question right above its options; on phones the fixed
    // bottom sheet carries the task instead, except a question, which stays with its options
    feedback(s.type === 'info' || s.type === 'choice' ? '' : s.prompt || '');
    $('.lp-card').classList.toggle('asks', s.type === 'choice');
    $('.lp-task').textContent = s.type === 'info' ? '' : s.prompt || '';
    $('.lp-task').hidden = s.type === 'info' || !s.prompt;
    face(s.type === 'info' ? 'surprised' : 'think');
    board.onMove(null);
    board.onTap(null);
    if (s.position !== undefined) board.set(s.position);
    boardWrap.hidden = s.position === undefined && k === 0;
    board.mark(s.marks || {});
    board.interactive(false);
    if (s.demo) s.demo.forEach((mv, n) => later(() => board.play(mv), 500 + n * 700));
    // a step that asks you to do something: make sure the board is in view, above the instruction sheet
    if (s.type === 'choice' || (s.type !== 'info' && !boardWrap.hidden)) requestAnimationFrame(reveal);

    if (s.type === 'info') { board.interactive(false); return; }

    if (s.type === 'tap') {
      const targets = new Set(s.targets);
      const found = new Set();
      const pips = () => {
        if (s.pick) return;
        $('.lp-pips').innerHTML = s.targets.map((_, n) => '<i class="' + (n < found.size ? 'on' : '') + '"></i>').join('') + '<span>' + found.size + ' / ' + s.targets.length + '</span>';
      };
      pips();
      board.onTap((name) => {
        if (found.has(name)) return;
        if (targets.has(name)) {
          found.add(name);
          play('select');
          const marks = { ...(s.marks || {}) };
          found.forEach((f) => { marks[f] = 'good'; });
          board.mark(marks);
          pips();
          if (s.pick || found.size === targets.size) ready(s.done);
          else feedback('Yes! ' + (targets.size - found.size) + ' to go.', 'good');
        } else {
          tries++; mistakes++;
          play('error');
          const marks = { ...(s.marks || {}) };
          found.forEach((f) => { marks[f] = 'good'; });
          marks[name] = 'bad';
          board.mark(marks);
          feedback(s.wrong || 'Not that one. Look again.', 'bad');
        }
      });
      return;
    }

    if (s.type === 'move' && s.free) return freeMove(s);

    if (s.type === 'move') {
      const line = s.line || null;
      let at = 0;
      board.interactive(true);
      board.onMove((name, facts) => {
        const want = line ? line[at] : null;
        const ok = line ? name === want || name === want + 'q'
          : (s.accept && s.accept.includes(name)) || (s.points && facts.score >= s.points && (!s.goal || facts[s.goal])) || (!s.points && s.goal && (s.goal === 'any' || facts[s.goal]));
        if (!ok) {
          tries++; mistakes++;
          play('error');
          feedback(wrongText(s, facts), 'bad');
          return false;
        }
        if (line && at + 1 < line.length) {
          // the opponent replies, then it's the person's move again
          board.interactive(false);
          feedback(s.good || 'Good move. Now the reply…', 'good');
          const reply = line[at + 1];
          at += 2;
          later(() => {
            board.play(reply);
            if (at >= line.length) return ready(s.done);
            board.interactive(true);
            feedback(s.next || 'Your move again.');
          }, 700);
          return true;
        }
        ready(s.done);
        return true;
      });
      return;
    }

    if (s.type === 'choice') {
      const box = $('.lp-choices');
      s.options.forEach((opt, n) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lp-choice';
        b.textContent = opt;
        b.addEventListener('click', () => {
          if (!$('.lp-next').disabled) return;
          if (n === s.answer) {
            b.classList.add('right');
            play('select');
            ready(s.done || s.explain);
          } else {
            tries++; mistakes++;
            b.classList.add('wrong');
            b.disabled = true;
            play('error');
            feedback(s.wrong || 'Not quite. Try another answer.', 'bad');
          }
        });
        box.appendChild(b);
      });
    }
  }

  function wrongText(s, facts) {
    if (facts && facts.clash) return 'That number is already in the same row, column or box. Try again.';
    if (s.points && facts) return 'That scores ' + facts.score + '. ' + (s.wrong || 'There’s a better play.');
    if (s.wrong) return s.wrong;
    if (s.goal === 'mate' && facts.stalemate) return 'That’s stalemate: Black has no legal move but isn’t in check, so it’s a draw. Find the mate.';
    if (s.goal === 'mate') return facts.check ? 'Check, but not mate: the king can still escape. Look again.' : 'That isn’t checkmate. Look for a move that leaves the king nowhere to go.';
    if (s.goal === 'check') return 'That doesn’t give check. Which piece can attack the king?';
    if (s.goal === 'capture') return 'Look for a move that captures.';
    if (s.goal === 'atari') return 'That doesn’t put a group in atari. Find the point that leaves an enemy group just one liberty.';
    if (s.goal === 'saved') return 'Your stones still have too few liberties. Find the move that gives them room to breathe.';
    if (s.goal === 'corner') return 'Look for a move that takes a corner.';
    if (s.goal === 'threat') return 'That doesn’t set up a winning drop. Find the move that threatens four in a row.';
    if (s.goal === 'double') return 'Only one threat (or none). Find the move that makes two at once, so one block can’t stop both.';
    if (s.goal === 'block') return 'Your opponent can still win next turn. Find the column they need and fill it first.';
    if (s.goal === 'win') return 'Not a winning move. Look again.';
    if (s.goal === 'hit') return 'No hit there. Find a checker that lands exactly on the lone ivory checker.';
    if (s.goal === 'entered') return 'Your checker on the bar has to come in first.';
    if (s.goal === 'safe') return 'That leaves a checker on its own. Find a play with no blots.';
    if (s.goal === 'point') return 'Try to land two checkers on the same point.';
    if (s.goal === 'off') return 'Bear a checker off: tap it, then the tray on the right.';
    return 'Not that move. Try again.';
  }

  function finish() {
    if (opts.finish) {
      $('.lp-bar span').style.width = '100%';
      $('.lp-count').textContent = 'Done';
      $('.lp-card').classList.add('lp-done');
      return opts.finish($('.lp-card'), mistakes);
    }
    const first = complete(course.game, lesson.slug, lesson.xp || 20);
    track('lesson_complete', { game: course.game, lesson: lesson.slug, first });
    play('win', 0.05);
    confetti();
    $('.lp-bar span').style.width = '100%';
    $('.lp-count').textContent = 'Done';
    const card = $('.lp-card');
    card.classList.add('lp-done', 'lp-celebrate');
    const unitDone = lesson.unit.lessons.every((l) => isDone(course.game, l.slug));
    const toPath = '/learn/' + course.game + '/path';
    card.innerHTML = '<img class="lp-cheer" src="/assets/img/' + (unitDone ? 'fox-jump' : 'fox-wink') + '.webp" alt="" width="280" height="280">' +
      '<p class="lp-done-title">' + (unitDone ? 'Unit complete!' : 'Lesson complete!') + '</p>' +
      '<div class="lp-tally"><span><b class="lp-xp-n">' + (first ? '+0' : '0') + '</b><small>XP</small></span><span><b>' + firstTry + '/' + lesson.steps.filter((x) => x.type !== 'info').length + '</b><small>first try</small></span></div>' +
      '<p class="text-2">' + (lesson.wrap || 'Nicely done.') + (unitDone && next ? ' A gift chest is waiting on your path.' : '') + '</p>' +
      '<a class="btn btn-gold btn-lg btn-block lp-continue" href="' + toPath + '">Continue</a>' +
      (next ? '<a class="lp-path-link" href="/learn/' + course.game + '/' + next.slug + '?from=path">Or go straight to: ' + next.title + '</a>' : '') +
      '<button type="button" class="link-btn lp-again">Do this lesson again</button>';
    if (first) countUp(card.querySelector('.lp-xp-n'), lesson.xp || 20, '+');
    card.querySelector('.lp-continue').addEventListener('click', () => { try { sessionStorage.setItem('bgs-path-just', lesson.slug); } catch (e) { /* private mode */ } });
    card.querySelector('.lp-again').addEventListener('click', () => runLesson(el, course, lesson, next, index, opts));
  }

  $('.lp-next').addEventListener('click', () => {
    if (k < steps.length - 1) { k++; show(); }
    else finish();
  });
  if (isDone(course.game, lesson.slug)) el.dataset.done = 'true';
  show();
}
