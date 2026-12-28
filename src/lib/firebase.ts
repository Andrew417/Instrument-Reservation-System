import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// Optional Firebase configuration fallback when config file is not provisioned
const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || "mock-api-key",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "mock.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "mock-project",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || "mock.appspot.com",
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "000000000000",
  appId: env.VITE_FIREBASE_APP_ID || "1:000000000000:web:mock",
};
console.log(
  "Firebase config:",
  firebaseConfig.projectId,
  firebaseConfig.apiKey.slice(0, 4),
);

export const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
