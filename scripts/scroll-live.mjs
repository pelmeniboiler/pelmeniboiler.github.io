// /scripts/scroll-live.mjs — a worker that draws one frame of scroll (scripts/scroll-fit.js asks).
import { scrollwork } from './acanthus.mjs';
import { frame, ornament, inside } from './scroll-draw.mjs';
self.onmessage = ({ data: { W, H } }) => self.postMessage({ frame: frame(scrollwork, W, H), head: ornament(scrollwork, 'head', inside(W)) });
