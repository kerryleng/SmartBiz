(() => {
  const form = document.getElementById("pilot-form");
  const button = document.getElementById("submit");
  const result = document.getElementById("result");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    result.className = "";
    result.textContent = "Submitting your request…";
    try {
      const values = new FormData(form);
      const payload = Object.fromEntries(values.entries());
      payload.contactConsent = values.get("contactConsent") === "on";
      const response = await fetch("/api/v1/public/pilot-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not submit your request.");
      form.reset();
      result.className = "success";
      result.textContent = "Thank you. Your pilot request has been received. Reference: " + (data.reference || "submitted");
    } catch (error) {
      result.className = "error";
      result.textContent = error.message === "too_many_requests"
        ? "Too many attempts. Please try again later."
        : "We could not submit your request. Please check the details and try again.";
    } finally { button.disabled = false; }
  });
})();