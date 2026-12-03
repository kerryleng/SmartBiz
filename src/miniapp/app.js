(() => {
  const webApp = window.Telegram?.WebApp;
  const form = document.getElementById("onboarding-form");
  const button = document.getElementById("submit-button");
  const message = document.getElementById("message");

  if (webApp) {
    webApp.ready();
    webApp.expand();
    document.documentElement.style.setProperty("--tg-theme-bg-color", webApp.themeParams?.bg_color || "");
  }

  function showMessage(text, kind = "") {
    message.textContent = text;
    message.className = kind;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const initData = webApp?.initData;
    if (!initData) {
      showMessage("Please open SmartBiz from its Telegram bot to continue.", "error");
      return;
    }

    const values = new FormData(form);
    const payload = {
      name: String(values.get("name") || "").trim(),
      type: String(values.get("type") || ""),
      currency: String(values.get("currency") || "USD"),
    };
    const phone = String(values.get("phone") || "").trim();
    if (phone) payload.phone = phone;

    button.disabled = true;
    showMessage("Creating your secure workspace…");
    try {
      const response = await fetch("/api/v1/onboarding", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `tma ${initData}`,
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Workspace setup failed.");
      showMessage(`Workspace created: ${result.name}. Your FREE plan is active.`, "success");
      form.reset();
      if (webApp?.HapticFeedback) webApp.HapticFeedback.notificationOccurred("success");
      window.dispatchEvent(new CustomEvent("smartbiz:workspace-created", { detail: result }));
    } catch (error) {
      showMessage(error.message || "Unable to create workspace. Please try again.", "error");
    } finally {
      button.disabled = false;
    }
  });
})();