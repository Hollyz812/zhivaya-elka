// Заготовки игрушек. Только данные и рисование на canvas, поэтому модуль читает и сервер (список id).
// Координаты в квадрате 512×512. fill: 'main' = основной цвет, который гость может сменить.
const circle = (x, y, r, ry = r) => `M${x - r} ${y}a${r} ${ry} 0 1 0 ${2 * r} 0a${r} ${ry} 0 1 0 ${-2 * r} 0Z`;
const star = (() => {
  const p = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 118 : 246;
    return `${(256 + Math.cos(a) * r).toFixed(1)} ${(270 + Math.sin(a) * r).toFixed(1)}`;
  });
  return `M${p.join('L')}Z`;
})();
const GOLD = '#d9ae62', IVORY = '#f8eed8', BLACK = '#1b1315', SKIN = '#f3d3ae', GINGER = '#b46f38';

export const SHAPES = [
  { id: 'free', name: 'Свой рисунок', main: '#f8eed8', parts: [], lines: [] },
  { id: 'ball', name: 'Шар', main: '#8d1f36', parts: [[circle(256, 256, 247), 'main']], lines: [] },
  {
    id: 'soldier', name: 'Гвардеец', main: '#c01f30',
    parts: [
      ['M150 368H250V478H158Z', '#1f2440'], ['M262 368H362L354 478H262Z', '#1f2440'],
      ['M154 458H250V502H130Q132 472 154 468Z', BLACK], ['M262 458H358V468Q380 472 382 502H262Z', BLACK],
      ['M160 232Q108 238 100 296L94 360H138L156 300Z', 'main'], ['M352 232Q404 238 412 296L418 360H374L356 300Z', 'main'],
      [circle(116, 372, 22), IVORY], [circle(396, 372, 22), IVORY],
      ['M154 232Q256 212 358 232L370 388H142Z', 'main'],
      ['M184 148H328V198Q328 240 256 240Q184 240 184 198Z', SKIN],
      ['M172 156V84Q172 10 256 10T340 84V156Q256 136 172 156Z', BLACK],
      ['M112 246Q116 222 158 224Q178 226 176 246Q144 238 112 246Z', GOLD], ['M400 246Q396 222 354 224Q334 226 336 246Q368 238 400 246Z', GOLD],
      ['M146 334H366L368 360H144Z', IVORY], ['M234 328H278V366H234Z', GOLD],
      [circle(228, 262, 7), GOLD], [circle(284, 262, 7), GOLD], [circle(228, 288, 7), GOLD], [circle(284, 288, 7), GOLD], [circle(228, 314, 7), GOLD], [circle(284, 314, 7), GOLD],
    ],
    lines: ['M256 242V328', 'M156 262L150 352', 'M356 262L362 352', 'M184 156Q188 226 256 234Q324 226 328 156'],
  },
  {
    id: 'snowman', name: 'Снеговик', main: '#b3243a',
    parts: [
      [circle(256, 376, 128), IVORY], [circle(256, 198, 88), IVORY],
      ['M304 276L352 372L312 386L272 290Z', 'main'], ['M176 250Q256 292 336 250L346 284Q256 332 166 284Z', 'main'],
      ['M190 118L200 14H312L322 118Z', BLACK], ['M194 84L197 112H315L318 84Z', 'main'], ['M146 112Q256 92 366 112Q374 130 360 134Q256 116 152 134Q138 130 146 112Z', BLACK],
    ],
    lines: ['M308 296L334 356'],
  },
  {
    id: 'ginger', name: 'Пряник', main: GINGER,
    parts: [
      ['M256 172C318 172 340 190 408 176C470 170 480 252 418 262C380 268 350 262 344 280C340 330 384 398 402 432C420 484 350 516 316 476C296 448 278 404 256 392C234 404 216 448 196 476C162 516 92 484 110 432C128 398 172 330 168 280C162 262 132 268 94 262C32 252 42 170 104 176C172 190 194 172 256 172Z', 'main'],
      [circle(256, 108, 94), 'main'],
    ],
    lines: ['M78 196Q92 218 74 244', 'M434 196Q420 218 438 244', 'M118 446Q150 440 172 470', 'M394 446Q362 440 340 470'], lineColor: IVORY, lineWidth: 8,
  },
  { id: 'star', name: 'Звезда', main: '#dfb04e', parts: [[star, 'main']], lines: [] },
  {
    id: 'bell', name: 'Колокольчик', main: '#d3a24a',
    parts: [
      [circle(256, 444, 46), '#8d5f24'],
      ['M256 28C352 28 388 110 394 214C398 312 424 350 462 392H50C88 350 114 312 118 214C124 110 160 28 256 28Z', 'main'],
      ['M52 384H460Q482 384 482 408T460 432H52Q30 432 30 408T52 384Z', '#f0cf8a'],
    ],
    lines: [],
  },
  {
    id: 'mitten', name: 'Варежка', main: '#1f6a4b',
    parts: [
      ['M168 338C96 336 30 262 52 206C76 160 134 188 172 252Z', 'main'],
      ['M150 400V206C150 88 206 22 286 22C372 22 414 96 414 206V400Z', 'main'],
      ['M146 384H418Q442 384 442 408V470Q442 494 418 494H146Q122 494 122 470V408Q122 384 146 384Z', IVORY],
    ],
    lines: ['M176 398V480', 'M226 398V480', 'M282 398V480', 'M338 398V480', 'M388 398V480'], lineColor: '#cdb88f', lineWidth: 6,
  },
  {
    id: 'house', name: 'Домик', main: GINGER,
    parts: [
      ['M346 66H398V190H346Z', '#8a4f26'], ['M338 48H406V78H338Z', IVORY],
      ['M96 236H416V496H96Z', 'main'],
      ['M256 18L486 252Q492 280 460 282L256 82L52 282Q20 280 26 252Z', IVORY],
      ['M214 496V388Q214 346 256 346T298 388V496Z', '#6d2030'],
      ['M130 300H190V360H130Z', '#ffdf91'], ['M322 300H382V360H322Z', '#ffdf91'],
    ],
    lines: ['M160 300V360M130 330H190', 'M352 300V360M322 330H382'],
  },
  { id: 'heart', name: 'Сердце', main: '#b3243a', parts: [['M256 488C40 330 10 220 22 150C40 40 190 10 256 128C322 10 472 40 490 150C502 220 472 330 256 488Z', 'main']], lines: [] },
  {
    id: 'fir', name: 'Ёлочка', main: '#1d6a48',
    parts: [
      ['M222 430H290V500H222Z', '#6b3f20'],
      ['M256 206L456 422Q466 444 440 446H72Q46 444 56 422Z', 'main'], ['M256 108L412 296Q420 316 396 318H116Q92 316 100 296Z', 'main'], ['M256 12L360 170Q366 190 344 192H168Q146 190 152 170Z', 'main'],
    ],
    lines: ['M150 194Q256 222 362 194', 'M100 320Q256 352 412 320'],
  },
];
export const SHAPE_IDS = SHAPES.map((s) => s.id);
export const shapeById = (id) => SHAPES.find((s) => s.id === id) ?? SHAPES[0];

