# Forma — TODO

Источник: аудит UI от 29.11.2026 + новые требования по PWA, haptics, push и widget-обновлениям.

Правила: все изменения вносятся локально → `main` → автодеплой на VDS. `assets/images/` не трогать.

---

## P0 — исправления из аудита UI

- [ ] **Free Unlimited может уйти на оплату в кабинете.**
  - Файлы: `frontend/src/order-flow.tsx:43-45`, `:176-187`, `:61`.
  - Сделать `entitlement === 'extended'` авторитетным: скрыть/заблокировать платные тарифы или принудительно использовать `extended`.
  - Кнопка для таких пользователей: «Продолжить без оплаты».
  - Проверить: `free_unlimited` не показывает платёж ни из лендинга, ни из кабинета.

- [ ] **«Изменить данные» на странице оплаты теряет draft и выбранный план.**
  - Файлы: `frontend/src/payment.tsx:88-90`, `frontend/src/App.tsx:457-461`, `frontend/src/order-flow.tsx:27`, `:30-32`, `:60`.
  - В `handleCheckout` восстанавливать `setDraft(order?.draft ?? null)` и `storeSelectedPlan(order.plan)`.
  - Проверить: после возврата из оплаты форма и тариф заполнены; после успешной оплаты выбор очищается нормально.

- [ ] **Ошибка SMTP при приглашении показывается зелёным успехом.**
  - Файлы: `frontend/src/staff.tsx:118-131`, `:352-364`, `frontend/src/styles.css:1894-1913`.
  - Не перезаписывать сообщение, заданное в `run()`; добавить `tone: 'success' | 'error'`.
  - Для `sent: false` показывать красный `role="alert"` с причиной и fallback-ссылкой.

- [ ] **Invite-ссылка удаляется из URL даже при недоступном `sessionStorage`.**
  - Файлы: `frontend/src/staff.tsx:57-67`, `:133-141`.
  - `replaceState` только после успешного сохранения; иначе хранить код в `useRef`/state.
  - Убрать неверный комментарий про «ссылка остаётся в адресе».

- [ ] **CTA лендинга говорят «Создать аккаунт» авторизованным пользователям.**
  - Файлы: `frontend/src/landing.tsx:630-637`, `:672-676`, `:474`, `:277-283`.
  - Зависимая подпись: «Продолжить в кабинете» при `user`.

- [ ] **PDF-кнопка в шапке полного портрета не защищена от повторного клика.**
  - Файл: `frontend/src/kabinet.tsx:435-437`.
  - Добавить `disabled={rowBusy === latestId}` и `aria-busy={rowBusy === latestId}`.

- [ ] **ArrowUp / ArrowLeft двигают вперёд в вертикальных tablist кабинета.**
  - Файлы: `frontend/src/kabinet.tsx:796-798`, `:507-509`, `:811`.
  - Разделить ветки: Up/Left → предыдущий таб, Down/Right → следующий.

- [ ] **Слишком мелкие тап-таргеты ссылочных кнопок.**
  - Файлы: `frontend/src/styles.css:4037-4040`, `:3319-3325`.
  - Минимум 24 px, лучше 44 px через `inline-flex; align-items: center; min-height: 44px`.

- [ ] **Цифры SMS-кода не имеют доступных имён.**
  - Файл: `frontend/src/auth.tsx:462-505`.
  - Добавить `aria-label={Цифра ${index + 1} из 4}` на каждый input.

- [ ] **Карусель цитат не может быть остановлена touch-пользователем.**
  - Файл: `frontend/src/quote-rotator.tsx:34-41`, `:77-89`.
  - Видимая кнопка «Пауза/Продолжить» или залипание `interacting` после `pointerdown`.
  - `prefers-reduced-motion` уже учтён — не регрессировать.

---

## P1 — GSAP-эффект для полотна портрета (отдельный запрос)

Референс: `https://madewithgsap.com/effects/tutorial097` — «Tightening word lines».

