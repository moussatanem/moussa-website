---
title: "Nomad, OpenBao and the token nobody dared to touch"
description: How to replace Nomad's long-lived token with workload identities verified by OpenBao, one piece at a time, and the places where it can break.
date: 2026-12-03
topic: nomad
subtopic: Secrets
maturity: solid
lang: en
translation: nomad-et-openBao-orchestrer-des-workloads-sans-secrets-statiques
tags: [nomad, openbao, vault, workload-identity, jwt, secrets]
hidden: false
---

On a lot of Nomad clusters, there's one config file everyone avoids. Inside sits a Vault token created a long time ago, renewed automatically, with enough rights to read pretty much every secret in the cluster. Nobody really remembers who created it, and nobody wants to find out what breaks if they touch it.

I've spent the last few months getting rid of tokens like that with Nomad and OpenBao. The mechanism that makes it possible is called workload identity, and it became the standard method once the old integration was [removed in Nomad 1.10](https://www.hashicorp.com/blog/automating-workload-identity-for-vault-and-nomad-with-terraform).

I'll build the system one piece at a time, starting from the problem. Each piece fixes something the previous one left open. There's very little config here, since the official docs already cover it; I mostly talk about the why and the places where it breaks.

> [!NOTE] TL;DR
> - Nomad signs a JWT for every task. OpenBao verifies it with Nomad's public keys and hands back a short-lived token.
> - A single policy can serve every job, because the allowed path is built from the namespace and the job name.
> - The most serious risk is hosting OpenBao on the Nomad cluster it serves: after a full outage, neither one can start.

## The token in the config file

To read a secret, an app first has to prove to the vault who it is. If that proof is itself a secret stored somewhere, the problem has only moved. That's what people call "secret zero".

With the old integration, Nomad servers held a periodic token and used it to mint a token per task. It worked, but that token had to cover the needs of every job at once, and anyone who could read a server's config inherited those rights. Sometimes you also had to pass a token when submitting a job.

```mermaid
flowchart LR
    subgraph BEFORE["Before: bootstrap token"]
        direction TB
        T0["Long-lived token<br/>in the server config"] --> NS1["Nomad server"]
        NS1 -->|"creates child tokens"| V1[("Vault")]
        V1 -->|"derived token"| TA1["Task"]
    end
    subgraph AFTER["After: workload identity"]
        direction TB
        NS2["Nomad server<br/>signs a JWT per task"] --> C2["Nomad client"]
        C2 -->|"presents the JWT"| V2[("OpenBao")]
        V2 -->|"short token, scoped to the job"| TA2["Task"]
    end
```

*Figure 1. Before, a master token lives on the servers. After, each task gets a signed identity, and the vault verifies it.*

## Piece 1: an identity instead of a password

