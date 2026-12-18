# Infrastructure lens (Docker, Compose, Kubernetes, Terraform, serverless)

Read when `meta.surfaces` contains **`docker`** or **`iac`**. Review changed lines only.

## Docker / Compose

| Id     | Gate        | Check                | Flag when                                                                                                                                     | Scan                     |
| ------ | ----------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| INF-D1 | Mandatory   | No secrets in images | `ENV` / `ARG` with a secret value, `COPY .env`, keys or credentials copied into a layer.                                                      | `docker-secret-in-image` |
| INF-D2 | Recommended | Pinned base image    | `FROM image` or `:latest`; production images without a digest.                                                                                | `docker-latest-tag`      |
| INF-D3 | Recommended | Non-root             | No `USER` (runs as root), or `privileged: true` / `--privileged` / host network without a reason.                                             | —                        |
| INF-D4 | Recommended | Small attack surface | Build tools left in the runtime image (no multi-stage), `apt-get` without `--no-install-recommends` and cache cleanup, `curl \| sh` installs. | —                        |
| INF-D5 | Recommended | Build context        | `.dockerignore` missing or does not exclude `.git`, `node_modules`, `.env`, reports.                                                          | —                        |
| INF-D6 | Optional    | Health               | No `HEALTHCHECK` / readiness probe where the platform relies on it.                                                                           | —                        |

## Kubernetes / Helm

| Id     | Gate        | Check              | Flag when                                                                                            |
| ------ | ----------- | ------------------ | ---------------------------------------------------------------------------------------------------- |
| INF-K1 | Mandatory   | Secrets            | Secret values in plain manifests / `values.yaml`; secrets in ConfigMaps.                             |
| INF-K2 | Recommended | Limits             | No CPU / memory requests and limits on a new workload.                                               |
| INF-K3 | Recommended | Security context   | `runAsNonRoot` missing, `allowPrivilegeEscalation` not false, `hostPath` mounts, `privileged: true`. |
| INF-K4 | Recommended | Probes and rollout | No readiness / liveness probes; `maxUnavailable` lets all pods go down.                              |

## Terraform / CloudFormation / serverless

| Id     | Gate        | Check                        | Flag when                                                                                     |
| ------ | ----------- | ---------------------------- | --------------------------------------------------------------------------------------------- |
| INF-T1 | Mandatory   | Public by default            | Storage bucket / DB / security group open to `0.0.0.0/0` or public read without a reason.     |
| INF-T2 | Mandatory   | Secrets in state or code     | Passwords / keys as literals in `.tf`, `.tfvars` committed, outputs not marked `sensitive`.   |
| INF-T3 | Mandatory   | Least privilege IAM          | `Action: "*"` / `Resource: "*"`, admin policies attached to app roles.                        |
| INF-T4 | Recommended | Encryption and backups       | Encryption at rest off, no backup / retention, deletion protection off on stateful resources. |
| INF-T5 | Recommended | Pinned providers and modules | Provider / module versions not pinned.                                                        |
| INF-T6 | Recommended | Destructive change           | A rename / replace that destroys and recreates a stateful resource. Ask for the plan output.  |

## Do not invent

- Kubernetes or Terraform findings on a repo that only has a Dockerfile.
- Image-size nits on a test-runner image unless the PR is about image size.
