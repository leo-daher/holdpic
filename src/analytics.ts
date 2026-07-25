import { FirebaseApp, getApps, initializeApp } from "firebase/app";
import { Analytics, getAnalytics, isSupported, logEvent } from "firebase/analytics";

export type AnalyticsConsent = "granted" | "denied";

const CONSENT_KEY = "holdpic_analytics_consent";
const LANDING_EVENT_KEY = "holdpic_landing_tracked";

const firebaseConfig = {
  apiKey: "AIzaSyC4BhnEimWGVoqwJUkmPQm5Ch6GAFDZGBg",
  authDomain: "holdpic-analytics.firebaseapp.com",
  projectId: "holdpic-analytics",
  storageBucket: "holdpic-analytics.firebasestorage.app",
  messagingSenderId: "49633017812",
  appId: "1:49633017812:web:dd72b0066a0e4008a3e041",
  measurementId: "G-6LHGXF07T9",
};

type EventParams = Record<string, string | number | boolean>;

let analytics: Analytics | null = null;
let analyticsPromise: Promise<Analytics | null> | null = null;

export function getAnalyticsConsent(): AnalyticsConsent | null {
  if (typeof window === "undefined") return null;
  const value = window.localStorage.getItem(CONSENT_KEY);
  return value === "granted" || value === "denied" ? value : null;
}

export function saveAnalyticsConsent(value: AnalyticsConsent) {
  window.localStorage.setItem(CONSENT_KEY, value);
}

function landingParams(): EventParams {
  const query = new URLSearchParams(window.location.search);
  let referrerDomain = "direct";

  if (document.referrer) {
    try {
      referrerDomain = new URL(document.referrer).hostname || "direct";
    } catch {
      referrerDomain = "unknown";
    }
  }

  return {
    referrer_domain: referrerDomain,
    utm_source: query.get("utm_source") || "(not set)",
    utm_medium: query.get("utm_medium") || "(not set)",
    utm_campaign: query.get("utm_campaign") || "(not set)",
    landing_path: window.location.pathname,
  };
}

export async function enableAnalytics() {
  if (analytics) return analytics;
  if (analyticsPromise) return analyticsPromise;

  analyticsPromise = (async () => {
    if (!(await isSupported())) return null;
    const app: FirebaseApp = getApps()[0] ?? initializeApp(firebaseConfig);
    analytics = getAnalytics(app);

    if (!window.sessionStorage.getItem(LANDING_EVENT_KEY)) {
      logEvent(analytics, "landing", landingParams());
      window.sessionStorage.setItem(LANDING_EVENT_KEY, "1");
    }

    return analytics;
  })().catch(() => null);

  return analyticsPromise;
}

export function trackEvent(name: string, params: EventParams = {}) {
  if (!analytics) return;
  logEvent(analytics, name, params);
}