When Nomad places an allocation, the leader signs a JWT for each task with its keyring. The JWT describes the task: namespace, job, group, task name, allocation. For the *web* task of the *api* job in the *payments* namespace, the claims say exactly that. The [Nomad docs](https://developer.hashicorp.com/nomad/docs/concepts/workload-identity) have the full list.

I think of it as a name badge rather than a master key. The badge doesn't open anything on its own. It says who you are, and the door decides.

You define an identity dedicated to the vault, with its own audience. With `vault.default_identity` in the server config, Nomad adds it to every task that has a `vault` block, so you don't have to repeat it in every job.

## Piece 2: OpenBao verifies without sharing anything

On the OpenBao side, you enable a JWT auth method that points to Nomad's JWKS endpoint. OpenBao fetches the public keys from there and uses them to check signatures. Nomad and OpenBao share no secret.

```mermaid
sequenceDiagram
    autonumber
    participant U as Operator / CI
    participant S as Nomad server
    participant C as Nomad client
    participant B as OpenBao
    participant T as Task
    U->>S: Submits the job (no token needed)
    S->>S: Schedules and signs a JWT per task (dedicated aud)
    S->>C: Sends the allocation and its identities
    C->>B: JWT login with the job's role
    B->>S: Fetches public keys (JWKS, cached)
    B->>B: Checks signature, audience, expiry, bound claims
    B-->>C: OpenBao token, role policies, short TTL
    C->>B: Reads the secrets the template needs
    C->>T: Renders files or env vars, then starts the task
```

*Figure 2. The Nomad client trades the task's JWT for an OpenBao token, then renders the secrets before starting the task.*

At step 6, OpenBao runs three checks:

1. **The audience.** The role only accepts JWTs that carry the expected audience. The docs recommend a single value.
2. **Bound claims.** A role can be restricted to a namespace or a job. Without that, any job in the cluster can use it.
3. **Claim mappings.** The namespace and job name are copied into the identity's metadata on the vault side. The next piece needs them.

One detail made me stop: whether the token is renewable depends on the role config. For a task that runs for weeks, pick that setting on purpose instead of copying it from an example.

The link to the JWKS also becomes a production dependency. If it goes down, OpenBao can't validate new identities. It deserves the same monitoring as your database or DNS.

## Piece 3: a policy that reads the badge

This is my favorite part. Since the identity on the vault side carries the namespace and the job name, a policy can use them to build the allowed path. With a convention like `kv/<namespace>/<job>/*`, one policy covers every job, and each job reads only its own secrets. The [ACL integration docs](https://developer.hashicorp.com/nomad/docs/v1.7.x/integrations/vault/acl) describe the pattern.

```mermaid
flowchart LR
    subgraph ID["Task JWT"]
        direction TB
        N1["nomad_namespace = payments"]
        N2["nomad_job_id = api"]
    end
    ID -->|"claim mappings"| ALIAS["Entity alias<br/>namespace + job metadata"]
    ALIAS --> POL["Single templated policy<br/>kv/{namespace}/{job}/*"]
    POL -->|"allowed"| OK["kv/payments/api/*"]
    POL -.->|"denied"| KO1["kv/payments/batch/*"]
    POL -.->|"denied"| KO2["kv/catalog/api/*"]
```

*Figure 3. The same policy allows `kv/payments/api/*` for the api job and denies everything else.*

Adding a service no longer needs a new policy: you put its secrets at the right path and it has access from its first deploy. Names also become a security boundary. Whoever can create a namespace or pick a job name decides, indirectly, who reads which secrets.

For special needs, like a database or certificates, you add a role bound by claims to the job that needs it. The default role stays minimal. Starting broad and tightening later almost always ends with extra rights.

## When the secret changes

Reading a secret at startup is the easy part. Nomad's `template` block stays active as long as the allocation runs: it renews leases on dynamic secrets, rewrites files when a value changes and triggers the reaction you chose.

```mermaid
stateDiagram-v2
    [*] --> Authentication: allocation placed
    Authentication --> Render: token obtained
    Render --> Running: files written, task started
    Running --> Watching
    Watching --> Renewal: lease close to expiry
    Renewal --> Watching: lease extended
    Watching --> Change: secret changed or lease not renewable
    Change --> Render: new content
    Render --> Reaction: per change_mode
    Reaction --> Running: restart, signal or script
    Running --> Revocation: allocation stopped
    Revocation --> [*]: token revoked
```

*Figure 4. The template alternates between watching and renewing, and only rewrites files when the secret changes.*

Which reaction to pick depends on the app more than on the infrastructure:

| Reaction | When it works well | What can go wrong |
| --- | --- | --- |
| Restart | The app only reads its config at startup | Every instance restarts at once if the secret rotates often |
| Signal | The app can hot-reload its config | A failed reload nobody notices |
| Script | You need a specific action, like draining a connection pool | One more piece of code to test and maintain |
| Nothing | The app rereads the file on its own | The app keeps going with a credential that was already revoked |

> [!WARNING] Maximum lease duration
> Dynamic database credentials have a maximum lifetime. Once it's reached, the lease stops renewing and a new credential is issued no matter what. If the app doesn't reload its credentials, it keeps using a revoked one. Either the app handles that change, or you set that duration knowing what it implies.

## The day everything restarts

Nomad can run stateful services, so hosting OpenBao on it is tempting. The problem shows up after a full outage: Nomad needs OpenBao to give tasks their secrets, and OpenBao needs Nomad to be scheduled. Neither one starts.

```mermaid
flowchart LR
    subgraph CYCLE["Avoid: vault hosted by the orchestrator it serves"]
        direction LR
        NX["Nomad"] -->|"must schedule"| BX["OpenBao"]
        BX -->|"must validate JWTs"| NX
        BX -.->|"unseal required"| UX["Unseal keys<br/>stored in the vault?"]
    end
    subgraph HEALTHY["Recommended: one-way dependencies"]
        direction LR
        KMS["KMS or HSM<br/>auto-unseal"] --> BS["OpenBao<br/>dedicated hosts, Raft storage"]
        BS -->|"secrets"| NS["Nomad"]
        NS -.->|"read-only JWKS"| BS
    end
```

*Figure 5. Top: a dependency loop. Bottom: one-way dependencies, with unsealing that depends on neither Nomad nor a human.*

To avoid the loop:

- OpenBao runs outside the cluster it serves, on dedicated machines or another cluster that doesn't need the vault to start.
- Unsealing is automatic, through an external KMS or HSM. Manual unsealing with key shares is fine on a small setup, but then every restart needs several people.
- Integrated Raft storage runs on three or five nodes. Standbys forward requests to the active node, so losing one machine goes unnoticed on the Nomad side.
- The cold-start procedure is written down and tested: boot order, where the recovery keys are, who is allowed to use them.

On the Nomad side, keyring rotation also needs watching. Nomad [publishes new keys ahead of time, at half the rotation period](https://developer.hashicorp.com/nomad/docs/v1.9.x/integrations/vault/acl), so OpenBao knows them before they're used. A badly tuned JWKS cache on the vault side can still cause rejections during a rotation.

## What it doesn't protect against

Workload identity solves secret zero, but other risks remain.

A compromised Nomad client receives the identities of the tasks it runs. It can read their secrets, but not those of tasks placed on other machines. The Nomad servers' keyring becomes the most sensitive piece, since it can sign an identity for any job.

At scale, the vault itself can become the bottleneck. Fly.io, which ran on Consul, Nomad and Vault, ended up moving customer secret reads out of Vault. Their cluster added up to 10 seconds to app startup, and their replacement [gets down to around 300 ms at p99](https://fly.io/blog/petsem). Most clusters aren't there, but it's worth knowing before you put the vault on the path of every startup.

## What about OpenBao?

For Nomad, OpenBao behaves like Vault: same API, same JWT method, same policy syntax. The config block is still called `vault`; you just point it at OpenBao. OpenBao is a [Vault fork backed by the Linux Foundation](https://endoflife.date/openbao), and only its latest branch is maintained. Version 2.7, released at the end of September 2026, added [horizontal scaling with PostgreSQL, keys in an external HSM or KMS, and post-quantum crypto](https://infoq.com/news/2026/11/vault-fork-openbao-27).

The Infralovers team [tested their Vault + Nomad patterns on OpenBao](https://www.infralovers.com/blog/2026-06-26-openbao-compatibility-vault-nomad/) and lists what changes. The CLI becomes `bao`, new tokens use a different format, the available plugins differ, and the in-place migration path they validated only starts from Vault CE 1.14.1. Their test plan is a good starting point before a migration: lease expiry, Nomad template refresh, backup and restore, failover, unsealing.

## When it gets stuck

When a task waits for its secrets and never starts, this is the tree I walk through:

```mermaid
flowchart TD
    A["Task stuck:<br/>secrets not rendered"] --> B{"Does the JWT<br/>login succeed?"}
    B -->|"no"| C{"Can OpenBao reach<br/>the JWKS endpoint?"}
    C -->|"no"| C1["Network, TLS or<br/>wrong JWKS URL"]
    C -->|"yes"| D{"Same audience<br/>on both sides?"}
    D -->|"no"| D1["Align Nomad's aud<br/>and bound_audiences"]
    D -->|"yes"| E["Bound claims too strict<br/>or wrong role name"]
    B -->|"yes"| F{"Is the read<br/>allowed?"}
    F -->|"no"| F1["Wrong templated path:<br/>auth accessor or missing metadata"]
    F -->|"yes"| G["Secret missing at the<br/>expected path or template error"]
```

The most common causes:

- The auth method accessor hardcoded in policies. If the method is recreated, the accessor changes and every templated policy breaks silently.
- A default role with no bound claims, which any job can use.
- TTLs copied from an example instead of matching how long tasks really live.
- A change reaction left at its default, which restarts every instance of a service at the same time.
- Batch and periodic jobs, which follow the same rules but whose failures are less visible.

## Before going to production

- [ ] No more long-lived tokens in Nomad server or client config
- [ ] One dedicated audience, and only one, for the vault
- [ ] A minimal default role, plus specific roles bound by claims
- [ ] A policy based on namespace and job, with clear naming rules
- [ ] OpenBao hosted outside the cluster it serves, with auto-unseal
- [ ] A cold-start procedure, written and tested
- [ ] Monitoring on the JWKS link and on auth failures
- [ ] Audit logs enabled and centralized
- [ ] Someone following OpenBao and Nomad release notes

If you're starting from an existing cluster, begin by listing the long-lived tokens still in circulation. The `nomad setup vault -check` command [tells you whether the cluster is ready to move to workload identities](https://developer.hashicorp.com/nomad/commands/setup/vault).

## Sources

- [Workload Identity, Nomad documentation](https://developer.hashicorp.com/nomad/docs/concepts/workload-identity)
- [Integrate Vault ACL, Nomad documentation](https://developer.hashicorp.com/nomad/docs/secure/vault/acl)
- [nomad setup vault, Nomad documentation](https://developer.hashicorp.com/nomad/commands/setup/vault)
- [Automating workload identity for Vault and Nomad with Terraform, HashiCorp blog](https://www.hashicorp.com/blog/automating-workload-identity-for-vault-and-nomad-with-terraform)
- [OpenBao Compatibility Check: Running Vault + Nomad Patterns with Minimal Changes, Infralovers](https://www.infralovers.com/blog/2026-06-26-openbao-compatibility-vault-nomad/)
- [Petsem: Sometimes Dead Is Better, Fly.io](https://fly.io/blog/petsem)
- [OpenBao 2.7 release notes](https://openbao.org/community/release-notes/2-7-0/)
- [OpenBao 2.7, InfoQ](https://infoq.com/news/2026/11/vault-fork-openbao-27)
- [OpenBao support cycle, endoflife.date](https://endoflife.date/openbao)
