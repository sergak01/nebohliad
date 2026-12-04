# Небогляд (Nebohliad)

[English below](#english)

Настільний застосунок для Windows, який показує дві публічні мапи повітряних
загроз України, [map.ukrainealarm.com](https://map.ukrainealarm.com/) і
[map.war-monitor.org](https://map.war-monitor.org/), в одному вікні, одну
поверх іншої, з синхронізованим масштабом і положенням.

> **Для власного використання.** Небогляд зроблено для себе й опубліковано
> як є. Його не узгоджено з розробниками map.ukrainealarm.com і
> map.war-monitor.org, і він не є продуктом чи сервісом для інших. Код
> відкритий під MIT (див. «Ліцензія»), але прохання користуватися ним так
> само: особисто, на власний ризик і з повагою до умов обох сайтів.

> **Небогляд не є системою оповіщення.** Він лише показує дві публічні мапи
> в одному вікні.
> - Мапи показують не всі загрози: зокрема, балістичні ракети та швидкісні
>   цілі можуть не відображатися. Порожня мапа не означає безпеки.
> - Позиції цілей приблизні й надходять із затримкою; ціль може бути вже
>   ближче до вас.
> - Сповіщення Небогляду про цілі поблизу залежать від того, що показують
>   сайти, і можуть не спрацювати.
> - Покладайтеся лише на офіційні сигнали тривоги: сирени, застосунок
>   «Повітряна тривога», повідомлення органів влади. Під час тривоги одразу
>   прямуйте в укриття й залишайтеся там до відбою.
> - Застосунок надається «як є», без жодних гарантій; автор не відповідає за
>   рішення, ухвалені на його основі.

![Небогляд](docs/screenshot.png)

## Що вміє
- Одна мапа знизу, друга зверху: лише цілі або вся сторінка напівпрозоро;
  основну мапу можна поміняти.
- Режим «лише мапа» без інтерфейсу сайтів; пошук адрес і координат.
- Локації: основна відкриває всю свою область; сповіщення Windows, коли ціль
  у заданому радіусі від будь-якої локації; за бажання мапа стежить за такою
  ціллю (завжди або лише під час трансляції) і повертається, коли ціль піде;
  якщо цілі є біля кількох локацій, перевагу має основна.
- Демонстрація стеження: умовна ціль «ДЕМО» пролітає повз основну локацію,
  а мапа поводиться, як зі справжньою; видно й на трансляції, сповіщення там
  позначені «ДЕМО» й без звуку. Кнопки «?» в налаштуваннях пояснюють режими.
- Мапа відкривається там, де ви її залишили.
- Окремий радіус для кожної локації, тихі години (без звуку й вібрації, крім
  тривоги в районі основної локації), журнал подій.
- Застосунок сам стежить за надійністю: показує, коли сайт перестав оновлювати
  дані чи просить перевірку Cloudflare, перезапускає сторінку, що впала, а в
  трансляції — відео, що застигло (на кадрі є час).
- «Картинка в картинці» поверх усіх вікон, робота з трею, теми, українська
  та англійська.
- Трансляція на інші пристрої в локальній мережі (телефон, планшет, ТВ) у
  браузері або VLC: уся мапа чи область, обидва шари чи один, три рівні
  якості; на сторінці перегляду — відео (WebRTC або MJPEG) чи знімки, на
  весь екран, «не гасити екран», банер, коли цілі поблизу локацій,
  спливаючі й браузерні сповіщення (окремо вмикаються) про дрони й інші цілі
  поблизу локацій і про повітряну тривогу в районі локації; вхід за
  посиланням із ключем або одноразовим кодом із застосунку; сторінку
  можна додати на початковий екран телефона. Вимкнена за замовчуванням, лише
  для локальної мережі й за посиланням із ключем.
- Пульт: з телефона, що дивиться трансляцію, можна наближати й зсувати мапу
  на комп'ютері або перейти до локації. Вимкнений за замовчуванням, вмикається
  в налаштуваннях трансляції й відкривається PIN-кодом.

## Як це працює
- Обидва сайти відкриваються як звичайні вебсторінки, кожен у своєму вікні,
  так само як у браузері. Немає API, скрейпінгу чи запитів до внутрішніх
  адрес сайтів; перевірку Cloudflare Turnstile користувач проходить сам.
- map.ukrainealarm.com показує цілі лише після входу (через Дія.Підпис або
  через Google чи Apple з підтвердженням «Дія.Антибот») і просить прийняти
  його умови. І те, й інше користувач робить сам: Небогляд лише підказує на
  панелі, що сайт чекає, і відкриває сторінки входу (Дії, Google, Apple) в
  окремих вікнах застосунку. Він нічого в них не вводить і не читає, а умови
  сайтів не приймає за користувача. Файли cookie входу лишаються в застосунку
  на комп'ютері користувача; видалити їх можна в «Налаштування → Система»
  («Вихід із ukrainealarm»), сам Небогляд цього не робить.
- Час від часу map.ukrainealarm.com питає «Ви ще на мапі?» і не показує цілей,
  доки користувач не поставить галочку. Це перевірка, що за мапою є людина,
  тож її проходить лише користувач: Небогляд не ставить галочку і не робить
  нічого, щоб перевірка не з'являлася. Він тільки лишає вікно сайту на видноті,
  пише на панелі й на трансляції, що сайт чекає, і надсилає сповіщення Windows,
  яке повторює, доки перевірка лишається без відповіді.
- Усе, що застосунок змінює, відбувається лише на машині користувача: він
  ховає інтерфейс сайтів і рекламні банери, після підтвердження власного
  безпекового попередження закриває схожі попередження сайтів (не їхні
  умови), синхронізує мапи і читає позиції цілей із мапи, яку вже показує
  сторінка.
- Дані не стають точнішими, ніж їх показують сайти, нічого не записується і
  не ретранслюється.

## Незалежність
Небогляд — незалежний некомерційний проєкт. Він не пов’язаний зі Stfalcon,
застосунком «Повітряна тривога», map.ukrainealarm.com, war-monitor.org чи
державними органами і не схвалений ними. Назви й сайти належать їхнім
власникам. Якщо власник сайту попросить, інтеграцію з його сайтом буде
прибрано: напишіть через [Issues](https://github.com/sergak01/nebohliad/issues).

## Джерела й ліцензії
- Цілі й тривоги: [map.ukrainealarm.com](https://map.ukrainealarm.com/),
  [map.war-monitor.org](https://map.war-monitor.org/) (показуються як є).
- Картографічні дані: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Тайли: © [OpenMapTiles](https://www.openmaptiles.org/) (CC BY 4.0),
  [OpenFreeMap](https://openfreemap.org/).
- Пошук адрес: [Nominatim](https://nominatim.org/) (© OpenStreetMap
  contributors), з дотриманням [правил використання](https://operations.osmfoundation.org/policies/nominatim/).

## Приватність
Телеметрії немає. Мережеві запити йдуть лише до двох сайтів і їхніх
сторонніх сервісів (Cloudflare, Google Analytics/Tag Manager, OpenFreeMap), до
сторінок входу, на які веде map.ukrainealarm.com (Дія, Google, Apple; лише коли
ви входите), до Nominatim (лише під час пошуку), до api.github.com (перевірка,
чи є новіший реліз або код; вимикається в налаштуваннях) та до
msftconnecttest.com і gstatic.com (перевірка, чи є інтернет). Локації й історія пошуку зберігаються
локально в `%APPDATA%\Nebohliad`. Трансляція, коли її увімкнено, приймає
підключення лише з локальної мережі й лише за посиланням із ключем.

## Встановлення
Готові файли для Windows 10/11 (x64) — у
[Releases](https://github.com/sergak01/nebohliad/releases):
`Nebohliad-Setup-<версія>.exe` (інсталятор, без прав адміністратора) або
`Nebohliad-<версія>-portable.exe` (без встановлення).

Файли не підписані, тож Windows попередить:
- браузер може сказати, що файл рідко завантажують: «Зберегти»;
- під час першого запуску SmartScreen покаже «Windows захистила ваш ПК»:
  «Докладніше» → «Усе одно запустити». Далі застосунок запускається без
  питань;
- коли вперше ввімкнете трансляцію, брандмауер Windows спитає дозволу на
  доступ із локальної мережі.

Якщо в Windows 11 увімкнено Smart App Control, він може заблокувати
непідписаний файл без можливості запустити; тоді лишається зібрати
застосунок самому (див. нижче).

## Збірка
Потрібні Node.js і Windows.

```bash
npm install
npm start          # запуск
npm run dist       # інсталятор і портативна версія в dist/
npm run dist:local # лише dist/win-unpacked для цього ПК (див. нижче)
```

GitHub Actions ([build.yml](.github/workflows/build.yml)) збирає застосунок
на кожен коміт; файли — в артефактах запуску, а для тегу `v*` — у
чернетці релізу. Збірки не підписані; підпис через SignPath Foundation —
у планах (див. [політику підпису коду](CODE_SIGNING.md)).

Локальна збірка не підписана. Якщо в Windows 11
увімкнено Smart App Control, він оцінює непідписаний файл за репутацією й
зазвичай пропускає його, а файл із самопідписаним сертифікатом блокує без
можливості запустити. Тому самопідписування (`npm run make-cert`, потім
`npm run dist:signed`) має сенс лише на ПК без Smart App Control або з
сертифікатом довіреного центру сертифікації. Жодних файлів підпису в
репозиторії немає.

Свіжа збірка — це щоразу новий, невідомий Microsoft файл, тож Smart App
Control може заблокувати й непідписану. `npm run dist:local` збирає лише
`dist/win-unpacked` і ставить замість `Nebohliad.exe` незмінений `electron.exe`,
який Windows знає; запускайте `dist/win-unpacked/Nebohliad.exe`.

## Обмеження
Застосунок залежить від внутрішньої розмітки обох сайтів (назви шарів мапи,
ключі налаштувань, кнопки). Оновлення сайту може зламати синхронізацію,
режим «лише цілі», мову, тему чи сповіщення.

## Поза межами проєкту
- Жодної інформації про ППО, мобільні вогневі групи, місця влучань чи сили
  оборони.
- Жодного уточнення даних понад те, що показують джерела: без траєкторій,
  точок ураження, архівів.
- Жодного запису чи експорту історії цілей.
- Жодної публічної ретрансляції (ботів, трансляцій в інтернет).

## Ліцензія
Код — [MIT](LICENSE). Ліцензія стосується лише коду цього репозиторію, не
вмісту сайтів і не картографічних даних.

---

## English

A Windows desktop app that shows two public Ukrainian air-threat maps,
[map.ukrainealarm.com](https://map.ukrainealarm.com/) and
[map.war-monitor.org](https://map.war-monitor.org/), in one window, one on top
of the other, with synchronized zoom and position.

> **For personal use.** Nebohliad was made for its author's own use and is
> published as is. It has not been agreed with the developers of
> map.ukrainealarm.com or map.war-monitor.org, and it is not a product or a
> service for others. The code is open under MIT (see "License"), but please
> use it the same way: personally, at your own risk, and respecting both
> sites' terms.

> **Nebohliad is not a warning system.** It only shows two public maps in one
> window.
> - The maps do not show every threat: ballistic missiles and fast targets in
>   particular may be missing. An empty map does not mean you are safe.
> - Target positions are approximate and arrive late; a target may already be
>   closer to you.
> - Nebohliad's alerts about targets nearby depend on what the sites show and
>   may not fire.
> - Rely only on official alerts: sirens, the official air alert app,
>   announcements by the authorities. During an alert, go to a shelter right
>   away and stay there until the all-clear.
> - The app is provided "as is", without any warranty; the author is not
>   responsible for decisions made based on it.

### Features
- One map at the bottom, the other on top: targets only, or the whole page
  semi-transparent; the base map can be swapped.
- Map-only mode without the sites' interface; address and coordinate search.
- Locations: the primary one opens its whole region; Windows notifications
  when a target is within a set radius of any location; optionally the map
  follows such a target (always, or only while streaming) and goes back when
  it leaves; with targets near several locations, the primary one comes
  first.
- A follow demonstration: a made-up target marked "DEMO" flies past the
  primary location and the map behaves as with a real one; also shown on
  the stream, where its notifications are marked "DEMO" and silent. "?"
  buttons in the settings explain the modes.
- The map opens where you left it.
- A radius per location, quiet hours (no sound or vibration, except an air
  alert at the primary location), an event log.
- The app watches its own health: it shows when a site stops sending data or
  asks for a Cloudflare check, reloads a crashed page, and restarts stream
  video that froze (frames carry the time).
- Always-on-top picture-in-picture, tray mode, themes, Ukrainian and English.
- Streaming to other devices on the local network (phone, tablet, TV) in a
  browser or VLC: whole map or an area, both layers or one, three quality
  levels; the viewer page offers video (WebRTC or MJPEG) or snapshots,
  fullscreen, keep-screen-on, a banner when targets are near a location, and
  pop-up and browser notifications (each can be turned off) about drones and
  other targets near a location and air alerts in a location's area; sign in
  with the link and its key or a one-time code from the app; it can
  be added to a phone's home screen. Off by default, local network
  only, and only with a link that carries a key.
- Remote control: a phone watching the stream can zoom and move the map on
  the computer or go to a location. Off by default; turned on in the stream
  settings and unlocked with a PIN.

### How it works
- Both sites open as normal web pages, each in its own window, just as in a
  browser. No API, no scraping, no requests to the sites' internal endpoints;
  the user passes the Cloudflare Turnstile check themselves.
- map.ukrainealarm.com shows targets only after a sign-in (with
  Diia.Signature, or with Google or Apple plus a "Diia.Antibot" confirmation)
  and asks the user to accept its terms. The user does both: Nebohliad only
  says in the toolbar that the site is waiting and opens the sign-in pages
  (Diia, Google, Apple) in windows of its own. It types and reads nothing in
  them and never accepts a site's terms for the user. The sign-in cookies
  stay in the app on the user's computer; the user can remove them in
  Settings → System ("Sign out of ukrainealarm"), Nebohliad never does it
  by itself.
- From time to time map.ukrainealarm.com asks "Are you still at the map?" and
  shows no targets until the user ticks its box. It is a check that a person
  is at the map, so only the user passes it: Nebohliad never ticks the box and
  does nothing to keep the check from coming. It only keeps the site's window
  in view, says in the toolbar and on the stream that the site is waiting, and
  sends a Windows notification, repeated while the check stays unanswered.
- Everything the app changes happens only on the user's machine: it hides the
  sites' interface and promo banners, closes the sites' similar safety notices
  (not their terms) once its own notice is confirmed, synchronizes the maps,
  and reads target positions from the map the page already shows.
- Data never gets more precise than the sites show it; nothing is recorded or
  rebroadcast.

### Independence
Nebohliad is an independent, non-commercial project. It is not affiliated with
or endorsed by Stfalcon, the "Povitriana Tryvoha" (Air Alert) app,
map.ukrainealarm.com, war-monitor.org or any government body. Names and sites
belong to their owners. If a site owner asks, the integration with their site
will be removed: please open an [issue](https://github.com/sergak01/nebohliad/issues).

### Sources and licenses
- Targets and alerts: map.ukrainealarm.com, map.war-monitor.org (shown as
  they are).
- Map data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Tiles: © [OpenMapTiles](https://www.openmaptiles.org/) (CC BY 4.0),
  [OpenFreeMap](https://openfreemap.org/).
- Address search: [Nominatim](https://nominatim.org/) (© OpenStreetMap
  contributors), following its [usage policy](https://operations.osmfoundation.org/policies/nominatim/).

### Privacy
No telemetry. Network requests go only to the two sites and their third-party
services (Cloudflare, Google Analytics/Tag Manager, OpenFreeMap), to the
sign-in pages map.ukrainealarm.com leads to (Diia, Google, Apple; only when you
sign in), to Nominatim (only when searching), to api.github.com (checking for a
newer release or code; can be turned off in the settings), and to
msftconnecttest.com and gstatic.com (checking that the internet is there). Locations and search history stay local in
`%APPDATA%\Nebohliad`. The stream, when turned on, accepts connections only
from the local network and only with a link that carries a key.

### Install
Ready files for Windows 10/11 (x64) are in
[Releases](https://github.com/sergak01/nebohliad/releases):
`Nebohliad-Setup-<version>.exe` (installer, no administrator rights needed)
or `Nebohliad-<version>-portable.exe` (no installation).

The files are not signed, so Windows will warn:
- the browser may say the file is not commonly downloaded: choose "Keep";
- on the first run SmartScreen shows "Windows protected your PC": "More
  info" → "Run anyway". After that the app starts without questions;
- the first time you turn the stream on, Windows Firewall asks to allow
  access from the local network.

If Smart App Control is on in Windows 11, it may block an unsigned file with
no way to run it; then the way left is to build the app yourself (see below).

### Build
Requires Node.js and Windows.

```bash
npm install
npm start          # run
npm run dist       # installer and portable build in dist/
npm run dist:local # only dist/win-unpacked, for this PC (see below)
```

GitHub Actions ([build.yml](.github/workflows/build.yml)) builds the app on
every commit; the files are in the run's artifacts and, for a `v*` tag, in a
draft release. Builds are unsigned; signing through SignPath Foundation is
planned (see the [code signing policy](CODE_SIGNING.md)).

A local build is unsigned. If
Smart App Control is on in Windows 11, it judges an unsigned file by
reputation and usually lets it run, but it blocks a file with a self-signed
certificate with no way to run it. So self-signing (`npm run make-cert`, then
`npm run dist:signed`) only makes sense on PCs without Smart App Control, or
with a certificate from a trusted certificate authority. No signing files are
in the repository.

Each fresh build is a new file Microsoft has never seen, so Smart App Control
may block even an unsigned one. `npm run dist:local` builds only
`dist/win-unpacked` and puts the unmodified `electron.exe`, a file Windows knows,
in place of `Nebohliad.exe`; run `dist/win-unpacked/Nebohliad.exe`.

### Limitations
The app depends on both sites' internal markup (map layer names, storage keys,
buttons). A site update can break synchronization, targets-only mode,
language, theme or alerts.

### Out of scope
- No information about air defense, mobile fire groups, impact sites or
  defense forces.
- No refining data beyond what the sources show: no trajectories, impact
  points or archives.
- No recording or exporting of target history.
- No public rebroadcasting (bots, internet streams).

### License
Code: [MIT](LICENSE). The license covers only the code in this repository,
not the sites' content or the map data.
