# KITAPHANA

KITAPHANA — цифровая библиотека с интерфейсом на казахском, русском и английском. Каталог разделяет библиографические записи и книги с доступными полными текстами. Избранное, личные полки, закладки и позиции чтения сохраняются в PostgreSQL.

![Главная страница KITAPHANA в гостевом режиме](docs/screenshots/home-desktop.png)

## Возможности

- Каталог, авторы и подборки с поиском, фильтрами, сведениями об изданиях и источниках.
- Чтение EPUB и PDF, настройка отображения, закладки и продолжение с сохранённой позиции.
- Регистрация и вход по паролю, подтверждение почты и восстановление доступа при настроенном SMTP.
- Импорт проверенных источников и управление каталогом с разделением ролей.

Стек проекта включает Next.js App Router, React, TypeScript, Tailwind CSS, PostgreSQL 18, Prisma и NextAuth. Для чтения используются EPUB.js и PDF.js, для тестов — Vitest и Playwright.

## Локальный запуск

Требуются Node.js 24 LTS, npm и PostgreSQL. Штатный локальный запуск PostgreSQL использует пакет `embedded-postgres`.

```powershell
npm ci
npm run setup:local
npm run db:generate
npm run db:local
```

Оставьте PostgreSQL в первом терминале. Во втором выполните миграции и запустите приложение:

```powershell
npm run db:migrate
npm run db:seed
npm run reader:prepare
npm run dev
```

Откройте [казахскую главную страницу](http://127.0.0.1:3000/kk). Для локального HTTP поддерживаются `localhost`, `127.0.0.1` и `[::1]` на порту из `NEXTAUTH_URL`. Внешний адрес production должен точно совпадать с origin в `NEXTAUTH_URL`. На Windows встроенный PostgreSQL хранит данные в `%LOCALAPPDATA%/KITAPHANA/<workspace-id>/`, на других платформах — в `.local/postgres/`. Seed предназначен для первоначального заполнения новой среды демонстрационным каталогом. Существующая база требует только неприменённых миграций.

Для собственного PostgreSQL скопируйте [.env.example](.env.example) в `.env`, укажите `DATABASE_URL` созданной базы и новый `NEXTAUTH_SECRET`, затем пропустите `db:local`. Пример содержит структуру конфигурации. `setup:local` генерирует случайные локальные секреты и сохраняет существующий `.env`.

При заданных `EMAIL_SERVER` и `EMAIL_FROM` приложение отправляет письма подтверждения и восстановления через SMTP. Без SMTP регистрация и вход доступны, а отправка писем отключена. Администратора можно создать командой `npm run admin:create` с интерактивным вводом данных.

## Сборка и тесты

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run start:local
```

На Windows перед повторной сборкой или генерацией Prisma Client остановите веб-сервер. Работающий процесс может удерживать нативную DLL Prisma.

Для браузерных и API-тестов требуется запущенное приложение и локальная тестовая PostgreSQL. Тесты используют временные аккаунты. Часть сценариев каталога и ридера требует предварительно импортированных изданий.

```powershell
npx playwright install chromium
npm run test:e2e -- --project=api
npm run test:e2e -- --project=desktop
```

`npm run test:imports` проверяет импорты и сверяет отдельные тексты с закреплёнными источниками. Для проверки «Қамар сұлу» добавьте разрешённые локальные EPUB и транскрипцию с контрольными суммами из [манифеста](data/sources/snapshots/kazakh-expansion/b9b2e4193e52726576b836270b6b61ba67e78513153da511c837313c0f2ee0e7.json). Остальные проверки импорта можно запустить в свежем клоне:

```powershell
npm run test:imports -- -t "^(?!.*complete Qamar Sulu transcription)"
```

## Docker

`compose.yaml` запускает Next.js и PostgreSQL в отдельном стеке разработки. Перед запуском создайте два независимых секрета в текущем сеансе PowerShell:

```powershell
$env:DOCKER_DB_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:NEXTAUTH_SECRET = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
docker compose up --build
```

Стек применяет миграции, заполняет начальный каталог и публикует приложение на `127.0.0.1:3000`. PostgreSQL и книги сохраняются в отдельных томах. Для production-образа выполните `docker build --target production -t kitaphana:production .`. Для его запуска укажите реальную PostgreSQL, HTTPS `NEXTAUTH_URL`, `NEXTAUTH_SECRET` и частное S3-совместимое хранилище. Миграции применяются из release-окружения перед запуском.

## Данные и источники

Полный импортированный каталог, пользовательские данные и резервные копии хранятся вне Git. Клонирование переносит код, миграции, разрешённые ресурсы и небольшую закреплённую тестовую подборку. Для подключения дополнительных полных текстов подготовьте разрешённые файлы в локальном кэше и запустите импорт по [документации](docs/IMPORT_API.md). Файлы чтения выдаются через проверяющий права API из частного хранилища.

Происхождение обложек изданий описано в отчётах [Standard Ebooks](docs/VERIFIED_COVERS_READING_EXPANSION.json) и [Project Gutenberg](docs/VERIFIED_COVERS_GUTENBERG.json). Отдельный [манифест иллюстраций KITAPHANA](docs/ILLUSTRATED_COVERS.json) связывает каждое изображение с книгой. Исходные лицензии и атрибуции действуют отдельно для соответствующих ресурсов.

Дополнительные сведения доступны в [описании архитектуры](docs/ARCHITECTURE.md), [контрактах API](docs/API.md) и [схеме Prisma](prisma/schema.prisma).
