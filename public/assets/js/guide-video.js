// Tutorial videos on the guides: a still picture until someone presses play, then YouTube's player in its place.
// Nothing is requested from YouTube before that. Without this script the picture is a link to the video.
import { track } from './firebase.js';

document.addEventListener('click', (e) => {
  const a = e.target.closest('a.gv-play');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // open in a new tab as usual
  e.preventDefault();
  const f = document.createElement('iframe');
  f.src = 'https://www.youtube-nocookie.com/embed/' + a.dataset.video + '?autoplay=1&playsinline=1&rel=0';
  f.title = a.dataset.name;
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  f.referrerPolicy = 'strict-origin-when-cross-origin';   // YouTube refuses to play without a referrer
  a.replaceWith(f);
  f.focus();
  track('video_play', { game: a.dataset.game });
});
