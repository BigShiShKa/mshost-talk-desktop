<!-- SPDX-FileCopyrightText: 2026 MSHost contributors
     SPDX-License-Identifier: GPL-3.0-or-later -->
# Android: карта реализации общего UX звонков

> Для будущего исполнителя: выполнять этапы последовательно с
> `superpowers:executing-plans`; делегировать только по явному поручению.
> Это план от 27 ноября 2026, реализация не начата и этим документом не публикуется.

**Goal:** привести просмотр/публикацию демонстраций и управление звонком Android
к [общему контракту](UNIFIED-CALL-UX.md), совместимому с Desktop alpha.13 и Web.

**Architecture:** отдельная политика просмотра и медиаподписок в scope звонка,
нативный StateFlow для UI, общий сетевой протокол превью v1. Compose и Activity
отображают состояние, не владеют PeerConnection/таймерами снимков самостоятельно.

**Tech Stack:** Kotlin/Java, Compose/Views, имеющийся WebRTC AAR, существующие
signaling/CallForegroundService. Новые зависимости пока не выбираются.

## Проверенная база и фактический разрыв

Репозиторий `MSHost/Sources/TalkAndroid`. По README база — Nextcloud Android
25.1.0, commit `ed682a94a27813efc71b759917e9d8033f748f29`; текущий исходный
`app/build.gradle.kts`: MSHost generic 25.1.1 / versionCode 250010190,
applicationId `org.mshostcloud.talk`, minSdk 26, targetSdk 36, compileSdk 37.
Это прочитанные значения, не новая сборка и не подтверждение текущего git HEAD.
Имеющийся AAR в Gradle: `com.github.nextcloud-deps:android-talk-webrtc:155.8059.1`.

| Где | Что видно сейчас | Что требуется |
| --- | --- | --- |
| `activities/CallViewModel.kt` | onShareScreen сразу выбирает новый session; onUnshare очищает выбор | Политика A/B/выход/новая C/оставшаяся, ожидание кадра |
| `activities/CallActivity.kt` | Закрытие ScreenShareComponent вызывает setActiveScreenShareSession(null) и initViews | Общий выход с отключением screen audio/video, без разрыва голоса |
| `activities/ParticipantUiState.kt`, `ParticipantHandler.kt` | Есть screenMediaStream/isScreenStreamEnabled и идентичность автора | Разделить публикацию, приём, выбор, pending и превью |
| `call/components/ParticipantTile.kt`, `ParticipantGrid.kt` | Аватар/камера, существующая screen-иконка | Центрированная карточка/снимок/кнопка и стабильное ожидание |
| `call/components/screenshare/*` | Принимающий renderer с масштабированием и UI закрытия | Красная MonitorOff, событие первого кадра, меню двух громкостей |
| `webrtc/PeerConnectionWrapper.java` | Есть setRemoteAudioPlayoutEnabled и запоминание новых audio tracks, gain сейчас 0/1 | Независимый gain 0–2 и управление экранной подпиской |
| `signaling/SignalingMessageReceiver.kt`, `SignalingMessageSender.java`, `call/MessageSender*.java` | Раздельные MCU/no-MCU пути, DTO известных сообщений | selectStream audio/video и preview v1 с проверкой from/участника |
| `models/json/signaling/NCMessagePayloadDto.kt` | Фиксированные поля, preview/ciphertext отсутствуют | Отдельные ограниченные DTO, совместимый разбор неизвестных сообщений |
| `CallActivity.warnAndFinishIfCallEndToEndEncryptionUnsupported()` | При E2EE явно показывает unsupported и завершает Activity | Отдельная реализация E2EE до заявления полной совместимости |

Пути таблицы относительно `app/src/main/java/com/nextcloud/talk/`.
В поиске по main-исходникам не обнаружены MediaProjection,
ScreenCapturerAndroid и AudioPlaybackCapture: исходящую демонстрацию/системный
звук нельзя считать готовыми. Отсутствие этих имён — ориентир для A0, не замена
проверке всех модулей/возможностей AAR. Существующие файлы обновлений и подписи
описаны в `docs/mshost/updates.md` и README.

## Порядок работ

Зависимости: **A0 → A1 → A2 → A3**, затем **A4/A5 → A6 → A7 → A8**.
A4 необходим для полной E2EE-совместимости; публикация A6 — самостоятельная
часть, её отсутствие не должно блокировать честно обозначенный этап зрителя.
Для сложных E2EE/capture-изменений перед реализацией зафиксировать техническое
решение; при направлении в upstream сначала обсудить отдельный ticket с людьми.

### A0 — база и технические пробы

- [ ] Зафиксировать HEAD/незакоммиченные изменения, ABI/AAR API, версии сборки
  и возможности используемого HPB; собрать неизменённую baseline по README.
