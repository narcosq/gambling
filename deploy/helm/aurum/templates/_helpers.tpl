{{/*
_helpers.tpl — shared template helpers for the AURUM chart.
*/}}

{{/*
Expand the name of the chart.
*/}}
{{- define "aurum.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this
(by the DNS naming spec).
*/}}
{{- define "aurum.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "aurum.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Common labels applied to every object.
*/}}
{{- define "aurum.labels" -}}
helm.sh/chart: {{ include "aurum.chart" . }}
{{ include "aurum.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: aurum
{{- end -}}

{{/*
Selector labels — the immutable subset used in matchLabels / service selectors.
*/}}
{{- define "aurum.selectorLabels" -}}
app.kubernetes.io/name: {{ include "aurum.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/*
Component-scoped helpers. Pass a dict: (dict "ctx" . "component" "api").
*/}}

{{/*
Per-component fullname, e.g. "release-aurum-api".
*/}}
{{- define "aurum.componentFullname" -}}
{{- printf "%s-%s" (include "aurum.fullname" .ctx) .component | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Per-component labels (common labels + component label).
*/}}
{{- define "aurum.componentLabels" -}}
{{ include "aurum.labels" .ctx }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{/*
Per-component selector labels (used in Deployment matchLabels + Service selectors).
*/}}
{{- define "aurum.componentSelectorLabels" -}}
{{ include "aurum.selectorLabels" .ctx }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{/*
Backend image reference. Tag falls back to .Chart.AppVersion when unset.
*/}}
{{- define "aurum.backend.image" -}}
{{- $tag := default .Chart.AppVersion .Values.image.backend.tag -}}
{{- printf "%s:%s" .Values.image.backend.repository $tag -}}
{{- end -}}

{{/*
Web (frontend) image reference. Tag falls back to .Chart.AppVersion when unset.
*/}}
{{- define "aurum.web.image" -}}
{{- $tag := default .Chart.AppVersion .Values.image.web.tag -}}
{{- printf "%s:%s" .Values.image.web.repository $tag -}}
{{- end -}}

{{/*
Name of the ServiceAccount to use.
*/}}
{{- define "aurum.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "aurum.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{/*
ConfigMap name (non-secret backend env).
*/}}
{{- define "aurum.configMapName" -}}
{{- printf "%s-config" (include "aurum.fullname" .) -}}
{{- end -}}

{{/*
Effective Secret name. When secret.existingSecret is set we reference it as-is,
otherwise we use the chart-managed Secret rendered from secret.yaml.
*/}}
{{- define "aurum.secretName" -}}
{{- if .Values.secret.existingSecret -}}
{{- .Values.secret.existingSecret -}}
{{- else -}}
{{- printf "%s-secret" (include "aurum.fullname" .) -}}
{{- end -}}
{{- end -}}

{{/*
Backend pod securityContext (pod-level).
*/}}
{{- define "aurum.backend.podSecurityContext" -}}
runAsNonRoot: true
runAsUser: {{ .Values.image.backend.uid }}
runAsGroup: {{ .Values.image.backend.uid }}
fsGroup: {{ .Values.image.backend.uid }}
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{/*
Container-level securityContext shared by all workloads.
*/}}
{{- define "aurum.container.securityContext" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: false
capabilities:
  drop:
    - ALL
{{- end -}}

{{/*
Backend env: load the full non-secret config + secret keys for a deployment.
Used by api/bot/worker so they stay identical.
*/}}
{{- define "aurum.backend.envFrom" -}}
- configMapRef:
    name: {{ include "aurum.configMapName" . }}
- secretRef:
    name: {{ include "aurum.secretName" . }}
{{- end -}}
