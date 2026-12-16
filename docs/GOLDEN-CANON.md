# Forma — Golden Canon Grid (не стандартная сетка)

## Честно о том, что можно и нельзя утверждать

- **Не вижу референсы.** Модель не поддерживает ввод изображений; прикреплённые примеры не открыты. Сверка с «моими примерами» **не сделана**. Результат **не** заявлен «безупречным».
- Проведён **собственный ресерч по референсам** (не выдумано): 
  - «Canons of page construction» — https://en.wikipedia.org/wiki/Canons_of_page_construction (Van de Graaf canon; **Tschichold Golden Canon**; Rosarivo; Kayser; Bringhurst; Renner).
  - ui-ux-pro-max `--design-system` (рекомендация **Swiss Modernism 2.0**: harmonic spacing, intentional hierarchy, **но `repeat(12,1fr)`** — стандартная 12-сетка, которую пользователь просит НЕ использовать) + `frontend-design` (avoid generic defaults; restraint) + `ui-styling` (проект на **обычном CSS**, не Tailwind).
  - Существующий `frontend/src/styles.css`: `--grid-columns:12` fluid, `--grid-margin`, `--grid-gutter`, `--gutter`.
- **Проверка:** не визуально (нет image input), а **браузер-измерения** + console=0. Узкий вьюпорт проверен; широкий `max-width` задан в CSS, но **не** визуально подтверждён.

## Что такое «golden canon grid» (по источнику, не миф)

**Golden canon** (Tschichold/Rosarivo; a.k.a. Van de Graaf canon), источник буквально:
- пропорция страницы **2:3** (также φ≈1.618; целые/сходящиеся 2:3, 3:5, 5:8, 8:13; Tschichold «clear, intentional» vs «accidental»; φ «не обязательно ровно 1.618»);
- поля **2:3:4:6 inner:top:outer:bottom** (=1:R:2:2R; inner=½ outer; inner/outer 1/9, 2/9; type area = page proportion; type-area height = page width);
- **НО**: источник сам предупреждает — **«не догма»** (Renner), «trust visual judgment», «not for pocket books; wide margins counter-productive», «not every page proportion».

**Адаптация для веба (не книжная страница!):** мы **не** имитируем 2:3-книгу и **не** делаем full-bleed. Берём **суть**: гармонические отношения + золотое сечение + intentional spacing + читаемая мера. И **НЕ** стандартная 12-колонная сетка.

## Применено (`frontend/src/styles.css`, блок «GOLDEN CANON GRID», поверх, без ломки)

Токены `:root`:
- `--phi: 1.61803398875`;
- `--canon-max: 78rem` (~1248px) — **контентная колонка, не во всю ширину**;
- `--canon-measure: 66ch` (60–75 символов; ui-ux-pro-max «readable line length»);
- **гармоническая шкала отступов** `--canon-space-0..6` (base × φⁿ; не случайные px; 4/8pt rhythm сохранён);
- `--canon-margin-inline` harmonic поля (inner<outer); **не** книжные 2:3:4:6 буквально.

Компоновка:
- `.kabinet-shell.kabinet` **max-width + centered** (раньше `width:100%` во всю ширину); 
- `@≥1200px` `.kabinet-layout` sidebar `minmax(200px,240px)` + content `minmax(0,1fr)`, `.kabinet-main` `max-width: var(--canon-max)`; 
- `.kabinet-lede/p` `max-width: var(--canon-measure)`;
- Полноэкранный hero **НЕ нужен** (правка пользователя): hero, hero-start, секции и footer — **одна контентная ширина** (.landing + .footer, измерено ≈1197px при vw 1296);
- `.canon-grid` / `.canon-grid--phi` (`1fr : φ`) опциональный **незолотой-стандартный** модульный грид, адаптивный; мобильный → 1 колонка;
- responsive сохранён (`@media`), reduced-motion/клавиатура не сломаны; **no horizontal scroll** (проверено bodyScrollW≤vw).

## Что НЕ утверждаю

- «безупречный UX/UI»; «как твои референсы»; «золотое сечение везде»; замена всей дизайн-системы; Tailwind; новые компоненты; визуальная проверка на широких/мобильных/тёмной теме/reduced-motion. 
- Остальные экраны автоматически не «золотые»; это **базовая harmonic-компоновка**, остальное по `docs/UI-DESIGN.md`. 

**Резюме:** `max-width` + harmonic margins + φ-отступы + читаемая мера + адаптивный модульный грид ≠ стандартная 12-сетка; суть золотого канона адаптирована, а не скопирована книжная страница; «не догма». **Не** гарантирую «безупречно» без твоих референсов (я их не вижу).
