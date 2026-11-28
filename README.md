# Bhargavi Cloud order website

This site accepts customer orders, saves them on the server, and lets the owner update order status from a protected dashboard.

## Run locally

Requires Node.js 20 or newer and a MongoDB server, either installed locally or hosted on MongoDB Atlas. MongoDB Compass is an optional database viewer.

Set the connection URI in the ignored local `.env` file:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/bhargavi_cloud
```

For Atlas, use the connection URI from your Atlas cluster instead, and keep its username/password private in `.env`. If your URI does not include a database name, set `MONGODB_DB=bhargavi_cloud`.

Install dependencies and start the site:

```powershell
npm install
npm start
```

On the first MongoDB startup, existing JSON orders, menu settings, and push subscriptions are imported into empty MongoDB collections. After migration, MongoDB is the source of truth. `MONGODB_URI` is required; the app will report a connection error rather than silently fall back to local JSON files.

Open `http://localhost:3000` for customers and `http://localhost:3000/admin` for the owner. Signing out only ends the owner session. Back up the MongoDB database regularly.

To inspect orders using `mongosh`:

```javascript
use bhargavi_cloud
db.orders.find({}, { _id: 0 }).sort({ createdAt: -1 })
```

## Owner setup

Sign in to `/admin` and tick menu items that are available. Set `UPI_ID` and `UPI_PAYEE_NAME` when starting the server to enable checkout through a UPI app. All dishes start unavailable until the owner explicitly marks them available. Availability changes remain saved across server restarts.

To receive order alerts while the owner device is locked, configure VAPID keys and enable **Lock-screen alerts** in the owner dashboard on each device. Generate a key pair with `npx web-push generate-vapid-keys`, set the displayed public/private keys as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT` to a contact such as `mailto:owner@example.com`. Keep the private key secret. The site must use HTTPS (localhost is allowed for development), and the browser and operating system must permit notifications. Push subscriptions are stored in MongoDB.

After entering their delivery details, customers can open a UPI app with the order amount and recipient prefilled. App launching requires a compatible device. The kitchen must verify the payment in its UPI app and mark it verified in the dashboard. This site does not automatically verify payments.

The **My orders** page shows orders matching the entered mobile number without an SMS code. Searches are rate-limited, and order history is available to anyone who knows that number. Results do not include delivery addresses.

Customers can search or tap the OpenStreetMap-powered checkout map, or share their current location, to fill in their delivery address. Location access is optional and requires browser permission. Map searches and reverse address lookups are sent to OpenStreetMap's public Nominatim service; selected coordinates are saved with the order and shown to the owner as a map link. Customers can also enter the address manually.

Customers can leave one 1–5 star rating and an optional comment after the order is marked delivered. The owner can see feedback alongside the order in the dashboard.

Orders, menu availability, and push subscriptions are saved in MongoDB.

## Deploy

For deployment, configure `MONGODB_URI` (and optionally `MONGODB_DB`) to a reachable MongoDB database. Also configure `ADMIN_PASSWORD`, `UPI_ID`, `UPI_PAYEE_NAME`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `NODE_ENV=production`. Never expose the database publicly without appropriate network controls. Use HTTPS in production.

UPI app payments are the only payment option. Update the menu, address, and delivery areas in `index.html` before going live.

Run checks with `npm test`.
