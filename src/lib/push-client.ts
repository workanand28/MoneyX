function decodeVapidKey(value: string) {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function readPublicKey(body: unknown): string {
  const data =
    typeof body === "object" && body !== null && "data" in body
      ? body.data
      : null;
  if (
    typeof data !== "object" ||
    data === null ||
    !("publicKey" in data) ||
    typeof data.publicKey !== "string"
  ) {
    throw new Error("The server returned an invalid push key.");
  }
  return data.publicKey;
}

export function isPushSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function getSubscription() {
  if (!isPushSupported()) return null;
  // Not `ready`, which never settles when no worker is registered (dev mode).
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Whether this device is subscribed to reminders. */
export async function isSubscribedToPush() {
  return (await getSubscription()) !== null;
}

async function saveSubscription(subscription: PushSubscription) {
  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!response.ok) {
    throw new Error(`Could not turn reminders on (HTTP ${response.status}).`);
  }
}

export async function subscribeToPush() {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    throw new Error("Reminders need the installed app. Reload and try again.");
  }
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error("Allow notifications for MoneyX in your browser settings.");
  }
  const response = await fetch("/api/push/key");
  if (!response.ok) {
    throw new Error("Push reminders are not configured on the server.");
  }
  const publicKey = readPublicKey(await response.json());
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodeVapidKey(publicKey),
  });
  try {
    await saveSubscription(subscription);
  } catch (cause) {
    await subscription.unsubscribe();
    throw cause;
  }
}

export async function unsubscribeFromPush() {
  const subscription = await getSubscription();
  if (!subscription) return;
  const response = await fetch("/api/push/subscribe", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  if (!response.ok) {
    throw new Error(`Could not turn reminders off (HTTP ${response.status}).`);
  }
  await subscription.unsubscribe();
}
