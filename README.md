# code-explicator

Colle un bout de code : Claude l'explique **ligne par ligne**, en français, à ton niveau
(débutant, intermédiaire ou expert). Les explications s'affichent en direct à côté du code
coloré, et tout est gardé dans ton historique avec favoris, recherche et partage par lien.

## Architecture

| Partie | Dossier | Rôle |
| --- | --- | --- |
| Interface | `web/` | Next.js 16, Tailwind 4, Shiki pour la coloration. Comptes, historique et favoris via Supabase. |
| Moteur Python | `engine/` | FastAPI. Détecte le langage (Pygments), numérote les lignes, analyse la structure Python (`ast`), appelle Claude en streaming et enregistre le résultat. |
| Base | `supabase/migrations/` | Tables `profiles` et `explanations`, protégées par RLS. |

```
Navigateur ──connexion──▶ Supabase Auth
     │ ──historique (RLS)──▶ Postgres
     └──/explain (jeton)──▶ Moteur Python ──▶ API Claude
                                 └──enregistre (jeton de l'utilisateur)──▶ Postgres
```

La clé Anthropic ne vit que dans le moteur. Le moteur parle à Supabase avec le jeton de
l'utilisateur, donc le RLS s'applique exactement comme dans le navigateur.

### Routes du moteur

- `GET /health` : état et langages pris en charge.
- `POST /analyze` `{code, language}` : analyse locale sans Claude (langage, nombre de lignes, fonctions et classes Python, erreur de syntaxe).
- `POST /explain` `{code, language, level, title?}` + `Authorization: Bearer <jeton Supabase>` : renvoie du NDJSON (`meta`, `line`, `summary`, puis `done` ou `error`). Quota par jour et par compte (`DAILY_QUOTA`, 50 par défaut).

## Vérifications automatiques

À chaque pull request, GitHub Actions lance les tests du moteur (`pytest`) et le contrôle de types et le build de l'interface (`.github/workflows/ci.yml`).

## Lancer en local

```bash
# Moteur Python
cd engine
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # puis renseigner ANTHROPIC_API_KEY et SUPABASE_PUBLISHABLE_KEY
uvicorn app.main:app --reload --port 8000
pytest                      # tests

# Interface
cd web
npm install
cp .env.example .env.local
npm run dev                 # http://localhost:3000
```

## Déploiement

Tout se déploie sur **Render** avec `render.yaml` (« New > Blueprint », offre gratuite, Francfort) : le moteur Python et le site Next.js, reliés automatiquement l'un à l'autre. Seule `ANTHROPIC_API_KEY` est à saisir.

Ensuite, dans Supabase > Authentication > URL Configuration, mettre l'adresse du site dans *Site URL* et *Redirect URLs*, et activer GitHub et Google si tu veux ces boutons (la connexion par lien e-mail marche sans réglage).

Note : sur l'offre gratuite de Render, un service s'endort après 15 minutes sans visite ; la première ouverture suivante prend environ une minute.
