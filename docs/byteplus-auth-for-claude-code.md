# BytePlus / ModelArk auth without stored keys: instructions for Claude Code

For any project that calls ModelArk (Seedream, Seedance, Seed models), TOS object storage or
other BytePlus OpenAPI services.

## Rules

- Never print, read aloud or commit an env file or any key. Check settings by name only
  (`grep -c '^NAME=.' .env.local`).
- Never write a key to a file, a log, a URL or a commit. Keys live in memory only.
- On a dev machine, do not store a static access key / secret key. Use the login (below).
- Fetch keys once per process and share them. Many processes fetching at the same moment
  makes `bytedcli` time out. Run parallel API calls as threads inside one process.
- Signed links (presigned TOS URLs) die when the keys that signed them expire. Do not
  store them; sign again when needed.

## Two ways

| | Dev / internal: login | Deployment: static keys |
|---|---|---|
| What you store | the BytePlus account ID and the login site (e.g. `i18n-bd`); no secret | an IAM access key + secret key, and a ModelArk API key |
| OpenAPI and TOS keys | temporary access key + secret key + session token from `bytedcli tsp sts user-token get`, about 12 h | the static IAM pair |
| ModelArk API key | minted from the temporary keys with the Ark OpenAPI action `GetApiKey` | the static API key |
| Models | the minted key covers endpoint ids (`ep-…`) only | endpoint ids or public model names |
| Needs | VPN, `bytedcli` installed and logged in | nothing else |

Pick one per process from config (for example: account ID set → login way; otherwise static
keys). No silent fallback from one to the other.

## Set up the login way

1. VPN on. Check: `nslookup cloud.byteintl.net` resolves.
2. Install `bytedcli` (only the http registry works):
   ```bash
   NPM_CONFIG_REGISTRY=http://bnpm.byted.org npm install -g @bytedance-dev/bytedcli
   ```
   It lands next to `node` (e.g. `~/.local/node/bin`). Put that folder on `PATH` for shells,
   servers and scripts.
3. The user logs in once (opens a browser):
   ```bash
   bytedcli --site i18n-bd auth login
   ```
4. Check keys come back (prints nothing secret):
   ```bash
   bytedcli --site i18n-bd --json tsp sts user-token get --account-id <ACCOUNT_ID> >/dev/null && echo ok
   ```
   Add `--user-name <IAM user>` if the IAM user is not the email prefix.

## Use the keys in code

1. **Get temporary keys.** Run
   `bytedcli --site <site> --json --nomask tsp sts user-token get --account-id <id>`
   (timeout 60 s). The last line of stdout is JSON; `status` must be `success`. Read
   `data.Result.AccessKey`, `SecretKey`, `SessionToken`, `ExpiredTimestamp` (seconds).
   Keep them in memory; fetch again when less than an hour is left.
2. **Sign OpenAPI calls** (Signature V4 style, as for static keys) and add the session
   token: send header `X-Security-Token: <SessionToken>` and include `x-security-token` in
   the signed headers.
3. **TOS:** give the SDK the token too, e.g. `@volcengine/tos-sdk`
   `new TosClient({ accessKeyId, accessKeySecret, stsToken: SessionToken, region, endpoint })`;
   Python `tos` client: `security_token=`.
4. **Mint the ModelArk API key:** Ark OpenAPI action `GetApiKey`
   (host `ark.<region>.byteplusapi.com`, service `ark`, version `2024-01-01`), signed with
   the temporary keys, payload
   `{"DurationSeconds": 604800, "ResourceType": "endpoint", "ResourceIds": ["ep-…", …]}`.
   Use `Result.ApiKey` as the Bearer key for model calls. List every endpoint the process
   will call; mint again when that list changes, and replace the key well before it expires.
5. **Model calls:** use endpoint ids only. If a config names a public model, stop and say
   which endpoint to create (Ark console → Model Hub → the model → Create endpoint); a
   minted key answers 401 for model names.

## When it fails

| Symptom | Cause | Fix |
|---|---|---|
| `bytedcli: command not found` / ENOENT | not on `PATH` | install it; add its folder to `PATH` of the process |
| result `status` not `success`, hint about login | login lapsed | the user runs `bytedcli --site <site> auth login` again |
| `bytedcli` times out at 60 s | VPN off, or many processes fetching at once | VPN on; one process fetches and shares |
| 401 on a model call | model name instead of `ep-…`, or endpoint missing from the `GetApiKey` list | use the endpoint id; mint with the full list |
| 403 on an old TOS link | signing keys expired | sign a new link |
| `SignatureDoesNotMatch` with temporary keys | session token sent but not signed, or not sent | send `X-Security-Token` and include it in signed headers |

## Static keys (deployments)

No `bytedcli`, no account ID. Read the IAM pair and the ModelArk API key from the
deployment's secret store or env, sign without a session token, and call models with the
API key. Put the service behind your own access control: whoever reaches it spends with
that key.