- [ ] Добавить `ref` на `<article className="portrait-document">` в `frontend/src/portrait-screen.tsx:872-875`.
- [ ] Подключить `gsap`, `useGSAP`, `ScrollTrigger`, `SplitText`; зарегистрировать плагины по образцу `frontend/src/landing.tsx:8-17`.
- [ ] Применять только к полному отчёту, не к `summaryOnly` в кабинете (`frontend/src/kabinet.tsx:450-457`).
- [ ] Цели: `.portrait-intro`, `.claim-list p`, `.claim-connection`, `.ai-lead`, `.ai-synthesis`, `.ai-system p`, `.sphere-claim p`, `.reading-entry p`, `.method-text`.
- [ ] Не трогать `.portrait-index`, `.portrait-segmented`, hidden `.portrait-panel`, кнопки и `TermHint`.
- [ ] `SplitText.create(..., { type: 'lines', autoSplit: true, onSplit })`, `revert()` в cleanup.
- [ ] `gsap.matchMedia()` / `matchMedia('(prefers-reduced-motion: reduce)')`: при reduced motion эффект полностью no-op.
- [ ] ScrollTrigger на секции, а не на весь документ: `start: 'top 80%'`, `end: 'bottom top'`, `scrub: true`.
- [ ] `ScrollTrigger.refresh()` после загрузки AI-вывода, открытия `details` и смены таба систем.
- [ ] Проверить сохранение выделения текста: `[data-board-source]` в `frontend/src/selection-menu.tsx:47-53` должен продолжать резолвиться после split.
- [ ] Проверить 375 px, 1000 px, 1280 px и landscape без горизонтального overflow.

---

## P2 — PWA-основа

- [ ] Выбрать реализацию: `vite-plugin-pwa` (рекомендуется) или ручной service worker.
- [ ] Добавить зависимости и типы; обновить `frontend/package.json`, `frontend/vite.config.ts`, `frontend/vite-env.d.ts`.
- [ ] Создать манифест:
  - `name: Forma`, `short_name: Forma`, `lang: ru`;
  - `start_url: /`, `scope: /`, `display: standalone`, `orientation: any`;
  - `theme_color: #f3ebdd`, `background_color: #f3ebdd`;
  - иконки 192/512 + maskable из `frontend/public/logo.png` / `favicon.png` (не из `assets/images/`).
- [ ] Добавить service worker:
  - precache app shell;
  - cache-first только для `/assets/**`;
  - navigation fallback на `/index.html` офлайн;
  - **никогда** не кешировать `/api/**`, `/auth/**`, PDF и авторизованные ответы.
- [ ] Офлайн-состояние: понятный экран «Нет соединения» + кнопка «Повторить», без ложных «сохранено».
- [ ] Обновления:
  - `onNeedRefresh` → ненавязчивый баннер «Доступна новая версия» + «Обновить»;
  - `skipWaiting`/`clientsClaim`;
  - не перезагружать во время ввода, drag доски, оплаты и расклада Таро;
  - версионировать кеш и чистить старые записи.
- [ ] Install UX:
  - перехват `beforeinstallprompt`;
  - кнопка «Установить приложение» в `Настройки`/кабинет;
  - отказ запоминать, не показывать снова;
  - для iOS — инструкция через «Поделиться → На главный экран».
- [ ] QA: Lighthouse PWA ≥ 90, установка на Android Chrome, iOS Safari, desktop Chrome/Edge; офлайн-навигация; выход из офлайна без рассинхрона.

---

## P3 — Push-уведомления

- [ ] Добавить явный opt-in в `Настройки → Уведомления`, по категориям:
  - «Доска: напоминания и изменения»;
  - «Портрет готов / PDF готов»;
  - «Доступ и приглашения».
- [ ] По умолчанию всё выключено; есть «Отключить всё» и «Отправить тестовое уведомление».
- [ ] Feature-detect: `Notification`, `PushManager`, secure context, permission `default/granted/denied`.
- [ ] VAPID-ключи в env по образцу SMTP: `HD_VAPID_PUBLIC_KEY`, `HD_VAPID_PRIVATE_KEY`, `HD_VAPID_SUBJECT`.
- [ ] Публичный ключ отдавать через `/api/config`, приватный — только на бэке.
- [ ] Backend-хранилище подписок:
  - ключ — opaque `user_id`;
  - уникальность по `endpoint`;
  - several устройств на один аккаунт;
  - очистка при `404/410 Gone`;
  - отзыв при logout/удалении аккаунта и по запросу пользователя.
