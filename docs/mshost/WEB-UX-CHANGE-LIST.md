<!-- SPDX-FileCopyrightText: 2026 MSHost contributors
     SPDX-License-Identifier: AGPL-3.0-or-later -->
# Web: необходимые изменения для общего UX звонков

Дата: 27 ноября 2026. Статус: список будущих работ, Web-код/сервер не изменялись.
Эталон — Desktop alpha.13 и [общий контракт](UNIFIED-CALL-UX.md);
Android-карта: [ANDROID-UX-IMPLEMENTATION-PLAN.md](ANDROID-UX-IMPLEMENTATION-PLAN.md).

## База и способ переноса

Web-клиент — серверное приложение Nextcloud `spreed`. `mshost_clients`
распространяет сборки и содержит правило замены устройств, но не является
местом сборки Web UI. В текущем workspace нет отдельного проверенного Web-форка.
Доступная база для сопоставления — `node_modules/@nextcloud/talk` 25.0.7,
используемая Desktop. Версию установленного серверного Talk перед работой
нужно установить отдельно; совпадение с этой базой не предполагается.

Рекомендуемое направление: поддерживаемый форк совместимой с Nextcloud 35
ветки spreed, с проверяемым набором MSHost изменений. Переносить исходные
модули/тесты из `branding/talk-patches`, не единственную сгенерированную копию
`spreed/` и не минифицированный JS. Хэши manifest относятся к базе 25.0.7;
на другой базе сначала адаптация и тесты. Не подменять живые assets инъекцией
из приложения загрузок. Версия форка и исходники должны соответствовать сборке.

## Пакет изменений по зависимостям

| ID | Исходные точки Web/образец Desktop | Необходимое изменение | Проверка |
| --- | --- | --- | --- |
| W0 | package.json, rspack.config.js, vitest.config.js, версия серверного spreed | Отдельная база/ветка, baseline тесты и сборка | Совместимость с NC35, прежний UI работает |
| W1 | components/CallView/CallView.vue; utils/media/ScreenShareViewing.js | Отдельные available/selected/pending; не unshift/не auto-promote при каждом новом потоке | U01/U03/U04/U07 |
| W2 | utils/webrtc/models/CallParticipantModel.js; utils/webrtc/simplewebrtc/peer.js; utils/media/ScreenReceiverPolicy.js | Pause/resume screen audio+video, повторное применение после SDP/track replacement | U02/U06/U07 |
| W3 | utils/media/awaitScreenFrame.js; components/CallView/CallView.vue | Отменяемый ручной вход, первый кадр, 12 с/error/retry; прежний просмотр до успеха | U05 |
| W4 | components/CallView/shared/VideoVue.vue, components/TopBar/TopBarMediaControls.vue | Центрирующий слой, серый снимок, кнопка/hover/pending, красная MonitorOff | U02/U05/U17 |
| W5 | components/CallView/shared/ParticipantVolumeMenu.vue; utils/media/openParticipantVolume.js; services/BrowserStorage.js; utils/media/mshostMediaSettings.js; utils/media/ParticipantVoiceGain.js | Две шкалы, яркий owner-only выход, точная идентичность/room scope | U08/U09 |
| W6 | utils/media/ScreenPreviewService.js, utils/media/captureScreenPreview.js; utils/webrtc/webrtc.js | Снимок автора старт/60 с, кэш/late join, stop/ограничения/чужой from | U10/U11 |
| W7 | utils/e2ee/encryption.js; utils/webrtc/index.js | Превью через имеющийся Olm-сеанс, тот же purpose/v1, без plaintext при E2EE | U12 |
| W8 | App.vue, stores/activeCall.js, stores/token.ts; действия store для комнат/звонков | Звонок A живёт отдельно от маршрута B, return/hangup, явный breakout | U13 |
| W9 | utils/webrtc/simplewebrtc/localmedia.js, utils/webrtc/simplewebrtc/getscreenmedia.js; components/MediaSettings/; utils/media/ScreenSenderParameters.js | Независимый mic gain, профили и политика отправителя с браузерными ограничениями | U08/U14/U16 |
| W10 | composables/useSessionIssueHandler.ts; signaling и store комнаты | Понятное вытеснение новой сессией без rejoin-цикла/выхода из аккаунта | U15 |
| W11 | Все контексты, сборка и серверный rollout | Живая матрица, assets/cache, полный source, резервная копия и откат | U01–U18 |

Пути UI/helper — относительно `src/` Web-репозитория; package.json и build/test
configs — от корня. Новые MSHost-файлы
и некоторые stores в upstream отсутствуют: это цели переноса, не утверждение
о наличии в установленном Web. `ParticipantVolumeMenu`, gain/media settings,
ActiveCallHost и helpers берутся из Desktop patch source, затем адаптируются.

## Чек-лист реализации

### W0–W3: поведение и медиаподписка

- [ ] Прочитать точную версию сервера/Talk и ограничения приложения, закрепить
  исходную базу/lock; выполнять работы в отдельной изолированной ветке.
- [ ] RED-тесты из общего контракта; перенести чистую политику без Electron-зависимостей.
- [ ] Убрать последнюю-начавшуюся демонстрацию как безусловный выбор; явный
  выход не возвращается из watcher или повторного stream. Завершение выбранной
  открывает оставшуюся по одному правилу для всех раскладок.
