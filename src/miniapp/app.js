(() => {
  const webApp = window.Telegram?.WebApp;
  const $ = (id) => document.getElementById(id);
  const state = { initData: webApp?.initData || "", businesses: [], business: null, view: "overview" };
  const sections = ["loading", "workspace-picker", "onboarding", "dashboard"];
  if (webApp) { webApp.ready(); webApp.expand(); }

  function show(id) { sections.forEach((key) => $(key).classList.toggle("hidden", key !== id)); }
  function message(text, kind = "") { $("dashboard-message").textContent = text; $("dashboard-message").className = kind; }
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = String(text);
    if (className) el.className = className;
    return el;
  }
  async function api(path, options = {}) {
    if (!state.initData) throw new Error("Open SmartBiz inside Telegram to authenticate.");
    const response = await fetch(path, {
      ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `tma ${state.initData}`, ...(options.headers || {}) },
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(result?.error || `Request failed (${response.status}).`);
    return result;
  }
  function setView(view) {
    state.view = view;
    document.querySelectorAll("nav button").forEach((button) =>
      button.setAttribute("aria-current", button.dataset.view === view ? "page" : "false"));
    renderView().catch((error) => message(error.message, "error"));
  }
  function listPanel(title, records, primary, secondary) {
    const panel = node("section", undefined, "panel");
    panel.append(node("h2", title));
    if (!records.length) panel.append(node("p", "Nothing here yet."));
    records.slice(0, 30).forEach((record) => {
      const item = node("div", undefined, "item");
      item.append(node("strong", primary(record)));
      const detail = secondary(record);
      if (detail) item.append(node("small", detail));
      panel.append(item);
    });
    return panel;
  }
  async function loadBusinesses() {
    show("loading");
    const businesses = await api("/api/v1/me/businesses");
    state.businesses = businesses;
    if (!businesses.length) { show("onboarding"); return; }
    const list = $("workspace-list");
    list.replaceChildren();
    businesses.forEach((business) => {
      const button = node("button", undefined, "workspace-card");
      button.type = "button";
      const info = node("span");
      info.append(node("strong", business.name), node("small", `${business.type.replaceAll("_", " ")} · ${business.role}`));
      const badge = node("span", business.subscription?.planCode || "No plan", "muted");
      button.append(info, badge);
      button.addEventListener("click", () => openBusiness(business));
      list.append(button);
    });
    show("workspace-picker");
  }
  async function openBusiness(business) {
    state.business = business;
    $("business-name-heading").textContent = business.name;
    $("business-meta").textContent = `${business.type.replaceAll("_", " ")} · ${business.currency} · ${business.role}`;
    $("subscription-line").textContent = business.subscription
      ? `Plan: ${business.subscription.planName || business.subscription.planCode} · ${business.subscription.status}`
      : "Subscription not configured";
    show("dashboard");
    setView("overview");
  }
  async function renderView() {
    const root = $("view-content");
    root.replaceChildren();
    message("Loading…");
    const id = encodeURIComponent(state.business.businessId);
    const base = `/api/v1/businesses/${id}`;
    if (state.view === "overview") {
      const [summary, profile] = await Promise.all([api(base + "/dashboard/summary"), api(base + "/profile")]);
      const stats = node("div", undefined, "stats");
      [[summary.productCount, "Active products"], [summary.customerCount, "Customers"],
        [summary.orderCount, "Orders"], [summary.inventoryCount, "Inventory items"],
        [summary.completedOrderCount, "Completed orders"],
        [`${state.business.currency} ${Number(summary.completedSalesTotal).toFixed(2)}`, "Completed sales"],
        [summary.lowStockItems, "Low-stock items"]]
        .forEach(([value, label]) => { const card = node("div", undefined, "stat"); card.append(node("b", value), node("span", label)); stats.append(card); });
      root.append(stats);
      const welcome = node("section", undefined, "panel");
      welcome.append(node("h2", `Welcome to ${profile.name}`), node("p", "Sales total includes completed orders only. Inventory alerts use each item's configured low-stock threshold."));
      root.append(welcome);
    } else if (state.view === "products") {
      const records = await api(base + "/products");
      const form = node("form", undefined, "panel");
      form.dataset.create = "product";
      form.append(node("h2", "Add a product"));
      const fields = [
        ["name", "Product name", "text", true], ["price", "Price", "number", true],
        ["sku", "SKU (optional)", "text", false], ["description", "Description (optional)", "text", false],
      ];
      fields.forEach(([name, label, type, required]) => {
        const caption = node("label", label); caption.htmlFor = "product-" + name;
        const input = node("input"); input.id = "product-" + name; input.name = name; input.type = type;
        if (required) input.required = true;
        if (name === "price") { input.min = "0"; input.step = "0.01"; }
        form.append(caption, input);
      });
      const statusLabel = node("label", "Availability"); statusLabel.htmlFor = "product-status";
      const status = node("select"); status.id = "product-status"; status.name = "status";
      [["DRAFT","Draft"],["ACTIVE","Active"]].forEach(([value,label]) => { const option=node("option",label); option.value=value; status.append(option); });
      form.append(statusLabel,status);
      const submit = node("button", "Save product", "primary"); submit.type = "submit"; form.append(submit);
      root.append(form, listPanel("Products", records, (x) => x.name, (x) => `${state.business.currency} ${x.price} · ${x.status}`));
    } else if (state.view === "customers") {
      const records = await api(base + "/customers");
      const form = node("form", undefined, "panel");
      form.dataset.create = "customer";
      form.append(node("h2", "Add a customer"));
      [["displayName","Customer name","text"],["phone","Phone","tel"],["email","Email","email"]].forEach(([name,label,type]) => {
        const caption = node("label", label); caption.htmlFor = "customer-" + name;
        const input = node("input"); input.id = "customer-" + name; input.name = name; input.type = type;
        if (name === "displayName") input.required = true;
        form.append(caption,input);
      });
      const submit = node("button", "Save customer", "primary"); submit.type = "submit"; form.append(submit);
      root.append(form, listPanel("Customers", records, (x) => x.displayName || [x.firstName, x.lastName].filter(Boolean).join(" ") || "Unnamed customer", (x) => x.phone || x.email || ""));
    } else if (state.view === "orders") {
      const [records, products, customers] = await Promise.all([api(base + "/orders"), api(base + "/products?status=ACTIVE"), api(base + "/customers")]);
      const form = node("form", undefined, "panel"); form.dataset.create = "order";
      form.append(node("h2", "Create an order"));
      const customerLabel = node("label", "Customer (optional)"); customerLabel.htmlFor = "order-customer";
      const customerSelect = node("select"); customerSelect.id = "order-customer"; customerSelect.name = "customerId";
      const none = node("option", "Walk-in customer"); none.value = ""; customerSelect.append(none);
      customers.forEach((customer) => { const option=node("option",customer.displayName || customer.phone || customer.id); option.value=customer.id; customerSelect.append(option); });
      form.append(customerLabel,customerSelect);
      const lines = node("div");
      const addLine = () => {
        const row = node("div", undefined, "item");
        const productLabel = node("label", "Product"); const productSelect = node("select"); productSelect.name = "productId"; productSelect.required = true;
        products.forEach((product) => { const option=node("option", `${product.name} · ${state.business.currency} ${product.price}`); option.value=product.id; productSelect.append(option); });
        const quantityLabel = node("label", "Quantity"); const quantity = node("input"); quantity.name = "quantity"; quantity.type = "number"; quantity.min = "0.001"; quantity.step = "0.001"; quantity.value = "1"; quantity.required = true;
        productLabel.append(productSelect); quantityLabel.append(quantity);
        row.append(productLabel,quantityLabel);
        lines.append(row);
      };
      const addButton = node("button", "+ Add another item", "secondary"); addButton.type = "button"; addButton.addEventListener("click", addLine);
      const submit = node("button", "Create order", "primary"); submit.type = "submit";
      if (!products.length) { form.append(node("p", "Add an active product before creating an order.")); submit.disabled = true; }
      else addLine();
      form.append(lines,addButton,submit);
      const ordersPanel = node("section", undefined, "panel");
      ordersPanel.append(node("h2", "Orders"));
      if (!records.length) ordersPanel.append(node("p", "No orders yet."));
      const transitions = {
        PENDING: ["CONFIRMED", "CANCELED"],
        CONFIRMED: ["PREPARING", "CANCELED"],
        PREPARING: ["READY", "CANCELED"],
        READY: ["COMPLETED", "CANCELED"],
        COMPLETED: [],
        CANCELED: [],
      };
      const canManageOrders = ["OWNER", "ADMIN", "MANAGER"].includes(state.business.role);
      records.forEach((order) => {
        const card = node("article", undefined, "order-card item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", order.orderNumber || order.id, "order-number"));
        heading.append(node("span", order.status, `order-status-badge status-${String(order.status).toLowerCase()}`));
        card.append(heading);
        card.append(node("strong", `${state.business.currency} ${Number(order.total).toFixed(2)}`, "order-total"));
        if (Array.isArray(order.items) && order.items.length) {
          card.append(node("small", order.items.map((item) => `${item.productName} × ${Number(item.quantity)}`).join(" · "), "order-products"));
        }
        const latest = order.statusHistory?.[0];
        if (latest?.createdAt) {
          const actor = latest.changedBy
            ? [latest.changedBy.firstName, latest.changedBy.lastName].filter(Boolean).join(" ") || latest.changedBy.username
            : "";
          card.append(node("small", `Last status update: ${new Date(latest.createdAt).toLocaleString()}${actor ? ` · ${actor}` : ""}`, "order-history"));
        }
        const nextStatuses = transitions[order.status] || [];
        if (canManageOrders && nextStatuses.length) {
          const controls = node("div", undefined, "order-status-controls");
          const select = node("select");
          select.setAttribute("aria-label", `Next status for ${order.orderNumber || order.id}`);
          const placeholder = node("option", "Choose next status…");
          placeholder.value = "";
          placeholder.selected = true;
          select.append(placeholder);
          nextStatuses.forEach((status) => {
            const option = node("option", status.replaceAll("_", " "));
            option.value = status;
            select.append(option);
          });
          const update = node("button", "Update status", "primary order-update-button");
          update.type = "button";
          update.disabled = true;
          select.addEventListener("change", () => { update.disabled = !select.value; });
          update.addEventListener("click", async () => {
            if (!select.value) return;
            update.disabled = true;
            select.disabled = true;
            try {
              await api(`${base}/orders/${encodeURIComponent(order.id)}/status`, {
                method: "PATCH", body: JSON.stringify({ status: select.value }),
              });
              message("Order status updated.", "success");
              await renderView();
            } catch (error) {
              message(error.message, "error");
              select.disabled = false;
              update.disabled = false;
            }
          });
          controls.append(select, update);
          card.append(controls);
        } else if (!canManageOrders) {
          card.append(node("small", "Only owners, admins and managers can change order status."));
        } else {
          card.append(node("small", "This order is closed and cannot be changed."));
        }
        ordersPanel.append(card);
      });
      root.append(form, ordersPanel);
    } else if (state.view === "inventory") {
      const [records, products] = await Promise.all([api(base + "/inventory"), api(base + "/products")]);
      const form = node("form", undefined, "panel"); form.dataset.create = "inventory";
      form.append(node("h2", "Adjust stock"));
      const productLabel = node("label", "Product"); productLabel.htmlFor = "stock-product";
      const productSelect = node("select"); productSelect.id = "stock-product"; productSelect.name = "productId"; productSelect.required = true;
      products.forEach((product) => { const option=node("option",product.name); option.value=product.id; productSelect.append(option); });
      const quantityLabel = node("label", "Quantity change (+ add, − remove)"); quantityLabel.htmlFor = "stock-quantity";
      const quantity = node("input"); quantity.id = "stock-quantity"; quantity.name = "quantityChange"; quantity.type = "number"; quantity.step = "0.001"; quantity.required = true;
      const typeLabel = node("label", "Reason type"); typeLabel.htmlFor = "stock-type";
      const type = node("select"); type.id = "stock-type"; type.name = "type";
      [["OPENING","Opening stock"],["PURCHASE","Purchase"],["ADJUSTMENT","Adjustment"],["RETURN","Return"],["WASTE","Waste"]].forEach(([value,label])=>{const option=node("option",label);option.value=value;type.append(option);});
      const reasonLabel = node("label", "Note (optional)"); reasonLabel.htmlFor = "stock-reason";
      const reason = node("input"); reason.id = "stock-reason"; reason.name = "reason"; reason.type = "text"; reason.maxLength = 500;
      const submit = node("button", "Save stock adjustment", "primary"); submit.type = "submit"; if (!products.length) submit.disabled = true;
      form.append(productLabel,productSelect,quantityLabel,quantity,typeLabel,type,reasonLabel,reason,submit);
      root.append(form, listPanel("Inventory", records, (x) => x.product?.name || x.productName || x.id, (x) => `${x.quantity} ${x.unit || "unit"}`));
    } else if (state.view === "profile") {
      const profile = await api(base + "/profile");
      const panel = node("form", undefined, "panel");
      panel.dataset.create = "profile";
      panel.append(node("h2", "Business profile"));
      const fields = [
        ["name", "Business name", "text", profile.name, true],
        ["phone", "Phone", "tel", profile.phone || "", false],
        ["email", "Email", "email", profile.email || "", false],
        ["address", "Address", "text", profile.address || "", false],
        ["timezone", "Timezone", "text", profile.timezone || "Asia/Phnom_Penh", true],
      ];
      fields.forEach(([name,label,type,value,required]) => {
        const caption=node("label",label); caption.htmlFor="profile-"+name;
        const input=node("input"); input.id="profile-"+name; input.name=name; input.type=type; input.value=value;
        if(required) input.required=true;
        panel.append(caption,input);
      });
      const currencyLabel=node("label","Currency"); currencyLabel.htmlFor="profile-currency";
      const currency=node("select"); currency.id="profile-currency"; currency.name="currency";
      [["USD","USD"],["KHR","KHR"]].forEach(([value,label])=>{const option=node("option",label);option.value=value;option.selected=profile.currency===value;currency.append(option);});
      panel.append(currencyLabel,currency);
      const submit=node("button","Save profile","primary"); submit.type="submit";
      if (!["OWNER","ADMIN"].includes(state.business.role)) { panel.append(node("p","Only business owners and admins can edit this profile.")); submit.disabled=true; }
      panel.append(submit);
      root.append(panel);
    }
    message("");
  }

  $("view-content").addEventListener("submit", async (event) => {
    const form = event.target.closest("form[data-create]");
    if (!form) return;
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const values = new FormData(form);
      let payload = Object.fromEntries([...values.entries()].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value !== ""));
      const id = encodeURIComponent(state.business.businessId);
      let path;
      if (form.dataset.create === "product") path = "products";
      else if (form.dataset.create === "customer") path = "customers";
      else if (form.dataset.create === "profile") {
        path = "profile";
        for (const key of ["phone","email","address"]) if (!(key in payload)) payload[key] = null;
      } else if (form.dataset.create === "order") {
        path = "orders";
        const productIds = values.getAll("productId");
        const quantities = values.getAll("quantity");
        payload = { items: productIds.map((productId, index) => ({ productId, quantity: Number(quantities[index]) })) };
        const customerId = String(values.get("customerId") || "").trim();
        if (customerId) payload.customerId = customerId;
      } else path = "inventory/adjustments";
      if (form.dataset.create === "inventory") payload.quantityChange = Number(payload.quantityChange);
      const method = form.dataset.create === "profile" ? "PATCH" : "POST";
      await api(`/api/v1/businesses/${id}/${path}`, { method, body: JSON.stringify(payload) });
      const labels = { product: "Product saved.", customer: "Customer saved.", profile: "Business profile updated.", order: "Order created.", inventory: "Stock adjustment saved." };
      message(labels[form.dataset.create], "success");
      if (form.dataset.create === "profile") {
        state.business.name = payload.name;
        state.business.currency = payload.currency;
        $("business-name-heading").textContent = payload.name;
        $("business-meta").textContent = `${state.business.type.replaceAll("_", " ")} · ${payload.currency} · ${state.business.role}`;
      }
      await renderView();
    } catch (error) { message(error.message, "error"); }
    finally { submit.disabled = false; }
  });

  $("onboarding-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("submit-button"); button.disabled = true;
    $("message").textContent = "Creating your workspace…";
    try {
      const values = new FormData(event.currentTarget);
      const payload = { name: String(values.get("name") || "").trim(), type: values.get("type"), currency: values.get("currency") };
      const phone = String(values.get("phone") || "").trim(); if (phone) payload.phone = phone;
      await api("/api/v1/onboarding", { method: "POST", body: JSON.stringify(payload) });
      $("message").textContent = "Workspace created. Loading your businesses…";
      await loadBusinesses();
    } catch (error) { $("message").textContent = error.message; $("message").className = "error"; }
    finally { button.disabled = false; }
  });
  $("new-workspace").addEventListener("click", () => show("onboarding"));
  $("back-picker").addEventListener("click", () => state.business ? show("dashboard") : show("workspace-picker"));
  $("switch-workspace").addEventListener("click", loadBusinesses);
  document.querySelectorAll("nav button").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));

  if (!state.initData) {
    show("loading");
    $("loading").textContent = "Please open SmartBiz from your Telegram bot to continue.";
  } else {
    loadBusinesses().catch((error) => { show("loading"); $("loading").textContent = error.message; });
  }
})();