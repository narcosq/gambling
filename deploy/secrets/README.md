# AURUM — Secrets Management

> **NO REAL SECRET IS EVER COMMITTED TO THIS REPOSITORY.**
> Every file in this directory is an **example / template** with deliberately
> fake values. The real `AURUM_*` secrets are provisioned out-of-band through a
> secret store (SOPS-encrypted git, HashiCorp Vault, or a Kubernetes
> External/Sealed Secret) and injected into the workloads at runtime via
> `envFrom`. See `deploy/helm/aurum/templates/secret.yaml` and
> `deploy/k8s/03-secret.example.yaml` for how the cluster consumes them.

---

## 1. What is a secret (and what is not)

The backend reads configuration with the `AURUM_` prefix
(`backend/src/app/infrastructure/config.py`, Pydantic `BaseSettings`).
Anything that is `SecretStr` in that file — or that grants spend / admin power —
**must** come from the secret store and **must not** live in the ConfigMap,
`values.yaml`, or git.

### Secret values (secret store ONLY)

| Key | What it is | How to generate |
| --- | --- | --- |
| `AURUM_JWT_SECRET` | HS256 signing secret for player JWTs | `openssl rand -hex 32` |
| `AURUM_TELEGRAM_BOT_TOKEN` | BotFather token for the Mini App bot | issued by [@BotFather](https://t.me/BotFather) |
| `AURUM_HOT_WALLET_MNEMONIC` | 24-word TON hot-wallet mnemonic — **can move funds** | generated offline; never typed into a terminal that logs |
| `AURUM_TON_API_KEY` | toncenter API key (may be empty on fake/testnet) | toncenter dashboard |
| `AURUM_ADMIN_TOKEN` | operator token for the `/api/admin` surface (`X-Admin-Token`) | `openssl rand -hex 32` |
| `AURUM_SEED_ENC_KEY` | symmetric key encrypting per-user deposit-address seeds / sensitive material at rest | `openssl rand -base64 32` |
| `AURUM_POSTGRES_PASSWORD` | Postgres password (also embedded in `AURUM_DATABASE_URL`) | `openssl rand -hex 24` |
| `AURUM_DATABASE_URL` | full SQLAlchemy/asyncpg DSN — carries the DB password | derived from the password |
| `AURUM_REDIS_URL` | only secret when Redis is password-protected (`redis://:pass@host`) | from your Redis auth |
| `AURUM_SENTRY_DSN` | error-reporting DSN (optional; semi-secret) | Sentry project settings |

> `AURUM_REDIS_URL` is kept in the ConfigMap **only** when the in-cluster Redis
> has no auth. The moment you add a Redis password, move the URL into the secret
> store.

### Non-secret config (ConfigMap / `values.yaml` — safe in git)

URLs, network names, confirmation counts, limits, rate limits, toggles such as
`AURUM_REQUIRE_WITHDRAWAL_2FA`, `AURUM_REQUIRE_ADDRESS_WHITELIST`,
`AURUM_AML_ENABLED`, reality-check / velocity tunables, etc. These are documented
in the root `.env.example` and rendered into
`deploy/k8s/02-configmap.yaml` / the Helm `configmap.yaml`.

---

## 2. Provisioning flow (overview)

```
                       ┌──────────────────────────┐
   author edits        │  secret store (1 of 3):  │
   secrets.enc.yaml    │  • SOPS-encrypted git    │
   (encrypted) ───────▶│  • HashiCorp Vault       │──────┐
                       │  • External/Sealed Secret │      │ decrypt / sync
                       └──────────────────────────┘      ▼
                                                  ┌───────────────────┐
                                                  │ k8s Secret        │
                                                  │ "aurum-secrets"   │
                                                  └───────────────────┘
                                                          │ envFrom
                                                          ▼
                                              api / bot / worker pods
                                              (Pydantic reads AURUM_*)
```

Pick **one** of the three back-ends below. All three end at the same place: a
Kubernetes `Secret` named `aurum-secrets` (the name the deployments mount via
`envFrom`; overridable with `secret.existingSecret` in the Helm chart).

---

## 3. Option A — SOPS-encrypted secrets in git

[SOPS](https://github.com/getsops/sops) encrypts only the *values* of a YAML
file, so the file stays diff-able and reviewable in git while the secrets are
unreadable without a KMS/age key.

### Files in this directory

- `.sops.yaml` — creation rules (which keys to encrypt, with which KMS/age key).
- `secrets.enc.example.yaml` — a **fake**, *unencrypted-looking* template showing
  the exact key set. The real file would be `secrets.enc.yaml` (git-ignored) and
  its values would be ciphertext.

### Encrypt / edit

```bash
# one-time: install sops + age, create an age key
age-keygen -o age.key            # PUBLIC key goes in .sops.yaml; keep age.key OUT of git
export SOPS_AGE_KEY_FILE=$PWD/age.key

# create the real (encrypted) file from the example, then edit in place
cp secrets.enc.example.yaml secrets.enc.yaml
sops --encrypt --in-place secrets.enc.yaml      # encrypts values per .sops.yaml rules
sops secrets.enc.yaml                            # opens decrypted in $EDITOR, re-encrypts on save
```

`secrets.enc.yaml` is safe to commit **only because it is encrypted**. It is
nonetheless listed in `.gitignore` in this repo so an accidentally *decrypted*
copy never lands in history. Commit it deliberately and only after confirming
`sops --decrypt` is required to read it.

### Turn it into a k8s Secret

```bash
# decrypt to a Secret manifest and pipe straight into the cluster (nothing hits disk)
sops --decrypt secrets.enc.yaml \
  | kubectl -n aurum apply --server-side -f -
```

…where the decrypted YAML is itself a `kind: Secret` (see the example header).
Or use the [sops-secrets-operator](https://github.com/isindir/sops-secrets-operator)
to reconcile `SopsSecret` CRDs in-cluster.

---

## 4. Option B — HashiCorp Vault (KV v2)

### Write the secrets (one-time / on rotation)

```bash
# assumes: vault login done, KV v2 mounted at secret/
vault kv put secret/aurum/prod \
  AURUM_JWT_SECRET="$(openssl rand -hex 32)" \
  AURUM_ADMIN_TOKEN="$(openssl rand -hex 32)" \
  AURUM_SEED_ENC_KEY="$(openssl rand -base64 32)" \
  AURUM_TELEGRAM_BOT_TOKEN="<botfather-token>" \
  AURUM_TON_API_KEY="<toncenter-key-or-empty>" \
  AURUM_HOT_WALLET_MNEMONIC="<24 mnemonic words>" \
  AURUM_POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  AURUM_DATABASE_URL="postgresql+asyncpg://aurum:<password>@aurum-postgres:5432/aurum" \
  AURUM_SENTRY_DSN=""

# read back a single field (e.g. to verify a rotation)
vault kv get -field=AURUM_JWT_SECRET secret/aurum/prod

# rotate just one key without disturbing the rest
vault kv patch secret/aurum/prod AURUM_ADMIN_TOKEN="$(openssl rand -hex 32)"
```

A least-privilege policy that lets the app role read (but never list/delete) the
prod path is in [`vault-policy.hcl`](./vault-policy.hcl):

```bash
vault policy write aurum-read vault-policy.hcl
```

### Get the values into pods

Use the [Vault Agent Injector](https://developer.hashicorp.com/vault/docs/platform/k8s/injector)
or the [Vault CSI provider](https://developer.hashicorp.com/vault/docs/platform/k8s/csi)
(annotation-driven), **or** the External Secrets Operator with a `vault`
`SecretStore` (see Option C — same CRD, Vault backend).

---

## 5. Option C — Kubernetes External Secret / Sealed Secret

Two interchangeable patterns; the example manifest
[`external-secret.example.yaml`](./external-secret.example.yaml) contains both.

### C1 — External Secrets Operator (recommended)

An `ExternalSecret` references a backend (`SecretStore`/`ClusterSecretStore`
pointing at Vault, AWS/GCP Secrets Manager, etc.) and *materialises* a native
k8s `Secret` named `aurum-secrets`. The store config holds the only credential;
the synced Secret is reconciled and rotated automatically. No ciphertext or
plaintext secret is committed — the manifest only names remote keys.

### C2 — Bitnami Sealed Secrets

A `SealedSecret` is a `Secret` asymmetrically encrypted to the cluster's
controller public key. It is **safe to commit** (only that cluster's controller
can decrypt it) and the controller unseals it into `aurum-secrets`:

```bash
# encrypt a real Secret to a SealedSecret (run against the example's plaintext)
kubectl create secret generic aurum-secrets -n aurum \
  --dry-run=client -o yaml \
  --from-literal=AURUM_JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=AURUM_ADMIN_TOKEN="$(openssl rand -hex 32)" \
  --from-literal=AURUM_SEED_ENC_KEY="$(openssl rand -base64 32)" \
  --from-literal=AURUM_TELEGRAM_BOT_TOKEN="<botfather-token>" \
  --from-literal=AURUM_TON_API_KEY="" \
  --from-literal=AURUM_HOT_WALLET_MNEMONIC="<24 words>" \
  --from-literal=AURUM_POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=AURUM_SENTRY_DSN="" \
  | kubeseal --format yaml > sealed-aurum-secrets.yaml   # THIS is commit-safe
kubectl apply -f sealed-aurum-secrets.yaml
```

---

## 6. Quick bootstrap (dev / staging only — NOT for prod)

For a throwaway environment you can create the Secret imperatively so no value
ever touches a file:

```bash
kubectl -n aurum create secret generic aurum-secrets \
  --from-literal=AURUM_JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=AURUM_ADMIN_TOKEN="$(openssl rand -hex 32)" \
  --from-literal=AURUM_SEED_ENC_KEY="$(openssl rand -base64 32)" \
  --from-literal=AURUM_TELEGRAM_BOT_TOKEN="<botfather-token>" \
  --from-literal=AURUM_TON_API_KEY="" \
  --from-literal=AURUM_HOT_WALLET_MNEMONIC="<24 words>" \
  --from-literal=AURUM_POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=AURUM_SENTRY_DSN=""
```

---

## 7. Rotation & hygiene

- **Rotate** `AURUM_JWT_SECRET` (invalidates sessions), `AURUM_ADMIN_TOKEN`,
  `AURUM_TON_API_KEY`, and DB/redis creds on a schedule and on any suspected
  exposure. Rotating `AURUM_SEED_ENC_KEY` and `AURUM_HOT_WALLET_MNEMONIC`
  requires a planned migration (re-encrypt / sweep funds) — never rotate blindly.
- **Never** log a secret, paste it into an issue/PR, or store it in `values.yaml`,
  the ConfigMap, or a CI variable that prints to logs. Use masked CI secrets.
- **Least privilege**: the app reads its secrets; only operators write/rotate.
- **Audit**: keep `git log` clean of secrets. If one leaks, rotate it *and*
  scrub history (`git filter-repo`) — rotation alone is the real fix.

---

## 8. Files in this directory

| File | Purpose | Commit-safe? |
| --- | --- | --- |
| `README.md` | this guide | yes |
| `.sops.yaml` | SOPS creation rules (no secrets) | yes |
| `secrets.enc.example.yaml` | template/key-set with **fake** values | yes (fake only) |
| `external-secret.example.yaml` | ExternalSecret + SealedSecret examples | yes (no secrets) |
| `vault-policy.hcl` | least-privilege Vault read policy | yes |
| `secrets.enc.yaml` (real) | SOPS-**encrypted** real values | only if encrypted; git-ignored here |
| `age.key`, `*.tfvars`, plaintext `.env` | private keys / plaintext secrets | **NEVER** |
