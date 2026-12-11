# Bhargavi Cloud order website

This site accepts customer orders, saves them on the server as JSON files, and lets the owner update order status from a protected dashboard.

## Run locally

Requires Node.js 20 or newer. Set `ADMIN_PASSWORD` in the ignored local `.env` file to a unique password with at least 12 characters.

Install dependencies and start the site:

```powershell
npm install
npm start
```

Open `http://localhost:3000` for customers and `http://localhost:3000/admin` for the owner. Signing out only ends the owner session.

## Owner setup

Sign in to `/admin` and tick menu items that are available. Set `UPI_ID` and `UPI_PAYEE_NAME` when starting the server to enable checkout through a UPI app. All dishes start unavailable until the owner explicitly marks them available. Availability changes remain saved across server restarts.

The owner can enable or disable four biryani offers in the dashboard. The buy-four offer takes ₹100 off the whole order; percentage discounts apply to the biryani subtotal. When multiple offers are enabled, only the best eligible discount is applied. Offer settings are saved in `data/discounts.json`.

To receive order alerts while the owner device is locked or the dashboard tab is closed, configure VAPID keys and enable **Lock-screen alerts** in the owner dashboard on each device. Generate a key pair with `npx web-push generate-vapid-keys`, set the displayed public/private keys as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT` to a contact such as `mailto:owner@example.com`. Keep the private key secret. The site must use HTTPS (localhost is allowed for development), and the browser and operating system must permit background notifications. Push subscriptions are saved in `data/push-subscriptions.json`.

After entering their delivery details, customers can open a UPI app with the order amount and recipient prefilled. App launching requires a compatible device. The kitchen must verify the payment in its UPI app and mark it verified in the dashboard. This site does not automatically verify payments.

The **My orders** page shows orders matching the entered mobile number without an SMS code. Searches are rate-limited, and order history is available to anyone who knows that number. Results do not include delivery addresses.

Customers can search or tap the OpenStreetMap-powered checkout map, or share their current location, to fill in their delivery address. Location access is optional and requires browser permission. Map searches and reverse address lookups are sent to OpenStreetMap's public Nominatim service; selected coordinates are saved with the order and shown to the owner as a map link. Customers can also enter the address manually.

After an order is delivered, customers can rate each item in that order once (1–5 stars) with an optional comment, using the order code and phone number. The average rating and up to three recent public comments appear beneath each menu item. The existing overall order rating remains available too.

Orders, menu availability, discounts, and push subscriptions are saved as JSON files in `data`.

## Deploy to Render

This repository includes a Render Blueprint in `render.yaml`. Set `ADMIN_PASSWORD` in the Render dashboard to a unique password of at least 12 characters. Render supplies `PORT`; the server binds to it automatically.

The Render free service uses an ephemeral filesystem, so JSON data can be lost when the service restarts or redeploys. Add persistent JSON-file storage or back up the `data` directory before deployment.

Optionally configure `UPI_ID` and `UPI_PAYEE_NAME` for UPI checkout, and all three of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` for push alerts. Keep VAPID secrets private.

UPI app payments are the only payment option. Update the menu, address, and delivery areas in `index.html` before going live.

Run checks with `npm test`.
