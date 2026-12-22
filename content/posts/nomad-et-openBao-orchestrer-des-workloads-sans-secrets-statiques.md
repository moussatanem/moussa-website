---
title: "Nomad, OpenBao et le token que personne n'osait toucher"
description: Comment remplacer le token longue durée de Nomad par des identités de workload vérifiées par OpenBao, une pièce à la fois, et les endroits où ça peut casser.
date: 2026-12-03
topic: nomad
subtopic: Secrets
maturity: solid
lang: fr
translation: nomad-and-openbao-workloads-without-static-secrets
tags: [nomad, openbao, vault, workload-identity, jwt, secrets]
hidden: false
---

Sur beaucoup de clusters Nomad, il y a un fichier de config que tout le monde évite. Dedans, un token Vault créé il y a longtemps, renouvelé automatiquement, avec assez de droits pour lire à peu près tous les secrets du cluster. Personne ne se souvient vraiment de qui l'a créé, et personne n'a envie de découvrir ce qui casse si on y touche.

J'ai passé ces derniers mois à faire disparaître ce genre de token avec Nomad et OpenBao. Le mécanisme qui le permet s'appelle l'identité de workload, et c'est devenu la méthode standard depuis que l'ancienne intégration a été [abandonnée avec Nomad 1.10](https://www.hashicorp.com/blog/automating-workload-identity-for-vault-and-nomad-with-terraform).

Je vais monter le système une pièce à la fois, en partant du problème. Chaque pièce règle un souci laissé par la précédente. Il y a très peu de config ici, la doc officielle la donne déjà ; je parle surtout du pourquoi et des endroits où ça casse.

> [!NOTE] TL;DR
> - Nomad signe un JWT pour chaque tâche. OpenBao le vérifie avec les clés publiques de Nomad et rend un token court.
> - Une seule politique peut servir tous les jobs, parce que le chemin autorisé est construit à partir du namespace et du nom du job.
> - Le risque le plus sérieux est d'héberger OpenBao sur le cluster Nomad qu'il sert : après une panne totale, aucun des deux ne peut démarrer.

## Le token dans le fichier de config

Pour lire un secret, une appli doit d'abord prouver au coffre qui elle est. Si cette preuve est elle-même un secret stocké quelque part, le problème a juste changé de place. C'est ce qu'on appelle le « secret zéro ».

Avec l'ancienne intégration, les serveurs Nomad gardaient un token périodique et s'en servaient pour fabriquer un token par tâche. Ça marchait, mais ce token devait couvrir les besoins de tous les jobs à la fois, et quiconque lisait la config d'un serveur héritait de ces droits. Il fallait parfois aussi passer un token au moment de soumettre un job.

```mermaid
flowchart LR
    subgraph AVANT["Avant : token d'amorçage"]
        direction TB
        T0["Token longue durée<br/>dans la config des serveurs"] --> NS1["Serveur Nomad"]
        NS1 -->|"crée des tokens enfants"| V1[("Coffre")]
        V1 -->|"token dérivé"| TA1["Tâche"]
    end
    subgraph APRES["Après : identité de workload"]
        direction TB
        NS2["Serveur Nomad<br/>signe un JWT par tâche"] --> C2["Client Nomad"]
        C2 -->|"présente le JWT"| V2[("OpenBao")]
        V2 -->|"token court, périmètre du job"| TA2["Tâche"]
    end
```

*Figure 1. Avant, un token maître vit sur les serveurs. Après, chaque tâche reçoit une identité signée, et le coffre la vérifie.*

## Pièce 1 : une identité au lieu d'un mot de passe

