# Upper West Market Farmer Reservation App

This project provides a lightweight web application for managing seven farmer stalls at [upperwestmarket.com](https://www.upperwestmarket.com). Farmers can sign in, review availability for the next 30 days, and secure or cancel reservations based on their priority standing.

## Features

- 📆 Rolling 30-day reservation window with day-by-day visibility.
- 🏪 Stall capacity enforcement (maximum of seven per day).
- 🥇 Priority-aware booking that allows higher priority farmers to displace lower priority reservations when stalls are full.
- 🔐 Farmer authentication backed by salted PBKDF2 password hashes.
- 🧮 File-based storage using simple JSON documents—no external database dependency.

## Getting started

1. **Install dependencies**

   The app uses only the Node.js standard library, so there are no external packages to install. Ensure you have Node.js 18 or later.

2. **Seed farmer accounts**

   ```bash
   npm run seed
   ```

   This will populate `data/farmers.json` with seven sample farmers (Alice through Grace) who all share the demo password `market2024`. Update this file to match your actual roster and priorities.

3. **Start the server**

   ```bash
   npm start
   ```

   Visit [http://localhost:3000](http://localhost:3000) and sign in with any seeded account, for example `alice@upperwestmarket.com` / `market2024`.

## Data files

All persistent data lives in the `data/` directory:

- `farmers.json` – Farmer records with hashed passwords and priority rankings.
- `reservations.json` – Active reservations keyed by ISO date and stall number.
- `sessions.json` – Login sessions (automatically managed).

Back up these files regularly if you deploy to production.

## Customising farmers and priorities

To add or modify farmers, edit `scripts/seedFarmers.js` and adjust the `seedFarmers` array. Re-run `npm run seed` to regenerate secure hashes. Priorities are numeric where `1` is the highest priority and `7` is the lowest. If you hand-edit `data/farmers.json` and temporarily store plaintext passwords, the server will automatically hash them on startup so you are never forced to handle the hashing logic yourself.

## Deployment notes

- Set the `PORT` environment variable to change the listening port.
- Behind HTTPS, update any reverse proxy to forward cookies with the `Secure` flag if desired.
- Because the server uses flat files, ensure the process has permission to write to the `data/` directory.

## Future enhancements

- Calendar view with drag-and-drop reservations.
- Admin dashboard for editing farmer accounts without touching JSON.
- Email notifications when a reservation is displaced by a higher priority farmer.

## License

MIT