- [ ] Отдельно отключить экранный трафик HPB/P2P и звук; новая camera negotiation
  не снимает паузу screen. Статистика доказывает сетевой эффект, не только DOM.
- [ ] Ждать первый кадр кандидата без его звука; отмена/ошибка/timeout и stale
  callback не меняют новый выбор. До успеха не убирать исходную карточку.

### W4–W5: интерфейс и громкости

- [ ] Все VideoVue/ScreenShare пути, grid/stripe/promoted/sidebar/PiP используют
  один выбор; старый embedded preview не возвращает видео после выхода.
- [ ] Кнопка центрирована в отдельном слое; muted JPEG под ней, стабильные
  размеры и состояния по контракту. Не зависеть от глобальных margin/темы.
- [ ] Доступные действия ПКМ также открываются явной кнопкой/клавиатурой;
  touch Web — через доступное меню. Только владелец текущего потока в его
  звонке видит выход; отсутствие peerId не равно отсутствию выбора.
- [ ] Отдельные gain для голоса/экрана и microphone pipeline, включая mixAudio;
  громкость не обходит selection gate. Хранилище разделено по server/account/actor.
- [ ] Инициализация не читает current user до готовности auth/bootstrap:
  сохранить регрессионную проверку старта из Desktop.

### W6–W7: снимки и E2EE

- [ ] Сохранить в точности протокол v1, JPEG/размеры/поколение/ревизию и
  owner=from. Нет отдельных HTTP-загрузок картинки, сообщений чата или постоянной БД.
- [ ] Тот же существующий разрешённый getDisplayMedia stream, временный muted
  video/canvas; звук не проигрывается, source tracks не останавливаются пробой.
- [ ] Жизненный цикл active call, не route/composable отдельной плитки;
  таймеры/пробы/кэш очищаются на stop/leave/logout, поздний зритель получает кэш.
- [ ] Для скрытой/замороженной вкладки учесть browser throttling: после
  возобновления свежий снимок, без пачки пропущенных минут. Не обещать фоновые
  60 секунд точнее возможностей браузера.
- [ ] Сохранить действующее E2EE медиа; использовать текущие Olm-сеансы для
  JPEG, purpose проверить отдельно, отсутствие сеанса не разрешает plaintext.
- [ ] Прогнать двунаправленные wire fixtures с Desktop и затем Android,
  включая ротацию/ошибочный ciphertext/другой sender/неподдерживаемый клиент.

### W8–W10: остальная согласованность

- [ ] Состояние звонка не привязано к просматриваемому чату; переход B не
  меняет signaling room A и не ломает typing/отправку сообщений B.
- [ ] Вернуть в звонок/завершить доступны при чтении B; закрытие вкладки и
  явный выход освобождают источники. Breakout переносится осознанно.
- [ ] Качество/FPS/битрейт задаются для экранного sender, не камеры и не
  входящих потоков. Поддержку applyConstraints/setParameters проверять по
  браузеру и фактическим stats; 1080p60 не объявлять гарантией.
- [ ] Сохранить штатный системный chooser. getDisplayMedia требует secure
  context и пользовательского действия; разрешение не сохраняется навсегда.
  Источник/звук зависят от браузера и ОС, Windows WASAPI в Web не переносится.
  [Ограничения getDisplayMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia).
- [ ] Серверная замена устройства уже отдельная политика: корректно завершить
  старый клиент, показать сообщение, не терять аккаунт/настройки/членство и
  не пытаться самопроизвольно забрать звонок обратно.

### W11: контексты и выпуск

- [ ] Проверить обычный авторизованный UI, guest/public call, sidebar,
  встроенные/embedded режимы и мобильный браузер. Общие компоненты не должны
  требовать userId там, где используется guest actor.
- [ ] Recording/headless — отдельная проверка: пользовательский выход и
  выбор одного потока не должны случайно отключить необходимые подписки
  сервера записи. UI-кнопки для человека не внедрять туда без отдельного требования.
- [ ] По закреплённой версии использовать реальные scripts/config. В локальной
  базе 25.0.7: `npm run test -- --run`, `npm run lint`, `npm run build`
  (Rspack, не Electron Forge). Полные type/lint команды подтвердить по checkout;
  PHP-проверки и миграции — если будущие изменения затронут backend.
- [ ] Проверить U01–U18 и отдельную матрицу Chrome/Edge/Firefox/Safari по
  доступным ОС, включая аудио источника, autoplay и background/resume.
- [ ] До production сохранить текущий код/конфигурацию, определить путь
  установки совместимого форка и отката. Проверить manifest assets, CSP,
  cache busting и app integrity средствами выбранной схемы выпуска.
  Не выключать глобальные защитные проверки ради неподходящего пакета.
- [ ] Сначала staging и смешанный живой звонок; обновление Web не перезагружает
  активный клиент без понятного завершения/отложенного reload. Публиковать
  соответствующие исходники и инструкции сборки. Не менять Cloud/Android каталог
  ради обновления Web UI; механизм публикации Web оформляется отдельным этапом.

До завершения этих пунктов одинаковые картинки/иконки не считаются общим UX:
готовность определяется состояниями, медиатрактом и межплатформенной приёмкой.
