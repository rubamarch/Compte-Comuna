# Compte Comuna

Web privada per portar els comptes de la compte comuna: despeses, ingressos, mes a mes, pressupostos, gràfics i importació d'extractes d'Ibercaja.

- Frontend estàtic (HTML + JS), publicat a GitHub Pages.
- Dades i login a Supabase, protegides amb Row Level Security. Només els usuaris de la taula `members` hi tenen accés i el registre públic està desactivat.
- `config.js` conté la URL i la clau *publishable* de Supabase. És pública per disseny: sense login no es pot llegir res.
