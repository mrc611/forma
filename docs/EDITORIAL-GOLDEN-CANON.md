# Forma — редакционная асимметрия на полную ширину + GSAP

> Теперь **изображения видны** (раньше модель не принимала image input). Сверено с присланными референсами.

## Что показали референсы

- Сайт **100% ширины** (не центрированная колонка, не full-bleed только hero). 
- **Важное собрано в одной колонке**; второстепенное уходит **влево**; в **следующем блоке расположение меняется**. 
- Golden canon — **конструкция**: диагонали, деления на девятые, relations; сетка не «12 одинаковых колонок».
- Анимации GSAP в референсах — это **кинematics кадра/маски/parallax/scrub/pin**, а не дёрганье текста.

## Живые источники (исследованы, 2026-12-01)

1. `https://www.davidwilliambaum.com/` — полноширинная редакционная подача (контент открыт как страница). 
2. `https://gsapvault.com/effects` — каталог **187 эффектов**; изучены卡ты: `Split Text Stagger Reveal` (**платный £7**, явно «do not recreate/approximate its code» — **не копировал**); `Image Clip Reveal` (**free**, MIT-источник полностью заглянут); также `Stagger Grid Reveal`, `Parallax Hero`, `Scroll Story Flow`, `Scroll Colour Shift`, `Editorial Scrollytelling`, `Smart Sticky Header`, `Horizontal Scroll Section`, `Scroll Progress`. 
3. `https://gsap.com/` — SplitText/ScrollTrigger **free for everyone**; официальный посыл: «animate anything… choreograph sequences… nice and easy easings».
4. `https://en.wikipedia.org/wiki/Canons_of_page_construction` — Tschichold/Rosarivo/Van de Graaf, 2:3, φ, 2:3:4:6, «not a doctrine — trust visual judgment».

## Суть GSAP-проблемы и решение

**Было плохо:** каждый абзац/заголовок получал `x/y + autoAlpha + stagger` — текст «дёргался». 

**Стало:** один кино-жест на блок по мотивату **free** `Image Clip Reveal` (link выше, credit в `frontend/src/wow.ts`):
- **шеститочечная `clip-path`-апертура** открывается с разных сторон (`up/right/down/left`), `OPEN` и `CLOSED` с одинаковым числом точек → стабильная интерполяция;
- заголовок **мягко осаждается** (`yPercent`, opacity), **без x/rotation**; 
- медиа — сдержанный **Ken Burns scale** 1.06→1 (gsap-performance: только transform/opacity);
- второстепенный текст — одна волна `yPercent:12` + `stagger:0.08`; 
- `ScrollTrigger` `start:'top 85%'`, `once:true`; `useGSAP` + **scope** + cleanup; `gsap.matchMedia` с reduced-motion → **никаких анимаций** при `prefers-reduced-motion`. 

**Не делали:** платный SplitText-эффект (копировать запрещено), 187 эффектов, WebGL, pin/horizontal scroll (следующий шаг).

## Макет (CSS, без ломки JSX)

- `.landing`, `.kabinet-shell`, `footer` — **100% ширины, без max-width** (отменена моя центрированная колонка). 
- `.landing .section` — `padding-inline` по гармонической шкале. 
- `.section-head` — `max-width: var(--canon-measure)`, **чередование**: нечётные секции → направо (`x=623`), чётные → налево (`x=42`); `.feature-grid`/`.section-footnote` — в противоположную сторону. Измерено при `vw=1296`. 
- `.canon-block` + `.canon-block--phi` — утилита: `1fr : φ`, `canon-main` (важное) / `canon-aside` (второстепенное); чётные меняют порядок. 
- Golden canon остаётся **конструкцией/пропорциями**, а не видом центрированной книги.

## Проверка

- `tsc` + `vite build`: зелёные; **console errors=0**; 
- браузер-измерения при `vw=1296`: landing/hero/footer/section = **1281px** (полная ширина), `bodyScrollW=1281` (без h-scroll); головы секций чередуются `x=623 / x=42`.

## Честно не подтверждено

- 「безупречный」 результат — нет визуальной оценки автором; 
- pin/parallax/scrub-эффекты из gsapvault пока не реализованы; 
- мобильный/reduced-motion визуально не проверены (в коде — fallback есть); 
- кабинет получил ту же ширину, но его внутренняя асимметрия — следующий срез.


## Откат (по просьбе пользователя)

