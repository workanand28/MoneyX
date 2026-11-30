import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepPagesAvailableOffline, OFFLINE_PAGES } from "./offline-pages";
import {
  isPushSupported,
  isSubscribedToPush,
  subscribeToPush,
  unsubscribeFromPush,
} from "./push-client";

const endpoint = "https://fcm.googleapis.com/fcm/send/phone";
const unsubscribe = vi.fn();
const subscribe = vi.fn();
const getSubscription = vi.fn();
const getRegistration = vi.fn();
const requestPermission = vi.fn();
const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  const subscription = {
    endpoint,
    unsubscribe,
    toJSON: () => ({ endpoint, keys: { p256dh: "a", auth: "b" } }),
  };
  subscribe.mockResolvedValue(subscription);
  getSubscription.mockResolvedValue(subscription);
  getRegistration.mockResolvedValue({
    pushManager: { subscribe, getSubscription },
  });
  requestPermission.mockResolvedValue("granted");
  fetchMock.mockImplementation(async () =>
    Response.json({ data: { publicKey: "BAEC" } }),
  );
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration } });
  vi.stubGlobal("window", { PushManager: class {}, Notification: class {} });
  vi.stubGlobal("Notification", { requestPermission });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("push subscription", () => {
  it("subscribes with the server's key and saves the subscription", async () => {
    await subscribeToPush();
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([4, 1, 2]),
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/push/subscribe",
      expect.objectContaining({ method: "POST" }),
    );
    expect(await isSubscribedToPush()).toBe(true);
  });

  it("leaves nothing subscribed when the server does not save it", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ data: { publicKey: "BAEC" } }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(subscribeToPush()).rejects.toThrow("500");
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("explains why it cannot subscribe", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(subscribeToPush()).rejects.toThrow("not configured");
    fetchMock.mockResolvedValueOnce(Response.json({ data: {} }));
    await expect(subscribeToPush()).rejects.toThrow("invalid push key");
    requestPermission.mockResolvedValueOnce("denied");
    await expect(subscribeToPush()).rejects.toThrow("Allow notifications");
    getRegistration.mockResolvedValueOnce(undefined);
    await expect(subscribeToPush()).rejects.toThrow("installed app");
  });

  it("unsubscribes on the server first, then on the device", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(unsubscribeFromPush()).rejects.toThrow("500");
    expect(unsubscribe).not.toHaveBeenCalled();
    await unsubscribeFromPush();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("does nothing where push is unsupported or not registered", async () => {
    getRegistration.mockResolvedValueOnce(undefined);
    await unsubscribeFromPush();
    vi.stubGlobal("window", {});
    expect(isPushSupported()).toBe(false);
    expect(await isSubscribedToPush()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("keepPagesAvailableOffline", () => {
  it("stores every page now and again when a new worker takes over", () => {
    const serviceWorker = Object.assign(new EventTarget(), { controller: {} });
    vi.stubGlobal("navigator", { serviceWorker, onLine: true });
    vi.stubGlobal("document", new EventTarget());
    const stop = keepPagesAvailableOffline();
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(OFFLINE_PAGES);
    serviceWorker.dispatchEvent(new Event("controllerchange"));
    expect(fetchMock).toHaveBeenCalledTimes(OFFLINE_PAGES.length * 2);
    stop();
    serviceWorker.dispatchEvent(new Event("controllerchange"));
    expect(fetchMock).toHaveBeenCalledTimes(OFFLINE_PAGES.length * 2);
  });

  it("stores them again when the app is put away, at most once a minute", () => {
    vi.useFakeTimers();
    const serviceWorker = Object.assign(new EventTarget(), { controller: {} });
    const document = Object.assign(new EventTarget(), {
      visibilityState: "hidden",
    });
    vi.stubGlobal("navigator", { serviceWorker, onLine: true });
    vi.stubGlobal("document", document);
    const stop = keepPagesAvailableOffline();
    const hide = () => document.dispatchEvent(new Event("visibilitychange"));
    hide();
    expect(fetchMock).toHaveBeenCalledTimes(OFFLINE_PAGES.length);
    vi.advanceTimersByTime(61_000);
    hide();
    expect(fetchMock).toHaveBeenCalledTimes(OFFLINE_PAGES.length * 2);
    vi.advanceTimersByTime(61_000);
    document.visibilityState = "visible";
    hide();
    expect(fetchMock).toHaveBeenCalledTimes(OFFLINE_PAGES.length * 2);
    stop();
    vi.useRealTimers();
  });

  it("does nothing offline or without a service worker", () => {
    vi.stubGlobal("document", new EventTarget());
    const serviceWorker = Object.assign(new EventTarget(), { controller: {} });
    vi.stubGlobal("navigator", { serviceWorker, onLine: false });
    keepPagesAvailableOffline()();
    vi.stubGlobal("navigator", {});
    keepPagesAvailableOffline()();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
