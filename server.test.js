"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createApp } = require("./server");

test("owner dashboard inline script is valid JavaScript", async () => {
  const html = await fs.readFile(path.join(__dirname, "admin.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.doesNotThrow(() => new vm.Script(scripts[0][1]));
});

test("JSON storage persists owner availability and orders", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-json-"));
  const ordersFile = path.join(directory, "orders.json");
  const availabilityFile = path.join(directory, "menu-availability.json");
  const discountsFile = path.join(directory, "discounts.json");
  await fs.writeFile(ordersFile, JSON.stringify([{
    code: "ABCDE12345",
    createdAt: "2025-01-01T00:00:00.000Z",
    customer: { name: "A Customer", phone: "9876543210" },
    items: [],
    total: 0,
    status: "received"
  }]));
  await fs.writeFile(availabilityFile, JSON.stringify({ "chicken-biryani": true }));
  await fs.writeFile(discountsFile, JSON.stringify({ "biryani-50": true }));
  const options = {
    adminPassword: "a-unique-test-password",
    ordersFile,
    availabilityFile,
    discountsFile
  };
  let server = createApp(options);
  await server.storageReady;
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    if (server.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    await fs.rm(directory, { recursive: true, force: true });
  });

  let response = await fetch(`http://127.0.0.1:${server.address().port}/api/menu`);
  let menu = await response.json();
  assert.equal(menu.items.find((item) => item.id === "chicken-biryani-full").available, true);
  assert.deepEqual(menu.activeDiscounts.map((discount) => discount.id), ["biryani-50"]);

  response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: options.adminPassword })
  });
  const cookie = response.headers.get("set-cookie").split(";")[0];
  response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: {
        name: "A Customer",
        phone: "9876543210",
        address: "12 Example Road, Bengaluru",
        paymentMethod: "cash_on_delivery"
      },
      items: [{ id: "chicken-biryani-full", quantity: 1 }]
    })
  });
  const createdOrder = await response.json();
  assert.equal(response.status, 201);
  assert.equal(createdOrder.order.total, 110);

  response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/menu/chicken-biryani-full/availability`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ available: false })
  });
  assert.equal(response.status, 200);
  response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/discounts/biryani-50`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ enabled: false })
  });
  assert.equal(response.status, 200);
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));

  server = createApp(options);
  await server.storageReady;
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  response = await fetch(`http://127.0.0.1:${server.address().port}/api/menu`);
  menu = await response.json();
  assert.equal(menu.items.find((item) => item.id === "chicken-biryani-full").available, false);
  assert.deepEqual(menu.activeDiscounts, []);

  response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: options.adminPassword })
  });
  const nextCookie = response.headers.get("set-cookie").split(";")[0];
  response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/orders`, {
    headers: { Cookie: nextCookie }
  });
  const orders = await response.json();
  assert.deepEqual(new Set(orders.orders.map((order) => order.code)), new Set(["ABCDE12345", createdOrder.order.code]));
});

test("customer page inline script is valid JavaScript", async () => {
  const html = await fs.readFile(path.join(__dirname, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.doesNotThrow(() => new vm.Script(scripts[0][1]));
});

test("COD and UPI orders enforce menu availability and owner settings", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-"));
  const ordersFile = path.join(directory, "orders.json");
  const availabilityFile = path.join(directory, "menu-availability.json");
  const server = createApp({
    adminPassword: "a-unique-test-password",
    upiId: "9177333167-2@ybl",
    upiPayeeName: "BANDARI RAVI",
    ordersFile,
    availabilityFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const initialMenu = await fetch(`${baseUrl}/api/menu`);
  const initialMenuData = await initialMenu.json();
  assert.equal(Object.hasOwn(initialMenuData, "paymentQrAvailable"), false);
  assert.ok(initialMenuData.items.every((item) => item.available === false));
  assert.deepEqual(initialMenuData.items.map((item) => [item.id, item.name, item.price]), [
    ["butter-paneer", "Butter Paneer Bowl", 289],
    ["chicken-biryani-full", "Chicken Biryani Full", 220],
    ["chicken-biryani-mini", "Chicken Biryani Mini", 160],
    ["egg-fried-rice", "Egg Fried Rice", 149],
    ["dal-khichdi", "Ghee Khichdi & Tadka", 229],
    ["masala-fries", "Chatpata Masala Fries", 149],
    ["chocolate-cake", "Chocolate Cake Slice", 99],
    ["mango-lassi", "Mango Lassi", 119]
  ]);
  assert.ok(initialMenuData.items.every((item) => item.rating.count === 0 && item.rating.average === null));

  const customer = {
    name: "A Customer",
    phone: "9876543210",
    houseNumber: "12B",
    buildingName: "Green Residency",
    address: "12 Example Road, Bengaluru",
    paymentMethod: "cash_on_delivery"
  };
  const items = [{ id: "butter-paneer", quantity: 2 }];
  const unauthorized = await fetch(`${baseUrl}/api/admin/menu`);
  assert.equal(unauthorized.status, 401);
  const anonymousSession = await fetch(`${baseUrl}/api/admin/session`);
  assert.equal((await anonymousSession.json()).authenticated, false);
  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "a-unique-test-password" })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];

  const pushConfig = await fetch(`${baseUrl}/api/admin/push/config`, { headers: { Cookie: cookie } });
  assert.deepEqual(await pushConfig.json(), { enabled: false, publicKey: null });

  const availability = await fetch(`${baseUrl}/api/admin/menu/butter-paneer/availability`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ available: true })
  });
  assert.equal(availability.status, 200);
  const unavailableChicken = await fetch(`${baseUrl}/api/admin/menu/chicken-biryani-full/availability`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ available: false })
  });
  assert.equal(unavailableChicken.status, 200);
  const removedQrUpload = await fetch(`${baseUrl}/api/admin/payment-qr`, {
    method: "PUT",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: "image/png", encoded: "unused" })
  });
  assert.equal(removedQrUpload.status, 404);

  const unavailableItem = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer, items: [{ id: "chicken-biryani-full", quantity: 1 }] })
  });
  assert.equal(unavailableItem.status, 400);

  const incompleteLocation = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: { ...customer, latitude: "17.45" },
      items
    })
  });
  assert.equal(incompleteLocation.status, 400);

  const created = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: { ...customer, paymentMethod: "upi", latitude: "17.45", longitude: "78.61" },
      items: [{ id: "butter-paneer", quantity: 2, price: 1 }]
    })
  });
  assert.equal(created.status, 201);
  const { order } = await created.json();
  assert.equal(order.total, 578);

  const incorrectPhone = await fetch(`${baseUrl}/api/orders/${order.code}?phone=9999999999`);
  assert.equal(incorrectPhone.status, 404);
  const tracking = await fetch(`${baseUrl}/api/orders/${order.code}?phone=987-654-3210`);
  assert.equal(tracking.status, 200);
  assert.equal((await tracking.json()).order.status, "received");

  const authenticatedSession = await fetch(`${baseUrl}/api/admin/session`, { headers: { Cookie: cookie } });
  assert.equal((await authenticatedSession.json()).authenticated, true);
  const listed = await fetch(`${baseUrl}/api/admin/orders`, { headers: { Cookie: cookie } });
  assert.equal(listed.status, 200);
  const listedOrders = await listed.json();
  assert.equal(listedOrders.orders.length, 1);
  assert.equal(listedOrders.orders[0].paymentMethod, "upi");
  assert.equal(listedOrders.orders[0].paymentStatus, "pending");
  assert.equal(listedOrders.orders[0].customer.houseNumber, "12B");
  assert.equal(listedOrders.orders[0].customer.buildingName, "Green Residency");
  assert.deepEqual(listedOrders.orders[0].customer.location, { latitude: 17.45, longitude: 78.61 });

  const updated = await fetch(`${baseUrl}/api/admin/orders/${order.code}/status`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "preparing" })
  });
  assert.equal(updated.status, 200);
  const paymentVerified = await fetch(`${baseUrl}/api/admin/orders/${order.code}/payment`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "verified" })
  });
  assert.equal(paymentVerified.status, 200);
  const updatedTracking = await fetch(`${baseUrl}/api/orders/${order.code}?phone=9876543210`);
  assert.equal((await updatedTracking.json()).order.status, "preparing");

  const prematureRating = await fetch(`${baseUrl}/api/orders/${order.code}/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", rating: 5, comment: "Great meal" })
  });
  assert.equal(prematureRating.status, 409);
  const prematureItemRating = await fetch(`${baseUrl}/api/orders/${order.code}/items/butter-paneer/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", rating: 5, comment: "Fresh and tasty" })
  });
  assert.equal(prematureItemRating.status, 409);

  const delivered = await fetch(`${baseUrl}/api/admin/orders/${order.code}/status`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "delivered" })
  });
  assert.equal(delivered.status, 200);
  const itemRatingForWrongPhone = await fetch(`${baseUrl}/api/orders/${order.code}/items/butter-paneer/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9999999999", rating: 5, comment: "Fresh and tasty" })
  });
  assert.equal(itemRatingForWrongPhone.status, 404);
  const itemNotInOrder = await fetch(`${baseUrl}/api/orders/${order.code}/items/chicken-biryani-full/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", rating: 5, comment: "Fresh and tasty" })
  });
  assert.equal(itemNotInOrder.status, 403);
  const itemRatingResponse = await fetch(`${baseUrl}/api/orders/${order.code}/items/butter-paneer/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "987-654-3210", rating: 5, comment: "Fresh and tasty" })
  });
  assert.equal(itemRatingResponse.status, 201);
  const duplicateItemRating = await fetch(`${baseUrl}/api/orders/${order.code}/items/butter-paneer/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", rating: 4, comment: "Changed my mind" })
  });
  assert.equal(duplicateItemRating.status, 409);
  const menuWithItemRating = await fetch(`${baseUrl}/api/menu`);
  const menuRatings = (await menuWithItemRating.json()).items;
  const paneerRating = menuRatings.find((item) => item.id === "butter-paneer").rating;
  assert.equal(paneerRating.average, 5);
  assert.equal(paneerRating.count, 1);
  assert.deepEqual(paneerRating.comments.map((entry) => [entry.stars, entry.comment]), [[5, "Fresh and tasty"]]);
  assert.equal(menuRatings.find((item) => item.id === "mango-lassi").rating.count, 0);

  const ratingForWrongPhone = await fetch(`${baseUrl}/api/orders/${order.code}/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9999999999", rating: 5, comment: "Great meal" })
  });
  assert.equal(ratingForWrongPhone.status, 404);
  const ratingResponse = await fetch(`${baseUrl}/api/orders/${order.code}/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "987-654-3210", rating: 5, comment: "Great meal" })
  });
  assert.equal(ratingResponse.status, 201);
  const duplicateRating = await fetch(`${baseUrl}/api/orders/${order.code}/rating`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: "9876543210", rating: 4, comment: "" })
  });
  assert.equal(duplicateRating.status, 409);

  const deliveredTracking = await fetch(`${baseUrl}/api/orders/${order.code}?phone=9876543210`);
  const deliveredOrder = (await deliveredTracking.json()).order;
  assert.equal(deliveredOrder.status, "delivered");
  assert.equal(deliveredOrder.rating.stars, 5);
  assert.equal(deliveredOrder.rating.comment, "Great meal");

  const logout = await fetch(`${baseUrl}/api/admin/logout`, {
    method: "POST",
    headers: { Cookie: cookie }
  });
  assert.equal(logout.status, 200);
  const signedOutOrders = await fetch(`${baseUrl}/api/admin/orders`, { headers: { Cookie: cookie } });
  assert.equal(signedOutOrders.status, 401);

  const relogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "a-unique-test-password" })
  });
  assert.equal(relogin.status, 200);
  const reloginCookie = relogin.headers.get("set-cookie").split(";")[0];
  const ordersAfterRelogin = await fetch(`${baseUrl}/api/admin/orders`, {
    headers: { Cookie: reloginCookie }
  });
  assert.equal(ordersAfterRelogin.status, 200);
  const restoredOrders = await ordersAfterRelogin.json();
  assert.equal(restoredOrders.orders.length, 1);
  assert.equal(restoredOrders.orders[0].code, order.code);

  const persistedOrders = JSON.parse(await fs.readFile(ordersFile, "utf8"));
  assert.equal(persistedOrders.length, 1);
  assert.equal(persistedOrders[0].statusHistory.length, 3);
  assert.equal(persistedOrders[0].paymentStatus, "verified");
  assert.equal(persistedOrders[0].rating.stars, 5);
  assert.deepEqual(JSON.parse(await fs.readFile(availabilityFile, "utf8")), {
    "butter-paneer": true,
    "chicken-biryani-full": false,
    "chicken-biryani-mini": false,
    "egg-fried-rice": false,
    "dal-khichdi": false,
    "masala-fries": false,
    "chocolate-cake": false,
    "mango-lassi": false
  });
});

test("owner password must be configured securely", () => {
  assert.throws(() => createApp({ adminPassword: "short" }), /at least 12 characters/);
});

test("owner push subscriptions persist and deliver alerts without an open dashboard", async (context) => {
  const webPushModule = await import("web-push");
  const vapidKeys = webPushModule.generateVAPIDKeys();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-push-"));
  const availabilityFile = path.join(directory, "menu-availability.json");
  await fs.writeFile(availabilityFile, JSON.stringify({ "butter-paneer": true }));
  let resolvePushDelivery;
  const pushDelivery = new Promise((resolve) => {
    resolvePushDelivery = resolve;
  });
  const server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile: path.join(directory, "orders.json"),
    availabilityFile,
    pushSubscriptionsFile: path.join(directory, "push-subscriptions.json"),
    pushPublicKey: vapidKeys.publicKey,
    pushPrivateKey: vapidKeys.privateKey,
    pushSubject: "mailto:owner@example.com",
    pushClient: {
      setVapidDetails() {},
      async sendNotification(subscription, payload) {
        resolvePushDelivery({ subscription, payload: JSON.parse(payload) });
      }
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const anonymousConfig = await fetch(`${baseUrl}/api/admin/push/config`);
  assert.equal(anonymousConfig.status, 401);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "a-unique-test-password" })
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const config = await fetch(`${baseUrl}/api/admin/push/config`, { headers: { Cookie: cookie } });
  assert.deepEqual(await config.json(), { enabled: true, publicKey: vapidKeys.publicKey });

  const invalidSubscription = await fetch(`${baseUrl}/api/admin/push/subscriptions`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: "http://push.example.test", keys: { p256dh: "key", auth: "key" } })
  });
  assert.equal(invalidSubscription.status, 400);

  const subscription = {
    endpoint: "https://push.example.test/subscription",
    keys: {
      p256dh: Buffer.alloc(65, 1).toString("base64url"),
      auth: Buffer.alloc(16, 2).toString("base64url")
    }
  };
  const saved = await fetch(`${baseUrl}/api/admin/push/subscriptions`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(subscription)
  });
  assert.equal(saved.status, 201);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory, "push-subscriptions.json"), "utf8")), [subscription]);

  const orderResponse = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: {
        name: "A Customer",
        phone: "9876543210",
        address: "12 Example Road, Bengaluru",
        paymentMethod: "cash_on_delivery"
      },
      items: [{ id: "butter-paneer", quantity: 1 }]
    })
  });
  assert.equal(orderResponse.status, 201);
  const delivered = await pushDelivery;
  assert.equal(delivered.subscription.endpoint, subscription.endpoint);
  assert.equal(delivered.payload.title, "New order received");
  assert.match(delivered.payload.body, /Total ₹289/);

  const worker = await fetch(`${baseUrl}/service-worker.js`);
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("content-type"), /javascript/);
  const workerScript = await worker.text();
  assert.match(workerScript, /showNotification/);
  assert.doesNotThrow(() => new vm.Script(workerScript));
  const handlers = new Map();
  const notifications = [];
  const fakeSelf = {
    addEventListener(name, handler) {
      handlers.set(name, handler);
    },
    registration: {
      showNotification(title, options) {
        notifications.push({ title, options });
        return Promise.resolve();
      }
    },
    location: { origin: "https://example.test" },
    clients: { matchAll: async () => [], openWindow: async () => undefined }
  };
  vm.runInNewContext(workerScript, { self: fakeSelf, URL, console });
  let notificationShown;
  handlers.get("push")({
    data: { json: () => delivered.payload },
    waitUntil(promise) {
      notificationShown = promise;
    }
  });
  await notificationShown;
  assert.equal(notifications[0].title, delivered.payload.title);
  assert.equal(notifications[0].options.body, delivered.payload.body);

  const removed = await fetch(`${baseUrl}/api/admin/push/subscriptions`, {
    method: "DELETE",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint })
  });
  assert.equal(removed.status, 200);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory, "push-subscriptions.json"), "utf8")), []);
});

test("COD remains available when UPI settings are missing", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-no-upi-"));
  const availabilityFile = path.join(directory, "menu-availability.json");
  await fs.writeFile(availabilityFile, JSON.stringify({ "butter-paneer": true }));
  const server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile: path.join(directory, "orders.json"),
    availabilityFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: {
        name: "A Customer",
        phone: "9876543210",
        address: "12 Example Road, Bengaluru",
        paymentMethod: "cash_on_delivery"
      },
      items: [{ id: "butter-paneer", quantity: 1 }]
    })
  });
  assert.equal(response.status, 201);
  const order = (await response.json()).order;
  assert.equal(order.total, 289);
});

test("configured UPI app details enable UPI-only checkout", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-upi-intent-"));
  const availabilityFile = path.join(directory, "menu-availability.json");
  await fs.writeFile(availabilityFile, JSON.stringify({ "butter-paneer": true }));
  const server = createApp({
    adminPassword: "a-unique-test-password",
    upiId: "9177333167-2@ybl",
    upiPayeeName: "BANDARI RAVI",
    ordersFile: path.join(directory, "orders.json"),
    availabilityFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const menu = await fetch(`${baseUrl}/api/menu`);
  const menuData = await menu.json();
  assert.deepEqual(menuData.upiPayment, {
    upiId: "9177333167-2@ybl",
    payeeName: "BANDARI RAVI"
  });
  assert.equal(Object.hasOwn(menuData, "paymentQrAvailable"), false);

  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: {
        name: "A Customer",
        phone: "9876543210",
        address: "12 Example Road, Bengaluru",
        paymentMethod: "upi"
      },
      items: [{ id: "butter-paneer", quantity: 1 }]
    })
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).order.total, 289);
  assert.throws(() => createApp({
    adminPassword: "a-unique-test-password",
    upiId: "not-a-vpa",
    upiPayeeName: "BANDARI RAVI"
  }), /valid payment details/);
});

test("phone lookup returns matching order summaries without verification or private address details", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-my-orders-"));
  const ordersFile = path.join(directory, "orders.json");
  await fs.writeFile(ordersFile, JSON.stringify([
    {
      code: "AABBCCDDEF",
      customer: { name: "First Customer", phone: "+91 98765 43210", address: "Another Example Road" },
      items: [{ id: "egg-fried-rice", name: "Egg Fried Rice", price: 149, quantity: 2 }],
      total: 298,
      status: "received",
      paymentMethod: "upi",
      createdAt: "2026-11-20T11:00:00.000Z"
    },
    {
      code: "AABBCCDDEE",
      customer: { name: "First Customer", phone: "9876543210", address: "Example Road" },
      items: [{ id: "butter-paneer", name: "Butter Paneer Bowl", price: 289, quantity: 1 }],
      total: 289,
      status: "delivered",
      paymentMethod: "cash_on_delivery",
      createdAt: "2026-11-20T10:00:00.000Z"
    },
    {
      code: "1122334455",
      customer: { name: "Another Customer", phone: "9999999999", address: "Other Road" },
      items: [{ id: "egg-fried-rice", name: "Egg Fried Rice", price: 149, quantity: 1 }],
      total: 149,
      status: "received",
      paymentMethod: "upi",
      createdAt: "2026-11-20T11:00:00.000Z"
    }
  ]));
  const server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const lookup = (phone) => fetch(`${baseUrl}/api/customer/orders/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone })
  });
  const invalidNumber = await lookup("123");
  assert.equal(invalidNumber.status, 400);

  const response = await lookup("+91 98765 43210");
  assert.equal(response.status, 200);
  const history = await response.json();
  assert.deepEqual(history.orders.map((order) => order.code), ["AABBCCDDEF", "AABBCCDDEE"]);
  assert.equal(history.orders[1].statusLabel, "Delivered");
  assert.equal(Object.hasOwn(history.orders[0], "customer"), false);
  assert.equal(JSON.stringify(history).includes("Example Road"), false);

  for (let attempt = 1; attempt < 10; attempt += 1) {
    assert.equal((await lookup("+91 98765 43210")).status, 200);
  }
  assert.equal((await lookup("+91 98765 43210")).status, 429);

  const noOrders = await lookup("9123456789");
  assert.equal(noOrders.status, 200);
  assert.deepEqual((await noOrders.json()).orders, []);
});