- [ ] Подтвердить точку исходящего захвата, поддержки screen audio и E2EE;
  проверить API первого кадра/VideoSink и возможность gain 0–2.
- [ ] Разделить результат на «зритель», «автор», «E2EE» с явными зависимостями.
  Не отключать шифрование сервера, чтобы скрыть отсутствие поддержки клиента.
- [ ] Сохранить baseline сценариев U01/U02/U08/U13/U15 на двух устройствах.

**Выход:** таблица подтверждённых API и воспроизводимая сборка. Не выбирать
новый SDK/криптобиблиотеку без проверки реестра, лицензии и совместимости.

### A1 — состояние просмотра

Предлагаемые новые файлы: `call/ScreenShareViewingPolicy.kt`,
`call/ScreenShareViewingState.kt` (имена проектные). Изменяемые: CallViewModel,
ParticipantHandler/UiState и владелец сессии в CallForegroundService.

- [ ] Сначала RED-тесты переходов U01–U05/U07 и изоляции account/room.
- [ ] Реализовать available/selected/pending отдельно от MediaStream.
- [ ] Явный выход ждёт следующую новую публикацию; конец выбранной открывает
  оставшуюся. Повторные события/renegotiation не становятся новым показом.
- [ ] Отмена запроса и номер попытки защищают от позднего первого кадра.
  Состояние переживает recomposition/поворот без нового join; MediaStream не
  кладётся в SavedState. После завершения звонка состояние освобождается.

**Выход:** переходы проходят без UI и повторного входа в звонок.

### A2 — приём, первый кадр и голос

Предлагаемый `call/ScreenReceiveController.kt`; изменения PeerConnectionWrapper,
MessageSenderMcu/NoMcu, SignalingMessageSender/Receiver и ParticipantHandler.

- [ ] RED: скрытый renderer по-прежнему получает RTP — тест должен это обнаружить.
- [ ] HPB pause/resume audio+video; P2P negotiation только экранного соединения.
  Камера/голос остаются активными, source track не уничтожается при выходе.
- [ ] Состояние применяется к поздним tracks/заменённым соединениям. Частичный
  сбой команды не выдаётся за успешную остановку; определить retry/error.
- [ ] Ручной вход до первого **экранного** кадра остаётся pending, таймаут 12 с;
  отписывать временный VideoSink при успехе/ошибке/отмене. При ошибке кандидат
  выключается и прежний выбранный поток сохраняется.
- [ ] Подтвердить U06 реальной статистикой RTP, включая отдельный голос.

**Выход:** рабочий зритель с доказанной паузой/возобновлением HPB и P2P.

### A3 — карточки, меню и громкости

Изменения ParticipantTile/Grid, ScreenShareComponent/WebRtcScreenShareComponent,
CallActivity и `app/src/main/res/values/strings.xml`. Предлагаемые файлы:
`call/components/ParticipantMediaSheet.kt`, `call/ParticipantMediaPreferences.kt`.

- [ ] Нативные центр/серый фон/кнопка/MonitorOff по контракту; без hover на телефоне
  использовать press/focus и сохранённый pending. Область касания 48 dp.
- [ ] Длительное нажатие и явная кнопка открывают sheet: две независимые
  громкости и ярко-красный выход только у выбранного автора в этом звонке.
- [ ] Проверить owner при действии, строки без session ID, отсутствие ID,
  другого участника/аккаунт/чат, устаревший sheet (U09).
- [ ] Расширить реальную точку playout gain, а не системную громкость телефона;
  0–200% для голоса/экрана, память по account/server/actor. Проверить усиление
  >100% в данном AAR и отсутствие клиппинга/влияния на другой источник.
  Итог учитывает прежний global playout mute и AudioFocus: новый track или
  вход в показ не отменяет общую пользовательскую тишину/телефонное прерывание.
- [ ] Собственный микрофон 0–100% — отдельная проверенная точка capture gain;
  если AAR её не даёт, вынести нужную native-доработку, не имитировать её UI.
- [ ] Compose/UI тесты: центр/ожидание/retry, большие шрифты, TalkBack,
  light/dark, portrait/landscape, PiP/возврат и аппаратная кнопка Back.

**Выход:** одинаковые действия и понятный отклик зрителя; U01–U09/U13.

### A4 — E2EE как отдельный обязательный блок совместимости

- [ ] Изучить Web/Desktop `utils/e2ee/encryption.js`, `JitsiE2EEContext.js` и
  `crypto-utils.js`, handshake/ratchet и используемый wire format.
- [ ] Проверить поддержку необходимых native frame transforms в поставляемом
  AAR. Спроектировать адаптер управления ключами и lifetime; не считать
  произвольный FrameCryptor совместимым без теста протокола.
- [ ] Добавить взаимную работу медиашифрования и установленного Olm-сеанса,
  затем preview purpose `mshost.screen-preview.v1`. Не создавать собственную
  криптосхему или открытый fallback. Не удалять unsupported-guard до готовности.