Quand Nomad place une allocation, le leader signe un JWT pour chaque tâche avec son keyring. Ce JWT décrit la tâche : namespace, job, groupe, nom de la tâche, allocation. Pour la tâche *web* du job *api* dans le namespace *paiement*, les claims disent exactement ça. La [doc Nomad](https://developer.hashicorp.com/nomad/docs/concepts/workload-identity) donne la liste complète.

Je le vois comme un badge nominatif plutôt qu'un passe-partout. Le badge ne donne accès à rien tout seul. Il dit qui tu es, et c'est la porte qui décide.

On définit une identité dédiée au coffre, avec sa propre audience. Avec `vault.default_identity` dans la config des serveurs, Nomad l'ajoute à chaque tâche qui a un bloc `vault`, donc pas besoin de la répéter dans tous les jobs.

## Pièce 2 : OpenBao vérifie sans rien partager

Côté OpenBao, on active une méthode d'authentification JWT qui pointe vers l'endpoint JWKS de Nomad. OpenBao y récupère les clés publiques et s'en sert pour vérifier les signatures. Nomad et OpenBao ne partagent aucun secret.

```mermaid
sequenceDiagram
    autonumber
    participant U as Opérateur / CI
    participant S as Serveur Nomad
    participant C as Client Nomad
    participant B as OpenBao
    participant T as Tâche
    U->>S: Soumet le job (aucun token requis)
    S->>S: Planifie et signe un JWT par tâche (aud dédiée)
    S->>C: Transmet l'allocation et ses identités
    C->>B: Login JWT avec le rôle du job
    B->>S: Récupère les clés publiques (JWKS, mis en cache)
    B->>B: Vérifie signature, audience, expiration, claims liés
    B-->>C: Token OpenBao, politiques du rôle, TTL court
    C->>B: Lit les secrets requis par le template
    C->>T: Rend les fichiers ou variables, puis démarre la tâche
```

*Figure 2. Le client Nomad échange le JWT de la tâche contre un token OpenBao, puis rend les secrets avant de démarrer la tâche.*

À l'étape 6, OpenBao fait trois contrôles :

1. **L'audience.** Le rôle n'accepte que les JWT qui portent l'audience prévue. La doc recommande une seule valeur.
2. **Les claims liés.** Un rôle peut être réservé à un namespace ou à un job. Sans ça, n'importe quel job du cluster peut l'utiliser.
3. **Le mapping des claims.** Le namespace et le nom du job sont copiés dans les métadonnées de l'identité côté coffre. La pièce suivante en a besoin.

Un détail m'a fait tiquer : le token est renouvelable ou non selon la config du rôle. Pour une tâche qui tourne des semaines, autant choisir ce réglage plutôt que de le copier d'un exemple.

Le lien vers le JWKS devient aussi une dépendance de prod. S'il tombe, OpenBao ne peut plus valider de nouvelle identité. Il mérite le même monitoring que la base de données ou le DNS.

## Pièce 3 : une politique qui lit le badge

C'est la partie que je préfère. Comme l'identité côté coffre porte le namespace et le nom du job, une politique peut s'en servir pour construire le chemin autorisé. Avec une convention comme `kv/<namespace>/<job>/*`, une seule politique couvre tous les jobs, et chaque job ne lit que ses propres secrets. Le principe est décrit dans la [doc d'intégration ACL](https://developer.hashicorp.com/nomad/docs/v1.7.x/integrations/vault/acl).

```mermaid
flowchart LR
    subgraph ID["JWT de la tâche"]
        direction TB
        N1["nomad_namespace = paiement"]
        N2["nomad_job_id = api"]
    end
    ID -->|"claim mappings"| ALIAS["Alias d'entité<br/>métadonnées namespace + job"]
    ALIAS --> POL["Politique unique templée<br/>kv/{namespace}/{job}/*"]
    POL -->|"autorisé"| OK["kv/paiement/api/*"]
    POL -.->|"refusé"| KO1["kv/paiement/batch/*"]
    POL -.->|"refusé"| KO2["kv/catalogue/api/*"]
```

*Figure 3. La même politique autorise `kv/paiement/api/*` pour le job api et refuse tout le reste.*

Ajouter un service ne demande plus de nouvelle politique : on dépose ses secrets au bon chemin et il y a accès dès son premier déploiement. Les noms deviennent aussi une frontière de sécurité. Qui peut créer un namespace ou choisir le nom d'un job décide, indirectement, de qui lit quels secrets.

Pour les besoins particuliers, comme une base de données ou des certificats, on ajoute un rôle réservé au job concerné par ses claims. Le rôle par défaut reste minimal. Partir large pour resserrer plus tard finit presque toujours avec des droits en trop.

## Quand le secret bouge

Lire un secret au démarrage, c'est la partie facile. Le bloc `template` de Nomad reste actif tant que l'allocation tourne : il renouvelle les baux des secrets dynamiques, réécrit les fichiers quand une valeur change et déclenche la réaction choisie.

```mermaid
stateDiagram-v2
    [*] --> Authentification: allocation placée
    Authentification --> Rendu: token obtenu
    Rendu --> Execution: fichiers écrits, tâche démarrée
    Execution --> Surveillance
    Surveillance --> Renouvellement: bail proche de l'expiration
    Renouvellement --> Surveillance: bail prolongé
    Surveillance --> Changement: secret modifié ou bail non renouvelable
    Changement --> Rendu: nouveau contenu
    Rendu --> Reaction: selon change_mode
    Reaction --> Execution: restart, signal ou script
    Execution --> Revocation: allocation arrêtée
    Revocation --> [*]: token révoqué
```

*Figure 4. Le template alterne entre surveillance et renouvellement, et ne réécrit les fichiers que quand le secret change.*

Le choix de la réaction dépend de l'appli plus que de l'infra :

| Réaction | Quand ça marche bien | Ce qui peut mal tourner |
| --- | --- | --- |
| Redémarrage | L'appli ne lit sa config qu'au démarrage | Toutes les instances redémarrent en même temps si le secret tourne souvent |
| Signal | L'appli sait recharger sa config à chaud | Un rechargement raté qui passe inaperçu |
| Script | Il faut une action précise, comme vider un pool de connexions | Un bout de code de plus à tester et à maintenir |
| Rien | L'appli relit le fichier toute seule | L'appli continue avec un identifiant déjà révoqué |

> [!WARNING] Durée maximale du bail
> Les identifiants de base de données dynamiques ont une durée de vie maximale. Une fois atteinte, le bail ne se renouvelle plus et un nouvel identifiant arrive forcément. Si l'appli ne recharge pas ses identifiants, elle continue avec un identifiant révoqué. Soit l'appli gère ce changement, soit tu règles cette durée en connaissance de cause.

## Le jour où tout redémarre

Nomad sait faire tourner des services avec état, alors héberger OpenBao dessus est tentant. Le problème apparaît après une panne totale : Nomad a besoin d'OpenBao pour donner leurs secrets aux tâches, et OpenBao a besoin de Nomad pour être planifié. Aucun des deux ne démarre.

```mermaid
flowchart LR
    subgraph CYCLE["À éviter : coffre hébergé par l'orchestrateur qu'il sert"]
        direction LR
        NX["Nomad"] -->|"doit planifier"| BX["OpenBao"]
        BX -->|"doit valider les JWT"| NX
        BX -.->|"descellement requis"| UX["Clés de descellement<br/>stockées dans le coffre ?"]
    end
    subgraph SAIN["Recommandé : dépendances à sens unique"]
        direction LR
        KMS["KMS ou HSM<br/>descellement automatique"] --> BS["OpenBao<br/>hôtes dédiés, stockage Raft"]
        BS -->|"secrets"| NS["Nomad"]
        NS -.->|"JWKS en lecture seule"| BS
    end
```

*Figure 5. En haut, une boucle de dépendances. En bas, des dépendances à sens unique, avec un descellement qui ne dépend ni de Nomad ni d'un humain.*

Pour éviter la boucle :

- OpenBao tourne hors du cluster qu'il sert, sur des machines dédiées ou un autre cluster qui n'a pas besoin du coffre pour démarrer.
- Le descellement est automatique, via un KMS ou un HSM externe. Le descellement manuel avec des fragments de clé passe sur un petit setup, mais chaque redémarrage demande alors plusieurs personnes.
- Le stockage Raft intégré tourne sur trois ou cinq nœuds. Les standby renvoient les requêtes au nœud actif, donc perdre une machine ne se voit pas côté Nomad.
- La procédure de démarrage à froid est écrite et testée : ordre de démarrage, emplacement des clés de secours, qui a le droit de s'en servir.

Côté Nomad, la rotation du keyring mérite aussi un œil. Nomad [publie les nouvelles clés à l'avance, à la moitié du délai de rotation](https://developer.hashicorp.com/nomad/docs/v1.9.x/integrations/vault/acl), pour qu'OpenBao les connaisse avant qu'elles servent. Un cache JWKS mal réglé côté coffre peut quand même provoquer des refus pendant une rotation.

## Ce que ça ne protège pas

L'identité de workload règle le secret zéro, mais d'autres risques restent en place.

Un client Nomad compromis reçoit les identités des tâches qu'il fait tourner. Il peut donc lire leurs secrets, mais pas ceux des tâches placées sur d'autres machines. Le keyring des serveurs Nomad devient la pièce la plus sensible, puisqu'il permet de signer une identité pour n'importe quel job.

À grande échelle, le coffre lui-même peut devenir le goulot. Fly.io, qui tournait sur Consul, Nomad et Vault, a fini par sortir de Vault la lecture des secrets de ses clients. Leur cluster ajoutait jusqu'à 10 secondes au démarrage des applis, et leur remplaçant [descend autour de 300 ms au p99](https://fly.io/blog/petsem). La plupart des clusters n'en sont pas là, mais c'est bon à savoir avant de mettre le coffre sur le chemin de chaque démarrage.

## Et OpenBao, au fait ?

Pour Nomad, OpenBao se comporte comme Vault : même API, même méthode JWT, même syntaxe de politiques. Le bloc de config s'appelle toujours `vault`, on le pointe simplement vers OpenBao. OpenBao est un [fork de Vault porté par la Linux Foundation](https://endoflife.date/openbao), et seule sa dernière branche est maintenue. La 2.7, sortie fin septembre 2026, a ajouté la [montée en charge horizontale avec PostgreSQL, les clés dans un HSM ou un KMS externe et la crypto post-quantique](https://infoq.com/news/2026/11/vault-fork-openbao-27).

L'équipe d'Infralovers a [testé ses patterns Vault + Nomad sur OpenBao](https://www.infralovers.com/blog/2026-06-26-openbao-compatibility-vault-nomad/) et liste ce qui change. La CLI devient `bao`, les nouveaux tokens ont un autre format, les plugins disponibles diffèrent, et le chemin de migration sur place qu'ils ont validé part de Vault CE 1.14.1 uniquement. Leur plan de test est un bon point de départ avant une migration : expiration des baux, rafraîchissement des templates Nomad, sauvegarde et restauration, bascule, descellement.

## Quand ça coince

Quand une tâche attend ses secrets sans démarrer, voici l'arbre que je déroule :

```mermaid
flowchart TD
    A["Tâche bloquée :<br/>secrets non rendus"] --> B{"Le login JWT<br/>réussit-il ?"}
    B -->|"non"| C{"OpenBao joint-il<br/>l'endpoint JWKS ?"}
    C -->|"non"| C1["Réseau, TLS ou<br/>URL JWKS incorrecte"]
    C -->|"oui"| D{"Audience identique<br/>des deux côtés ?"}
    D -->|"non"| D1["Aligner l'aud Nomad<br/>et le bound_audiences"]
    D -->|"oui"| E["Claims liés trop stricts<br/>ou mauvais nom de rôle"]
    B -->|"oui"| F{"La lecture<br/>est-elle autorisée ?"}
    F -->|"non"| F1["Chemin templé incorrect :<br/>accesseur d'auth ou metadata manquante"]
    F -->|"oui"| G["Secret absent au chemin<br/>attendu ou erreur de template"]
```

Les causes les plus fréquentes :

- L'accesseur de la méthode d'auth écrit en dur dans les politiques. Si la méthode est recréée, l'accesseur change et toutes les politiques templées cassent sans prévenir.
- Un rôle par défaut sans claims liés, que n'importe quel job peut utiliser.
- Des TTL copiés d'un exemple au lieu d'être alignés sur la durée de vie réelle des tâches.
- Une réaction aux changements laissée par défaut, qui redémarre toutes les instances d'un service en même temps.
- Les jobs batch et périodiques, soumis aux mêmes règles mais dont les échecs se voient moins.

## Avant de passer en prod

- [ ] Plus aucun token longue durée dans la config des serveurs ou des clients Nomad
- [ ] Une audience dédiée, et une seule, pour le coffre
- [ ] Un rôle par défaut minimal, plus des rôles spécifiques réservés par claims
- [ ] Une politique basée sur le namespace et le job, avec des règles de nommage claires
- [ ] OpenBao hébergé hors du cluster qu'il sert, avec descellement automatique
- [ ] Une procédure de démarrage à froid écrite et testée
- [ ] Du monitoring sur le lien JWKS et sur les échecs d'authentification
- [ ] Des logs d'audit activés et centralisés
- [ ] Un suivi des notes de version d'OpenBao et de Nomad

Si tu pars d'un cluster existant, commence par lister les tokens longue durée qui circulent encore. La commande `nomad setup vault -check` [indique si le cluster est prêt à passer aux identités de workload](https://developer.hashicorp.com/nomad/commands/setup/vault).

## Sources

- [Workload Identity, documentation Nomad](https://developer.hashicorp.com/nomad/docs/concepts/workload-identity)
- [Integrate Vault ACL, documentation Nomad](https://developer.hashicorp.com/nomad/docs/secure/vault/acl)
- [nomad setup vault, documentation Nomad](https://developer.hashicorp.com/nomad/commands/setup/vault)
- [Automating workload identity for Vault and Nomad with Terraform, blog HashiCorp](https://www.hashicorp.com/blog/automating-workload-identity-for-vault-and-nomad-with-terraform)
- [OpenBao Compatibility Check: Running Vault + Nomad Patterns with Minimal Changes, Infralovers](https://www.infralovers.com/blog/2026-06-26-openbao-compatibility-vault-nomad/)
- [Petsem: Sometimes Dead Is Better, Fly.io](https://fly.io/blog/petsem)
- [Notes de version OpenBao 2.7](https://openbao.org/community/release-notes/2-7-0/)
- [OpenBao 2.7, InfoQ](https://infoq.com/news/2026/11/vault-fork-openbao-27)
- [Cycle de support OpenBao, endoflife.date](https://endoflife.date/openbao)