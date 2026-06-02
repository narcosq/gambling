# AURUM — least-privilege Vault policy (HCL).
#
# Grants the application role READ-ONLY access to its prod secret path and
# nothing else. Operators who rotate secrets use a separate, broader policy.
#
# Apply:
#   vault policy write aurum-read deploy/secrets/vault-policy.hcl
#
# Bind to a Kubernetes auth role so pods (ServiceAccount "aurum") can read:
#   vault write auth/kubernetes/role/aurum \
#     bound_service_account_names=aurum \
#     bound_service_account_namespaces=aurum \
#     policies=aurum-read \
#     ttl=1h
#
# KV v2 note: data lives under <mount>/data/<path> and metadata under
# <mount>/metadata/<path>. The app needs only "read" on the data path.

# Read the secret values (KV v2 data path).
path "secret/data/aurum/prod" {
  capabilities = ["read"]
}

# Read version metadata (lets clients see the current version; no values).
path "secret/metadata/aurum/prod" {
  capabilities = ["read"]
}

# Explicitly DENY mutation/listing from the app role. (Default-deny already
# applies; these make the intent unmistakable.)
path "secret/data/aurum/*" {
  capabilities = ["deny"]
}

# -----------------------------------------------------------------------------
# Operator/CI rotation policy (apply as a SEPARATE policy, e.g. "aurum-rotate";
# bind only to humans/CI that rotate secrets — NOT to the app role):
#
#   path "secret/data/aurum/prod" {
#     capabilities = ["create", "update", "read"]
#   }
#   path "secret/metadata/aurum/prod" {
#     capabilities = ["read", "list"]
#   }
# -----------------------------------------------------------------------------