test("owner menu availability survives a server restart", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-availability-"));
  const ordersFile = path.join(directory, "orders.json");
  const availabilityFile = path.join(directory, "menu-availability.json");
  let server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile,
    availabilityFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    if (server.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    await fs.rm(directory, { recursive: true, force: true });
  });

  let baseUrl = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "a-unique-test-password" })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const changedAvailability = await fetch(`${baseUrl}/api/admin/menu/butter-paneer/availability`, {
    method: "PATCH",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ available: true })
  });
  assert.equal(changedAvailability.status, 200);
  const beforeRestart = await fetch(`${baseUrl}/api/menu`);
  const beforeRestartItems = (await beforeRestart.json()).items;
  assert.equal(beforeRestartItems.find((item) => item.id === "butter-paneer").available, true);

  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server = createApp({ adminPassword: "a-unique-test-password", ordersFile, availabilityFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const afterRestart = await fetch(`${baseUrl}/api/menu`);
  const afterRestartItems = (await afterRestart.json()).items;
  assert.equal(afterRestartItems.find((item) => item.id === "butter-paneer").available, true);
  assert.equal(afterRestartItems.find((item) => item.id === "egg-fried-rice").available, false);
});

test("saved chicken biryani availability carries over to its full and mini menu items", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-menu-migration-"));
  const availabilityFile = path.join(directory, "menu-availability.json");
  await fs.writeFile(availabilityFile, JSON.stringify({ "chicken-biryani": true }));
  const server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile: path.join(directory, "orders.json"),
    availabilityFile
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/menu`);
  const { items } = await response.json();
  const availability = Object.fromEntries(items.map((item) => [item.id, item.available]));
  assert.equal(availability["chicken-biryani-full"], true);
  assert.equal(availability["chicken-biryani-mini"], true);
  assert.equal(availability["egg-fried-rice"], false);
});

test("owner can toggle biryani discounts and checkout applies the best eligible offer", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cloud-kitchen-discounts-"));
  const ordersFile = path.join(directory, "orders.json");
  const availabilityFile = path.join(directory, "menu-availability.json");
  const discountsFile = path.join(directory, "discounts.json");
  await fs.writeFile(availabilityFile, JSON.stringify({
    "butter-paneer": true,
    "chicken-biryani-full": true,
    "chicken-biryani-mini": true
  }));
  let server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile,
    availabilityFile,
    discountsFile
  });
  const startServer = async () => new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const closeServer = async () => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  await startServer();
  context.after(async () => {
    await closeServer();
    await fs.rm(directory, { recursive: true, force: true });
  });

  let baseUrl = `http://127.0.0.1:${server.address().port}`;
  let menu = await fetch(`${baseUrl}/api/menu`);
  assert.deepEqual((await menu.json()).activeDiscounts, []);
  const unauthorized = await fetch(`${baseUrl}/api/admin/discounts`);
  assert.equal(unauthorized.status, 401);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "a-unique-test-password" })
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const adminOptions = { headers: { Cookie: cookie, "Content-Type": "application/json" } };
  const discountList = await fetch(`${baseUrl}/api/admin/discounts`, { headers: { Cookie: cookie } });
  const discounts = (await discountList.json()).discounts;
  assert.deepEqual(discounts.map((discount) => discount.label), [
    "Buy 4 biryanis, get ₹100 off",
    "30% off on biryani",
    "40% off on biryani",
    "50% off on biryani"
  ]);
  assert.ok(discounts.every((discount) => discount.enabled === false));

  const toggleDiscount = async (id, enabled) => fetch(`${baseUrl}/api/admin/discounts/${id}`, {
    method: "PATCH",
    ...adminOptions,
    body: JSON.stringify({ enabled })
  });
  assert.equal((await toggleDiscount("unknown-offer", true)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/admin/discounts/biryani-30`, {
    method: "PATCH",
    ...adminOptions,
    body: JSON.stringify({ enabled: "yes" })
  })).status, 400);
  assert.equal((await toggleDiscount("buy-4-get-100", true)).status, 200);

  const customer = {
    name: "A Customer",
    phone: "9876543210",
    address: "12 Example Road, Bengaluru",
    paymentMethod: "cash_on_delivery"
  };
  const placeOrder = async (items, extra = {}) => {
    const response = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customer, items, ...extra })
    });
    assert.equal(response.status, 201);
    return (await response.json()).order;
  };

  const ineligibleBuyFour = await placeOrder([
    { id: "chicken-biryani-full", quantity: 3 },
    { id: "butter-paneer", quantity: 1 }
  ]);
  assert.equal(ineligibleBuyFour.subtotal, 949);
  assert.equal(ineligibleBuyFour.discount, null);
  assert.equal(ineligibleBuyFour.total, 949);

  const fixedDiscountOrder = await placeOrder([
    { id: "chicken-biryani-full", quantity: 4, price: 1 },
    { id: "butter-paneer", quantity: 1 }
  ], { discount: { id: "biryani-50", amount: 999999 } });
  assert.equal(fixedDiscountOrder.subtotal, 1169);
  assert.deepEqual(fixedDiscountOrder.discount, {
    id: "buy-4-get-100",
    label: "Buy 4 biryanis, get ₹100 off",
    amount: 100
  });
  assert.equal(fixedDiscountOrder.total, 1069);

  const enablePercent = async (id) => {
    const response = await toggleDiscount(id, true);
    assert.equal(response.status, 200);
  };
  const oneFullBiryaniAndPaneer = [
    { id: "chicken-biryani-full", quantity: 1 },
    { id: "butter-paneer", quantity: 1 }
  ];
  await enablePercent("biryani-30");
  const thirtyPercentOrder = await placeOrder(oneFullBiryaniAndPaneer);
  assert.equal(thirtyPercentOrder.discount.amount, 66);
  assert.equal(thirtyPercentOrder.total, 443);
  await enablePercent("biryani-40");
  const fortyPercentOrder = await placeOrder(oneFullBiryaniAndPaneer);
  assert.equal(fortyPercentOrder.discount.amount, 88);
  assert.equal(fortyPercentOrder.total, 421);
  await enablePercent("biryani-50");
  const fiftyPercentOrder = await placeOrder(oneFullBiryaniAndPaneer);
  assert.equal(fiftyPercentOrder.discount.id, "biryani-50");
  assert.equal(fiftyPercentOrder.discount.amount, 110);
  assert.equal(fiftyPercentOrder.total, 399);
  const bestEligibleOrder = await placeOrder([
    { id: "chicken-biryani-full", quantity: 4 },
    { id: "butter-paneer", quantity: 1 }
  ]);
  assert.equal(bestEligibleOrder.subtotal, 1169);
  assert.equal(bestEligibleOrder.discount.id, "biryani-50");
  assert.equal(bestEligibleOrder.discount.amount, 440);
  assert.equal(bestEligibleOrder.total, 729);
  assert.equal((await toggleDiscount("biryani-50", false)).status, 200);
  const afterDisableOrder = await placeOrder(oneFullBiryaniAndPaneer);
  assert.equal(afterDisableOrder.discount.id, "biryani-40");
  assert.equal(afterDisableOrder.total, 421);

  menu = await fetch(`${baseUrl}/api/menu`);
  assert.equal((await menu.json()).activeDiscounts.length, 3);
  const savedOrders = JSON.parse(await fs.readFile(ordersFile, "utf8"));
  assert.equal(savedOrders.find((order) => order.code === bestEligibleOrder.code).discount.id, "biryani-50");

  await closeServer();
  server = createApp({
    adminPassword: "a-unique-test-password",
    ordersFile,
    availabilityFile,
    discountsFile
  });
  await startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  menu = await fetch(`${baseUrl}/api/menu`);
  assert.equal((await menu.json()).activeDiscounts.length, 3);
});
