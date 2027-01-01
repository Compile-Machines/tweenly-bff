# tweenly-bff

Part of [Tweenly](https://github.com/Compile-Machines/tweenly-aiws). The only server that browsers and API users talk to: Express 5 and TypeScript. It checks who is calling, passes requests on to job-service and media-service, and sends live progress to browsers. It has no database.

## Run it

```sh
npm ci
npm run dev
npm run typecheck
npm test
```

It needs job-service and media-service. The addresses and keys are environment variables, listed in `src/config/`.

## Developer API

`Authorization: Bearer tw_...` with a key from Settings, API. Pro accounts only. The website page `/developers` has complete examples.

| Request | |
| --- | --- |
| `POST /v1/videos?factor=&mode=&preprocess=` | Send a video, in a form field called `file` |
| `GET /v1/videos`, `/v1/videos/{id}`, `/v1/videos/{id}/content` | List, status, result (a redirect when the file is in R2, so use `curl -L`) |
| `DELETE /v1/videos/{id}` | Stop and remove |
| `GET /v1/usage` | What is left today |

Limits: 120 requests a minute for each account, and the daily API limit from `/admin`. API videos are removed after 24 hours. [tweenly-engine](https://github.com/Compile-Machines/tweenly-engine) answers the same requests, so change both together (`src/controllers/v1/`).

## Website API

Every `/api/jobs` call needs identity: `Authorization: Bearer <token>` or `X-Guest-Id: <id>` (`?token=` / `?guest=` for `<video>` and download links). A job that belongs to someone else answers 404.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | `{email, password, name?}`: create an account, get a token. Guest videos move into it |
| `POST` | `/api/auth/login` | `{email, password}`: get a token. Guest videos move into the account. 10 wrong passwords for one account from one address: closed for 15 minutes |
| `POST` | `/api/jobs?factor=&mode=&preprocess=` | Upload a video (multipart `file`) and start the job |
| `GET` | `/api/jobs` | The caller's own videos |
| `GET` | `/api/jobs/{id}` | Status, progress and chunks |
| `GET` | `/api/jobs/stream` | SSE: live updates for the caller's jobs |
| `GET` | `/api/jobs/{id}/download` | The finished video (Range supported) |
| `GET` | `/api/jobs/{id}/source` | The uploaded video, for the before and after view (Range supported) |
| `PATCH` | `/api/jobs/{id}/cancel` | Cancel |
| `DELETE` | `/api/jobs/{id}` | Delete the job and its files |
| `GET` `POST` `DELETE` | `/api/keys`, `/api/keys/{id}` | Account only: API keys. A new key is shown once |
| `GET` | `/api/usage` | The caller's plan, today's usage and every plan's limits |
| `GET` | `/api/site` | No identity needed: the limits, the price and what is switched on, for the public pages |
| `GET` | `/api/billing/payment` | Account only: price, QR codes and the last payment's status |
| `POST` | `/api/billing/requests` | Account only: `{method, reference}` of a GCash or Maya payment |
| `POST` | `/api/admin/login` | The admin's own login. A user's token never opens the routes below |
| `GET` | `/api/admin/overview`, `/users`, `/videos` | Admin only: dashboard numbers, accounts, recent videos |
| `GET` | `/api/admin/pro-requests` | Admin only: payments waiting, then recent decisions |
| `POST` | `/api/admin/pro-requests/{id}/approve` or `/reject` | Admin only |
| `GET` | `/api/admin/monitor`, `/controls`, `/guests/blocked` | Admin only: what is happening now, switches and limits, blocked guests |
| `PUT` | `/api/admin/controls`, `/controls/plans/{plan}` | Admin only: switches and message, one plan's limits |
| `PUT` `DELETE` | `/api/admin/users/{id}/ban`, `/guests/{key}/ban` | Admin only: ban and unban |
| `POST` `DELETE` | `/api/admin/users/{id}/pro` | Admin only: add days of Pro, or end it |
| `PUT` | `/api/admin/users/{id}/daily-limit` | Admin only: one account's own limit, `null` = the plan's |
| `POST` | `/api/admin/videos/{id}/cancel` | Admin only |
| `GET` | `/api/admin/settings` | Admin only: login email, price, QR codes; for keys only whether they are set |
| `PUT` | `/api/admin/settings/login`, `/price`, `/alerts`, `/qr/{method}` | Admin only. Login and QR need the current password |
| `POST` | `/api/admin/settings/test-alerts` | Admin only: sends one test alert |
| `GET` | `/api/health` | Status of every dependency |
| `POST` | `/internal/job-events` | job-service only (shared key): "this job changed" |

## Licence

[AGPL-3.0](LICENSE). Copyright 2026 Jiano Freo. You may use, change and host it, also commercially. If you change it and let other people use it over a network, you must offer them your source code.
