// script.js
document.addEventListener("DOMContentLoaded", () => {
  const main = document.getElementById("main-content");
  const textarea = document.getElementById("text-box");
  const saveBtn = document.getElementById("save-btn");
  const historyList = document.getElementById("history-list");


  function computeMaxAvailableHeight() {
    // Height available for textarea inside the main panel
    const mainStyles = getComputedStyle(main);
    const paddingTop = parseFloat(mainStyles.paddingTop) || 0;
    const paddingBottom = parseFloat(mainStyles.paddingBottom) || 0;

    const taStyles = getComputedStyle(textarea);
    const marginTop = parseFloat(taStyles.marginTop) || 0;
    const marginBottom = parseFloat(taStyles.marginBottom) || 0;

    const buttonHeight = saveBtn.offsetHeight;

    // Available space = main content inner height minus button and margins
    const available =
      main.clientHeight - // inner height excluding borders
      buttonHeight -
      marginTop -
      marginBottom -
      8; // small buffer

    return Math.max(available, parseFloat(taStyles.minHeight) || 0);
  }

  function autoResize() {
    const maxH = computeMaxAvailableHeight();

    // Reset height to let it shrink if content decreases
    textarea.style.height = "auto";

    // scrollHeight includes padding; cap to maxH
    const newHeight = Math.min(textarea.scrollHeight, maxH);
    textarea.style.height = newHeight + "px";

    // Toggle scrollbar if content exceeds max
    if (textarea.scrollHeight > maxH) {
      textarea.style.overflowY = "auto";
    } else {
      textarea.style.overflowY = "hidden";
    }
  }

  // Initialize and bind events
  autoResize();
  textarea.addEventListener("input", autoResize);
  window.addEventListener("resize", autoResize);
  
  // --- Base64 helpers ---
  const toBase64 = (buffer) =>
    btoa(String.fromCharCode(...new Uint8Array(buffer)));
  const fromBase64 = (str) =>
    Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

  // --- Key derivation (PBKDF2 -> AES-GCM) ---
  async function deriveKey(passphrase, saltBytes) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      enc.encode(passphrase),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations: 100000,
        hash: "SHA-256",
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  // --- Encrypt text ---
  async function encryptText(text, passphrase) {
    const enc = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passphrase, salt);
    const cipherBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(text)
    );
    return {
      iv: toBase64(iv),
      salt: toBase64(salt),
      ct: toBase64(cipherBuffer),
    };
  }

  // --- Decrypt text ---
  async function decryptText(ctB64, passphrase, ivB64, saltB64) {
    const dec = new TextDecoder();
    const iv = fromBase64(ivB64);
    const salt = fromBase64(saltB64);
    const key = await deriveKey(passphrase, salt);
    const cipher = fromBase64(ctB64);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      cipher
    );
    return dec.decode(plainBuffer);
  }

  // --- Save: encrypt and write to URL ---
  saveBtn.addEventListener("click", async () => {
    const passphrase = prompt("Enter a passphrase to encrypt:");
    if (!passphrase) return;

    try {
      const { iv, salt, ct } = await encryptText(textarea.value, passphrase);

      // Build the encrypted URL
      const url = new URL(window.location.href);
      url.searchParams.set("iv", iv);
      url.searchParams.set("salt", salt);
      url.searchParams.set("ct", ct);

      // Update the browser bar
      window.history.replaceState(null, "", url.toString());

      // 🔹 Save entry to local history with the URL
      let history = JSON.parse(localStorage.getItem("textHistory") || "[]");
      history.push({
        text: textarea.value,
        date: new Date().toLocaleString(),
        url: url.toString(),   // <-- make sure this is stored
      });
      localStorage.setItem("textHistory", JSON.stringify(history));

      buildHistoryList();
      alert("Encrypted URL ready. Text saved to local history.");
    } catch (e) {
      console.error(e);
      alert("Encryption failed.");
    }
  });

  // --- On load: if encrypted params exist, prompt and restore ---
  (async function restoreFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const iv = params.get("iv");
    const salt = params.get("salt");
    const ct = params.get("ct");
    if (!iv || !salt || !ct) return;

    const passphrase = prompt("Enter passphrase to decrypt:");
    if (!passphrase) return;

    try {
      const text = await decryptText(ct, passphrase, iv, salt);
      textarea.value = text;
      if (typeof autoResize === "function") autoResize();
    } catch (e) {
      console.error(e);
      alert("Decryption failed. Wrong passphrase or corrupted link.");
    }
  })();

  // --- Build history list ---
  function buildHistoryList() {
    if (!historyList) return;
    historyList.innerHTML = "";
    let history = JSON.parse(localStorage.getItem("textHistory") || "[]");

    history.forEach((item, i) => {
      const li = document.createElement("li");
      li.textContent = `${i + 1}. ${item.date} — ${item.text.slice(0, 30)}...`;
      li.title = item.text;

      // Clicking navigates to the saved URL
      li.addEventListener("click", () => {
        if (item.url) {
          window.location.href = item.url;
        } else {
          alert("This history entry has no saved URL.");
        }
      });

      historyList.appendChild(li);
    });
  }

  buildHistoryList();
});