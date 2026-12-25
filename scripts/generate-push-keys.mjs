import { generateVAPIDKeys } from "web-push";

// Keep one pair per deployment: changing it silently disconnects every subscribed phone.
const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);
