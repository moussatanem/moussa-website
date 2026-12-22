---
title: "Caravan : du GitOps pour Nomad, construit sur le plan de Nomad"
description: "Kubernetes a Argo CD. Nomad avait nomad job run dans un pipeline de CI. Alors j'ai construit Caravan, un outil open source qui garde les jobs Nomad alignés sur Git. Voici comment il marche."
date: 2026-12-16
topic: ci-cd
subtopic: GitOps
maturity: solid
lang: fr
translation: caravan-gitops-for-nomad
tags: [nomad, gitops, go, caravan, continuous-delivery, open-source]
---

Sur la plupart des clusters Nomad, déployer veut dire une chose : un pipeline de CI lance `nomad job run` et passe à la suite. Ça marche. Jusqu'au jour où quelqu'un fait un `nomad job scale` à la main à 3 h du matin sans que personne ne le voie, ou qu'on demande ce qui tourne vraiment en prod et que la réponse honnête est « ce que le dernier pipeline a poussé, sûrement ». Et ce pipeline garde un token Nomad avec assez de droits pour tout modifier.

Kubernetes a réglé ça depuis des années avec des outils GitOps comme Argo CD et Flux. Nomad n'en a jamais vraiment eu. Alors je l'ai construit : **[Caravan](https://caravan.nemiche.com)**, open source sous licence Apache-2.0.

> [!NOTE] TL;DR
> - Caravan surveille des dépôts Git et garde les jobs Nomad exactement comme Git les décrit.
> - Il fait le rendu des jobs avec le parseur du cluster et le diff avec le plan de Nomad : ce que vous relisez, c'est ce que Nomad va faire.
> - Il repère les modifications faites à la main en quelques secondes et peut remettre la version de Git.
> - Un conteneur, pas de base de données : un `docker run` et c'est parti.

## L'idée en une phrase

Une **application** dans Caravan, c'est un dossier de fichiers de jobs dans un dépôt Git, déployé dans un namespace du cluster. Caravan compare ce que dit Git avec ce que Nomad fait tourner, montre la différence, et la comble quand on le lui demande, ou tout seul si on l'active.

```
 Dépôt Git      ──fetch──►  Caravan  ──parse, plan, register──►  Nomad
   jobs                     rendu                                  jobs
   fichiers de variables    plan                              variables
       ▲                    sync      ◄──── vérifie toutes les 10 s ────
       └── statut de commit ── suivi
```

La boucle a quatre étapes : rendu, plan, sync, suivi.

## Rendu : laisser le cluster parser les jobs

Caravan ne parse jamais les fichiers de jobs lui-même, et c'est le choix de conception le plus important. Il les envoie à l'endpoint de parsing du cluster, `/v1/jobs/parse`, avec les fichiers de variables et les variables de l'application.

Deux raisons. D'abord, le résultat est exactement ce que `nomad job run` enverrait, avec les mêmes fonctions HCL2 et les mêmes valeurs par défaut, quelle que soit la version de Nomad. Ensuite, ça garde Caravan loin du code principal de Nomad, qui est sous licence BUSL. Caravan n'utilise que le client API officiel, sous MPL-2.0.

## Plan : le diff, c'est celui de Nomad

Même idée pour le diff. Caravan ne compare pas les jobs champ par champ avec ses propres règles. Il demande à Nomad de **planifier** chaque job, et c'est le diff du plan qui dit si le job est synchronisé.

En plus des champs qui changent, on obtient gratuitement ce que Nomad va faire aux allocations, la partie la plus utile d'une revue de déploiement.

```terminal title="caravan app diff storefront"
$ caravan app diff storefront
~ job "storefront" (apps/storefront/storefront.nomad.hcl)
    ~ Meta.version: "5.1.2" => "5.2.0"
    ~ TaskGroups[app].Count: "2" => "3"
    ~ TaskGroups[app].Tasks[server].Env.LOG_LEVEL: "info" => "debug"
    » app: 1 allocation to start, 2 allocations to replace
```

La dernière ligne, c'est la réponse de Nomad : une nouvelle allocation pour le réplica en plus, et les deux existantes remplacées parce que leur environnement change. La commande sort avec le code 2 quand quelque chose diffère, donc elle s'utilise aussi dans un pipeline.

L'interface web montre le même diff comme une revue de code, avec la valeur dans Nomad et la valeur dans Git côte à côte.

## Sync : check-and-set, vague par vague

Quand on clique sur **Sync** (ou qu'on lance `caravan app sync`), Caravan enregistre les jobs modifiés avec un **check-and-set** sur la version du job qu'il a planifiée. Si quelqu'un a modifié le job entre le plan et la sync, l'écriture échoue au lieu d'écraser son changement en silence. Je préfère une sync en échec à un changement perdu.

On peut ordonner les jobs avec des commentaires en haut du fichier. Caravan lit les commentaires et ne touche jamais au job :

```hcl title="migrate.nomad.hcl"
# caravan:sync-wave = -1
# caravan:hook = PreSync
# caravan:hook-delete-policy = HookSucceeded
job "migrate" {
  type = "batch"
  # ...
}
```

Une sync lance d'abord les hooks `PreSync` (typiquement les migrations de base) et s'arrête si l'un d'eux échoue. Ensuite elle déploie les jobs **vague par vague**, de la plus basse à la plus haute, et attend que chaque vague soit saine avant la suivante. Les hooks `PostSync` tournent à la fin (tests de fumée), et les hooks `SyncFail` quand quelque chose rate.

## Suivi : l'appartenance vit dans les Nomad Variables

Caravan doit se souvenir de quels jobs appartiennent à quelle application, pour savoir quoi supprimer quand un fichier disparaît de Git. La plupart des outils ajouteraient un tag ou un champ meta au job. Je voulais que vos fichiers de jobs restent exactement comme vous les avez écrits.

L'appartenance est donc enregistrée dans les Nomad Variables, sous `caravan/apps/<application>`. Et Caravan ne gère que les jobs qu'il a créés. Un job du même nom qui existe déjà dans Nomad est laissé tranquille, sauf si on met `adopt_existing = true`.

## Dérive : repérée en quelques secondes

Caravan récupère chaque dépôt toutes les 3 minutes par défaut, ou tout de suite quand un webhook Git de GitHub, GitLab, Gitea ou Forgejo lui signale un push.

Nomad est vérifié toutes les 10 secondes. Si un job synchronisé ne correspond plus à Git, l'application passe en **OutOfSync** et un événement `drift.detected` est émis. Ensuite, ça dépend de ce qu'on a choisi :

- **Self-heal activé** : Caravan remet la version de Git. Le `nomad job scale` de 3 h du matin dure une dizaine de secondes.
- **Self-heal désactivé** (par défaut) : on le voit dans l'interface, et dans Slack ou Discord si la notification écoute `drift.detected`.

Si c'est le Nomad Autoscaler qui gère les counts, `ignore_differences` dit à Caravan de ne pas toucher à ce champ :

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
      prune     = true  # arrêter les jobs supprimés de Git
      self_heal = true  # annuler les changements faits directement dans Nomad
    }
    max_prune = 3       # jamais plus de jobs arrêtés d'un coup sans confirmation
  }

  ignore_differences {
    paths = ["TaskGroups[*].Count"]
  }
}
```

Tout ce qui est automatique est à activer, application par application. Par défaut, Caravan montre le diff et attend.

## Et quand ça casse

Chaque sync reste dans l'historique. **Revenir en arrière** redéploie un commit plus ancien, depuis l'interface ou avec `caravan app rollback storefront 3f2a9c1`. L'application reste ensuite épinglée sur ce commit, pour que l'auto-sync ne redéploie pas tout de suite la version cassée, jusqu'à ce que quelqu'un redéploie le dernier commit.

La santé est lue comme Nomad la définit, par type de job, et les échecs sont expliqués en une phrase : « Deployment in progress: 0/1 allocations healthy. Last error: task "server": Exit Code: 1 ». Chaque job a sa page avec ses allocations, ses événements, ses logs en direct et, si on l'active, une console dans les tâches qui tournent.

## L'essayer

Caravan est un seul binaire Go avec l'interface React intégrée, livré dans un conteneur. Pas de base de données : son état vit dans un volume et dans les Nomad Variables.

```bash
docker run -d --name caravan -p 9090:9090 \
  -v caravan-data:/data ghcr.io/caravanoss/caravan:latest
docker logs caravan   # affiche le token d'API, une seule fois
```

Ouvrez `http://localhost:9090`, donnez l'adresse de Nomad et un token ACL (une policy minimale est dans le dépôt), ajoutez une application, relisez le diff et synchronisez. Tout se configure dans l'interface, ou se garde dans Git sous forme de `caravan.hcl` : du GitOps pour l'outil de GitOps.

> [!TIP]
> Nomad sur la même machine ? Ajoutez `--add-host host.docker.internal:host-gateway` au `docker run` et utilisez `http://host.docker.internal:4646` comme adresse. Le fichier Compose du dépôt le fait déjà.

## La suite

C'est la version 0.1.0, testée avec Nomad 1.9 et 2.1. Elle marche, mais le format de configuration peut encore changer avant la 1.0. Prochaine étape : un control plane, pour gérer depuis un seul endroit les agents Caravan de plusieurs clusters.

Si vous utilisez Nomad, j'aimerais vraiment savoir ce qui vous empêcherait de l'adopter.

- Site et docs : [caravan.nemiche.com](https://caravan.nemiche.com)
- Code : [github.com/CaravanOss/caravan](https://github.com/CaravanOss/caravan)
