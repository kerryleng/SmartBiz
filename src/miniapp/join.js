(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.querySelector("main[data-store-slug]");
  if (!root) return;

  const slug = root.dataset.storeSlug;
  const startForm = $("registration-start-form");
  const verifyForm = $("registration-verify-form");
  const successPanel = $("registration-success");
  const message = $("join-message");
  const phoneInput = $("member-phone");
  const nameInput = $("member-name");
  let challengeToken = "";

  function setMessage(text, kind = "") {
    message.textContent = text;
    message.className = kind;
  }

  async function postJson(path, payload) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        phone_verification_unavailable: "SMS phone verification is not configured yet. Please contact the store to join.",
        too_many_verification_requests: "Too many code requests. Please try again later.",
        verification_delivery_failed: "We could not send the SMS code. Check the number and try again.",
        invalid_verification_code: "That code is not correct. Check the message and try again.",
        verification_challenge_invalid_or_expired: "This verification has expired. Please request a new code.",
        too_many_verification_attempts: "Too many incorrect attempts. Please request a new code.",
        duplicate_customer_phone_contact_store: "This phone number matches multiple customer records. Please contact the store for help.",
      };
      throw new Error(messages[result.error] || "We could not complete registration. Please try again.");
    }
    return result;
  }

  if (startForm) {
    startForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!startForm.reportValidity()) return;
      const button = startForm.querySelector('button[type="submit"]');
      button.disabled = true;
      setMessage("Sending your verification code…");
      try {
        const result = await postJson(
          "/api/v1/public/stores/" + encodeURIComponent(slug) + "/registration/start",
          { phone: phoneInput.value.trim() }
        );
        challengeToken = result.challengeToken;
        startForm.hidden = true;
        verifyForm.hidden = false;
        $("member-code").focus();
        setMessage("Verification code sent. It expires in 10 minutes.", "success");
      } catch (error) {
        setMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  if (verifyForm) {
    verifyForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!verifyForm.reportValidity()) return;
      const button = verifyForm.querySelector('button[type="submit"]');
      button.disabled = true;
      setMessage("Verifying your phone and creating your card…");
      try {
        const result = await postJson(
          "/api/v1/public/stores/" + encodeURIComponent(slug) + "/registration/verify",
          {
            phone: phoneInput.value.trim(),
            challengeToken,
            code: $("member-code").value.trim(),
            displayName: nameInput.value.trim(),
            marketingOptIn: $("member-marketing-opt-in").checked,
          }
        );
        verifyForm.hidden = true;
        successPanel.hidden = false;
        const cardLink = $("membership-card-link");
        cardLink.href = result.cardUrl;
        cardLink.textContent = "Open my membership card";
        $("membership-number").textContent = "Membership number: " + result.memberNumber;
        setMessage("Your phone is verified and your membership is active.", "success");
      } catch (error) {
        setMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  const changePhone = $("change-phone");
  if (changePhone) {
    changePhone.addEventListener("click", () => {
      challengeToken = "";
      $("member-code").value = "";
      verifyForm.hidden = true;
      startForm.hidden = false;
      setMessage("");
    });
  }
})();