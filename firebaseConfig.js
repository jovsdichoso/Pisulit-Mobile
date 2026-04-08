import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth"; // 👈 Add this

const firebaseConfig = {
    apiKey: "AIzaSyBQraqd0rCEZpy76yltIvWF3SNYLcXxDfU",
    authDomain: "firstapp-d2de6.firebaseapp.com",
    projectId: "firstapp-d2de6",
    storageBucket: "firstapp-d2de6.firebasestorage.app",
    messagingSenderId: "553614225211",
    appId: "1:553614225211:web:69e959211023311f17511e",
    measurementId: "G-9Y51WWW3TQ",
    databaseURL: "https://firstapp-d2de6-default-rtdb.firebaseio.com"
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app); 