Три самодельных editorial-секции (`frontend/src/editorial.tsx`: SyncedTitleRail / TextRoll3D / FocusList) и их CSS **откачены** — «это ужас». В продукт взят **только Scroll Text Highlight** (бесплатный исходник GSAP Vault) в палитре Forma: `frontend/src/scroll-highlight.tsx` + `.sh-*` стили, секция «Метод Forma» на лендинге. Глобальный reveal (`wow.ts`) удалён ранее. Временный preview-каталог `frontend/public/preview-gsap/` остался отдельно и удаляется по команде из его README.


## Присланные полные коды (внедрены после отката)

Пользователь прислал полные HTML/CSS/JS двух эффектов и они внедрены в Forma (не как демо):
- **105 Scroll List Index** → `frontend/src/scroll-list-index.tsx` + `.sli-*`: список направлений, активная строка/картинка в центре, сдвиг x 0→42→0; картинки — локальные таро-арты `frontend/public/forma-media/p1..p4.jpg` (сжаты sips, ~80–91 КБ), текст — `BOARD_POINTS`.
- **3D Text Roll** → `frontend/src/text-roll-3d.tsx` + `.tr-*`: цилиндр `rotateX` + `translateZ(320px)`, 22° шаг, opacity по расстоянию от центра; строки — короткие `ROLL_LINES` (заголовок «Не «вы интроверт»…» из блока убран, эффект стал самостоятельным full-bleed блоком). Это не тот самодельный `TextRoll3D`, который был откачен ранее: здесь логика взята из присланного пользователем кода.
- Scroll Text Highlight (`frontend/src/scroll-highlight.tsx`) остался в секции «Метод».

Проверено в браузере: active индекс и картинка синхронны (3/3), цилиндр `matrix3d` с поворотом и градиент opacity по строкам, console=0, `bodyScrollW == viewport`. Все три эффекта имеют `prefers-reduced-motion` static fallback.

## 060 Rail — исправления (непрерывная кривая + clip-path)
- `frontend/src/lineage-rail.tsx`: якорь `Math.floor(activeIndex)` вместо `Math.round` — позиции каждой карточки непрерывны от `i - activeIndex`, нет скачка на `.5`.
- Маска всегда `maxW × maxH`; видимая область обрезается через `clip-path: inset(... round var(--lr-radius))` — никакого reflow `width/height` при скролле, только `transform` + `clip-path` (GPU).
- Изображение всегда `maxW × maxH`, отцентровано (`object-position: center`); больше не «съезжает».
- `getSize()` пересчитывает ширину/высоту по расстоянию от центра; `card` позиционируется по видимой области (`bottom/left/width`).
- Проверка: `active`/`hud` синхронны, `clip-path` применён, `bodyScrollW == vw`, console=0; mobile/reduced-motion ок.

## 115 Interpretation Manifesto (новый блок)
- `frontend/src/manifesto-images.tsx` + `.im-*`: полноширинный блок «Интерпретация — не приговор», текст + 3 картинки, плотный межстрочный (`line-height: 1.05`), скролл-driven `clip-path` reveal через GSAP ScrollTrigger.
- Поставлен после «Что внутри»; заголовки секций выровнены влево (`.section-head` всегда `margin-left: 0`).
- `prefers-reduced-motion`: статика, clip-path none.

## Tightening Word Lines (присланный эффект, применён после hero)

- `frontend/src/tightening-lines.tsx` + `.tl-*`.
- Логика исходника: замер переносов при 680px, пересборка абзаца в строки, `easeOutCubic`, `staggerSpan=0.45`, ширина строки от полной ширины сцены до естественной. Скролл — `ScrollTrigger` `top top → bottom bottom`, секция 260svh.
- Текст: «Самопознание не требует приговора…» — сразу после `ShutterHero`. Полноширинный старт буквально собирается в одну колонку 680px.
- `prefers-reduced-motion`: `mm.add('(prefers-reduced-motion: no-preference)')` не строит строки; виден обычный абзац `.tl-static`, секция `height:auto`.
- Важно для 3D roll: transform строк задаётся строкой `rotateX(angle) translateZ(320px)`. Если задать через GSAP `rotationX + z`, порядок обратный — все строки складываются в одну точку. Это было исправлено по живому скриншоту.
- Проверка: tightening 6 строк, opacity 0.35→1.0, ширины 1197→natural; 3D roll 6 строк с `matrix3d`; console=0; `bodyScrollW=1281` при `vw=1296`.