- [ ] RED→GREEN на Desktop/Web↔Android, rotation, reconnect, unknown sender,
  отсутствие ключей, остановку/освобождение native объектов. Фикстуры только синтетические.

**Выход:** U12 и реальные зашифрованные голос/экран. Декодирование JPEG без E2EE
не означает готовность этого этапа.

### A5 — превью зрителя v1

Предлагаемые `call/preview/ScreenPreviewRepository.kt`, `ScreenPreviewMessage.kt`;
изменения signaling DTO/dispatch и ParticipantUiState/Tile.

- [ ] Вначале тесты Desktop v1 JSON и ciphertext, лимитов/чужого from/ревизий.
- [ ] Принимать JPEG, хранить только в RAM с привязкой к сессии/поколению;
  запросить кэш при входе/новом screenPeer с повторами 1/3 с.
- [ ] Показать grayscale/30% под кнопкой без запуска screen subscription и
  новых разрешений на захват. Освободить Bitmap/буферы по lifecycle.
- [ ] Проверить Desktop/Web→Android, поздний вход, два автора и stop;
  неподдерживаемый отправитель оставляет серый фон.

**Выход:** U10–U12 как зритель; E2EE-трафик разрешается только после A4.

### A6 — собственная публикация, звук и превью автора

Это новый подсистемный этап, если A0 подтвердит отсутствие отправителя.
Предлагаемые `call/capture/ScreenShareController.kt`, service/manifest wiring
по результатам A0, затем `call/preview/ScreenPreviewPublisher.kt`.

- [ ] MediaProjection через системный выбор и действующее разрешение; на
  Android 14+ возможен выбор одного приложения. Соблюсти foreground-service
  требования и отзыв разрешения; не переиспользовать одноразовый токен для
  нового сеанса. [Официальные правила](https://developer.android.com/media/grow/media-projection).
- [ ] Профили/ориентация/размер и target FPS без растяжения, нагрузка/нагрев,
  остановка из системного UI и приложения, ресурсы EGL/VirtualDisplay освобождаются.
- [ ] Захват звука воспроизведения — отдельная ветка Android 10+ с
  AudioPlaybackCapture и разрешениями/политикой источника; источник может
  запретить захват. Не обещать системный звук на всех версиях.
  [Официальные ограничения](https://developer.android.com/media/platform/av-capture).
- [ ] Голос и экранный звук раздельны, собственный playout не возвращается
  петлёй; A/V timestamps/очереди проверены sync-test, не Windows PCM-копией.
- [ ] Снимать preview из кадров **этой** публикации при старте/60 с, не
  запускать новую MediaProjection ради каждого снимка. Сохранять v1/E2EE,
  кэш/late join/stop; scoped coroutine принадлежит активной публикации.

**Выход:** U10/U12/U14/U16 в роли автора; версиями/политиками ОС объясняются
реальные возможности, кнопка не запускает скрытый дополнительный захват.

### A7 — навигация и замена устройства

- [ ] Использовать существующий CallForegroundService для единственного
  активного звонка: чтение B не меняет room A, возврат/завершение/PiP доступны.
- [ ] Обработать серверное вытеснение новой сессией: остановить media/capture,
  снять notification/wake ресурсы, сообщить «Звонок открыт на другом устройстве»;
  не запускать автоматический rejoin и не удалять аккаунт/историю/громкости.
- [ ] Проверить Android↔Desktop↔Web и две разные комнаты отдельно (U13/U15).

### A8 — выпуск и итоговая приёмка

- [ ] Прогнать U01–U18, HPB/P2P и зашифрованные смешанные звонки; Android API
  26, 29, 34 и целевая актуальная версия, фон/Doze/блокировка/отзыв capture.
- [ ] По существующим инструкциям: `gradlew.bat :app:testGenericDebugUnitTest`,
  `gradlew.bat detekt ktlintCheck`, целевые instrumentation/UI проверки.
  `branding/build-local.ps1 -Checks` — release-сборка с настроенным окружением.
- [ ] Сохранить applicationId и текущую цепочку подписи. versionCode строго
  больше 250010190; проверить обновление поверх 25.1.1 с аккаунтами/БД/настройками.
- [ ] Обновить source-files allowlist, README, карты/чек-листы, экспорт APK и
  соответствующих исходников через существующий процесс. Не переписывать старые ZIP.
- [ ] Публиковать после проверок отдельным заданием; обновление каталога
  сохраняет Cloud/Windows и другие записи. Эта карта не активирует серверный пакет.

При будущих коммитах соблюдать AGENTS.md: Assisted-by, без агентского Signed-off-by;
внешние PR/ticket готовит и отправляет человек. Разбить работу по этапам, без
одного огромного изменения Activity/SDK/шифрования/публикации сразу.
