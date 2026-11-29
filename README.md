# Bhargavi Cloud order website

This site accepts customer orders, saves them on the server, and lets the owner update order status from a protected dashboard. It supports MySQL storage, including MySQL Server managed through MySQL Workbench, and JSON-file storage when MySQL is not configured.

## Run locally

Requires Node.js 20 or newer. Set `ADMIN_PASSWORD` in the ignored local `.env` file to a unique password with at least 12 characters.

Install dependencies and start the site:

```powershell
npm install
npm start
```

Open `http://localhost:3000` for customers and `http://localhost:3000/admin` for the owner. Signing out only ends the owner session.

## MySQL Workbench setup

MySQL Workbench is the client used to manage the database; the application connects to a running MySQL Server. In Workbench, connect to your server, open `schema.sql`, and run the script to create the `bhargavi_cloud` database and required tables. Then create a dedicated application user and grant its permissions. For local development, run the following in Workbench after replacing the example password with your own:

```sql
CREATE USER IF NOT EXISTS 'food_app'@'127.0.0.1' IDENTIFIED BY 'replace-with-a-strong-password';
ALTER USER 'food_app'@'127.0.0.1' IDENTIFIED BY 'replace-with-a-strong-password';
GRANT SELECT, INSERT, UPDATE, DELETE ON bhargavi_cloud.* TO 'food_app'@'127.0.0.1';
```

Add the MySQL entries from `.env.example` to your existing `.env`, then set the username and password you created in Workbench. Do not overwrite existing `.env` values. Keep `.env` private; it is ignored by Git. The app uses MySQL when `MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` are all set. `MYSQL_PORT` defaults to `3306`. If those MySQL variables are absent, the app continues using JSON files under `data`.

On the first startup with MySQL configured, the app imports existing orders and settings from `data` without deleting orders already in MySQL. Keep a backup of `data` before switching storage. Once the app is using MySQL, changes are written to MySQL rather than JSON.

## Owner setup

Sign in to `/admin` and tick menu items that are available. Set `UPI_ID` and `UPI_PAYEE_NAME` when starting the server to enable checkout through a UPI app. All dishes start unavailable until the owner explicitly marks them available. Availability changes remain saved across server restarts.

The owner can enable or disable four biryani offers in the dashboard. The buy-four offer takes ₹100 off the whole order; percentage discounts apply to the biryani subtotal. When multiple offers are enabled, only the best eligible discount is applied. Offer settings are saved in MySQL when configured, otherwise in `data/discounts.json`.

To receive order alerts while the owner device is locked, configure VAPID keys and enable **Lock-screen alerts** in the owner dashboard on each device. Generate a key pair with `npx web-push generate-vapid-keys`, set the displayed public/private keys as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT` to a contact such as `mailto:owner@example.com`. Keep the private key secret. The site must use HTTPS (localhost is allowed for development), and the browser and operating system must permit notifications. Push subscriptions use MySQL when configured, otherwise `data/push-subscriptions.json`.

After entering their delivery details, customers can open a UPI app with the order amount and recipient prefilled. App launching requires a compatible device. The kitchen must verify the payment in its UPI app and mark it verified in the dashboard. This site does not automatically verify payments.

The **My orders** page shows orders matching the entered mobile number without an SMS code. Searches are rate-limited, and order history is available to anyone who knows that number. Results do not include delivery addresses.

Customers can search or tap the OpenStreetMap-powered checkout map, or share their current location, to fill in their delivery address. Location access is optional and requires browser permission. Map searches and reverse address lookups are sent to OpenStreetMap's public Nominatim service; selected coordinates are saved with the order and shown to the owner as a map link. Customers can also enter the address manually.

Customers can leave one 1–5 star rating and an optional comment after the order is marked delivered. The owner can see feedback alongside the order in the dashboard.

Orders, menu availability, discounts, and push subscriptions are saved in MySQL when configured, otherwise as JSON files in `data`.

## Deploy to Render

This repository includes a Render Blueprint in `render.yaml`. Set `ADMIN_PASSWORD` in the Render dashboard to a unique password of at least 12 characters. Render supplies `PORT`; the server binds to it automatically. To use MySQL on Render, provide the `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` environment variables for a reachable hosted MySQL Server. A MySQL server on your own computer at `127.0.0.1` is not reachable by Render. Configure the database provider's network access to allow the Render service, and restrict the database user's permissions to this app's database.

Without MySQL configured, the Render free service uses an ephemeral filesystem, so JSON data can be lost when Render restarts or redeploys the app. Use a reachable MySQL Server for durable deployed orders.

Optionally configure `UPI_ID` and `UPI_PAYEE_NAME` for UPI checkout, and all three of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` for push alerts. Keep VAPID secrets private.

UPI app payments are the only payment option. Update the menu, address, and delivery areas in `index.html` before going live.

Run checks with `npm test`.