- [ ] Эндпоинты: `GET /api/me/push`, `POST /api/me/push/subscribe`, `POST /api/me/push/unsubscribe`, `POST /api/me/push/test`.
- [ ] Отправка только по событиям: portrait ready, board reminder, invite status. Без рассылок и без PII.
- [ ] Payload: `title`, `body`, `icon`, `badge`, `tag`, `data.url`, `actions`. В `data` только opaque ID/URL.
- [ ] Клик по уведомлению открывает/фокусирует существующую вкладку и ведёт в нужный раздел кабинета.
- [ ]Rate limit на отправку и дедупликация событий; `free_unlimited` получает уведомления так же, как обычный платный пользователь; админ-информация не упоминается.
- [ ] Тесты: permission denied, expired subscription, unsubscribe, multi-device, duplicate event, нет имени/почты в payload.
- [ ] QA на Android, iOS (где поддерживается), desktop; с заблокированными уведомлениями UI не ломается.

---

## P4 — Виброотклик

- [ ] Создать `frontend/src/haptics.ts` с `vibrate(kind)` и feature-detect `navigator.vibrate`.
- [ ] Паттерны только на явное действие пользователя:
  - сохранение карточки/выделения — короткий `12ms`;
  - смена статуса — `8ms`;
  - ошибка/недоступно — два коротких импульса;
  - успешная оплата — один мягкий импульс.
- [ ] Никакой вибрации в фоне, по push, при скролле и при анимациях.
- [ ] Настройка «Виброотклик» в `Настройки`; по умолчанию выключено при `prefers-reduced-motion: reduce`.
- [ ] Включать только при поддержке API; на iOS — молчаливый fallback, без ошибки.
- [ ] Вся обратная связь дублируется текстом/состоянием кнопки — вибрация не единственный канал.
- [ ] QA: Android Chrome, desktop (нет `vibrate`), reduced-motion on/off, быстрые повторные нажатия не ставят вибрации в очередь.

---

## P5 — Виджеты обновления

### Decision gate

- [ ] Сначала проверить поддержку Web Widgets API в целевых браузерах/ОС. Web-only PWA не даёт «на всех устройствах» гарантированно.
- [ ] Зафиксировать матрицу:
  - Android/PWA — нативный web widget, если поддерживается;
  - iOS — отдельное нативное приложение/виджет через Capacitor/Swift и APNs;
  - desktop — опционально Tauri/Electron или OS-виджет.
- [ ] Согласовать MVP: один виджет «Моя доска» со счётчиками/следующим действием и статусом портрета.

### Backend

- [ ] Эндпоинт компактного снимка: `GET /api/me/widget` с `ETag`/`Last-Modified`.
- [ ] Только opaque `user_id`; в снимке минимум данных, без имени/почты.
- [ ] Widget-scoped токен с коротким TTL, отдельный от сессии, с возможностью отозвать.
- [ ] Не класть токены в URL и не логировать их.
- [ ] Триггеры обновления: изменение доски, смена статуса портрета, приглашение/доступ.
- [ ] Push-сигнал `widget-update` как «подтяни данные», а не как источник истины.

### Frontend / service worker

- [ ] Конфиг виджета в `Настройки → Виджеты`: включить, выбрать данные, отозвать устройство.
- [ ] Шаблон виджета: заголовок, 2–3 строки, глубокие ссылки на доску/портрет.
- [ ] В service worker обработать `widget-update` и обновить снимок через `/api/me/widget`.
- [ ] При отсутствии API показать понятную альтернативу: домашняя иконка PWA + push + уведомление со ссылкой.
- [ ] Lock-screen privacy: никакого чувствительного превью по умолчанию.
- [ ] QA: два устройства одного аккаунта, отозванный токен, офлайн, смена пароля, удаление аккаунта.

---

## P6 — Финальная проверка и релиз

- [ ] `.venv/bin/ruff check hd_api hd_core tests scripts`
- [ ] `.venv/bin/python -m pytest -q`
- [ ] `npm --prefix frontend run typecheck`
- [ ] `npm --prefix frontend run build`
- [ ] `git diff --check`
- [ ] Браузерный QA: 375 px, 390 px, 1000 px, 1280 px, landscape, reduced-motion on/off.
- [ ] Проверить консоль: нет ошибок, нет аварийных fallback.
- [ ] Проверить `/api/healthz` и `/staff` после деплоя.
- [ ] Зафиксировать хэши новых ассетов и подтвердить автодеплой `main` → `https://611.su`.