const color = (fill, main) => (fill === 'main' ? main : fill);

/** Закрашенная заготовка без контура: по ней же обрезается рисунок гостя. */
export function drawFill(ctx, w, shape, main) {
  ctx.save();
  ctx.scale(w / 512, w / 512);
  for (const [d, fill] of shape.parts) { ctx.fillStyle = color(fill, main); ctx.fill(new Path2D(d)); }
  ctx.restore();
}
export function drawLines(ctx, w, shape) {
  ctx.save();
  ctx.scale(w / 512, w / 512);
  ctx.lineCap = 'round';
  ctx.strokeStyle = shape.lineColor ?? 'rgba(255,226,160,.6)';
  ctx.lineWidth = shape.lineWidth ?? 3;
  for (const d of shape.lines) ctx.stroke(new Path2D(d));
  ctx.restore();
}
/** Золотая кромка под заготовкой. */
export function drawEdge(ctx, w, shape) {
  ctx.save();
  ctx.scale(w / 512, w / 512);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#e9c680';
  ctx.lineWidth = 11;
  for (const [d] of shape.parts) ctx.stroke(new Path2D(d));
  ctx.restore();
}
/** То же самое в SVG, для демо-наполнения. */
export function toSvg(shape, main = shape.main, extra = '') {
  const f = (s) => s.map(([d, c]) => `<path d="${d}" fill="${color(c, main)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><clipPath id="c">${shape.parts.map(([d]) => `<path d="${d}"/>`).join('')}</clipPath></defs>${shape.parts.map(([d]) => `<path d="${d}" stroke="#e9c680" stroke-width="11" stroke-linejoin="round"/>`).join('')}${f(shape.parts)}<g ${shape.parts.length ? 'clip-path="url(#c)"' : ''}>${extra}</g>${shape.lines.map((d) => `<path d="${d}" fill="none" stroke="${shape.lineColor ?? 'rgba(255,226,160,.6)'}" stroke-width="${shape.lineWidth ?? 3}" stroke-linecap="round"/>`).join('')}</svg>`;
}
