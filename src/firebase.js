import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "kingshot-sim.firebaseapp.com",
  projectId: "kingshot-sim",
  storageBucket: "kingshot-sim.firebasestorage.app",
  messagingSenderId: "731496509441",
  appId: "1:731496509441:web:7a47f8f82fc20d01fb5000",
  measurementId: "G-5RVZZ92V3L"
};


const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);