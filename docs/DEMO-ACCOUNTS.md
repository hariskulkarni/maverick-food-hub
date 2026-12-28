# Demo accounts (local and demo databases only)

The seeds create sample restaurants, staff, riders, customers and orders. They
refuse to run against production.

From `apps/web`:

```
export SEED_SUPER_PASSWORD=…  SEED_ADMIN_PASSWORD=…  SEED_KITCHEN_PASSWORD=…
npm run db:seed                 # one restaurant with staff, riders and orders
npm run db:seed:cuisines        # seven restaurants with menus and staff
npm run db:seed:rider-features  # super admin, rider documents, open orders
```

A password you do not set is replaced by a random one, shown once if the seed
runs in an interactive terminal. No password is stored in this repository.
Choose your own, and never reuse one from a real account.

`db:seed:rider-features` prints every seeded account (emails and phone numbers)
when it finishes.

## How each role signs in

| Role | Where | Method |
|---|---|---|
| Super admin | `/login`, Super Admin | Email + `SEED_SUPER_PASSWORD` + authenticator |
| Restaurant admin | `/login`, Restaurant Staff | Email + `SEED_ADMIN_PASSWORD` + authenticator |
| Kitchen | `/login`, Restaurant Staff | Email + `SEED_KITCHEN_PASSWORD` + authenticator |
| Customer | `/login`, Customer | Phone + OTP |
| Rider | Rider app or `/rider` | Phone + OTP |

Staff set up the authenticator app at the first sign-in.

Login codes appear on screen only in a development build, or on a demo
deployment with `DEMO_MODE=true`.
