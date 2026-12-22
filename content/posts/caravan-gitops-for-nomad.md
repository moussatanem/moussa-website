---
title: "Caravan: GitOps for Nomad, built on Nomad's own plan"
description: "Kubernetes has Argo CD. Nomad had nomad job run in a CI pipeline. So I built Caravan, an open-source tool that keeps Nomad jobs in step with Git. Here is how it works."
date: 2026-12-16
topic: ci-cd
subtopic: GitOps
maturity: solid
lang: en
translation: caravan-gitops-pour-nomad
tags: [nomad, gitops, go, caravan, continuous-delivery, open-source]
---

On most Nomad setups, deploying means one thing: a CI pipeline runs `nomad job run` and moves on. It works. Until someone runs `nomad job scale` by hand at 3 a.m. and nobody notices, or someone asks what is actually running in production and the honest answer is "whatever the last pipeline pushed, probably". And that pipeline holds a Nomad token with enough rights to change anything.

Kubernetes solved this years ago with GitOps tools like Argo CD and Flux. Nomad never really got one. So I built it: **[Caravan](https://caravan.nemiche.com)**, open source under Apache-2.0.

> [!NOTE] TL;DR
> - Caravan watches Git repositories and keeps Nomad jobs exactly as Git describes them.
> - It renders jobs with the cluster's own parser and diffs them with Nomad's own plan, so what you review is what Nomad will do.
> - It notices hand-made changes within seconds and can put Git's version back.
> - One container, no database: `docker run` and you're in.

## The idea in one sentence

An **application** in Caravan is a folder of job files in a Git repository, deployed to a namespace of your cluster. Caravan compares what Git says with what Nomad runs, shows you the difference, and closes the gap when you ask it to, or on its own if you turn that on.

```
 Git repository  ──fetch──►  Caravan  ──parse, plan, register──►  Nomad
   job files                render                                 jobs
   variable files           plan                             variables
       ▲                    sync      ◄──── check every 10 s ────
       └── commit status ── track
```

The loop has four steps: render, plan, sync, track.

## Render: let the cluster parse the jobs

Caravan never parses job files itself, and that was the most important design decision. It sends them to the cluster's own parse endpoint, `/v1/jobs/parse`, with the variable files and inline variables of the application.

Two reasons. First, the result is exactly what `nomad job run` would submit, with the same HCL2 functions and the same defaults, whatever version of Nomad you run. Second, it keeps Caravan away from Nomad's main code base, which is under the BUSL licence. Caravan only uses the official API client, which is MPL-2.0.

## Plan: the diff is Nomad's diff

Same idea for the diff. Caravan doesn't compare job specs field by field with its own rules. It asks Nomad to **plan** each job, and the plan's diff decides whether the job is in sync.

So on top of which fields change, you get for free what Nomad will do to your allocations, which is the most useful part of a deploy review.

```terminal title="caravan app diff storefront"
$ caravan app diff storefront
~ job "storefront" (apps/storefront/storefront.nomad.hcl)
    ~ Meta.version: "5.1.2" => "5.2.0"
    ~ TaskGroups[app].Count: "2" => "3"
    ~ TaskGroups[app].Tasks[server].Env.LOG_LEVEL: "info" => "debug"
    » app: 1 allocation to start, 2 allocations to replace
```

The last line is Nomad's own answer: one new allocation for the extra replica, and the two existing ones replaced because their environment changed. The command exits with status 2 when something differs, so it fits in a pipeline too.

The web interface shows the same diff like a code review, with the value in Nomad and the value in Git side by side.

## Sync: check-and-set, wave by wave

When you click **Sync** (or run `caravan app sync`), Caravan registers the changed jobs with a **check-and-set** on the job version it planned. If someone changed the job between the plan and the sync, the write fails instead of silently overwriting their change. I'd rather have a failed sync than a lost change.

Jobs can be ordered with comments at the top of the file. Caravan reads the comments and never touches the job itself:

```hcl title="migrate.nomad.hcl"
# caravan:sync-wave = -1
# caravan:hook = PreSync
# caravan:hook-delete-policy = HookSucceeded
job "migrate" {
  type = "batch"
  # ...
}
```

A sync runs the `PreSync` hooks first (database migrations, typically) and stops if one fails. Then it deploys the jobs **wave by wave**, lowest first, and waits for each wave to be healthy before the next one. `PostSync` hooks run at the end (smoke tests), and `SyncFail` hooks run when something goes wrong.

## Track: ownership lives in Nomad Variables

Caravan needs to remember which jobs belong to which application, to know what to prune when a file disappears from Git. Most tools would add a tag or a meta field to the job. I wanted your job files to stay exactly as you wrote them.

So ownership is recorded in Nomad Variables, under `caravan/apps/<application>`. Caravan also only manages jobs it created. A job with the same name that already exists in Nomad is left alone unless you set `adopt_existing = true`.

## Drift: caught within seconds

Caravan fetches each repository every 3 minutes by default, or right away when a Git webhook from GitHub, GitLab, Gitea or Forgejo tells it about a push.

Nomad is checked every 10 seconds. If a job that was in sync no longer matches Git, the application turns **OutOfSync** and a `drift.detected` event is raised. Then it depends on what you chose:

- **Self-heal on**: Caravan syncs Git's version again. The 3 a.m. `nomad job scale` lasts about ten seconds.
- **Self-heal off** (the default): you see it in the interface, and in Slack or Discord if your notification listens to `drift.detected`.

If the Nomad Autoscaler owns your counts, `ignore_differences` tells Caravan to leave that field alone:

```hcl title="caravan.hcl"
application "payments-api" {
  source {
    repo     = "git@github.com:acme/deploy.git"
    revision = "main"
    path     = "apps/payments-api"
  }
  destination { namespace = "payments" }

  sync_policy {
    automated {
      prune     = true  # stop jobs removed from Git
      self_heal = true  # revert changes made directly in Nomad
    }
    max_prune = 3       # never stop more jobs at once without confirmation
  }

  ignore_differences {
    paths = ["TaskGroups[*].Count"]
  }
}
```

Everything automatic is opt-in, per application. By default, Caravan shows the diff and waits for you.

## And when it goes wrong

Every sync stays in the history. **Rolling back** deploys an earlier commit again, from the interface or with `caravan app rollback storefront 3f2a9c1`. The application then stays pinned on that commit, so auto-sync doesn't immediately redeploy the broken one, until someone deploys the latest commit again.

Health is read the way Nomad defines it, per job type, and failures are explained in a sentence: "Deployment in progress: 0/1 allocations healthy. Last error: task "server": Exit Code: 1". Each job has its own page with its allocations, events, live logs and, if you turn it on, a console in the running tasks.

## Trying it

Caravan is a single Go binary with the React interface embedded, shipped as one container. No database: its state lives in a volume and in Nomad Variables.

```bash
docker run -d --name caravan -p 9090:9090 \
  -v caravan-data:/data ghcr.io/caravanoss/caravan:latest
docker logs caravan   # prints the API token, once
```

Open `http://localhost:9090`, give it your Nomad address and an ACL token (a minimal policy is in the repository), add an application, review the diff and sync. Everything can be configured in the interface, or kept in Git as a `caravan.hcl`: GitOps for the GitOps tool.

> [!TIP]
> Nomad on the same machine? Add `--add-host host.docker.internal:host-gateway` to `docker run`, and use `http://host.docker.internal:4646` as the address. The Compose file in the repository already does it.

## Where it's going

This is version 0.1.0, tested against Nomad 1.9 and 2.1. It works, but the configuration format may still change before 1.0. Next on my list is a control plane, so one place can manage the Caravan agents of several clusters.

If you run Nomad, I'd really like to know what would stop you from using it.

- Site and docs: [caravan.nemiche.com](https://caravan.nemiche.com)
- Code: [github.com/CaravanOss/caravan](https://github.com/CaravanOss/caravan)
