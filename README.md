w# warehouse-os (Module A: WMS)

## 1. Database
Create a Supabase project. In the SQL Editor run `supabase/migrations/001_init_wms.sql`, then `supabase/seed.sql`.
(CLI alternative: `supabase init && supabase link --project-ref <ref> && supabase db push`, then run seed.sql in the SQL Editor.)

Create users in Authentication > Users (auto-confirm), then in the SQL Editor:

    select bootstrap_profile('owner@yourco.in', 'Owner Name', 'owner');
    select bootstrap_profile('mgr@yourco.in', 'Manager Name', 'manager', 'Bhopal Central', 'Bhopal');
    select bootstrap_profile('sup@yourco.in', 'Supervisor Name', 'supervisor', 'Bhopal Central');

Disable public sign-ups in Authentication settings.

## 2. API
    cd backend
    python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
    pip install -r requirements.txt
    cp .env.example .env                                   # fill values
    uvicorn app.main:app --reload --port 8000

## 3. Web
    cd frontend
    npm install
    cp .env.local.example .env.local                       # fill values
    npm run dev                                            # http://localhost:3000

## Behaviour to know
- Offline entries are queued in the browser and applied on reconnect; their timestamp is the sync time.
  The app does not cache pages (no service worker), so it must already be open when the network drops.
- `client_txn_id` makes retries idempotent.
- Any signed-in user can read all stock and ledger rows directly through Supabase (as specified);
  the API restricts non-owners to their warehouse. Tighten the select policies if sites must be isolated.
- A material appears in live stock only after its first transaction in a warehouse.

## Adding Module B (HRMS)
New migration `002_*.sql`; new routers added to the tuple in `app/main.py`; new route prefixes in `ACCESS`
in `src/middleware.ts`. Reuse `profiles`, `get_current_user`, `require_roles` and `AppShell`.
