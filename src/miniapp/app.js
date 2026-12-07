(() => {
  const webApp = window.Telegram?.WebApp;
  const $ = (id) => document.getElementById(id);
  const state = { initData: webApp?.initData || "", businesses: [], business: null, view: "overview", editingProductId: null, language: "km", listFilters: {} };
  const translations = {
    "Your Telegram session has expired. Reopen SmartBiz from Telegram to continue.":"សម័យប្រើប្រាស់ Telegram របស់អ្នកបានផុតកំណត់។ សូមបើក SmartBiz ឡើងវិញតាម Telegram ដើម្បីបន្ត។",
    "Close and reopen SmartBiz":"បិទ ហើយបើក SmartBiz ឡើងវិញ",
    "Please close this page and reopen SmartBiz from your Telegram bot.":"សូមបិទទំព័រនេះ ហើយបើក SmartBiz ឡើងវិញពី Telegram Bot របស់អ្នក។",
    "Overview":"ទិដ្ឋភាពទូទៅ","Orders":"ការបញ្ជាទិញ","Payments":"ការទូទាត់","Appointments":"ការណាត់ជួប",
    "Catalog":"កាតាឡុក","Inventory":"សារពើភ័ណ្ឌ","Customer list":"បញ្ជីអតិថិជន","Segments & activity":"ក្រុមអតិថិជន និងសកម្មភាព",
    "Loyalty":"សមាជិកភាព និងរង្វាន់","Campaigns":"យុទ្ធនាការផ្សព្វផ្សាយ","Retention":"ការរក្សាអតិថិជន","Analytics":"ការវិភាគ",
    "Billing & plans":"វិក្កយបត្រ និងគម្រោង","Business profile":"ព័ត៌មានអាជីវកម្ម","Online store":"ហាងអនឡាញ",
    "Booking availability":"ម៉ោងទទួលការកក់","Smart Reports":"របាយការណ៍ឆ្លាតវៃ","Smart Alerts":"ការជូនដំណឹងឆ្លាតវៃ",
    "Notifications":"ការជូនដំណឹង","Settings":"ការកំណត់","Switch":"ប្តូរអាជីវកម្ម","Home":"ទំព័រដើម",
    "Sales":"ការលក់","Customers":"អតិថិជន","Growth":"កំណើន","Intelligence":"ព័ត៌មានឆ្លាតវៃ",
    "Calendar":"ប្រតិទិន","Clients":"អតិថិជន","Services":"សេវាកម្ម","Menu":"មុខម្ហូប",
    "Menu items":"មុខម្ហូប","Products":"ផលិតផល","Add product":"បន្ថែមផលិតផល","Add service":"បន្ថែមសេវាកម្ម",
    "Add menu item":"បន្ថែមមុខម្ហូប","Add item":"បន្ថែមធាតុ","Nothing here yet.":"មិនទាន់មានទិន្នន័យនៅឡើយទេ។",
    "Loading…":"កំពុងផ្ទុក…","Loading analytics…":"កំពុងផ្ទុកការវិភាគ…","Analysing business activity…":"កំពុងវិភាគសកម្មភាពអាជីវកម្ម…",
    "Last 7 days":"៧ ថ្ងៃចុងក្រោយ","Last 30 days":"៣០ ថ្ងៃចុងក្រោយ","Last 90 days":"៩០ ថ្ងៃចុងក្រោយ",
    "Reporting period":"រយៈពេលរបាយការណ៍","Recommended next actions":"សកម្មភាពដែលណែនាំបន្ទាប់",
    "Top-selling products":"ផលិតផលលក់ដាច់ជាងគេ","Booking performance":"លទ្ធផលការកក់",
    "Booking availability":"ម៉ោងទទួលការកក់","Save weekly hours":"រក្សាទុកម៉ោងប្រចាំសប្តាហ៍",
    "Save alert preferences":"រក្សាទុកការកំណត់ការជូនដំណឹង","Enable Smart Alerts":"បើកការជូនដំណឹងឆ្លាតវៃ",
    "In-app notifications":"ការជូនដំណឹងក្នុងកម្មវិធី","Telegram notifications":"ការជូនដំណឹងតាម Telegram",
    "Notification language":"ភាសាការជូនដំណឹង","Quiet hours":"ម៉ោងស្ងាត់","Event preferences":"ការកំណត់ព្រឹត្តិការណ៍",
    "New order":"ការបញ្ជាទិញថ្មី","Order status updated":"បានធ្វើបច្ចុប្បន្នភាពស្ថានភាពការបញ្ជាទិញ",
    "Order cancelled":"ការបញ្ជាទិញត្រូវបានលុបចោល","Payment confirmed":"បានបញ្ជាក់ការទូទាត់",
    "New customer":"អតិថិជនថ្មី","Low stock":"ស្តុកជិតអស់","New booking":"ការកក់ថ្មី",
    "Booking status updated":"បានធ្វើបច្ចុប្បន្នភាពស្ថានភាពការកក់","Booking cancelled":"ការកក់ត្រូវបានលុបចោល",
    "Send test Telegram notification":"ផ្ញើសារសាកល្បងតាម Telegram","Notification center":"មជ្ឈមណ្ឌលការជូនដំណឹង",
    "You are all caught up. New orders, bookings and business updates will appear here.":"អ្នកបានមើលព័ត៌មានថ្មីៗទាំងអស់ហើយ។ ការបញ្ជាទិញ ការកក់ និងព័ត៌មានអាជីវកម្មថ្មីៗនឹងបង្ហាញនៅទីនេះ។",
    "Mark as read":"សម្គាល់ថាបានអាន","Save":"រក្សាទុក","Cancel":"បោះបង់","Back":"ត្រឡប់ក្រោយ",
    "Create your workspace":"បង្កើតកន្លែងធ្វើការអាជីវកម្ម","Business name":"ឈ្មោះអាជីវកម្ម",
    "Business type":"ប្រភេទអាជីវកម្ម","Phone (optional)":"លេខទូរស័ព្ទ (មិនចាំបាច់)",
    "Default currency":"រូបិយប័ណ្ណលំនាំដើម","Create free workspace":"បង្កើតគណនីអាជីវកម្មឥតគិតថ្លៃ",
    "Select a business":"ជ្រើសរើសអាជីវកម្ម","Create another business":"បង្កើតអាជីវកម្មមួយទៀត",
    "Restaurant or cafe":"ភោជនីយដ្ឋាន ឬហាងកាហ្វេ","Online seller":"អ្នកលក់អនឡាញ",
    "Healthcare clinic":"គ្លីនិកសុខភាព","Service business":"អាជីវកម្មសេវាកម្ម","Other business":"អាជីវកម្មផ្សេងៗ",
    "Start with the basics. You can add products, customers and staff after creating your workspace.":"ចាប់ផ្តើមជាមួយព័ត៌មានមូលដ្ឋាន។ អ្នកអាចបន្ថែមផលិតផល អតិថិជន និងបុគ្គលិកបន្ទាប់ពីបង្កើតគណនីអាជីវកម្ម។",
    "CURRENT BUSINESS":"អាជីវកម្មបច្ចុប្បន្ន","Business workspace":"កន្លែងគ្រប់គ្រងអាជីវកម្ម",
    "Manage your business operations securely from Telegram.":"គ្រប់គ្រងប្រតិបត្តិការអាជីវកម្មរបស់អ្នកដោយសុវត្ថិភាពតាម Telegram។",
    "Connecting securely to SmartBiz…":"កំពុងភ្ជាប់ទៅ SmartBiz ដោយសុវត្ថិភាព…",
    "Language":"ភាសា","Khmer":"ខ្មែរ","English":"អង់គ្លេស","Client list":"បញ្ជីអតិថិជន",
    "Client insights":"ព័ត៌មានអតិថិជន","Revenue & retention analytics":"ការវិភាគចំណូល និងការរក្សាអតិថិជន",
    "Completed-order revenue":"ចំណូលពីការបញ្ជាទិញដែលបានបញ្ចប់","Customer retention":"ការរក្សាអតិថិជន",
    "Campaign performance":"លទ្ធផលយុទ្ធនាការ","Loyalty engagement":"ការចូលរួមកម្មវិធីសមាជិកភាព",
    "Completed revenue":"ចំណូលដែលបានបញ្ចប់","New customers":"អតិថិជនថ្មី","Bookings in period":"ការកក់ក្នុងរយៈពេលនេះ",
    "Awaiting confirmation":"រង់ចាំការបញ្ជាក់","Completed appointments":"ការណាត់ជួបដែលបានបញ្ចប់",
    "Upcoming bookings":"ការកក់នាពេលខាងមុខ","Most requested services":"សេវាកម្មដែលមានអ្នកស្នើច្រើន",
    "Peak booking patterns":"ពេលវេលាកក់ដែលមានតម្រូវការខ្ពស់","Smart AI recommendations":"ការណែនាំឆ្លាតវៃ",
    "Start with the basics.":"ចាប់ផ្តើមពីព័ត៌មានមូលដ្ឋាន។",
    "Please open SmartBiz from your Telegram bot to continue.":"សូមបើក SmartBiz តាមរយៈ Telegram bot របស់អ្នក ដើម្បីបន្ត។",
    "Creating your workspace…":"កំពុងបង្កើតកន្លែងគ្រប់គ្រងអាជីវកម្ម…",
    "Workspace created. Loading your businesses…":"បានបង្កើតកន្លែងគ្រប់គ្រងរួចរាល់។ កំពុងផ្ទុកអាជីវកម្មរបស់អ្នក…",
    "SERVICE OPERATIONS":"ប្រតិបត្តិការសេវាកម្ម",
    "Booking calendar":"ប្រតិទិនការកក់",
    "Review and manage customer appointments.":"ពិនិត្យ និងគ្រប់គ្រងការណាត់ជួបរបស់អតិថិជន។",
    "Set availability":"កំណត់ម៉ោងទទួលការកក់",
    "Customer booking page":"ទំព័រកក់សម្រាប់អតិថិជន",
    "Booking demand insights":"ការយល់ដឹងអំពីតម្រូវការកក់",
    "Understand demand, repeat visits and appointment patterns from recorded bookings.":"ស្វែងយល់ពីតម្រូវការ ការមកប្រើសេវាម្តងទៀត និងលំនាំនៃការណាត់ជួប តាមរយៈទិន្នន័យការកក់។",
    "Booking intelligence reporting period":"រយៈពេលរបាយការណ៍ការកក់",
    "Repeat booking rate":"អត្រាការកក់ម្តងទៀត",
    "Cancellation rate":"អត្រាលុបចោល",
    "No-show rate":"អត្រាមិនមកតាមការណាត់",
    "Upcoming · next 7 days":"ការកក់នាពេលខាងមុខ · ៧ ថ្ងៃបន្ទាប់",
    "No previous-period baseline is available yet.":"មិនទាន់មានទិន្នន័យរយៈពេលមុនសម្រាប់ប្រៀបធៀបទេ។",
    "Service demand will appear after customers submit bookings.":"តម្រូវការសេវាកម្មនឹងបង្ហាញនៅពេលអតិថិជនចាប់ផ្តើមធ្វើការកក់។",
    "Peak booking patterns":"លំនាំពេលវេលាកក់ដែលមានតម្រូវការខ្ពស់",
    "Day patterns need more booking data.":"ត្រូវការទិន្នន័យការកក់បន្ថែម ដើម្បីបង្ហាញលំនាំតាមថ្ងៃ។",
    "Hour patterns need more booking data.":"ត្រូវការទិន្នន័យការកក់បន្ថែម ដើម្បីបង្ហាញលំនាំតាមម៉ោង។",
    "Smart AI recommendations":"ការណែនាំឆ្លាតវៃពី Smart AI",
    "Keep recording booking outcomes to unlock more recommendations.":"បន្តកត់ត្រាលទ្ធផលការកក់ ដើម្បីទទួលបានការណែនាំបន្ថែម។",
    "Updating booking insights…":"កំពុងធ្វើបច្ចុប្បន្នភាពការយល់ដឹងអំពីការកក់…",
    "Select a business":"ជ្រើសរើសអាជីវកម្ម","Back":"ត្រឡប់ក្រោយ","Create another business":"បង្កើតអាជីវកម្មមួយទៀត"
  };
  const t = (value) => state.language === "km" && typeof value === "string"
    ? (translations[value] || value) : value;
  const sections = ["loading", "workspace-picker", "onboarding", "dashboard"];
  const navigationSections = {
    home: [{ view: "overview", label: "Overview" }],
    manage: [
      { view: "orders", label: "Orders" }, { view: "payments", label: "Payments" },
      { view: "bookings", label: "Appointments" }, { view: "products", label: "Catalog" },
      { view: "inventory", label: "Inventory" }, { view: "marketing", label: "Campaigns" },
      { view: "retention", label: "Retention" }, { view: "analytics", label: "Analytics" },
    ],
    customers: [{ view: "customers", label: "Customer list" }, { view: "crm", label: "Segments & activity" }, { view: "loyalty", label: "Loyalty" }],
    more: [
      { view: "smart-reports", label: "Smart Reports" }, { view: "smart-alerts", label: "Smart Alerts" },
      { view: "notifications", label: "Notifications" }, { view: "billing", label: "Billing & plans" },
      { view: "profile", label: "Business profile" }, { view: "online-store", label: "Online store" },
      { view: "availability", label: "Booking availability" },
    ],
  };
  const defaultViews = { home: "overview", manage: "orders", customers: "customers", more: "smart-reports" };
  const viewGroups = Object.fromEntries(Object.entries(navigationSections).flatMap(([group, items]) =>
    items.map((item) => [item.view, group])));
  if (webApp) { webApp.ready(); webApp.expand(); }

  function show(id) { sections.forEach((key) => $(key).classList.toggle("hidden", key !== id)); }
  function message(text, kind = "") {
    const target = $("dashboard-message");
    target.replaceChildren();
    target.className = kind;
    const addAction = (label, action, style = "secondary") => {
      const button = node("button", label, style);
      button.type = "button";
      button.addEventListener("click", action);
      target.append(document.createTextNode(" "), button);
    };
    if (text === "telegram_session_expired") {
      target.textContent = t("Your Telegram session has expired. Reopen SmartBiz from Telegram to continue.");
      addAction("Close and reopen SmartBiz", () => {
        if (webApp?.close) webApp.close();
        else target.textContent = t("Please close this page and reopen SmartBiz from your Telegram bot.");
      });
      return;
    }
    if (text === "feature_not_in_plan" || text === "subscription_inactive") {
      target.textContent = t(text === "feature_not_in_plan"
        ? "This feature is included in a higher SmartBiz plan."
        : "Your SmartBiz subscription needs attention.");
      addAction("View plans and upgrade", () => setView("billing"), "primary");
      return;
    }
    if (text === "business_access_denied" || text === "membership_admin_only") {
      target.textContent = t("You do not have permission to access this action. Ask the business owner to review your role.");
      return;
    }
    if (text === "network_unavailable" || text === "service_unavailable" || text === "plan_configuration_error") {
      target.textContent = t("SmartBiz is temporarily unavailable. Check your connection and try again.");
      addAction("Retry", () => setView(state.view));
      return;
    }
    target.textContent = t(text);
    if (kind === "error") addAction("Retry", () => setView(state.view));
  }
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = String(t(String(text)));
    if (className) el.className = className;
    return el;
  }
  async function api(path, options = {}) {
    if (!state.initData) throw new Error("telegram_session_expired");
    let response;
    try {
      response = await fetch(path, {
        ...options,
        headers: { ...(options.body ? { "Content-Type": "application/json" } : {}),
          Authorization: `tma ${state.initData}`, ...(options.headers || {}) },
      });
    } catch {
      throw new Error("network_unavailable");
    }
    let result = null;
    try { result = response.status === 204 ? null : await response.json(); }
    catch { if (!response.ok) throw new Error("service_unavailable"); }
    if (response.status === 401) throw new Error("telegram_session_expired");
    if (response.status === 402) throw new Error(result?.error || "subscription_inactive");
    if (response.status === 403) throw new Error(result?.error || "business_access_denied");
    if (response.status >= 500) throw new Error("service_unavailable");
    if (!response.ok) throw new Error(result?.error || "request_failed");
    return result;
  }
  function catalogLabels() {
    const type = state.business?.type || "OTHER";
    if (type === "RESTAURANT") return { primary: "Menu", plural: "Menu items", singular: "menu item", add: "Add menu item", section: "Menu items" };
    if (type === "CLINIC" || type === "SERVICE") return { primary: "Services", plural: "Services", singular: "service", add: "Add service", section: "Services" };
    if (type === "ONLINE_SELLER") return { primary: "Shop", plural: "Products", singular: "product", add: "Add product", section: "Products" };
    return { primary: "Catalog", plural: "Catalog", singular: "item", add: "Add item", section: "Catalog items" };
  }

  function renderNavigation(group, view) {
    document.querySelectorAll("#primary-nav [data-group]").forEach((button) =>
      button.setAttribute("aria-current", button.dataset.group === group ? "page" : "false"));
    $("settings-nav").setAttribute("aria-current", group === "settings" ? "page" : "false");
    const sectionNav = $("section-nav");
    sectionNav.replaceChildren();
    const serviceBusiness = ["SERVICE", "CLINIC"].includes(state.business?.type);
    const items = (navigationSections[group] || navigationSections.home).filter((item) => {
      if (serviceBusiness) {
        if (["orders", "payments", "inventory"].includes(item.view)) return false;
        if (["bookings", "availability"].includes(item.view)) return true;
      } else {
        if (["bookings", "availability"].includes(item.view)) return false;
        if (item.view === "inventory") return true;
      }
      return true;
    });
    const homeButton = document.querySelector('#primary-nav [data-group="home"]');
    const manageButton = document.querySelector('#primary-nav [data-group="manage"]');
    const customersButton = document.querySelector('#primary-nav [data-group="customers"]');
    const moreButton = document.querySelector('#primary-nav [data-group="more"]');
    if (homeButton) homeButton.textContent = t("Home");
    if (manageButton) manageButton.textContent = t("Manage");
    if (customersButton) customersButton.textContent = t("Customers");
    if (moreButton) moreButton.textContent = t("More");
    sectionNav.hidden = items.length <= 1;
    items.forEach((item) => {
      const label = item.view === "products" ? t(catalogLabels().plural)
        : serviceBusiness && item.view === "customers" ? t("Client list")
        : serviceBusiness && item.view === "crm" ? t("Client insights")
        : t(item.label);
      const button = node("button", label, "secondary");
      button.type = "button";
      button.setAttribute("aria-current", item.view === view ? "page" : "false");
      button.addEventListener("click", () => setView(item.view));
      sectionNav.append(button);
    });
  }
  function setView(view) {
    const serviceBusiness = ["SERVICE", "CLINIC"].includes(state.business?.type);
    if (view === "inventory" && serviceBusiness) view = "overview";
    if (serviceBusiness && ["orders", "payments"].includes(view)) view = "bookings";
    state.view = view;
    const group = viewGroups[view] || "home";
    state.navGroup = group;
    renderNavigation(group, view);
    renderView().catch((error) => message(error.message === "unauthorized" ? "telegram_session_expired" : error.message, "error"));
  }
  function listQuery(kind) {
    const values = state.listFilters[kind] || {};
    const params = new URLSearchParams({ limit: "20", offset: String(values.offset || 0) });
    if (values.search) params.set("search", values.search);
    if (values.status) params.set("status", values.status);
    if (values.from) params.set("from", new Date(values.from + "T00:00:00").toISOString());
    if (values.to) params.set("to", new Date(values.to + "T23:59:59.999").toISOString());
    return params.toString();
  }
  function listControls(kind, options = {}) {
    const values = state.listFilters[kind] || {};
    const form = node("form", undefined, "list-controls");
    const search = node("input"); search.type = "search"; search.name = "search";
    search.placeholder = options.searchPlaceholder || "Search..."; search.value = values.search || "";
    form.append(search);
    if (options.statuses) {
      const status = node("select"); status.name = "status";
      const all = node("option", "All statuses"); all.value = ""; status.append(all);
      options.statuses.forEach(([value, label]) => { const option = node("option", label); option.value = value; status.append(option); });
      status.value = values.status || ""; form.append(status);
    }
    if (options.dates) {
      form.append(node("strong", "Custom date range"));
      const from = node("input"); from.type = "date"; from.name = "from"; from.value = values.from || "";
      const to = node("input"); to.type = "date"; to.name = "to"; to.value = values.to || "";
      from.setAttribute("aria-label", "From date"); to.setAttribute("aria-label", "To date");
      const dateRow = node("div", undefined, "list-date-range"); dateRow.append(from, to); form.append(dateRow);
      const presets = node("div", undefined, "list-date-presets");
      [["Today",0],["Yesterday",1],["7 days",7],["30 days",30]].forEach(([label, days]) => {
        const button = node("button", label, "chip"); button.type = "button";
        button.addEventListener("click", () => {
          const end = new Date(), start = new Date();
          if (days === 1) { end.setDate(end.getDate()-1); start.setDate(start.getDate()-1); }
          else if (days > 1) start.setDate(start.getDate()-(days-1));
          const iso = (date) => { const local = new Date(date.getTime()-date.getTimezoneOffset()*60000); return local.toISOString().slice(0,10); };
          from.value = iso(start); to.value = iso(end);
        }); presets.append(button);
      });
      const clearDates = node("button", "Clear dates", "chip"); clearDates.type = "button";
      clearDates.addEventListener("click", () => { from.value = ""; to.value = ""; });
      presets.append(clearDates); form.append(presets);
    }
    const actions = node("div", undefined, "list-control-actions");
    const apply = node("button", "Apply filters", "primary"); apply.type = "submit";
    const reset = node("button", "Clear", "secondary"); reset.type = "button";
    reset.addEventListener("click", () => { state.listFilters[kind] = {}; renderView().catch((error) => message(error.message, "error")); });
    actions.append(apply, reset); form.append(actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault(); const data = new FormData(form);
      state.listFilters[kind] = { search: String(data.get("search") || "").trim(), status: String(data.get("status") || ""), from: String(data.get("from") || ""), to: String(data.get("to") || ""), offset: 0 };
      renderView().catch((error) => message(error.message, "error"));
    });
    return form;
  }
  function listPager(kind, count) {
    const values = state.listFilters[kind] || {}, offset = values.offset || 0;
    const row = node("div", undefined, "list-pager");
    row.append(node("small", `Showing ${offset + 1}–${offset + count}`, "muted"));
    const previous = node("button", "Previous", "secondary"); previous.type = "button"; previous.disabled = offset === 0;
    previous.addEventListener("click", () => { state.listFilters[kind] = { ...values, offset: Math.max(0, offset - 20) }; renderView().catch((error) => message(error.message, "error")); });
    const next = node("button", "Next", "secondary"); next.type = "button"; next.disabled = count < 20;
    next.addEventListener("click", () => { state.listFilters[kind] = { ...values, offset: offset + 20 }; renderView().catch((error) => message(error.message, "error")); });
    row.append(previous, next); return row;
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

  function addPlusAction(panel, form, label, options = {}) {
    const openOnLoad = options.open === true;
    let headingRow = Array.from(panel.children).find((child) => child.classList?.contains("panel-heading-row"));
    if (!headingRow) {
      const heading = Array.from(panel.children).find((child) => child.tagName === "H2");
      if (!heading) throw new Error("A create action requires a panel heading.");
      headingRow = node("div", undefined, "panel-heading-row");
      heading.replaceWith(headingRow);
      headingRow.append(heading);
    }
    let actions = Array.from(headingRow.children).find((child) => child.classList?.contains("panel-heading-actions"));
    if (!actions) {
      actions = node("div", undefined, "panel-heading-actions");
      headingRow.append(actions);
    }
    const toggle = node("button", openOnLoad ? "×" : "+", "icon-button");
    toggle.type = "button";
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("aria-expanded", String(openOnLoad));
    actions.append(toggle);

    if (form.parentElement !== panel) {
      const inlineForms = Array.from(panel.children).filter((child) => child.classList?.contains("inline-create-form"));
      const lastInlineForm = inlineForms[inlineForms.length - 1];
      panel.insertBefore(form, lastInlineForm ? lastInlineForm.nextSibling : headingRow.nextSibling);
    }
    form.classList.remove("panel");
    form.classList.add("inline-create-form");
    form.hidden = !openOnLoad;
    toggle.addEventListener("click", () => {
      const open = form.hidden;
      form.hidden = !open;      toggle.textContent = open ? "×" : "+";
      toggle.setAttribute("aria-expanded", String(open));
      if (open) form.querySelector("input:not([type='hidden']), select, textarea")?.focus({ preventScroll: true });
    });
    return toggle;
  }

  function addStandalonePlusAction(form, label) {
    const heading = Array.from(form.children).find((child) => child.tagName === "H2");
    const headingRow = node("div", undefined, "panel-heading-row");
    if (heading) headingRow.append(heading);
    const actions = node("div", undefined, "panel-heading-actions");
    const toggle = node("button", "+", "icon-button");
    toggle.type = "button";
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("aria-expanded", "false");
    actions.append(toggle);
    headingRow.append(actions);
    const content = node("div", undefined, "collapsible-form-content");
    Array.from(form.children).filter((child) => child !== heading).forEach((child) => content.append(child));
    form.replaceChildren(headingRow, content);
    content.hidden = true;
    form.classList.add("collapsible-settings-form");
    toggle.addEventListener("click", () => {
      const open = content.hidden;
      content.hidden = !open;
      toggle.textContent = open ? "×" : "+";
      toggle.setAttribute("aria-expanded", String(open));
      if (open) content.querySelector("input:not([type='hidden']), select, textarea")?.focus({ preventScroll: true });
    });
  }
  function applyLanguage() {
    document.documentElement.lang = state.language;
    document.documentElement.dir = "ltr";
    document.body.classList.toggle("language-km", state.language === "km");
    const selector = $("language-selector");
    if (selector) selector.value = state.language;
    const headerTitle = document.querySelector("header h1");
    const headerDescription = document.querySelector("header p");
    if (headerTitle) headerTitle.textContent = t("Business workspace");
    if (headerDescription) headerDescription.textContent = t("Manage your business operations securely from Telegram.");
    const loading = $("loading");
    if (loading) loading.textContent = t("Connecting securely to SmartBiz…");
    const onboardingCopy = {
      "workspace-picker h2": "Select a business", "onboarding h2": "Create your workspace",
      "onboarding .muted": "Start with the basics. You can add products, customers and staff after creating your workspace.",
      "back-picker": "Back", "submit-button": "Create free workspace",
      "new-workspace": "+ Create another business"
    };
    Object.entries(onboardingCopy).forEach(([selector, value]) => {
      const element = document.querySelector(selector.startsWith("#") ? selector : "#" + selector);
      if (element) element.textContent = t(value);
    });
    const labels = { "business-name":"Business name", "business-type":"Business type", "business-phone":"Phone (optional)", "business-currency":"Default currency" };
    Object.entries(labels).forEach(([id, value]) => { const label = document.querySelector(`label[for="${id}"]`); if (label) label.textContent = t(value); });
    renderNavigation(state.navGroup || "home", state.view);
  }

  async function changeLanguage(language) {
    if (!["km", "en"].includes(language)) return;
    state.language = language;
    applyLanguage();
    try {
      await api("/api/v1/me/preferences", {
        method: "PUT", body: JSON.stringify({ language }),
      });
      if (state.business) await renderView();
      else await loadBusinesses();
    } catch (error) {
      message(error.message, "error");
    }
  }

  async function loadBusinesses() {
    show("loading");
    try {
      const preferences = await api("/api/v1/me/preferences");
      state.language = preferences.language === "en" ? "en" : "km";
      applyLanguage();
    } catch { state.language = "km"; applyLanguage(); }
    const businesses = await api("/api/v1/me/businesses");
    state.businesses = businesses;
    if (!businesses.length) { show("onboarding"); return; }
    if (businesses.length === 1) { await openBusiness(businesses[0]); return; }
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

    if (state.view === "overview" && ["SERVICE", "CLINIC"].includes(state.business.type)) {
      const [profile, availability, initialBookingIntelligence] = await Promise.all([
        api(base + "/profile"),
        api(base + "/booking-availability"),
        api(base + "/dashboard/booking-intelligence?days=30"),
      ]);
      const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const plusDays = (value, count) => {
        const [year, month, day] = value.split("-").map(Number);
        return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
      };
      const mondayOf = (value) => {
        const [year, month, day] = value.split("-").map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        return plusDays(value, -((date.getUTCDay() + 6) % 7));
      };
      let selectedDate = today;
      const panel = node("section", undefined, "panel booking-calendar-shell");
      const header = node("div", undefined, "booking-calendar-header");
      const title = node("div");
      title.append(node("span", "SERVICE OPERATIONS", "muted"));
      title.append(node("h2", "Booking calendar"));
      title.append(node("p", profile.name + " · Review and manage customer appointments."));
      const actions = node("div", undefined, "booking-actions");
      const hoursButton = node("button", "Set availability", "secondary");
      hoursButton.type = "button"; hoursButton.addEventListener("click", () => setView("availability"));
      const publicPageButton = node("button", "Customer booking page", "secondary");
      publicPageButton.type = "button";
      publicPageButton.addEventListener("click", () => window.open(
        window.location.origin + "/s/" + encodeURIComponent(profile.slug) + "#booking", "_blank", "noopener"));
      actions.append(hoursButton, publicPageButton); header.append(title, actions); panel.append(header);
      const stats = node("div", undefined, "home-kpis");
      const totalStat = node("div", undefined, "stat");
      const pendingStat = node("div", undefined, "stat");
      const daysStat = node("div", undefined, "stat");
      stats.append(totalStat, pendingStat, daysStat);
      const weekStrip = node("div", undefined, "booking-day-strip");
      const bookingList = node("div", undefined, "booking-list");
      panel.append(weekStrip, bookingList);
      root.append(stats, panel);


      const insightsPanel = node("section", undefined, "panel booking-intelligence-panel");
      const insightsHeader = node("div", undefined, "booking-intelligence-header");
      const insightsHeading = node("div");
      insightsHeading.append(node("span", "SMART AI FOR SERVICE GROWTH", "booking-intelligence-kicker"));
      insightsHeading.append(node("h2", "Booking demand insights"));
      insightsHeading.append(node("p", "Understand demand, repeat visits and appointment patterns from recorded bookings."));
      const insightsPeriod = node("select");
      insightsPeriod.setAttribute("aria-label", "Booking intelligence reporting period");
      [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].forEach(([value, label]) => {
        const option = node("option", label); option.value = String(value); insightsPeriod.append(option);
      });
      insightsPeriod.value = "30";
      insightsHeader.append(insightsHeading, insightsPeriod);
      const insightsContent = node("div");
      insightsPanel.append(insightsHeader, insightsContent);
      root.append(stats, panel, insightsPanel);

      const insightPercent = (value) => Number(value || 0).toFixed(1) + "%";
      function renderBookingIntelligence(data) {
        insightsContent.replaceChildren();
        const metrics = node("div", undefined, "booking-intelligence-kpis");
        [
          [data.bookings.total, "Bookings · " + data.periodDays + " days"],
          [data.bookings.completed, "Completed appointments"],
          [insightPercent(data.customers.repeatBookingRate), "Repeat booking rate"],
          [data.upcomingNext7Days, "Upcoming · next 7 days"],
          [insightPercent(data.rates.cancellationRate), "Cancellation rate"],
          [insightPercent(data.rates.noShowRate), "No-show rate"],
        ].forEach(([value, label]) => {
          const card = node("div", undefined, "stat booking-intelligence-stat");
          card.append(node("b", value), node("span", label));
          metrics.append(card);
        });
        insightsContent.append(metrics);

        const trend = data.bookings.changePercent === null
          ? "No previous-period baseline is available yet."
          : (data.bookings.changePercent >= 0 ? "↑ " : "↓ ")
            + Math.abs(data.bookings.changePercent).toFixed(1) + "% bookings vs the previous period.";
        insightsContent.append(node("p", trend, "booking-intelligence-trend"));

        const demand = node("div", undefined, "booking-intelligence-grid");        const servicesPanel = node("section", undefined, "booking-intelligence-subpanel");
        servicesPanel.append(node("h3", "Most requested services"));
        if (!data.topServices.length) servicesPanel.append(node("p", "Service demand will appear after customers submit bookings."));
        data.topServices.forEach((service, index) => {
          const row = node("div", undefined, "booking-intelligence-row");
          row.append(node("strong", (index + 1) + ". " + service.serviceName));
          row.append(node("span", service.bookings + " bookings · " + service.sharePercent.toFixed(1) + "%"));
          servicesPanel.append(row);
        });
        const peakPanel = node("section", undefined, "booking-intelligence-subpanel");
        peakPanel.append(node("h3", "Peak booking patterns"));
        const peakDays = data.peakDays.map((entry) => entry.day + " · " + entry.bookings).join("  |  ");
        const peakTimes = data.peakTimes.map((entry) => entry.time + " · " + entry.bookings).join("  |  ");
        peakPanel.append(node("p", peakDays ? "Busiest days: " + peakDays : "Day patterns need more booking data."));
        peakPanel.append(node("p", peakTimes ? "Busiest hours: " + peakTimes : "Hour patterns need more booking data."));
        peakPanel.append(node("p", data.openDaysPerWeek + " days currently accepting bookings each week."));
        demand.append(servicesPanel, peakPanel);
        insightsContent.append(demand);

        const revenuePanel = node("section", undefined, "service-revenue-panel");
        revenuePanel.append(node("h3", "Verified service revenue"));
        revenuePanel.append(node("p", "Revenue is counted only from payments marked VERIFIED and settled. Pending, failed and refunded payments are excluded."));
        const currencies = data.revenue?.currencies || [];
        if (!currencies.length || !currencies.some((entry) => entry.total > 0)) {
          revenuePanel.append(node("p", "No verified booking payments in this reporting period yet."));
        }
        currencies.forEach((entry) => {
          const currencyBlock = node("div", undefined, "service-revenue-currency");
          const total = node("strong", entry.currency + " " + Number(entry.total).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
          currencyBlock.append(total);
          const daily = (entry.daily || []).slice(-14);
          if (daily.length) {
            const bars = node("div", undefined, "service-revenue-bars");
            const maximum = Math.max(...daily.map((point) => Number(point.amount || 0)), 1);
            daily.forEach((point) => {
              const column = node("div", undefined, "service-revenue-column");
              const bar = node("div", undefined, "service-revenue-bar");
              bar.style.height = Math.max(3, Number(point.amount || 0) / maximum * 100) + "%";
              bar.title = point.date + ": " + entry.currency + " " + Number(point.amount).toFixed(2);
              const label = node("small", point.date.slice(5));
              column.append(bar, label); bars.append(column);
            });
            currencyBlock.append(bars);
          }
          const serviceTitle = node("h4", "Revenue by service");
          currencyBlock.append(serviceTitle);
          (entry.byService || []).forEach((service) => {
            const row = node("div", undefined, "service-revenue-row");
            row.append(node("span", service.serviceName));
            row.append(node("strong", entry.currency + " " + Number(service.amount).toFixed(2)));
            currencyBlock.append(row);
          });
          revenuePanel.append(currencyBlock);
        });
        insightsContent.append(revenuePanel);

        const aiPanel = node("section", undefined, "booking-intelligence-ai");
        aiPanel.append(node("h3", "Smart AI recommendations"));
        if (!data.recommendations.length) {
          aiPanel.append(node("p", "Keep recording booking outcomes to unlock more recommendations."));
        }
        data.recommendations.forEach((recommendation) => {
          const card = node("article", undefined, "booking-intelligence-recommendation");
          card.append(node("strong", recommendation.title));
          card.append(node("small", recommendation.reason));
          card.append(node("p", recommendation.action));
          aiPanel.append(card);
        });
        insightsContent.append(aiPanel);
        insightsContent.append(node("p",
          "Based on " + data.sample.analysedBookings + " sampled appointments"
            + (data.sample.limitReached ? " · sample limit reached" : "") + ".",
          "muted booking-intelligence-footnote"));
      }
      async function loadBookingIntelligence(days) {
        insightsContent.replaceChildren(node("p", "Updating booking insights…", "muted"));
        const data = await api(base + "/dashboard/booking-intelligence?days=" + encodeURIComponent(days));
        renderBookingIntelligence(data);
      }
      insightsPeriod.addEventListener("change", () => loadBookingIntelligence(Number(insightsPeriod.value))
        .catch((error) => message(error.message, "error")));
      renderBookingIntelligence(initialBookingIntelligence);

      async function loadWeek() {
        const weekStart = mondayOf(selectedDate);
        const weekEnd = plusDays(weekStart, 7);
        const from = new Date(weekStart + "T00:00:00+07:00").toISOString();
        const to = new Date(weekEnd + "T00:00:00+07:00").toISOString();
        const records = await api(base + "/bookings?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to) + "&limit=100");
        totalStat.replaceChildren(node("b", records.length), node("span", "Appointments this week"));
        pendingStat.replaceChildren(node("b", records.filter((record) => record.status === "REQUESTED").length), node("span", "Awaiting confirmation"));
        daysStat.replaceChildren(node("b", availability.filter((day) => !day.isClosed).length), node("span", "Days accepting bookings"));
        weekStrip.replaceChildren();
        for (let offset = 0; offset < 7; offset += 1) {
          const date = plusDays(weekStart, offset);
          const dateBookings = records.filter((record) =>
            new Date(new Date(record.startsAt).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10) === date).length;
          const button = node("button", undefined, "booking-day");
          button.type = "button"; button.setAttribute("aria-pressed", String(date === selectedDate));
          button.append(node("span", new Date(date + "T12:00:00Z").toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })));
          button.append(node("strong", date.slice(8)));
          button.append(node("small", dateBookings + " bookings"));
          button.addEventListener("click", () => { selectedDate = date; loadWeek().catch((error) => message(error.message, "error")); });
          weekStrip.append(button);
        }
        const daily = records.filter((record) =>
          new Date(new Date(record.startsAt).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10) === selectedDate)
          .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
        bookingList.replaceChildren(node("h3", new Date(selectedDate + "T12:00:00Z").toLocaleDateString(undefined, {
          weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
        })));
        if (!daily.length) bookingList.append(node("p", "No appointments on this day. Share the customer booking page to receive requests."));
        daily.forEach((booking) => {
          const row = node("article", undefined, "booking-appointment");
          const localStart = new Date(new Date(booking.startsAt).getTime() + 7 * 60 * 60 * 1000);
          row.append(node("div", localStart.toISOString().slice(11,16), "booking-appointment-time"));
          const info = node("div", undefined, "booking-appointment-info");
          info.append(node("strong", booking.serviceName));
          info.append(node("small", (booking.customer?.displayName || "Customer") + (booking.customer?.phone ? " · " + booking.customer.phone : "")));
          info.append(node("span", booking.reference + " · " + booking.status.replaceAll("_", " "), "booking-status"));
          if (booking.customerNote) info.append(node("small", "Note: " + booking.customerNote));
          if (["REQUESTED", "CONFIRMED"].includes(booking.status)) {
            const controls = node("div", undefined, "booking-actions");
            if (booking.status === "REQUESTED") {
              const confirm = node("button", "Confirm", "secondary"); confirm.type = "button";
              confirm.addEventListener("click", async () => {
                confirm.disabled = true;
                try {
                  await api(base + "/bookings/" + encodeURIComponent(booking.id) + "/status", { method: "PATCH", body: JSON.stringify({ status: "CONFIRMED" }) });
                  await Promise.all([loadWeek(), loadBookingIntelligence(Number(insightsPeriod.value))]); message("Appointment confirmed.", "success");
                } catch (error) { confirm.disabled = false; message(error.message, "error"); }
              });
              controls.append(confirm);
            }
            const cancel = node("button", "Cancel", "secondary"); cancel.type = "button";
            cancel.addEventListener("click", async () => {
              cancel.disabled = true;
              try {
                await api(base + "/bookings/" + encodeURIComponent(booking.id) + "/status", { method: "PATCH", body: JSON.stringify({ status: "CANCELED" }) });
                await Promise.all([loadWeek(), loadBookingIntelligence(Number(insightsPeriod.value))]); message("Appointment canceled.", "success");
              } catch (error) { cancel.disabled = false; message(error.message, "error"); }
            });
            controls.append(cancel); info.append(controls);
          }
          row.append(info); bookingList.append(row);
        });
      }
      await loadWeek();
      return;
    }
    if (state.view === "overview") {
      const [summary, profile, orders, payments, inventory, intelligence] = await Promise.all([
        api(base + "/dashboard/summary"), api(base + "/profile"), api(base + "/orders"),
        api(base + "/payments"), api(base + "/inventory"), api(base + "/dashboard/intelligence?days=30"),
      ]);
      const money = (value) => `${state.business.currency} ${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const openOrders = orders.filter((order) => !["COMPLETED", "CANCELED"].includes(order.status));
      const paymentsToReview = payments.filter((payment) => ["PENDING", "VERIFYING"].includes(payment.status));
      const lowStock = inventory.filter((item) => item.lowStock).length || summary.lowStockItems;

      const hero = node("section", undefined, "panel home-hero");
      hero.append(node("div", "BUSINESS SNAPSHOT", "muted"));
      hero.append(node("h2", `${profile.name} at a glance`));
      hero.append(node("p", "See what needs attention and take care of today's business tasks."));
      hero.append(node("p", "Sales shown here are cumulative completed-order sales, not today's sales.", "muted"));
      root.append(hero);

      const stats = node("div", undefined, "home-kpis");
      [
        [money(summary.completedSalesTotal), "Recorded sales · all time"],
        [openOrders.length, "Open orders"],
        [paymentsToReview.length, "Payments to review"],
        [lowStock, "Low-stock products"],
      ].forEach(([value, label]) => {
        const card = node("div", undefined, "stat");
        card.append(node("b", value), node("span", label));
        stats.append(card);
      });
      root.append(stats);

      const reviewPanel = node("section", undefined, "panel smart-review-panel");
      const reviewHeader = node("div", undefined, "smart-review-header");
      const reviewTitle = node("div");
      reviewTitle.append(node("span", "PERFORMANCE REVIEW", "muted"));
      reviewTitle.append(node("h2", "Revenue & customer behaviour"));
      reviewTitle.append(node("p", "Completed sales compared with the previous period. Currency totals remain separate."));
      const reviewPeriod = node("select");
      reviewPeriod.setAttribute("aria-label", "Business review period");
      [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].forEach(([value, label]) => {
        const option = node("option", label); option.value = String(value); reviewPeriod.append(option);
      });
      reviewPeriod.value = "30";
      reviewHeader.append(reviewTitle, reviewPeriod);
      const reviewContent = node("div");
      reviewPanel.append(reviewHeader, reviewContent);
      const aiPanel = node("section", undefined, "panel smart-ai-panel");
      const aiHeader = node("div", undefined, "smart-ai-heading");
      aiHeader.append(node("span", "✦ SMART AI INTELLIGENCE", "smart-ai-label"));
      aiHeader.append(node("h2", "Your next growth opportunities"));
      aiHeader.append(node("p", "Recommendations are grounded in completed sales and observed buying patterns. They are experiments to test, not guaranteed results."));
      const aiContent = node("div");
      aiPanel.append(aiHeader, aiContent);
      const reviewMoney = (currency, value) => currency + " " + Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const reviewPercent = (value) => Number(value || 0).toFixed(1) + "%";
      function renderReview(data) {
        reviewContent.replaceChildren();
        const metrics = node("div", undefined, "review-kpis");
        if (data.revenueByCurrency.length) data.revenueByCurrency.forEach((row) => {
          const card = node("div", undefined, "stat review-stat");
          card.append(node("b", reviewMoney(row.currency, row.revenue)));
          card.append(node("span", "Revenue · " + data.periodDays + " days"));
          card.append(node("small", row.revenueChangePercent === null ? "No previous-period baseline"
            : (row.revenueChangePercent >= 0 ? "↑ " : "↓ ") + Math.abs(row.revenueChangePercent).toFixed(1) + "% vs previous period",
            row.revenueChangePercent === null ? "muted" : row.revenueChangePercent >= 0 ? "review-positive" : "review-negative"));
          metrics.append(card);
        });
        else {
          const card = node("div", undefined, "stat review-stat");
          card.append(node("b", "—"), node("span", "No completed revenue yet")); metrics.append(card);
        }
        [
          [data.completedOrderCount, "Completed orders"],
          [data.customers.purchasingCustomers, "Customers who bought"],
          [reviewPercent(data.customers.repeatPurchaseRate), "Repeat purchase rate"],
          [data.customers.firstTimeBuyers, "First-time buyers"],
        ].forEach(([value, label]) => {
          const card = node("div", undefined, "stat review-stat");
          card.append(node("b", value), node("span", label)); metrics.append(card);
        });
        reviewContent.append(metrics);

        // Visual trends are calculated from completed order records already loaded for this dashboard.
        const periodStart = new Date(Date.now() - (data.periodDays - 1) * 86400000);
        periodStart.setHours(0, 0, 0, 0);
        const dailyBuckets = Array.from({ length: data.periodDays }, (_, index) => {
          const date = new Date(periodStart);
          date.setDate(date.getDate() + index);
          return { date, revenue: 0, sales: 0 };
        });
        const currencyOrders = orders.filter((order) =>
          order.status === "COMPLETED"
          && (order.currency || state.business.currency) === state.business.currency
          && new Date(order.createdAt) >= periodStart
          && new Date(order.createdAt) < new Date(periodStart.getTime() + data.periodDays * 86400000));
        currencyOrders.forEach((order) => {
          const dayIndex = Math.floor((new Date(order.createdAt).setHours(0, 0, 0, 0) - periodStart.getTime()) / 86400000);
          if (dailyBuckets[dayIndex]) {
            dailyBuckets[dayIndex].revenue += Number(order.total || 0);
            dailyBuckets[dayIndex].sales += 1;
          }
        });
        const chartGrid = node("div", undefined, "review-chart-grid");
        const makeTrendChart = (heading, field, color, formatter) => {
          const chartPanel = node("section", undefined, "review-subpanel review-chart-panel");
          chartPanel.append(node("h3", heading));
          const values = dailyBuckets.map((bucket) => bucket[field]);
          const maxValue = Math.max(1, ...values);
          const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          svg.setAttribute("viewBox", "0 0 600 170");
          svg.setAttribute("role", "img");
          svg.setAttribute("aria-label", heading + " over " + data.periodDays + " days");
          svg.classList.add("review-trend-chart");
          const baseline = document.createElementNS("http://www.w3.org/2000/svg", "line");
          baseline.setAttribute("x1", "12"); baseline.setAttribute("x2", "588");
          baseline.setAttribute("y1", "137"); baseline.setAttribute("y2", "137");
          baseline.setAttribute("stroke", "currentColor"); baseline.setAttribute("opacity", ".18");
          svg.append(baseline);
          const step = 576 / dailyBuckets.length;
          dailyBuckets.forEach((bucket, index) => {
            const bar = document.createElementNS("http://www.w3.org/2000/svg", "rect");
            const barWidth = Math.max(2, Math.min(22, step * .62));
            const height = bucket[field] > 0 ? Math.max(3, bucket[field] / maxValue * 112) : 2;
            bar.setAttribute("x", String(12 + index * step + (step - barWidth) / 2));
            bar.setAttribute("y", String(137 - height));
            bar.setAttribute("width", String(barWidth));
            bar.setAttribute("height", String(height));
            bar.setAttribute("rx", "3");
            bar.setAttribute("fill", color);
            const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
            title.textContent = bucket.date.toLocaleDateString() + ": " + formatter(bucket[field]);
            bar.append(title); svg.append(bar);
          });
          const startLabel = node("span", dailyBuckets[0]?.date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) || "");
          const endLabel = node("span", dailyBuckets[dailyBuckets.length - 1]?.date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) || "");
          const labels = node("div", undefined, "review-chart-labels"); labels.append(startLabel, endLabel);
          chartPanel.append(svg, labels);
          chartPanel.append(node("p", values.some((value) => value > 0) ? "Based on completed orders only." : "No completed orders recorded in this period.", "muted"));
          return chartPanel;
        };
        chartGrid.append(
          makeTrendChart("Revenue trend · " + state.business.currency, "revenue", "#3478F6",
            (value) => state.business.currency + " " + Number(value).toFixed(2)),
          makeTrendChart("Sales volume", "sales", "#0D9B8A", (value) => value + " orders")
        );
        reviewContent.append(chartGrid);

        const topPanel = node("section", undefined, "review-subpanel");
        topPanel.append(node("h3", state.business.type === "RESTAURANT" ? "Top-selling menu items" : "Top-selling products"));
        topPanel.append(node("p", "Ranked by units in completed orders. Change compares with the previous period."));
        if (!data.topItems.length) topPanel.append(node("p", "No item-level sales yet. Record completed orders with item details to unlock trends."));
        const maxUnits = Math.max(1, ...data.topItems.map((item) => Number(item.unitsSold || 0)));
        data.topItems.forEach((item, index) => {
          const row = node("div", undefined, "review-item-row");          const heading = node("div", undefined, "review-item-heading");
          const copy = node("div");
          copy.append(node("strong", (index + 1) + ". " + item.name));
          copy.append(node("small", (item.category ? item.category + " · " : "") + item.orders + " orders"));
          heading.append(copy, node("b", item.unitsSold + " sold")); row.append(heading);
          const track = node("div", undefined, "insight-bar-track");
          const fill = node("div", undefined, "insight-bar-fill");
          fill.style.width = Math.max(3, Math.min(100, Number(item.unitsSold || 0) / maxUnits * 100)) + "%";
          track.append(fill); row.append(track);
          if (item.newlyPopular) row.append(node("small", "New sales signal · no sampled sales in previous period", "review-positive"));
          else if (item.trendPercent !== null) row.append(node("small", (item.trendPercent >= 0 ? "+" : "") + item.trendPercent.toFixed(0) + "% units vs previous period", item.trendPercent >= 0 ? "review-positive" : "review-negative"));
          topPanel.append(row);
        });
        reviewContent.append(topPanel);
        const behaviour = node("section", undefined, "review-subpanel");
        behaviour.append(node("h3", "Customer behaviour"));
        behaviour.append(node("p", data.customers.repeatPurchasers + " repeat buyers and " + data.customers.firstTimeBuyers + " first-time buyers in this reporting period."));
        reviewContent.append(behaviour);
        aiContent.replaceChildren();
        if (!data.recommendations.length) aiContent.append(node("p", "More completed orders are needed before Smart AI can make useful recommendations."));
        data.recommendations.forEach((recommendation) => {
          const card = node("article", undefined, "smart-ai-card");
          card.append(node("strong", recommendation.title));
          card.append(node("small", recommendation.reason));
          card.append(node("p", recommendation.action));
          const action = node("button", "Take action", "secondary"); action.type = "button";
          action.addEventListener("click", () => setView(recommendation.view));
          card.append(action); aiContent.append(card);
        });
        if (data.combos.length) {
          const comboPanel = node("section", undefined, "review-subpanel");
          comboPanel.append(node("h3", state.business.type === "RESTAURANT" ? "Combo opportunities" : "Frequently bought together"));
          comboPanel.append(node("p", "Pairs observed together in at least two completed orders."));
          data.combos.forEach((pair) => {
            const card = node("article", undefined, "smart-ai-card");
            card.append(node("strong", pair.items.join(" + ")));
            card.append(node("small", "Together in " + pair.ordersTogether + " orders · " + pair.sampleOrderSharePercent.toFixed(1) + "% of analysed orders"));
            comboPanel.append(card);
          });
          aiContent.append(comboPanel);
        }
        reviewContent.append(node("p",
          "Analysis sample: " + data.sample.analysedCompletedOrders + " completed orders across both periods."
          + (data.sample.limitReached ? " The 500-order limit was reached; trends and combos use the most recent sample." : ""),
          "muted review-footnote"));
      }
      async function loadReview(days) {
        reviewContent.replaceChildren(node("p", "Updating review…", "muted"));
        aiContent.replaceChildren();
        const data = days === intelligence.periodDays ? intelligence
          : await api(base + "/dashboard/intelligence?days=" + encodeURIComponent(days));
        renderReview(data);
      }
      reviewPeriod.addEventListener("change", () => loadReview(Number(reviewPeriod.value))
        .catch((error) => message(error.message, "error")));
      renderReview(intelligence);
      root.append(reviewPanel, aiPanel);

      const actionsPanel = node("section", undefined, "panel");
      actionsPanel.append(node("h2", "Needs your attention"));
      const attention = [
        { count: openOrders.length, title: "Orders need processing", detail: "Review orders that are not completed or canceled.", view: "orders" },
        { count: paymentsToReview.length, title: "Payments need review", detail: "Confirm funds received or investigate pending records.", view: "payments" },
        { count: lowStock, title: "Products need restocking", detail: "Review items at or below their low-stock threshold.", view: "inventory" },
      ].filter((item) => item.count > 0);
      if (!attention.length) actionsPanel.append(node("p", "No urgent items are currently flagged. Your business is up to date."));
      const attentionGrid = node("div", "home-quick-grid");
      attention.forEach((item) => {
        const button = node("button", undefined, "home-task");
        button.type = "button";
        const copy = node("span");
        copy.append(node("b", item.title), node("small", item.detail));
        button.append(copy, node("strong", item.count));
        button.addEventListener("click", () => setView(item.view));
        attentionGrid.append(button);
      });
      if (attention.length) actionsPanel.append(attentionGrid);
      root.append(actionsPanel);

      const quickPanel = node("section", undefined, "panel");
      quickPanel.append(node("h2", "Quick actions"));
      const quickGrid = node("div", undefined, "home-quick-grid");
      [
        ["Create order", "Start a new sale", "orders"],
        ["Record payment", "Record money received", "payments"],
        ["Add product", "Update your catalog", "products"],
        ["Add customer", "Build your customer list", "customers"],
      ].forEach(([title, detail, view]) => {
        const button = node("button", undefined, "home-task");
        button.type = "button";
        const copy = node("span");
        copy.append(node("b", title), node("small", detail));
        button.append(copy, node("span", "›"));
        button.addEventListener("click", () => setView(view));
        quickGrid.append(button);
      });
      quickPanel.append(quickGrid);
      root.append(quickPanel);

      const setupTasks = [
        { done: summary.productCount > 0, title: "Add your first product or service", view: "products" },
        { done: summary.customerCount > 0, title: "Add a customer record", view: "customers", optional: true },
        { done: summary.orderCount > 0, title: "Record your first order", view: "orders" },
        { done: payments.length > 0, title: "Record your first payment", view: "payments" },
      ];
      const requiredTasks = setupTasks.filter((task) => !task.optional);
      const completedTasks = requiredTasks.filter((task) => task.done).length;
      if (completedTasks < requiredTasks.length) {
        const setup = node("section", undefined, "panel");
        setup.append(node("h2", "Getting started"));
        setup.append(node("p", `${completedTasks} of ${requiredTasks.length} essential setup steps completed. Customer records are recommended but optional.`));
        setupTasks.forEach((task) => {
          const row = node("div", undefined, "home-setup-item");
          row.append(node("span", task.done ? "✓" : "○", task.done ? "done-mark" : "muted"));
          row.append(node("span", task.title + (task.optional ? " · recommended" : "")));
          if (!task.done) {
            const button = node("button", "Open", "secondary");
            button.type = "button";
            button.addEventListener("click", () => setView(task.view));
            row.append(button);
          }
          setup.append(row);
        });
        root.append(setup);
      }

      const recentPanel = node("section", undefined, "panel");
      recentPanel.append(node("h2", "Recent orders"));
      if (!orders.length) {
        recentPanel.append(node("p", "Your recent orders will appear here after you create the first order."));
      } else {
        orders.slice(0, 5).forEach((order) => {
          const row = node("div", undefined, "home-order-row");
          const details = node("div");
          details.append(node("strong", order.orderNumber || "Order"));
          details.append(node("small", `${(order.status || "").replaceAll("_", " ")} · ${new Date(order.createdAt).toLocaleDateString()}`));
          row.append(details, node("strong", money(order.total)));
          recentPanel.append(row);
        });
      }
      root.append(recentPanel);

    } else if (state.view === "bookings") {
      const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 7 * 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 90 * 86400000).toISOString();
      const records = await api(base + "/bookings?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to) + "&limit=100");
      const panel = node("section", undefined, "panel");
      panel.append(node("h2", "Upcoming appointments"));
      panel.append(node("p", "Review customer requests and confirmed appointments."));
      if (!records.length) panel.append(node("p", "No upcoming appointments yet. Share your booking page to receive requests."));
      records.forEach((booking) => {
        const row = node("div", undefined, "item");
        row.append(node("strong", booking.serviceName + " · " + booking.reference));
        row.append(node("small", new Date(booking.startsAt).toLocaleString() + " · " + (booking.customer?.displayName || "Customer") + " · " + booking.status));
        if (booking.customer?.phone) row.append(node("small", booking.customer.phone));
        if (["REQUESTED", "CONFIRMED"].includes(booking.status)) {
          const actions = node("div", undefined, "booking-actions");
          if (booking.status === "REQUESTED") {
            const confirm = node("button", "Confirm", "secondary"); confirm.type = "button";
            confirm.addEventListener("click", async () => {
              await api(base + "/bookings/" + encodeURIComponent(booking.id) + "/status", { method: "PATCH", body: JSON.stringify({ status: "CONFIRMED" }) });
              await renderView(); message("Appointment confirmed.", "success");
            });
            actions.append(confirm);
          }
          const cancel = node("button", "Cancel", "secondary"); cancel.type = "button";
          cancel.addEventListener("click", async () => {
            await api(base + "/bookings/" + encodeURIComponent(booking.id) + "/status", { method: "PATCH", body: JSON.stringify({ status: "CANCELED" }) });
            await renderView(); message("Appointment canceled.", "success");
          });
          actions.append(cancel); row.append(actions);
        }
        panel.append(row);
      });
      root.append(panel);
    } else if (state.view === "availability") {
      const days = await api(base + "/booking-availability");
      const panel = node("form", undefined, "panel");
      panel.dataset.create = "booking-availability";
      panel.append(node("h2", "Booking availability"));
      panel.append(node("p", "Set the weekly hours when customers can request appointments. Slots start every 15 minutes and respect service duration and existing appointments. One continuous opening window per day is supported in this release."));
      const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      days.forEach((day) => {
        const row = node("div", undefined, "booking-schedule-row");
        row.append(node("strong", weekdays[day.weekday]));
        const open = node("input"); open.type = "time"; open.name = "open-" + day.weekday; open.value = day.openTime;
        open.setAttribute("aria-label", weekdays[day.weekday] + " opening time");
        const close = node("input"); close.type = "time"; close.name = "close-" + day.weekday; close.value = day.closeTime;
        close.setAttribute("aria-label", weekdays[day.weekday] + " closing time");
        const closedLabel = node("label", "Closed", "closed-label");
        const closed = node("input"); closed.type = "checkbox"; closed.name = "closed-" + day.weekday; closed.checked = day.isClosed;
        closedLabel.append(closed); row.append(open, close, closedLabel); panel.append(row);
      });
      const submit = node("button", "Save weekly hours", "primary"); submit.type = "submit";
      if (!["OWNER", "ADMIN"].includes(state.business.role)) {
        panel.append(node("p", "Only business owners and admins can change availability."));
        submit.disabled = true;
      }
      panel.append(submit); root.append(panel);
    } else if (state.view === "smart-alerts") {
      const prefs = await api(base + "/smart-alerts/preferences");
      const panel = node("section", undefined, "panel");
      panel.append(node("h2", "Smart Alerts"));
      panel.append(node("p", "Choose which business events reach you. In-app alerts are available now; Telegram alerts are sent to your Telegram account connected to this SmartBiz workspace."));
      const master = node("input"); master.type = "checkbox"; master.checked = prefs.enabled;
      const masterLabel = node("label", "Enable Smart Alerts"); masterLabel.prepend(master); panel.append(masterLabel);
      const inApp = node("input"); inApp.type = "checkbox"; inApp.checked = prefs.inAppEnabled;
      const inAppLabel = node("label", "In-app notifications"); inAppLabel.prepend(inApp); panel.append(inAppLabel);
      const telegram = node("input"); telegram.type = "checkbox"; telegram.checked = prefs.telegramEnabled;
      telegram.disabled = !prefs.telegramEligible || !prefs.telegramDeliveryAvailable || !prefs.telegramLinked;
      const telegramLabel = node("label", "Telegram notifications"); telegramLabel.prepend(telegram); panel.append(telegramLabel);
      panel.append(node("small", !prefs.telegramEligible ? "Telegram alerts are included with Pro and Pro+ plans." : !prefs.telegramDeliveryAvailable ? "Telegram delivery is not active on this server." : !prefs.telegramLinked ? "Open SmartBiz through your Telegram account to connect." : "Notifications are sent to the Telegram account used to open this workspace."));
      panel.append(node("h3", "Quiet hours"), node("p", "Optional. Non-urgent Telegram alerts will be paused during these hours (business local time)."));
      const quietStart = node("input"); quietStart.type = "time"; quietStart.value = prefs.quietHoursStart || ""; quietStart.setAttribute("aria-label", "Quiet hours start");
      const quietEnd = node("input"); quietEnd.type = "time"; quietEnd.value = prefs.quietHoursEnd || ""; quietEnd.setAttribute("aria-label", "Quiet hours end");
      panel.append(node("label", "Start"), quietStart, node("label", "End"), quietEnd, node("h3", "Event preferences"));
      const serviceBusiness = ["SERVICE", "CLINIC"].includes(state.business.type);
      const eventList = serviceBusiness
        ? [["BOOKING_CREATED","New booking"],["BOOKING_STATUS_CHANGED","Booking status updated"],["BOOKING_CANCELED","Booking cancelled"],["CUSTOMER_CREATED","New customer"]]
        : [["ORDER_CREATED","New order"],["ORDER_STATUS_CHANGED","Order status updated"],["ORDER_CANCELED","Order cancelled"],["PAYMENT_VERIFIED","Payment confirmed"],["CUSTOMER_CREATED","New customer"],["INVENTORY_LOW","Low stock"]];
      const eventInputs = {};
      eventList.forEach(([key,label]) => {
        const input = node("input"); input.type = "checkbox"; input.checked = prefs.eventSettings?.[key] !== false;
        const wrap = node("label", label); wrap.prepend(input); panel.append(wrap); eventInputs[key] = input;
      });
      const language = node("select");
      [["en","English"],["km","ខ្មែរ (Khmer)"]].forEach(([value,label]) => { const option=node("option",label); option.value=value; language.append(option); });
      language.value = prefs.language === "km" ? "km" : "en";
      panel.append(node("label", "Notification language"), language);
      const save = node("button", "Save alert preferences", "primary"); save.type = "button";
      save.addEventListener("click", async () => {
        save.disabled = true;
        const eventSettings = Object.fromEntries(Object.entries(eventInputs).map(([key,input]) => [key,input.checked]));
        try {
          await api(base + "/smart-alerts/preferences", { method: "PUT", body: JSON.stringify({
            enabled: master.checked, inAppEnabled: inApp.checked, telegramEnabled: telegram.checked,
            quietHoursStart: quietStart.value || null, quietHoursEnd: quietEnd.value || null,
            language: language.value, eventSettings,
          }) });
          message("Smart Alert preferences saved.", "success");
        } catch (error) { message(error.message, "error"); }
        finally { save.disabled = false; }
      });
      const test = node("button", "Send test Telegram notification", "secondary"); test.type = "button";
      test.disabled = !prefs.telegramEligible || !prefs.telegramDeliveryAvailable || !prefs.telegramLinked;
      test.addEventListener("click", async () => {
        test.disabled = true;
        try { await api(base + "/smart-alerts/test-telegram", { method: "POST", body: "{}" }); message("Test Telegram notification sent. Check your Telegram chat.", "success"); }
        catch (error) { message(error.message, "error"); }
        finally { test.disabled = false; }
      });
      panel.append(save, test); root.append(panel);
    } else if (state.view === "notifications") {
      const data = await api(base + "/smart-alerts/notifications?limit=50");
      const panel = node("section", undefined, "panel");
      panel.append(node("h2", "Notification center"), node("p", data.unreadCount + " unread notification" + (data.unreadCount === 1 ? "" : "s")));
      if (!data.items.length) panel.append(node("p", "You are all caught up. New orders, bookings and business updates will appear here."));
      data.items.forEach((item) => {
        const card = node("article", undefined, "item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", item.title));
        if (!item.readAt) heading.append(node("span", "NEW", "crm-segment-badge crm-segment-new"));
        card.append(heading, node("p", item.body), node("small", new Date(item.createdAt).toLocaleString()));
        if (!item.readAt) {
          const read = node("button", "Mark as read", "secondary"); read.type = "button";
          read.addEventListener("click", async () => {
            try { await api(base + "/smart-alerts/notifications/" + encodeURIComponent(item.id) + "/read", { method: "PATCH" }); await renderView(); }
            catch (error) { message(error.message, "error"); }
          });
          card.append(read);
        }
        panel.append(card);
      });
      root.append(panel);
    } else if (state.view === "smart-reports") {
      const controls = node("section", undefined, "panel analytics-controls");
      controls.append(node("h2", "Smart Reports"));
      const period = node("select");
      [[7,"Last 7 days"],[30,"Last 30 days"],[90,"Last 90 days"]].forEach(([value,label]) => { const option=node("option",label); option.value=String(value); period.append(option); });
      period.value = "30"; controls.append(node("label","Reporting period"),period);
      const content = node("div"); root.append(controls,content);
      const metric = (value,label) => { const card=node("div",undefined,"stat"); card.append(node("b",value),node("span",label)); return card; };
      const load = async (days) => {
        content.replaceChildren(node("section","Analysing business activity…","panel"));
        const report = await api(base + "/smart-reports/overview?days=" + encodeURIComponent(days));
        content.replaceChildren();
        const stats = node("div",undefined,"stats analytics-kpis");
        if (report.bookings) {
          stats.append(metric(report.bookings.total,"Bookings in period"),metric(report.bookings.requested,"Awaiting confirmation"),metric(report.bookings.completed,"Completed appointments"),metric(report.bookings.upcoming,"Upcoming bookings"));
          const status = node("section",undefined,"panel"); status.append(node("h3","Booking performance"));
          status.append(node("p",report.bookings.canceled + " cancelled · " + report.bookings.noShow + " no-shows"));
          content.append(stats,status);
        } else {
          report.revenueByCurrency.forEach(row => stats.append(metric(row.currency + " " + Number(row.revenue).toLocaleString(undefined,{maximumFractionDigits:2}),"Completed revenue · " + row.completedOrders + " orders")));
          stats.append(metric(report.newCustomers,"New customers")); content.append(stats);
          const products = node("section",undefined,"panel"); products.append(node("h3","Top-selling products"));
          if (!report.topItems.length) products.append(node("p","No product sales recorded in this period."));
          report.topItems.forEach(item => { const row=node("div",undefined,"home-order-row"); row.append(node("strong",item.name),node("span",Number(item.quantity).toLocaleString()+" sold")); products.append(row); });
          content.append(products);
        }
        const ai = node("section",undefined,"panel smart-ai-panel"); ai.append(node("span","SMARTBIZ BUSINESS ADVISOR","smart-ai-label"),node("h3","Recommended next actions"));
        if (!report.recommendations?.length) ai.append(node("p","Continue recording business activity to generate stronger recommendations."));
        (report.recommendations || []).forEach(rec => { const row=node("article",undefined,"smart-ai-card"); row.append(node("strong",rec.title),node("small",rec.reason),node("p",rec.action)); ai.append(row); });
        ai.append(node("small","Recommendations are based on recorded business data and are not guarantees of future results."));
        content.append(ai);
      };
      period.addEventListener("change",()=>load(Number(period.value)).catch(error=>message(error.message,"error")));
      await load(30);
    } else if (state.view === "analytics") {
      const controls = node("section", undefined, "panel analytics-controls");
      const title = node("h2", "Revenue & retention analytics");
      const periodLabel = node("label", "Reporting period");
      periodLabel.htmlFor = "analytics-period";
      const period = node("select"); period.id = "analytics-period";
      [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].forEach(([value, label]) => {
        const option = node("option", label); option.value = String(value); period.append(option);
      });
      period.value = "30";
      controls.append(title,periodLabel,period);
      const content = node("div");
      root.append(controls,content);

      const amount = (currency, value) => `${currency} ${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const percent = (value) => `${Number(value || 0).toFixed(1)}%`;
      const metricCard = (value, label) => {
        const card = node("div", undefined, "stat");
        card.append(node("b", value), node("span", label));
        return card;
      };
      async function loadAnalytics(days) {
        content.replaceChildren(node("section", "Loading analytics…", "panel"));
        const data = await api(base + `/analytics/overview?days=${encodeURIComponent(days)}`);
        content.replaceChildren();
        const topStats = node("div", undefined, "stats analytics-kpis");
        topStats.append(
          metricCard(data.customers.purchasingCustomers, "Customers who purchased"),
          metricCard(percent(data.customers.repeatPurchaseRate), "Repeat purchase rate"),
          metricCard(data.customers.firstTimeBuyers, "First-time buyers"),
          metricCard(data.campaigns.sentCount, "Campaign messages sent"),
          metricCard(data.loyalty.activeMembers, "Active loyalty members"),
        );
        content.append(topStats);

        const revenuePanel = node("section", undefined, "panel");
        revenuePanel.append(node("h2", "Completed-order revenue"));
        revenuePanel.append(node("p", "Only completed orders are counted. USD and KHR are kept separate; no currency conversion is applied."));
        if (!data.revenueByCurrency.length) {
          revenuePanel.append(node("p", "No completed sales in this reporting period."));
        }
        data.revenueByCurrency.forEach((row) => {
          const card = node("article", undefined, "analytics-currency");
          card.append(node("h3", row.currency));
          const metrics = node("div", undefined, "analytics-grid");
          metrics.append(
            metricCard(amount(row.currency,row.revenue), "Revenue in period"),
            metricCard(row.orderCount, "Completed orders"),
            metricCard(amount(row.currency,row.averageOrderValue), "Average order value"),
            metricCard(row.revenueChangePercent === null ? "—" : percent(row.revenueChangePercent), "Change vs previous period"),
            metricCard(amount(row.currency,row.lifetimeRevenue), "Lifetime sales"),
            metricCard(amount(row.currency,row.averageLifetimeCustomerValue), "Average customer lifetime value"),
          );
          card.append(metrics);
          revenuePanel.append(card);
        });
        content.append(revenuePanel);

        const retentionPanel = node("section", undefined, "panel");
        retentionPanel.append(node("h2", "Customer retention"));
        const retentionStats = node("div", undefined, "analytics-grid");
        retentionStats.append(
          metricCard(data.customers.totalCustomers, "Total customers"),
          metricCard(data.customers.purchasingCustomers, "Customers purchasing in period"),
          metricCard(data.customers.repeatPurchasers, "Repeat purchasers in period"),
          metricCard(percent(data.customers.repeatPurchaseRate), "Repeat purchase rate"),
          metricCard(data.customers.firstTimeBuyers, "First-time buyers in period"),
          metricCard(percent(data.customers.firstTimeBuyerRate), "First-time buyer share"),
        );
        retentionPanel.append(retentionStats);
        retentionPanel.append(node("p", "Repeat purchasers are customers with at least two completed orders during the selected period. First-time buyers are customers whose first-ever completed order occurred during the period."));
        content.append(retentionPanel);

        const campaignPanel = node("section", undefined, "panel");
        campaignPanel.append(node("h2", "Campaign performance"));
        const campaignStats = node("div", undefined, "analytics-grid");
        campaignStats.append(
          metricCard(data.campaigns.campaignCount, "Campaign deliveries started"),
          metricCard(data.campaigns.audienceCount, "Recipients targeted"),
          metricCard(data.campaigns.sentCount, "Messages sent"),
          metricCard(data.campaigns.failedCount, "Failed"),
          metricCard(data.campaigns.skippedCount, "Skipped"),
          metricCard(percent(data.campaigns.deliveryRate), "Delivery rate"),
          metricCard(data.campaigns.uniqueClicks, "Customers who clicked"),
          metricCard(data.campaigns.clickCount, "Total offer-link visits"),
          metricCard(data.campaigns.convertedCustomers, "Customers converted"),
          metricCard(data.campaigns.convertedOrders, "Attributed completed orders"),
          metricCard(data.campaigns.reservedOffers, "Offers reserved"),
          metricCard(data.campaigns.redeemedOffers, "Offers redeemed"),
          metricCard(percent(data.campaigns.conversionRate), "Click-to-customer conversion"),        );
        campaignPanel.append(campaignStats);
        data.campaigns.attributedRevenueByCurrency.forEach((row) => {
          campaignPanel.append(metricCard(amount(row.currency,row.revenue), `Attributed sales · ${row.currency}`));
        });
        data.campaigns.discountsAppliedByCurrency.forEach((row) => {
          campaignPanel.append(metricCard(amount(row.currency,row.discountAmount), `Discounts applied · ${row.currency}`));
        });
        const attributionNotice = node("p",
          `Attribution uses last-click: the order must belong to the same customer and be created within ${data.campaigns.attributionWindowDays} days after clicking a delivered offer link. Only completed orders count.`);
        attributionNotice.className = "analytics-note";
        campaignPanel.append(attributionNotice);
        content.append(campaignPanel);

        const loyaltyPanel = node("section", undefined, "panel");
        loyaltyPanel.append(node("h2", "Loyalty engagement"));
        const loyaltyStats = node("div", undefined, "analytics-grid");
        loyaltyStats.append(
          metricCard(data.loyalty.memberCount, "Loyalty members"),
          metricCard(data.loyalty.activeMembers, "Members active in period"),
          metricCard(Number(data.loyalty.outstandingPoints).toLocaleString(), "Outstanding points"),
          metricCard(Number(data.loyalty.pointsEarned).toLocaleString(), "Points earned"),
          metricCard(Number(data.loyalty.pointsRedeemed).toLocaleString(), "Points redeemed"),
          metricCard(Number(data.loyalty.pointsAdjustedNet).toLocaleString(), "Net manual adjustments"),
        );
        loyaltyPanel.append(loyaltyStats);
        content.append(loyaltyPanel);

        const footnote = node("p", `Reporting window: ${new Date(data.periodStart).toLocaleDateString()}–${new Date(data.periodEnd).toLocaleDateString()}. Campaign conversions use the last eligible click within a 7-day window.`);
        footnote.className = "analytics-footnote";
        content.append(footnote);
      }
      period.addEventListener("change", () => {
        loadAnalytics(Number(period.value)).catch((error) => message(error.message, "error"));
      });
      await loadAnalytics(30);
    } else if (state.view === "products") {
      const [records, categories, mediaConfig] = await Promise.all([
        api(base + "/products?" + listQuery("products")),
        api(base + "/categories"),
        api(base + "/media/config"),
      ]);
      const labels = catalogLabels();
      const productFilters = listControls("products", { searchPlaceholder: "Search name or SKU...", statuses: [["DRAFT","Draft"],["ACTIVE","Active"],["ARCHIVED","Archived"]] });
      const editingRecord = records.find((record) => record.id === state.editingProductId) || null;
      if (state.editingProductId && !editingRecord) state.editingProductId = null;
      const form = node("form", undefined, "panel product-editor");
      form.dataset.create = "product";
      form.dataset.productId = editingRecord?.id || "";
      form.dataset.currentImageUrl = editingRecord?.imageUrl || "";
      form.append(node("h2", editingRecord ? "Edit " + labels.singular : labels.add));

      const fields = [
        ["name", state.business.type === "RESTAURANT" ? "Menu item name" : ["CLINIC", "SERVICE"].includes(state.business.type) ? "Service name" : "Name", "text", true],
        ["price", ["CLINIC", "SERVICE"].includes(state.business.type) ? "Price / starting price" : "Price", "number", true],
        ["sku", "SKU / reference (optional)", "text", false],
        ["description", "Description (optional)", "text", false],
      ];
      fields.forEach(([name, label, type, required]) => {
        const caption = node("label", label); caption.htmlFor = "product-" + name;
        const input = node("input"); input.id = "product-" + name; input.name = name; input.type = type;
        if (required) input.required = true;
        if (name === "price") { input.min = "0"; input.step = "0.01"; }
        if (name === "description") input.maxLength = 2000;
        if (editingRecord) {
          const value = editingRecord[name];
          input.value = value === null || value === undefined ? "" : String(value);
        }
        form.append(caption, input);
      });

      const categoryLabel = node("label", state.business.type === "RESTAURANT" ? "Menu section" : "Category");
      categoryLabel.htmlFor = "product-category";
      const categorySelect = node("select"); categorySelect.id = "product-category"; categorySelect.name = "categoryId";
      const uncategorized = node("option", "Uncategorized"); uncategorized.value = ""; categorySelect.append(uncategorized);
      categories.forEach((category) => {
        const option = node("option", category.name); option.value = category.id;
        option.selected = editingRecord?.categoryId === category.id;
        categorySelect.append(option);
      });
      form.append(categoryLabel, categorySelect);
      if (["CLINIC", "SERVICE"].includes(state.business.type)) {
        const durationLabel = node("label", "Appointment duration (minutes)");
        durationLabel.htmlFor = "product-duration";
        const duration = node("input"); duration.id = "product-duration"; duration.name = "durationMinutes";
        duration.type = "number"; duration.min = "5"; duration.max = "480"; duration.step = "5";
        duration.required = true; duration.value = String(editingRecord?.durationMinutes || 30);
        form.append(durationLabel, duration);
      }

      const photoSection = node("section", undefined, "product-photo-section");
      photoSection.append(node("strong", "Product photo"));
      photoSection.append(node("p", "Use a clear, well-lit photo. JPG, PNG or WebP · Up to 8 MB."));
      const photoPreview = node("img");
      photoPreview.className = "product-photo-preview";
      photoPreview.alt = editingRecord ? "Current " + labels.singular + " photo" : "Photo preview";
      photoPreview.hidden = !editingRecord?.imageUrl;
      if (editingRecord?.imageUrl) photoPreview.src = editingRecord.imageUrl;
      const noPhoto = node("div", "No photo selected", "product-photo-empty");
      noPhoto.hidden = Boolean(editingRecord?.imageUrl);
      photoSection.append(photoPreview, noPhoto);
      const photoLabel = node("label", mediaConfig.enabled ? "Choose photo from device" : "Photo upload not configured");
      photoLabel.htmlFor = "product-photo";
      const photoInput = node("input");
      photoInput.type = "file";
      photoInput.id = "product-photo";
      photoInput.name = "photo";
      photoInput.accept = (mediaConfig.acceptedTypes || ["image/jpeg", "image/png", "image/webp"]).join(",");
      photoInput.disabled = !mediaConfig.enabled;
      photoSection.append(photoLabel, photoInput);
      const photoStatus = node("p", mediaConfig.enabled
        ? "On a phone, choose the camera or photo library when prompted."
        : "Photo storage is not connected yet. An administrator must configure Cloudinary storage for this staging environment.");
      photoStatus.className = "muted product-photo-status";
      photoSection.append(photoStatus);
      photoInput.addEventListener("change", () => {
        const file = photoInput.files?.[0];
        if (!file) return;
        const allowed = mediaConfig.acceptedTypes || ["image/jpeg", "image/png", "image/webp"];
        if (!allowed.includes(file.type) || file.size > mediaConfig.maxFileBytes || file.size < 1) {
          photoInput.value = "";
          photoStatus.textContent = "Choose a JPG, PNG or WebP image smaller than 8 MB.";
          photoStatus.className = "muted product-photo-status error";
          return;
        }
        photoPreview.src = URL.createObjectURL(file);
        photoPreview.hidden = false;
        noPhoto.hidden = true;
        photoStatus.textContent = file.name + " · " + (file.size / 1024 / 1024).toFixed(2) + " MB";
        photoStatus.className = "muted product-photo-status";
      });
      if (editingRecord?.imageUrl) {
        const removeLabel = node("label", "Remove current photo");
        const removePhoto = node("input");
        removePhoto.type = "checkbox";
        removePhoto.name = "removeImage";
        removePhoto.id = "product-remove-photo";
        removeLabel.append(removePhoto);
        photoSection.append(removeLabel);
      }
      form.append(photoSection);

      const statusLabel = node("label", "Availability"); statusLabel.htmlFor = "product-status";
      const status = node("select"); status.id = "product-status"; status.name = "status";
      [["DRAFT","Draft"],["ACTIVE","Active"],["ARCHIVED","Archived"]].forEach(([value,label]) => {
        const option=node("option",label); option.value=value; option.selected = (editingRecord?.status || "DRAFT") === value; status.append(option);
      });
      form.append(statusLabel,status);
      if (!["CLINIC", "SERVICE"].includes(state.business.type)) {
        const trackLabel = node("label", state.business.type === "RESTAURANT" ? "Track stock for this menu item" : "Track inventory for this product");
        trackLabel.htmlFor = "product-track-inventory";
        const trackInventory = node("input"); trackInventory.id = "product-track-inventory";
        trackInventory.name = "trackInventory"; trackInventory.type = "checkbox";
        trackInventory.checked = Boolean(editingRecord?.trackInventory);
        form.append(trackLabel, trackInventory);
      }
      const actions = node("div", undefined, "product-editor-actions");
      const submit = node("button", editingRecord ? "Save changes" : "Save " + labels.singular, "primary");
      submit.type = "submit";
      actions.append(submit);
      if (editingRecord) {
        const cancel = node("button", "Cancel", "secondary");
        cancel.type = "button";
        cancel.addEventListener("click", async () => { state.editingProductId = null; await renderView(); });
        actions.append(cancel);
      }
      form.append(actions);

      const categoryPanel = node("section", undefined, "panel");
      categoryPanel.append(node("h2", state.business.type === "RESTAURANT" ? "Manage menu sections" : "Manage categories"));
      categoryPanel.append(node("p", "Rename, reorder or archive categories. Categories with assigned items must be emptied first."));
      const categoryForm = node("form", undefined, "category-create-form");
      const newCategoryLabel = node("label", "New category name");
      const newCategory = node("input"); newCategory.name = "name"; newCategory.required = true; newCategory.maxLength = 160;
      newCategory.placeholder = state.business.type === "RESTAURANT" ? "e.g. Coffee, Breakfast, Desserts" : "e.g. Featured, Accessories, Consultations";
      newCategoryLabel.append(newCategory);
      const categorySubmit = node("button", "Add category", "secondary"); categorySubmit.type = "submit";
      categoryForm.append(newCategoryLabel, categorySubmit);
      categoryForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        categorySubmit.disabled = true;
        try {
          await api(base + "/categories", { method: "POST", body: JSON.stringify({ name: newCategory.value.trim(), sortOrder: categories.length }) });
          await renderView();
          message("Category added.", "success");
        } catch (error) {
          message(error.message, "error");
        } finally {
          categorySubmit.disabled = false;
        }
      });
      categoryPanel.append(categoryForm);
      const categoryList = node("div");
      if (!categories.length) categoryList.append(node("p", "No categories yet. Add your first category above."));
      else categories.forEach((category, index) => {
        const row = node("div", undefined, "item category-management-row");
        const info = node("div", undefined, "category-management-info");
        info.append(node("strong", category.name));
        const assignedCount = records.filter((record) => record.categoryId === category.id).length;
        info.append(node("small", assignedCount + " assigned " + labels.plural.toLowerCase()));
        row.append(info);        const controls = node("div", undefined, "category-management-actions");
        const rename = node("button", "Rename", "secondary"); rename.type = "button";
        rename.addEventListener("click", async () => {
          const name = window.prompt("Rename category", category.name);
          if (!name || !name.trim() || name.trim() === category.name) return;
          try {
            await api(base + "/categories/" + encodeURIComponent(category.id), { method: "PATCH", body: JSON.stringify({ name: name.trim() }) });
            await renderView(); message("Category renamed.", "success");
          } catch (error) { message(error.message, "error"); }
        });
        const moveUp = node("button", "↑", "secondary"); moveUp.type = "button"; moveUp.disabled = index === 0;
        moveUp.setAttribute("aria-label", "Move " + category.name + " up");
        moveUp.addEventListener("click", async () => {
          const reordered = [...categories];
          [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
          try {
            await Promise.all(reordered.map((item, order) =>
              api(base + "/categories/" + encodeURIComponent(item.id), { method: "PATCH", body: JSON.stringify({ sortOrder: order }) })));
            await renderView(); message("Category order updated.", "success");
          } catch (error) { message(error.message, "error"); }
        });
        const moveDown = node("button", "↓", "secondary"); moveDown.type = "button"; moveDown.disabled = index === categories.length - 1;
        moveDown.setAttribute("aria-label", "Move " + category.name + " down");
        moveDown.addEventListener("click", async () => {
          const reordered = [...categories];
          [reordered[index], reordered[index + 1]] = [reordered[index + 1], reordered[index]];
          try {
            await Promise.all(reordered.map((item, order) =>
              api(base + "/categories/" + encodeURIComponent(item.id), { method: "PATCH", body: JSON.stringify({ sortOrder: order }) })));
            await renderView(); message("Category order updated.", "success");
          } catch (error) { message(error.message, "error"); }
        });
        const archive = node("button", "Archive", "secondary"); archive.type = "button";
        archive.disabled = assignedCount > 0;
        archive.title = assignedCount > 0 ? "Reassign or remove all items in this category first" : "Archive category";
        archive.addEventListener("click", async () => {
          if (!window.confirm("Archive the category " + category.name + "?")) return;
          try {
            await api(base + "/categories/" + encodeURIComponent(category.id), { method: "DELETE" });
            await renderView(); message("Category archived.", "success");
          } catch (error) { message(error.message, "error"); }
        });
        controls.append(rename, moveUp, moveDown, archive);
        row.append(controls);
        categoryList.append(row);
      });
      categoryPanel.append(categoryList);
      addPlusAction(categoryPanel, categoryForm, "Add category");

      const productList = node("section", undefined, "panel");
      productList.append(productFilters);
      productList.append(node("h2", labels.section));
      if (!records.length) productList.append(node("p", "No " + labels.plural.toLowerCase() + " yet. Add your first " + labels.singular + " above."));
      records.slice(0, 100).forEach((record) => {
        const row = node("div", undefined, "item product-list-row");
        if (record.imageUrl) {
          const thumb = node("img");
          thumb.className = "product-list-thumbnail";
          thumb.alt = "";
          thumb.loading = "lazy";
          thumb.src = record.imageUrl;
          row.append(thumb);
        }
        const detailsWrap = node("div", undefined, "product-list-details");
        detailsWrap.append(node("strong", record.name));
        const details = [
          state.business.currency + " " + record.price,
          record.category?.name || "Uncategorized",
          record.status,
          record.trackInventory ? "Inventory tracked" : "Not tracked",
        ];
        detailsWrap.append(node("small", details.join(" · ")));
        row.append(detailsWrap);
        const edit = node("button", "Edit", "secondary"); edit.type = "button";
        edit.addEventListener("click", async () => { state.editingProductId = record.id; await renderView(); });
        row.append(edit);
        if (record.status !== "ARCHIVED") {
          const archiveProduct = node("button", "Archive", "secondary"); archiveProduct.type = "button";
          archiveProduct.addEventListener("click", async () => {
            if (!window.confirm("Archive " + record.name + "? It will no longer appear on the public store.")) return;
            try {
              await api(base + "/products/" + encodeURIComponent(record.id), { method: "PATCH", body: JSON.stringify({ status: "ARCHIVED" }) });
              await renderView(); message("Item archived.", "success");
            } catch (error) { message(error.message, "error"); }
          });
          row.append(archiveProduct);
        }
        productList.append(row);
      });
      productList.append(listPager("products", records.length));
      addPlusAction(productList, form, editingRecord ? "Close item editor" : labels.add, { open: Boolean(editingRecord) });
      root.append(categoryPanel, productList);
    } else if (state.view === "retention") {
      const [snapshot, preview] = await Promise.all([
        api(base + "/retention-automation"),
        api(base + "/retention-automation/preview"),
      ]);
      const config = snapshot.config || {};
      const form = node("form", undefined, "panel");
      form.dataset.create = "retention-automation";
      form.append(node("h2", "Customer win-back automation"));
      form.append(node("p", "Automatically reach customers who have not completed a purchase for the selected number of days. Only customers with active marketing consent and a linked Telegram account can receive messages."));
      const enabledLabel = node("label", "Enable automated retention messages");
      const enabled = node("input"); enabled.type = "checkbox"; enabled.name = "enabled"; enabled.checked = Boolean(config.enabled);
      enabledLabel.append(enabled);
      const inactivityLabel = node("label", "Trigger after days without a completed purchase");
      const inactivityDays = node("input"); inactivityDays.name = "inactivityDays"; inactivityDays.type = "number";
      inactivityDays.min = "14"; inactivityDays.max = "365"; inactivityDays.step = "1"; inactivityDays.required = true;
      inactivityDays.value = String(config.inactivityDays ?? 30);
      inactivityLabel.append(inactivityDays);
      const cooldownLabel = node("label", "Do not contact the same customer again for (days)");
      const cooldownDays = node("input"); cooldownDays.name = "cooldownDays"; cooldownDays.type = "number";
      cooldownDays.min = "7"; cooldownDays.max = "180"; cooldownDays.step = "1"; cooldownDays.required = true;
      cooldownDays.value = String(config.cooldownDays ?? 30);
      cooldownLabel.append(cooldownDays);
      const capLabel = node("label", "Maximum recipients per daily run");
      const dailyLimit = node("input"); dailyLimit.name = "maxRecipientsPerRun"; dailyLimit.type = "number";
      dailyLimit.min = "1"; dailyLimit.max = "100"; dailyLimit.step = "1"; dailyLimit.required = true;
      dailyLimit.value = String(config.maxRecipientsPerRun ?? 25);
      capLabel.append(dailyLimit);
      const messageLabel = node("label", "Retention message");
      const template = node("textarea"); template.name = "messageTemplate"; template.rows = 4;
      template.maxLength = 1000; template.required = true;
      template.value = config.messageTemplate || "Hi {customerName}, we miss you! Visit {businessName} again soon. We would love to see you.";
      messageLabel.append(template);
      const offerTypeLabel = node("label", "Optional checkout offer");
      const offerType = node("select"); offerType.name = "offerType";
      [["NONE","No discount"],["PERCENT","Percentage discount"],["FIXED","Fixed amount discount"]]
        .forEach(([value,label]) => { const option=node("option",label); option.value=value; offerType.append(option); });
      offerType.value = config.offerType || "NONE";
      const discountLabel = node("label", "Discount value");
      const discount = node("input"); discount.name = "discountValue"; discount.type = "number";
      discount.min = "0.01"; discount.step = "0.01"; discount.value = config.discountValue ?? "";
      discountLabel.append(discount);
      const maxDiscountLabel = node("label", "Maximum discount for percentage offers");
      const maxDiscount = node("input"); maxDiscount.name = "maxDiscount"; maxDiscount.type = "number";
      maxDiscount.min = "0.01"; maxDiscount.step = "0.01"; maxDiscount.value = config.maxDiscount ?? "";
      maxDiscountLabel.append(maxDiscount);
      const offerDaysLabel = node("label", "Offer valid for (days)");
      const offerDays = node("input"); offerDays.name = "offerValidDays"; offerDays.type = "number";
      offerDays.min = "1"; offerDays.max = "30"; offerDays.step = "1";
      offerDays.value = String(config.offerValidDays ?? 7);
      offerDaysLabel.append(offerDays);
      const syncOfferFields = () => {
        const active = offerType.value !== "NONE";
        discount.disabled = !active;
        discount.required = active;
        discount.max = offerType.value === "PERCENT" ? "100" : "";
        maxDiscount.disabled = !active || offerType.value !== "PERCENT";
        offerDays.disabled = !active;
      };
      offerType.addEventListener("change", syncOfferFields);
      syncOfferFields();
      form.append(
        enabledLabel,inactivityLabel,cooldownLabel,capLabel,messageLabel,offerTypeLabel,offerType,
        discountLabel,discount,maxDiscountLabel,maxDiscount,offerDaysLabel,offerDays,
      );
      form.append(node("p", "Personalization tokens: {customerName} and {businessName}. When enabled, the first cycle starts shortly after saving; subsequent cycles are at least 24 hours apart. Each customer can receive at most one message per cooldown period."));
      const save = node("button", "Save retention settings", "primary"); save.type = "submit";
      form.append(save);

      const previewPanel = node("section", undefined, "panel");
      previewPanel.append(node("h2", "Eligible audience preview"));
      const renderPreview = (data) => {
        previewPanel.replaceChildren(node("h2", "Eligible audience preview"));
        const cards = node("div", undefined, "stats");
        [
          [data.lapsedCustomers, "Lapsed customers"],
          [data.optedInCustomers, "Opted-in customers"],
          [data.telegramLinkedCustomers, "Telegram linked"],
          [data.cooldownEligibleCustomers, "Passed cooldown"],
          [data.estimatedRecipients, "Recipients this run"],
        ].forEach(([value,label]) => {
          const stat = node("div", undefined, "stat");
          stat.append(node("b", value), node("span", label));
          cards.append(stat);
        });
        previewPanel.append(cards);
        previewPanel.append(node("small",
          `Trigger: no completed purchase for ${data.inactivityDays} days · Cooldown: ${data.cooldownDays} days · Daily cap: ${data.maxRecipientsPerRun}`,
          "crm-contact"));
      };
      renderPreview(preview);
      const actions = node("div", undefined, "crm-actions");
      const refresh = node("button", "Refresh audience preview", "secondary"); refresh.type = "button";
      refresh.addEventListener("click", async () => {
        refresh.disabled = true;
        try { renderPreview(await api(base + "/retention-automation/preview")); }
        catch (error) { message(error.message, "error"); }
        finally { refresh.disabled = false; }
      });
      const runNow = node("button", "Run retention campaign now", "primary"); runNow.type = "button";
      runNow.disabled = !config.enabled;
      runNow.addEventListener("click", async () => {
        const confirmed = window.confirm("Send a retention message to the currently eligible, opted-in Telegram customers? The configured daily recipient cap and cooldown will apply.");
        if (!confirmed) return;
        runNow.disabled = true;
        try {
          const result = await api(base + "/retention-automation/run-now", { method: "POST", body: JSON.stringify({}) });
          message(`Retention run finished: ${result.sentCount ?? 0} messages sent, ${result.failedCount ?? 0} failed.`, "success");
          await renderView();
        } catch (error) { message(error.message, "error"); }        finally { runNow.disabled = false; }
      });
      actions.append(refresh,runNow);
      previewPanel.append(actions);
      const history = node("section", undefined, "panel");
      history.append(node("h2", "Recent automation runs"));
      if (!snapshot.runs.length) history.append(node("p", "No retention runs yet."));
      snapshot.runs.forEach((run) => {
        const row = node("article", undefined, "item");
        row.append(node("strong", run.status.replaceAll("_"," "), "order-number"));
        row.append(node("small",
          `${new Date(run.startedAt).toLocaleString()} · ${run.sentCount}/${run.eligibleCount} sent · ${run.failedCount} failed · ${run.skippedCount} skipped`,
          "crm-contact"));
        if (run.campaign?.name) row.append(node("small", run.campaign.name, "crm-contact"));
        if (run.lastError) row.append(node("small", run.lastError, "error"));
        history.append(row);
      });
      addStandalonePlusAction(form, "Configure retention automation");
      root.append(form,previewPanel,history);
    } else if (state.view === "crm") {
      const summary = await api(base + "/crm/summary");
      const filterForm = node("form", undefined, "panel");
      filterForm.append(node("h2", "Customer segments"));
      const searchLabel = node("label", "Search customers");
      searchLabel.htmlFor = "crm-search";
      const search = node("input");
      search.id = "crm-search"; search.name = "search"; search.type = "search";
      search.placeholder = "Name, phone or email";
      const segmentLabel = node("label", "Segment");
      segmentLabel.htmlFor = "crm-segment";
      const segment = node("select");
      segment.id = "crm-segment"; segment.name = "segment";
      [
        ["ALL", "All customers"],
        ["NEW", "New customers"],
        ["REPEAT", "Repeat buyers"],
        ["AT_RISK", "At risk · no purchase in 30+ days"],
        ["NO_PURCHASE", "Never purchased"],
      ].forEach(([value, label]) => {
        const option = node("option", label); option.value = value; segment.append(option);
      });
      const filterButton = node("button", "Apply filters", "primary");
      filterButton.type = "submit";
      filterForm.append(searchLabel,search,segmentLabel,segment,filterButton);

      const attributedSales = Object.entries(summary.attributedSalesByCurrency || {})
        .map(([currency, amount]) => `${currency} ${Number(amount).toFixed(2)}`).join(" · ")
        || `${state.business.currency} 0.00`;
      const stats = node("div", undefined, "stats");
      [
        [summary.totalCustomers, "Total customers"],
        [summary.repeatCustomers, "Repeat buyers"],
        [summary.newCustomers, "New buyers · 30 days"],
        [summary.atRiskCustomers, "At risk · 30+ days"],
        [summary.neverPurchased, "Never purchased"],
        [attributedSales, "Customer-attributed sales"],
      ].forEach(([value, label]) => {
        const card = node("div", undefined, "stat");
        card.append(node("b", value), node("span", label));
        stats.append(card);
      });

      const customerPanel = node("section", undefined, "panel");
      customerPanel.append(node("h2", "Customer activity"));
      const loadCrmCustomers = async () => {
        const params = new URLSearchParams({ segment: segment.value, limit: "100" });
        const searchValue = search.value.trim();
        if (searchValue) params.set("search", searchValue);
        const records = await api(base + "/crm/customers?" + params.toString());
        customerPanel.replaceChildren(node("h2", "Customer activity"));
        if (!records.length) {
          customerPanel.append(node("p", "No customers match this segment or search."));
          return;
        }
        records.forEach((customer) => {
          const card = node("article", undefined, "crm-customer item");
          const heading = node("div", undefined, "order-heading");
          const displayName = customer.displayName
            || [customer.firstName, customer.lastName].filter(Boolean).join(" ")
            || "Unnamed customer";
          heading.append(node("strong", displayName, "order-number"));
          const segmentLabels = {
            NEW: "NEW", REPEAT: "REPEAT BUYER", AT_RISK: "AT RISK", NO_PURCHASE: "NO PURCHASE",
          };
          heading.append(node("span", segmentLabels[customer.segment] || customer.segment,
            `crm-segment-badge crm-segment-${String(customer.segment).toLowerCase()}`));
          card.append(heading);
          const contact = [customer.phone, customer.email].filter(Boolean).join(" · ");
          if (contact) card.append(node("small", contact, "crm-contact"));
          const metrics = node("div", undefined, "crm-metrics");
          const lifetimeValue = Object.entries(customer.lifetimeValueByCurrency || {})
            .map(([currency, amount]) => `${currency} ${Number(amount).toFixed(2)}`).join(" · ")
            || `${state.business.currency} 0.00`;
          metrics.append(
            node("span", `${customer.completedOrderCount} completed orders`),
            node("strong", `${lifetimeValue} lifetime value`),
          );
          card.append(metrics);
          if (customer.lastPurchaseAt) {
            const ago = customer.daysSinceLastPurchase === 0
              ? "today"
              : `${customer.daysSinceLastPurchase} days ago`;
            card.append(node("small", `Last purchase: ${new Date(customer.lastPurchaseAt).toLocaleDateString()} · ${ago}`, "crm-contact"));
          } else {
            card.append(node("small", "No completed purchase yet", "crm-contact"));
          }
          if (customer.notes) card.append(node("small", `Note: ${customer.notes}`, "crm-contact"));
          if (customer.recentPurchases?.length) {
            const history = node("div", undefined, "crm-history");
            history.append(node("strong", "Recent purchase history"));
            customer.recentPurchases.forEach((purchase) => {
              const purchaseRow = node("div", undefined, "crm-purchase");
              const purchaseLabel = `${purchase.orderNumber} · ${new Date(purchase.createdAt).toLocaleDateString()}`;
              purchaseRow.append(node("span", purchaseLabel));
              purchaseRow.append(node("strong", `${purchase.currency || state.business.currency} ${Number(purchase.total).toFixed(2)}`));
              if (purchase.items?.length) {
                purchaseRow.append(node("small", purchase.items.map((item) => `${item.productName} × ${Number(item.quantity)}`).join(" · ")));
              }
              history.append(purchaseRow);
            });
            card.append(history);
          }
          customerPanel.append(card);
        });
      };
      filterForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        filterButton.disabled = true;
        try { await loadCrmCustomers(); }
        catch (error) { message(error.message, "error"); }
        finally { filterButton.disabled = false; }
      });
      await loadCrmCustomers();
      root.append(stats, filterForm, customerPanel);
    } else if (state.view === "marketing") {
      const campaigns = await api(base + "/marketing/campaigns");
      const form = node("form", undefined, "panel");
      form.dataset.create = "marketing-campaign";
      form.append(node("h2", "Create a campaign draft"));
      const nameLabel = node("label", "Campaign name"); nameLabel.htmlFor = "campaign-name";
      const name = node("input"); name.id = "campaign-name"; name.name = "name"; name.required = true; name.maxLength = 120;
      const audienceLabel = node("label", "Target customer segment"); audienceLabel.htmlFor = "campaign-audience";
      const audience = node("select"); audience.id = "campaign-audience"; audience.name = "audienceSegment";
      [["ALL","All opted-in customers"],["NEW","New buyers"],["REPEAT","Repeat buyers"],["AT_RISK","At-risk customers"],["NO_PURCHASE","Never purchased"]]
        .forEach(([value,label]) => { const option = node("option",label); option.value = value; audience.append(option); });
      const messageLabel = node("label", "Campaign message"); messageLabel.htmlFor = "campaign-message";
      const campaignMessage = node("textarea"); campaignMessage.id = "campaign-message"; campaignMessage.name = "message";
      campaignMessage.required = true; campaignMessage.maxLength = 2000; campaignMessage.rows = 4;
      campaignMessage.placeholder = "Write your customer offer or announcement…";
      const promotionLabel = node("label", "Promotion details (optional)"); promotionLabel.htmlFor = "campaign-promotion";
      const promotion = node("input"); promotion.id = "campaign-promotion"; promotion.name = "promotionText";
      promotion.maxLength = 240; promotion.placeholder = "e.g. Free drink with lunch";
      const offerTypeLabel = node("label", "Checkout discount (optional)"); offerTypeLabel.htmlFor = "campaign-offer-type";
      const offerType = node("select"); offerType.id = "campaign-offer-type"; offerType.name = "offerType";
      [["NONE","No checkout discount"],["PERCENT","Percentage discount"],["FIXED","Fixed amount discount"]]
        .forEach(([value,label]) => { const option=node("option",label); option.value=value; offerType.append(option); });
      const discountValueLabel = node("label", "Discount value"); discountValueLabel.htmlFor = "campaign-discount-value";
      const discountValue = node("input"); discountValue.id = "campaign-discount-value"; discountValue.name = "discountValue";
      discountValue.type = "number"; discountValue.min = "0.01"; discountValue.step = "0.01";
      discountValue.placeholder = "e.g. 10 for 10% or 5.00 fixed";
      const maxDiscountLabel = node("label", "Maximum discount for percentage offers (optional)"); maxDiscountLabel.htmlFor = "campaign-max-discount";
      const maxDiscount = node("input"); maxDiscount.id = "campaign-max-discount"; maxDiscount.name = "maxDiscount";
      maxDiscount.type = "number"; maxDiscount.min = "0.01"; maxDiscount.step = "0.01";
      const maxRedemptionsLabel = node("label", "Maximum redemptions (optional)"); maxRedemptionsLabel.htmlFor = "campaign-max-redemptions";
      const maxRedemptions = node("input"); maxRedemptions.id = "campaign-max-redemptions"; maxRedemptions.name = "maxRedemptions";
      maxRedemptions.type = "number"; maxRedemptions.min = "1"; maxRedemptions.step = "1";
      const offerExpiryLabel = node("label", "Offer valid until (optional)"); offerExpiryLabel.htmlFor = "campaign-offer-expiry";
      const offerExpiry = node("input"); offerExpiry.id = "campaign-offer-expiry"; offerExpiry.name = "offerValidUntil";
      offerExpiry.type = "date"; offerExpiry.min = new Date().toISOString().slice(0,10);
      offerType.addEventListener("change", () => {
        const active = offerType.value !== "NONE";
        discountValue.required = active;
        discountValue.disabled = !active;
        maxDiscount.disabled = !active || offerType.value !== "PERCENT";
        maxRedemptions.disabled = !active;
        offerExpiry.disabled = !active;
        discountValue.max = offerType.value === "PERCENT" ? "100" : "";
      });
      offerType.dispatchEvent(new Event("change"));
      form.append(
        nameLabel,name,audienceLabel,audience,messageLabel,campaignMessage,
        promotionLabel,promotion,offerTypeLabel,offerType,discountValueLabel,discountValue,
        maxDiscountLabel,maxDiscount,maxRedemptionsLabel,maxRedemptions,offerExpiryLabel,offerExpiry,
      );
      const save = node("button", "Save campaign draft", "primary"); save.type = "submit"; form.append(save);
      form.append(node("p", "Campaigns are drafts until an authorised merchant chooses Send Telegram campaign and confirms. Delivery is limited to customers with both recorded marketing consent and a linked Telegram account."));
      const campaignPanel = node("section", undefined, "panel");
      campaignPanel.append(node("h2", "Campaign library"));
      if (!campaigns.length) campaignPanel.append(node("p", "No campaigns yet."));
      const previewPanel = node("section", undefined, "panel");
      previewPanel.append(node("h2", "Audience preview"), node("p", "Select Preview audience on a campaign to inspect eligible contacts."));
      campaigns.forEach((campaign) => {
        const card = node("article", undefined, "item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", campaign.name, "order-number"));
        heading.append(node("span", campaign.status, "crm-segment-badge"));
        card.append(heading);
        card.append(node("small", `Segment: ${campaign.audienceSegment.replaceAll("_", " ")} · ${new Date(campaign.createdAt).toLocaleDateString()}`, "crm-contact"));
        if (campaign.promotionText) card.append(node("small", `Offer: ${campaign.promotionText}`, "crm-contact"));
        const actions = node("div", undefined, "crm-actions");        const preview = node("button", "Preview audience", "secondary"); preview.type = "button";
        preview.addEventListener("click", async () => {
          preview.disabled = true;
          try {
            const audienceData = await api(base + `/marketing/campaigns/${encodeURIComponent(campaign.id)}/audience`);
            previewPanel.replaceChildren(node("h2", "Audience preview"));
            previewPanel.append(node("strong", `${audienceData.telegramLinkedCount} Telegram-linked and opted-in customers`, "order-total"));
            previewPanel.append(node("small", `${audienceData.audienceCount} customers opted in · ${audienceData.telegramLinkedCount} linked to Telegram`, "crm-contact"));
            previewPanel.append(node("small", `Segment: ${audienceData.audienceSegment.replaceAll("_", " ")} · Preview limit: 100`, "crm-contact"));
            if (!audienceData.recipients.length) previewPanel.append(node("p", "No opted-in customers currently match this segment."));
            audienceData.recipients.forEach((recipient) => {
              const who = recipient.displayName || [recipient.firstName,recipient.lastName].filter(Boolean).join(" ") || "Unnamed customer";
              previewPanel.append(node("strong", who));
              const contact = [recipient.phone,recipient.email].filter(Boolean).join(" · ");
              if (contact) previewPanel.append(node("small", contact, "crm-contact"));
            });
            if (audienceData.truncated) previewPanel.append(node("p", "Only the first 100 opted-in contacts are shown."));
          } catch (error) { message(error.message, "error"); }
          finally { preview.disabled = false; }
        });
        if (campaign.delivery) {
          const delivery = campaign.delivery;
          card.append(node("small",
            `Delivery: ${delivery.status} · ${delivery.sentCount}/${delivery.audienceCount} sent · ${delivery.failedCount} failed · ${delivery.skippedCount} skipped`,
            "crm-contact"));
          if (delivery.startedAt) card.append(node("small", `Started: ${new Date(delivery.startedAt).toLocaleString()}`, "crm-contact"));
          const results = node("button", "View results", "secondary"); results.type = "button";
          results.addEventListener("click", async () => {
            results.disabled = true;
            try {
              const performance = await api(base + `/marketing/campaigns/${encodeURIComponent(campaign.id)}/performance`);
              previewPanel.replaceChildren(node("h2", `Campaign results · ${performance.campaignName}`));
              const resultStats = node("div", undefined, "analytics-grid");
              const resultMetric = (value, label) => {
                const cardMetric = node("div", undefined, "stat");
                cardMetric.append(node("b", value), node("span", label));
                return cardMetric;
              };
              [
                [performance.delivery?.sentCount ?? 0, "Messages sent"],
                [performance.uniqueClicks, "Customers who clicked"],
                [performance.clickCount, "Total link visits"],
                [performance.convertedCustomers, "Customers converted"],
                [performance.convertedOrders, "Completed orders attributed"],
                [performance.reservedRedemptions, "Offers reserved"],
                [performance.redeemedOffers, "Offers redeemed"],
                [`${Number(performance.conversionRate).toFixed(1)}%`, "Click-to-customer conversion"],
              ].forEach(([value,label]) => resultStats.append(resultMetric(value,label)));
              previewPanel.append(resultStats);
              if (!performance.attributedRevenueByCurrency.length) {
                previewPanel.append(node("p", "No completed orders have been attributed to this campaign yet."));
              } else {
                performance.attributedRevenueByCurrency.forEach((row) => {
                  previewPanel.append(node("p", `Attributed sales: ${row.currency} ${Number(row.revenue).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})} · ${row.orderCount} orders`));
                });
              }
              performance.discountsAppliedByCurrency.forEach((row) => {
                previewPanel.append(node("p", `Discounts applied: ${row.currency} ${Number(row.discountAmount).toFixed(2)} · ${row.redemptionCount} redemptions`));
              });
              previewPanel.append(node("small", `Last-click attribution · ${performance.attributionWindowDays}-day window · Only completed orders count`, "crm-contact"));
              previewPanel.scrollIntoView({ behavior: "smooth", block: "start" });
            } catch (error) { message(error.message, "error"); }
            finally { results.disabled = false; }
          });
          actions.append(results);
        }
        const copy = node("button", "Copy message", "secondary"); copy.type = "button";
        copy.addEventListener("click", async () => {
          const textToCopy = [campaign.message,campaign.promotionText].filter(Boolean).join("\n\n");
          try { await navigator.clipboard.writeText(textToCopy); message("Campaign text copied.", "success"); }
          catch { message("Clipboard access is unavailable in this view.", "error"); }
        });
        actions.append(preview,copy);
        if (campaign.status === "DRAFT" && !campaign.delivery) {
          const send = node("button", "Send Telegram campaign", "primary");
          send.type = "button";
          send.addEventListener("click", async () => {
            send.disabled = true;
            try {
              const audienceData = await api(base + `/marketing/campaigns/${encodeURIComponent(campaign.id)}/audience`);
              const count = audienceData.telegramLinkedCount || 0;
              if (!count) {
                message("No customers are both opted in and linked to Telegram.", "error");
                return;
              }
              const confirmed = window.confirm(
                `Send this campaign to ${count} opted-in, Telegram-linked customers? This campaign can only be sent once.`,
              );
              if (!confirmed) return;
              const delivery = await api(base + `/marketing/campaigns/${encodeURIComponent(campaign.id)}/send`, {
                method: "POST", body: JSON.stringify({}),
              });
              message(`Telegram campaign finished: ${delivery.sentCount} sent, ${delivery.failedCount} failed, ${delivery.skippedCount} skipped.`,
                delivery.failedCount ? "error" : "success");
              await renderView();
            } catch (error) { message(error.message, "error"); }
            finally { send.disabled = false; }
          });
          actions.append(send);
        }
        if (campaign.status === "DRAFT") {
          const archive = node("button", "Archive", "secondary"); archive.type = "button";
          archive.addEventListener("click", async () => {
            archive.disabled = true;
            try {
              await api(base + `/marketing/campaigns/${encodeURIComponent(campaign.id)}`, {
                method: "PATCH", body: JSON.stringify({ status: "ARCHIVED" }),
              });
              message("Campaign archived.", "success"); await renderView();
            } catch (error) { message(error.message, "error"); archive.disabled = false; }
          });
          actions.append(archive);
        }
        card.append(actions);
        campaignPanel.append(card);
      });
      addPlusAction(campaignPanel, form, "Create campaign");
      root.append(campaignPanel,previewPanel);
    } else if (state.view === "loyalty") {
      const [accounts, customers] = await Promise.all([api(base + "/loyalty/accounts"),api(base + "/customers?limit=100")]);
      const canManageMembership = ["OWNER","ADMIN"].includes(state.business.role);
      const memberCount = accounts.filter((account) => account.customer?.membershipCard).length;
      const activeCount = accounts.filter((account) => account.customer?.membershipCard?.status === "ACTIVE").length;
      const summary = node("section", undefined, "panel");
      summary.append(node("h2", "Membership overview"));
      const summaryStats = node("div", undefined, "stats");
      [[memberCount,"Members"],[activeCount,"Active cards"],[accounts.reduce((sum,a)=>sum+Number(a.balance||0),0).toLocaleString(),"Outstanding points"]]
        .forEach(([value,label]) => { const stat=node("div",undefined,"stat");stat.append(node("b",value),node("span",label));summaryStats.append(stat); });
      summary.append(summaryStats);
      root.append(summary);

      const lookupPanel = node("section", undefined, "panel");
      lookupPanel.append(node("h2", "Find / scan a member"));
      const lookupForm = node("form", undefined, "inline-create-form");
      const lookupInput = node("input"); lookupInput.placeholder = "Member number (e.g. SB-...)"; lookupInput.required = true;
      lookupInput.autocomplete = "off";
      const lookupButton = node("button", "Find member", "primary"); lookupButton.type = "submit";
      const scanButton = node("button", "Scan QR", "secondary"); scanButton.type = "button";
      lookupForm.append(lookupInput,lookupButton,scanButton);
      const lookupResult = node("div");
      lookupPanel.append(lookupForm,lookupResult);
      root.append(lookupPanel);
      lookupForm.addEventListener("submit", async (event) => {
        event.preventDefault(); lookupButton.disabled = true; lookupResult.replaceChildren();
        try {
          const member = await api(base + "/membership-cards/" + encodeURIComponent(lookupInput.value.trim()));
          const detail = node("article", undefined, "item");
          detail.append(node("strong", member.customer?.displayName || member.customer?.firstName || "Member"));
          detail.append(node("small", member.memberNumber + " · " + member.status));
          detail.append(node("strong", Number(member.customer?.loyaltyAccount?.balance || 0) + " points"));
          lookupResult.append(detail);
        } catch(error) { lookupResult.append(node("p", error.message)); }
        finally { lookupButton.disabled = false; }
      });
      scanButton.addEventListener("click", async () => {
        if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
          message("QR scanning is not supported in this browser. Enter the member number manually.", "error"); return;
        }
        let stream;
        const dialog = node("section", undefined, "panel");
        const video = node("video"); video.setAttribute("playsinline",""); video.autoplay = true; video.muted = true;
        video.style.width = "100%"; video.style.maxHeight = "280px"; video.style.objectFit = "cover";
        const close = node("button","Stop scanner","secondary"); close.type="button";
        dialog.append(video,close); lookupPanel.append(dialog);
        let stopped=false;
        const stop=()=>{stopped=true;stream?.getTracks().forEach(track=>track.stop());dialog.remove();};
        close.addEventListener("click",stop);
        try {
          stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
          video.srcObject=stream; await video.play();
          const detector=new BarcodeDetector({formats:["qr_code"]});
          while(!stopped){
            const codes=await detector.detect(video);
            if(codes.length){
              const raw=String(codes[0].rawValue||"");
              const match=/^SMARTBIZ\|MEMBER\|([A-Za-z0-9_-]+)$/.exec(raw);
              if(match){lookupInput.value=match[1];stop();lookupForm.requestSubmit();break;}
            }
            await new Promise(resolve=>requestAnimationFrame(resolve));
          }
        } catch(error) { stop(); message("Could not access the camera. Check browser permission or enter the member number manually.", "error"); }
      });
      const form = node("form", undefined, "panel");
      form.dataset.create = "loyalty-transaction";
      form.append(node("h2", "Record loyalty points"));
      const customerLabel = node("label", "Customer"); customerLabel.htmlFor = "loyalty-customer";
      const customerSelect = node("select"); customerSelect.id = "loyalty-customer"; customerSelect.name = "customerId"; customerSelect.required = true;
      const placeholder = node("option", "Select a customer"); placeholder.value = ""; customerSelect.append(placeholder);
      customers.forEach((customer) => {
        const label = customer.displayName || customer.phone || customer.email || customer.id;
        const option = node("option", label); option.value = customer.id; customerSelect.append(option);
      });
      const actionLabel = node("label", "Action"); actionLabel.htmlFor = "loyalty-type";
      const action = node("select"); action.id = "loyalty-type"; action.name = "type";
      [["EARN","Award points"],["REDEEM","Redeem points"],["ADJUST","Adjust balance"]]
        .forEach(([value,label]) => { const option = node("option",label); option.value = value; action.append(option); });
      const directionField = node("div");
      const directionLabel = node("label", "Adjustment direction"); directionLabel.htmlFor = "loyalty-direction";
      const direction = node("select"); direction.id = "loyalty-direction"; direction.name = "direction";
      [["ADD","Add points"],["SUBTRACT","Remove points"]]
        .forEach(([value,label]) => { const option = node("option",label); option.value = value; direction.append(option); });
      directionField.append(directionLabel,direction);
      directionField.classList.add("hidden");
      action.addEventListener("change", () => directionField.classList.toggle("hidden", action.value !== "ADJUST"));
      const pointsLabel = node("label", "Points"); pointsLabel.htmlFor = "loyalty-points";
      const points = node("input"); points.id = "loyalty-points"; points.name = "points"; points.type = "number";
      points.min = "1"; points.max = "1000000"; points.step = "1"; points.required = true;
      const reasonLabel = node("label", "Reason / reference"); reasonLabel.htmlFor = "loyalty-reason";
      const reason = node("input"); reason.id = "loyalty-reason"; reason.name = "reason"; reason.required = true; reason.maxLength = 240;
      reason.placeholder = "e.g. Birthday reward, purchase, redemption";
      form.append(customerLabel,customerSelect,actionLabel,action,directionField,pointsLabel,points,reasonLabel,reason);
      const submit = node("button", "Save points transaction", "primary"); submit.type = "submit";
      if (!customers.length || !["OWNER","ADMIN","MANAGER"].includes(state.business.role)) submit.disabled = true;
      form.append(submit,node("p", "Points are managed manually by authorised staff. Redemptions reduce the balance and are recorded in the loyalty ledger; order discounts are not applied automatically."));
      const accountsPanel = node("section", undefined, "panel");
      accountsPanel.append(node("h2", "Loyalty balances and history"));
      if (!accounts.length) accountsPanel.append(node("p", "No loyalty point accounts yet."));
      accounts.forEach((account) => {
        const card = node("article", undefined, "item");
        const displayName = account.customer?.displayName || account.customer?.phone || account.customerId;
        card.append(node("strong", displayName));
        card.append(node("strong", `${Number(account.balance)} points`, "order-total"));
        if (account.customer?.membershipCard) {
          const membership = account.customer.membershipCard;
          card.append(node("small", "Member " + membership.memberNumber + " · " + membership.status, "crm-contact"));
          if (canManageMembership) {
            const statusButton = node("button", membership.status === "ACTIVE" ? "Suspend membership" : "Reactivate membership", "secondary");
            statusButton.type = "button";
            statusButton.addEventListener("click", async () => {
              statusButton.disabled = true;
              try {
                const next = membership.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
                await api(base + "/membership-cards/" + encodeURIComponent(membership.id) + "/status", {
                  method: "PATCH", body: JSON.stringify({ status: next }),
                });
                message(next === "ACTIVE" ? "Membership reactivated." : "Membership suspended.", "success");
                await renderView();
              } catch(error) { message(error.message,"error"); statusButton.disabled=false; }
            });
            card.append(statusButton);
          }
        }
        (account.transactions || []).forEach((entry) => {
          const sign = entry.pointsChange > 0 ? "+" : "";
          const actor = entry.createdBy
            ? [entry.createdBy.firstName,entry.createdBy.lastName].filter(Boolean).join(" ") || entry.createdBy.username
            : "";
          card.append(node("small", `${entry.type} ${sign}${entry.pointsChange} · ${entry.reason}${actor ? " · " + actor : ""} · ${new Date(entry.createdAt).toLocaleDateString()}`, "crm-contact"));
        });
        accountsPanel.append(card);
      });
      addPlusAction(accountsPanel, form, "Record loyalty points");
      root.append(accountsPanel);
    } else if (state.view === "customers") {
      const records = await api(base + "/customers?" + listQuery("customers"));
      const form = node("form", undefined, "panel");
      form.dataset.create = "customer";
      const serviceBusiness = ["SERVICE", "CLINIC"].includes(state.business.type);
      form.append(node("h2", serviceBusiness ? "Add a client" : "Add a customer"));
      [["displayName",serviceBusiness ? "Client name" : "Customer name","text"],["phone","Phone","tel"],["email","Email","email"]].forEach(([name,label,type]) => {
        const caption = node("label", label); caption.htmlFor = "customer-" + name;
        const input = node("input"); input.id = "customer-" + name; input.name = name; input.type = type;
        if (name === "displayName") input.required = true;
        form.append(caption,input);
      });
      const consentLabel = node("label", serviceBusiness ? "Client explicitly agreed to receive marketing updates" : "Customer explicitly agreed to receive marketing updates");
      consentLabel.htmlFor = "customer-marketing-opt-in";
      const consent = node("input"); consent.id = "customer-marketing-opt-in"; consent.name = "marketingOptIn"; consent.type = "checkbox";
      form.append(consentLabel,consent,node("p","Only opt a customer in after they have explicitly agreed. Existing preferences can be updated below."));
      const submit = node("button", "Save customer", "primary"); submit.type = "submit"; form.append(submit);
      const customerPanel = node("section", undefined, "panel");
      customerPanel.append(node("h2", serviceBusiness ? "Client list" : "Customer list"));
      customerPanel.append(listControls("customers", { searchPlaceholder: "Search name, phone or email..." }));
      if (!records.length) customerPanel.append(node("p", "No customers yet."));
      const canManageConsent = ["OWNER","ADMIN","MANAGER"].includes(state.business.role);
      records.forEach((customer) => {
        const card = node("article", undefined, "item");
        const name = customer.displayName || [customer.firstName,customer.lastName].filter(Boolean).join(" ") || "Unnamed customer";
        card.append(node("strong", name));
        const contact = [customer.phone,customer.email].filter(Boolean).join(" · ");
        if (contact) card.append(node("small", contact, "crm-contact"));
        if (customer.phoneVerifiedAt) card.append(node("small", "Phone verified", "crm-contact"));
        if (customer.membershipCard?.status === "ACTIVE") card.append(node("small", "Membership: " + customer.membershipCard.memberNumber, "crm-contact"));        card.append(node("small", customer.marketingOptIn ? "Marketing: opted in" : "Marketing: not opted in", "crm-contact"));
        card.append(node("small", customer.telegramLinked ? "Telegram: linked" : "Telegram: not linked", "crm-contact"));
        if (customer.marketingConsentUpdatedAt) {
          card.append(node("small", `Preference updated: ${new Date(customer.marketingConsentUpdatedAt).toLocaleString()}`, "crm-contact"));
        }
        const consentButton = node("button", customer.marketingOptIn ? "Remove marketing consent" : "Record marketing opt-in", "secondary");
        consentButton.type = "button";
        consentButton.disabled = !canManageConsent;
        consentButton.addEventListener("click", async () => {
          consentButton.disabled = true;
          try {
            const nextValue = !customer.marketingOptIn;
            await api(base + `/customers/${encodeURIComponent(customer.id)}/marketing-consent`, {
              method: "PATCH", body: JSON.stringify({ marketingOptIn: nextValue }),
            });
            message(nextValue ? "Marketing opt-in recorded." : "Marketing consent removed.", "success");
            await renderView();
          } catch (error) { message(error.message, "error"); consentButton.disabled = false; }
        });
        card.append(consentButton);
        if (customer.marketingOptIn && !customer.telegramLinked && canManageConsent) {
          const linkButton = node("button", "Create Telegram link", "secondary");
          linkButton.type = "button";
          linkButton.addEventListener("click", async () => {
            linkButton.disabled = true;
            try {
              const result = await api(base + `/customers/${encodeURIComponent(customer.id)}/telegram-link`, {
                method: "POST", body: JSON.stringify({}),
              });
              try {
                await navigator.clipboard.writeText(result.startUrl);
                message("One-time Telegram link copied. Send it to the customer within 24 hours.", "success");
              } catch {
                window.prompt("Copy this one-time Telegram link and send it to the customer:", result.startUrl);
              }
            } catch (error) { message(error.message, "error"); }
            finally { linkButton.disabled = false; }
          });
          card.append(linkButton);
        }
        customerPanel.append(card);
      });
      customerPanel.append(listPager("customers", records.length));
      addPlusAction(customerPanel, form, serviceBusiness ? "Add client" : "Add customer");
      root.append(customerPanel);
    } else if (state.view === "orders") {
      const [records, products, customers] = await Promise.all([api(base + "/orders?" + listQuery("orders")), api(base + "/products?status=ACTIVE&limit=100"), api(base + "/customers?limit=100")]);
      const form = node("form", undefined, "panel"); form.dataset.create = "order";
      form.append(node("h2", "Create an order"));
      const customerLabel = node("label", "Customer (optional)"); customerLabel.htmlFor = "order-customer";
      const customerSelect = node("select"); customerSelect.id = "order-customer"; customerSelect.name = "customerId";
      const none = node("option", "Walk-in customer"); none.value = ""; customerSelect.append(none);
      customers.forEach((customer) => { const option=node("option",customer.displayName || customer.phone || customer.id); option.value=customer.id; customerSelect.append(option); });
      form.append(customerLabel,customerSelect);
      const offerLabel = node("label", "Eligible campaign offer (optional)"); offerLabel.htmlFor = "order-campaign-offer";
      const offerSelect = node("select"); offerSelect.id = "order-campaign-offer"; offerSelect.name = "campaignId"; offerSelect.disabled = true;
      const noOffer = node("option", "Select a customer to check offers"); noOffer.value = ""; offerSelect.append(noOffer);
      const offerHint = node("p", "Offers appear only for this customer's clicked campaign links within the 7-day attribution window. SmartBiz calculates the discount at checkout.");
      offerHint.className = "analytics-note";
      customerSelect.addEventListener("change", async () => {
        offerSelect.disabled = true;
        offerSelect.replaceChildren();
        const placeholder = node("option", "Checking eligible offers…"); placeholder.value = ""; offerSelect.append(placeholder);
        offerHint.textContent = "Checking campaign offer eligibility…";
        const customerId = customerSelect.value;
        if (!customerId) {
          placeholder.textContent = "Select a customer to check offers";
          offerHint.textContent = "Walk-in orders cannot redeem customer-specific campaign offers.";
          return;
        }
        try {
          const offers = await api(base + `/marketing/offers/eligible?customerId=${encodeURIComponent(customerId)}`);
          offerSelect.replaceChildren();
          const noneOffer = node("option", "No campaign offer"); noneOffer.value = ""; offerSelect.append(noneOffer);
          offers.forEach((offer) => {
            const discountText = offer.offerType === "PERCENT"
              ? `${Number(offer.discountValue)}% off${offer.maxDiscount ? ` (max ${state.business.currency} ${Number(offer.maxDiscount).toFixed(2)})` : ""}`
              : `${state.business.currency} ${Number(offer.discountValue).toFixed(2)} off`;
            const expiryText = offer.offerValidUntil ? ` · valid until ${new Date(offer.offerValidUntil).toLocaleDateString()}` : "";
            const option = node("option", `${offer.campaignName} · ${discountText}${expiryText}`);
            option.value = offer.campaignId;
            offerSelect.append(option);
          });
          offerSelect.disabled = false;
          offerHint.textContent = offers.length
            ? `${offers.length} eligible offer(s). Each customer can redeem each campaign once. The server validates availability and calculates the final discount.`
            : "No eligible campaign offers. The customer must have clicked a delivered offer within the last 7 days.";
        } catch (error) {
          offerSelect.replaceChildren();
          const unavailable = node("option", "Offers unavailable"); unavailable.value = ""; offerSelect.append(unavailable);
          offerHint.textContent = error.message;
        }
      });
      form.append(offerLabel,offerSelect,offerHint);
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
      ordersPanel.append(listControls("orders", { searchPlaceholder: "Search order, customer or phone...", dates: true, statuses: [["PENDING","Pending"],["CONFIRMED","Confirmed"],["PREPARING","Preparing"],["READY","Ready"],["COMPLETED","Completed"],["CANCELED","Canceled"]] }));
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
        card.append(node("strong", `${order.currency || state.business.currency} ${Number(order.total).toFixed(2)}`, "order-total"));
        if (Number(order.discount) > 0) {
          card.append(node("small", `Campaign discount: ${order.currency || state.business.currency} ${Number(order.discount).toFixed(2)}${order.offerRedemption?.status ? ` · ${order.offerRedemption.status.toLowerCase()}` : ""}`, "crm-contact"));
        }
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
      ordersPanel.append(listPager("orders", records.length));
      addPlusAction(ordersPanel, form, "Create order");
      root.append(ordersPanel);
    } else if (state.view === "payments") {
      const [records, orders] = await Promise.all([api(base + "/payments"), api(base + "/orders")]);
      const reservedByOrder = new Map();
      records.forEach((payment) => {
        if (["PENDING", "VERIFYING", "VERIFIED"].includes(payment.status)) {
          reservedByOrder.set(payment.orderId, (reservedByOrder.get(payment.orderId) || 0) + Number(payment.amount));
        }
      });
      const payableOrders = orders.filter((order) => {
        const outstanding = Number(order.total) - (reservedByOrder.get(order.id) || 0);
        return order.status !== "CANCELED" && outstanding > 0.000001;
      });
      const canManagePayments = ["OWNER", "ADMIN", "MANAGER"].includes(state.business.role);
      const canRefundPayments = ["OWNER", "ADMIN"].includes(state.business.role);
      const form = node("form", undefined, "panel");      form.dataset.create = "payment";
      form.append(node("h2", "Record a payment"));
      if (!canManagePayments) form.append(node("p", "Only owners, admins and managers can record or update payments."));
      const orderLabel = node("label", "Order"); orderLabel.htmlFor = "payment-order";
      const orderSelect = node("select"); orderSelect.id = "payment-order"; orderSelect.name = "orderId"; orderSelect.required = true;
      payableOrders.forEach((order) => {
        const balance = Number(order.total) - (reservedByOrder.get(order.id) || 0);
        const option = node("option", `${order.orderNumber} · Balance ${order.currency || state.business.currency} ${balance.toFixed(2)}`);
        option.value = order.id;
        orderSelect.append(option);
      });
      if (!payableOrders.length) {
        const option = node("option", "No orders with an outstanding balance");
        option.value = "";
        orderSelect.append(option);
      }
      form.append(orderLabel, orderSelect);

      const methodLabel = node("label", "Payment method"); methodLabel.htmlFor = "payment-method";
      const method = node("select"); method.id = "payment-method"; method.name = "method";
      [["KHQR", "KHQR"], ["CASH", "Cash"], ["BANK_TRANSFER", "Bank transfer"], ["OTHER", "Other"]]
        .forEach(([value, label]) => { const option = node("option", label); option.value = value; method.append(option); });
      form.append(methodLabel, method);

      const amountLabel = node("label", "Payment amount"); amountLabel.htmlFor = "payment-amount";
      const amount = node("input"); amount.id = "payment-amount"; amount.name = "amount"; amount.type = "number";
      amount.min = "0.01"; amount.step = "0.01"; amount.required = true;
      form.append(amountLabel, amount);

      const referenceLabel = node("label", "Transaction reference (optional)"); referenceLabel.htmlFor = "payment-reference";
      const reference = node("input"); reference.id = "payment-reference"; reference.name = "providerReference";
      reference.type = "text"; reference.maxLength = 160;
      form.append(referenceLabel, reference);
      form.append(node("p", "New records stay pending until a manager confirms the funds were received."));
      const submit = node("button", "Save payment", "primary"); submit.type = "submit";
      if (!canManagePayments || !payableOrders.length) submit.disabled = true;
      form.append(submit);

      const paymentsPanel = node("section", undefined, "panel");
      paymentsPanel.append(node("h2", "Payment records"));
      if (!records.length) paymentsPanel.append(node("p", "No payments recorded yet."));
      const transitions = {
        PENDING: ["VERIFYING", "VERIFIED", "FAILED"],
        VERIFYING: ["VERIFIED", "FAILED"],
        VERIFIED: ["REFUNDED"],
        FAILED: ["PENDING"],
        REFUNDED: [],
      };
      records.forEach((payment) => {
        const card = node("article", undefined, "payment-card item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", payment.order?.orderNumber || "Order", "order-number"));
        heading.append(node("span", payment.status, `payment-status-badge payment-status-${String(payment.status).toLowerCase()}`));
        card.append(heading);
        card.append(node("strong", `${payment.currency || state.business.currency} ${Number(payment.amount).toFixed(2)}`, "order-total"));
        const methodNames = { KHQR: "KHQR", CASH: "Cash", BANK_TRANSFER: "Bank transfer", OTHER: "Other" };
        card.append(node("small", methodNames[payment.method] || payment.method, "order-products"));
        if (payment.providerReference) card.append(node("small", `Reference: ${payment.providerReference}`, "order-history"));
        if (payment.createdAt) card.append(node("small", `Recorded: ${new Date(payment.createdAt).toLocaleString()}`, "order-history"));
        if (payment.verifiedAt) card.append(node("small", `Verified: ${new Date(payment.verifiedAt).toLocaleString()}`, "order-history"));
        const latest = payment.statusHistory?.[0];
        if (latest?.createdAt) {
          const actor = latest.changedBy
            ? [latest.changedBy.firstName, latest.changedBy.lastName].filter(Boolean).join(" ") || latest.changedBy.username
            : "";
          card.append(node("small", `Last status update: ${new Date(latest.createdAt).toLocaleString()}${actor ? ` · ${actor}` : ""}`, "order-history"));
        }
        const nextStatuses = (transitions[payment.status] || []).filter((status) => status !== "REFUNDED" || canRefundPayments);
        if (canManagePayments && nextStatuses.length) {
          const controls = node("div", undefined, "order-status-controls");
          const select = node("select");
          select.setAttribute("aria-label", `Next status for payment ${payment.id}`);
          const placeholder = node("option", "Choose payment action…"); placeholder.value = ""; placeholder.selected = true;
          select.append(placeholder);
          nextStatuses.forEach((status) => {
            const label = { VERIFYING: "Mark verifying", VERIFIED: "Confirm received", FAILED: "Mark failed", PENDING: "Reopen pending", REFUNDED: "Record refunded" }[status] || status;
            const option = node("option", label); option.value = status; select.append(option);
          });
          const update = node("button", "Update payment", "primary order-update-button");
          update.type = "button"; update.disabled = true;
          select.addEventListener("change", () => { update.disabled = !select.value; });
          update.addEventListener("click", async () => {
            if (!select.value) return;
            update.disabled = true; select.disabled = true;
            try {
              await api(`${base}/payments/${encodeURIComponent(payment.id)}/status`, {
                method: "PATCH", body: JSON.stringify({ status: select.value }),
              });
              message("Payment status updated.", "success");
              await renderView();
            } catch (error) {
              message(error.message, "error");
              select.disabled = false; update.disabled = false;
            }
          });
          controls.append(select, update);
          card.append(controls);
        }
        paymentsPanel.append(card);
      });
      addPlusAction(paymentsPanel, form, "Record payment");
      root.append(paymentsPanel);
    } else if (state.view === "inventory") {
      const [records, products, movements] = await Promise.all([
        api(base + "/inventory"), api(base + "/products"), api(base + "/inventory/movements?limit=30"),
      ]);
      const trackedProducts = products.filter((product) => product.trackInventory);
      const inventoryByProduct = new Map(records.map((record) => [record.productId, record]));
      const adjustment = node("form", undefined, "panel");
      adjustment.dataset.create = "inventory";
      adjustment.append(node("h2", "Adjust stock"));
      if (!trackedProducts.length) adjustment.append(node("p", "Enable inventory tracking when adding a product before recording stock."));
      const productLabel = node("label", "Tracked product"); productLabel.htmlFor = "stock-product";
      const productSelect = node("select"); productSelect.id = "stock-product"; productSelect.name = "productId"; productSelect.required = true;
      trackedProducts.forEach((product) => {
        const option = node("option", product.name); option.value = product.id; productSelect.append(option);
      });
      const quantityLabel = node("label", "Quantity change (+ add, − remove)"); quantityLabel.htmlFor = "stock-quantity";
      const quantity = node("input"); quantity.id = "stock-quantity"; quantity.name = "quantityChange";
      quantity.type = "number"; quantity.step = "0.001"; quantity.required = true;
      const unitLabel = node("label", "Stock unit"); unitLabel.htmlFor = "stock-unit";
      const unit = node("input"); unit.id = "stock-unit"; unit.name = "unit"; unit.type = "text";
      unit.maxLength = 30;
      const syncUnit = () => { unit.value = inventoryByProduct.get(productSelect.value)?.unit || "unit"; };
      productSelect.addEventListener("change", syncUnit);
      syncUnit();
      const typeLabel = node("label", "Movement type"); typeLabel.htmlFor = "stock-type";
      const type = node("select"); type.id = "stock-type"; type.name = "type";
      [["OPENING","Opening stock"],["PURCHASE","Purchase"],["ADJUSTMENT","Adjustment"],["RETURN","Return"],["WASTE","Waste"]]
        .forEach(([value,label]) => { const option = node("option",label); option.value = value; type.append(option); });
      const reasonLabel = node("label", "Note (optional)"); reasonLabel.htmlFor = "stock-reason";
      const reason = node("input"); reason.id = "stock-reason"; reason.name = "reason"; reason.type = "text"; reason.maxLength = 500;
      const saveAdjustment = node("button", "Save stock adjustment", "primary"); saveAdjustment.type = "submit";
      if (!trackedProducts.length) saveAdjustment.disabled = true;
      adjustment.append(productLabel,productSelect,quantityLabel,quantity,unitLabel,unit,typeLabel,type,reasonLabel,reason,saveAdjustment);

      const thresholds = node("form", undefined, "panel");
      thresholds.dataset.create = "inventory-threshold";
      thresholds.append(node("h2", "Low-stock alert"));
      const thresholdProductLabel = node("label", "Product"); thresholdProductLabel.htmlFor = "threshold-product";
      const thresholdProduct = node("select"); thresholdProduct.id = "threshold-product"; thresholdProduct.name = "productId";
      thresholdProduct.required = true;
      trackedProducts.forEach((product) => {
        const option = node("option", product.name); option.value = product.id; thresholdProduct.append(option);
      });
      const thresholdLabel = node("label", "Alert when stock reaches (leave blank to disable)");
      thresholdLabel.htmlFor = "low-stock-at";
      const threshold = node("input"); threshold.id = "low-stock-at"; threshold.name = "lowStockAt";
      threshold.type = "number"; threshold.min = "0"; threshold.step = "0.001";
      const saveThreshold = node("button", "Save alert threshold", "primary"); saveThreshold.type = "submit";
      if (!trackedProducts.length) saveThreshold.disabled = true;
      const syncThreshold = () => {
        const current = inventoryByProduct.get(thresholdProduct.value);
        threshold.value = current?.lowStockAt === null || current?.lowStockAt === undefined ? "" : String(current.lowStockAt);
      };
      thresholdProduct.addEventListener("change", syncThreshold);
      syncThreshold();
      thresholds.append(thresholdProductLabel,thresholdProduct,thresholdLabel,threshold,saveThreshold);

      const stockPanel = node("section", undefined, "panel");
      stockPanel.append(node("h2", "Current stock"));
      if (!records.length) stockPanel.append(node("p", "No stock records yet. Add opening stock to start tracking."));
      records.forEach((record) => {
        const card = node("article", undefined, "item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", record.product?.name || record.productId, "order-number"));
        if (record.lowStock) heading.append(node("span", "LOW STOCK", "low-stock-badge"));
        card.append(heading);
        card.append(node("strong", `${Number(record.quantity).toFixed(3)} ${record.unit || "unit"}`, "order-total"));
        card.append(node("small", record.lowStockAt === null
          ? "No low-stock threshold configured"
          : `Alert threshold: ${Number(record.lowStockAt).toFixed(3)} ${record.unit || "unit"}`, "order-history"));
        if (record.product?.sku) card.append(node("small", `SKU: ${record.product.sku}`, "order-history"));
        stockPanel.append(card);
      });

      const movementPanel = node("section", undefined, "panel");
      movementPanel.append(node("h2", "Recent stock movements"));
      if (!movements.length) movementPanel.append(node("p", "No stock movements recorded yet."));
      const movementNames = { OPENING: "Opening", PURCHASE: "Purchase", SALE: "Order sale", ADJUSTMENT: "Adjustment", RETURN: "Return", WASTE: "Waste" };
      movements.forEach((movement) => {
        const row = node("article", undefined, "item");
        const heading = node("div", undefined, "order-heading");
        heading.append(node("strong", movement.product?.name || movement.productId));
        heading.append(node("span", movementNames[movement.type] || movement.type, "muted"));
        row.append(heading);
        row.append(node("strong", `${Number(movement.quantity) > 0 ? "+" : ""}${Number(movement.quantity).toFixed(3)}`, "order-total"));
        if (movement.reason) row.append(node("small", movement.reason, "order-history"));
        if (movement.createdAt) row.append(node("small", new Date(movement.createdAt).toLocaleString(), "order-history"));
        movementPanel.append(row);
      });
      addPlusAction(stockPanel, adjustment, "Adjust stock");
      addPlusAction(stockPanel, thresholds, "Set low-stock alert");
      root.append(stockPanel, movementPanel);

    } else if (state.view === "billing") {
      const snapshot = await api(base + "/subscription/billing");
      const panel = node("section", undefined, "panel");
      panel.append(node("h2", "SmartBiz plans & billing"));
      const current = snapshot.subscription;      panel.append(node("p", current
        ? "Current plan: " + current.planName + " · " + current.status + (current.currentPeriodEnd ? " · ends " + new Date(current.currentPeriodEnd).toLocaleDateString() : "")
        : "No subscription record found."));
      if (current && current.earlyAdopter) panel.append(node("p", "Early-adopter protection: USD 5 per month while this subscription remains continuously active."));
      const plansPanel = node("section", undefined, "panel");
      plansPanel.append(node("h2", "Choose a plan"));
      const planSelect = node("select"); planSelect.id = "billing-plan";
      [["PRO","Pro"],["PRO_PLUS","Pro+"]].forEach(([code,label]) => {
        const option = node("option", label); option.value = code; planSelect.append(option);
      });
      if (current && current.planCode === "PRO_PLUS") planSelect.value = "PRO_PLUS";
      const intervalSelect = node("select"); intervalSelect.id = "billing-interval";
      [["MONTHLY","Monthly"],["ANNUAL","Annual"]].forEach(([value,label]) => {
        const option = node("option", label); option.value = value; intervalSelect.append(option);
      });
      const priceText = () => {
        const selected = snapshot.plans.find((plan) => plan.code === planSelect.value);
        if (!selected) return "";
        const value = Number(intervalSelect.value === "MONTHLY" ? selected.monthlyPrice : selected.annualPrice);
        const early = snapshot.earlyAdopterOffer.available && planSelect.value === "PRO" && intervalSelect.value === "MONTHLY";
        return early ? "Early-adopter price: USD 5.00/month for the first 100 eligible paying merchants."
          : "Price: USD " + value.toFixed(2) + " per " + intervalSelect.value.toLowerCase() + " period.";
      };
      const price = node("p", priceText());
      const updatePrice = () => { price.textContent = priceText(); };
      planSelect.addEventListener("change", updatePrice);
      intervalSelect.addEventListener("change", updatePrice);
      const createInvoice = node("button", "Create payment request", "primary");
      createInvoice.type = "button";
      createInvoice.addEventListener("click", async () => {
        createInvoice.disabled = true;
        try {
          const invoice = await api(base + "/subscription/invoices", {
            method: "POST",
            body: JSON.stringify({ planCode: planSelect.value, billingInterval: intervalSelect.value }),
          });
          message("Payment request " + invoice.invoiceNumber + " created for USD " + Number(invoice.amount).toFixed(2) + ". Paid access activates only after verification.", "success");
          await renderView();
        } catch (error) { message(error.message, "error"); }
        finally { createInvoice.disabled = false; }
      });
      plansPanel.append(node("label", "Plan"),planSelect,node("label", "Billing period"),intervalSelect,price,createInvoice);
      if (snapshot.earlyAdopterOffer.available) plansPanel.append(node("p", "First-100 offer: " + snapshot.earlyAdopterOffer.remaining + " places currently available."));
      if (snapshot.paymentInstructions) plansPanel.append(node("p", snapshot.paymentInstructions));
      else plansPanel.append(node("p", "Payment instructions are not configured. Contact SmartBiz support before transferring funds."));
      plansPanel.append(node("p", "This is an assisted/manual payment flow, not an automatic payment gateway. SmartBiz staff must verify the transfer before paid access is activated."));
      panel.append(plansPanel);

      const invoicesPanel = node("section", undefined, "panel");
      invoicesPanel.append(node("h2", "Payment requests"));
      if (!snapshot.invoices.length) invoicesPanel.append(node("p", "No subscription invoices yet."));
      snapshot.invoices.forEach((invoice) => {
        const card = node("article", undefined, "item");
        card.append(node("strong", invoice.invoiceNumber + " · USD " + Number(invoice.amount).toFixed(2)));
        card.append(node("small", (invoice.plan?.name || invoice.planId) + " · " + invoice.billingInterval + " · " + invoice.status + " · expires " + new Date(invoice.expiresAt).toLocaleString()));
        if (invoice.earlyAdopter) card.append(node("small", "Early-adopter pricing reserved for this invoice."));
        if (invoice.status === "PENDING") {
          const referenceLabel = node("label", "Bank / KHQR transaction reference");
          const reference = node("input"); reference.value = invoice.paymentReference || ""; reference.maxLength = 160;
          reference.placeholder = "Enter this after you transfer";
          const save = node("button", invoice.paymentReference ? "Update payment reference" : "Submit payment reference", "secondary");
          save.type = "button";
          save.addEventListener("click", async () => {
            save.disabled = true;
            try {
              await api(base + "/subscription/invoices/" + encodeURIComponent(invoice.id) + "/payment-reference", {
                method: "PUT", body: JSON.stringify({ paymentReference: reference.value.trim() }),
              });
              message("Reference submitted. Paid access is still locked until SmartBiz verifies the transfer.", "success");
              await renderView();
            } catch (error) { message(error.message, "error"); }
            finally { save.disabled = false; }
          });
          card.append(referenceLabel,reference,save);
        } else if (invoice.status === "PAID") {
          card.append(node("small", "Verified " + (invoice.verifiedAt ? new Date(invoice.verifiedAt).toLocaleString() : "")));
        }
        invoicesPanel.append(card);
      });
      panel.append(invoicesPanel);
      if (current && ["ACTIVE","TRIALING"].includes(current.status) && current.currentPeriodEnd) {
        const actions = node("section", undefined, "panel");
        if (current.cancelAtPeriodEnd) {
          actions.append(node("p", "Cancellation is scheduled for the end of the current paid period."));
          const resume = node("button", "Resume subscription", "secondary");
          resume.addEventListener("click", async () => {
            try { await api(base + "/subscription/resume", { method: "POST", body: "{}" }); await renderView(); message("Subscription renewal resumed.", "success"); }
            catch (error) { message(error.message, "error"); }
          });
          actions.append(resume);
        } else {
          const cancel = node("button", "Cancel at period end", "secondary");
          cancel.addEventListener("click", async () => {
            if (!window.confirm("Cancel renewal at the end of the current paid period? Access remains active until then.")) return;
            try { await api(base + "/subscription/cancel", { method: "POST", body: "{}" }); await renderView(); message("Cancellation scheduled.", "success"); }
            catch (error) { message(error.message, "error"); }
          });
          actions.append(cancel);
        }
        panel.append(actions);
      }
      root.append(panel);
    } else if (state.view === "profile") {
      const [profile, mediaConfig] = await Promise.all([
        api(base + "/profile"),
        api(base + "/media/config"),
      ]);
      const panel = node("form", undefined, "panel");
      panel.dataset.create = "profile";
      panel.dataset.currentLogoUrl = profile.logoUrl || "";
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

      const logoSection = node("section", undefined, "product-photo-section business-logo-section");
      logoSection.append(node("strong", "Store logo"));
      logoSection.append(node("p", "Upload a square JPG, PNG or WebP logo. It appears beside your business name on the public store page · Up to 8 MB."));
      const logoPreview = node("img");
      logoPreview.className = "business-logo-preview";
      logoPreview.alt = "Store logo preview";
      logoPreview.hidden = !profile.logoUrl;
      if (profile.logoUrl) logoPreview.src = profile.logoUrl;
      const noLogo = node("div", "No store logo uploaded", "product-photo-empty");
      noLogo.hidden = Boolean(profile.logoUrl);
      logoSection.append(logoPreview, noLogo);
      const logoLabel = node("label", mediaConfig.enabled ? "Choose logo from device" : "Logo upload not configured");
      logoLabel.htmlFor = "profile-logo";
      const logoInput = node("input");
      logoInput.type = "file";
      logoInput.id = "profile-logo";
      logoInput.name = "logo";
      logoInput.accept = (mediaConfig.acceptedTypes || ["image/jpeg", "image/png", "image/webp"]).join(",");
      const canManageBranding = ["OWNER", "ADMIN"].includes(state.business.role);
      logoInput.disabled = !mediaConfig.enabled || !canManageBranding;
      logoSection.append(logoLabel, logoInput);
      const logoStatus = node("p", mediaConfig.enabled
        ? "Choose a clear, square logo so it looks good on phones and desktops."
        : "Logo storage is not connected yet. An administrator must configure Cloudinary storage for this staging environment.");
      logoStatus.className = "muted product-photo-status";
      logoSection.append(logoStatus);
      logoInput.addEventListener("change", () => {
        const file = logoInput.files?.[0];
        if (!file) return;
        const allowed = mediaConfig.acceptedTypes || ["image/jpeg", "image/png", "image/webp"];
        if (!allowed.includes(file.type) || file.size > mediaConfig.maxFileBytes || file.size < 1) {
          logoInput.value = "";
          logoStatus.textContent = "Choose a JPG, PNG or WebP image smaller than 8 MB.";
          logoStatus.className = "muted product-photo-status error";
          return;
        }
        logoPreview.src = URL.createObjectURL(file);
        logoPreview.hidden = false;
        noLogo.hidden = true;
        logoStatus.textContent = file.name + " · " + (file.size / 1024 / 1024).toFixed(2) + " MB";
        logoStatus.className = "muted product-photo-status";
      });
      if (profile.logoUrl) {
        const removeLabel = node("label", "Remove current logo");
        const removeLogo = node("input");
        removeLogo.type = "checkbox";
        removeLogo.name = "removeLogo";
        removeLogo.id = "profile-remove-logo";
        removeLabel.append(removeLogo);
        logoSection.append(removeLabel);
      }
      panel.append(logoSection);

      const currencyLabel=node("label","Currency"); currencyLabel.htmlFor="profile-currency";
      const currency=node("select"); currency.id="profile-currency"; currency.name="currency";
      [["USD","USD"],["KHR","KHR"]].forEach(([value,label])=>{const option=node("option",label);option.value=value;option.selected=profile.currency===value;currency.append(option);});
      panel.append(currencyLabel,currency);
      const submit=node("button","Save profile","primary"); submit.type="submit";
      if (!["OWNER","ADMIN"].includes(state.business.role)) { panel.append(node("p","Only business owners and admins can edit this profile.")); submit.disabled=true; }
      panel.append(submit);
      root.append(panel);
    } else if (state.view === "online-store") {
      const profile = await api(base + "/profile");
      const storeUrl = window.location.origin + "/s/" + encodeURIComponent(profile.slug);
      const qrUrl = "https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=16&format=png&data=" + encodeURIComponent(storeUrl);
      const sharePanel = node("section", undefined, "panel");
      sharePanel.append(node("h2", "Share your store"));
      sharePanel.append(node("p", "Give customers one permanent link to your public store page. Active products and your public contact details are shown there."));
      const urlInput = node("input");
      urlInput.type = "url";
      urlInput.readOnly = true;
      urlInput.value = storeUrl;
      urlInput.setAttribute("aria-label", "Public store URL");
      const actions = node("div", undefined, "store-link-actions");
      const copyButton = node("button", "Copy URL", "secondary");      copyButton.type = "button";
      copyButton.addEventListener("click", async () => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(storeUrl);
          } else {
            urlInput.select();
            if (!document.execCommand("copy")) throw new Error("Clipboard access unavailable");
          }
          message("Store URL copied.", "success");
        } catch {
          urlInput.focus();
          urlInput.select();
          message("Select the URL above and copy it to share your store.", "error");
        }
      });
      const previewLink = node("a", "Preview store", "store-action-link");
      previewLink.href = storeUrl;
      previewLink.target = "_blank";
      previewLink.rel = "noopener";
      actions.append(copyButton, previewLink);
      sharePanel.append(urlInput, actions);

      const qrPanel = node("section", undefined, "panel");
      qrPanel.append(node("h2", "Store QR code"));
      qrPanel.append(node("p", "Customers scan this code to open your store page. This is a store QR, not a KHQR payment code."));
      const qrImage = node("img");
      qrImage.className = "store-qr-image";
      qrImage.alt = "QR code linking to " + storeUrl;
      qrImage.loading = "lazy";
      qrImage.src = qrUrl;
      const qrLink = node("a", "Open QR image to save or print", "store-action-link");
      qrLink.href = qrUrl;
      qrLink.target = "_blank";
      qrLink.rel = "noopener";
      qrPanel.append(qrImage, qrLink);
      root.append(sharePanel, qrPanel);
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
      let payload = Object.fromEntries([...values.entries()]
        .filter(([key, value]) => !["photo", "removeImage", "logo", "removeLogo"].includes(key) && !(value instanceof File))
        .map(([key, value]) => [key, String(value).trim()])
        .filter(([, value]) => value !== ""));
      const id = encodeURIComponent(state.business.businessId);
      let path;
      if (form.dataset.create === "product") {
        const productId = String(form.dataset.productId || "");
        path = productId ? "products/" + encodeURIComponent(productId) : "products";
        payload.trackInventory = values.get("trackInventory") === "on";
        payload.categoryId = String(values.get("categoryId") || "").trim() || null;
        if (productId) {
          payload.description = String(values.get("description") || "").trim() || null;
          payload.sku = String(values.get("sku") || "").trim() || null;
        }
        let imageUrl = form.dataset.currentImageUrl || null;
        if (values.get("removeImage") === "on") imageUrl = null;
        const photo = values.get("photo");
        if (photo && photo.size > 0) {
          const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
          if (!allowedTypes.includes(photo.type) || photo.size > 8 * 1024 * 1024) {
            throw new Error("Choose a JPG, PNG or WebP image smaller than 8 MB.");
          }
          const uploadResponse = await fetch("/api/v1/businesses/" + id + "/media/upload", {
            method: "POST",
            headers: { Authorization: "tma " + state.initData, "Content-Type": photo.type, "X-SmartBiz-Media-Purpose": "catalog" },
            body: photo,
          });
          let uploadResult;
          try { uploadResult = await uploadResponse.json(); }
          catch { throw new Error("Image upload failed. Please try again."); }
          if (!uploadResponse.ok || !uploadResult?.imageUrl) {
            throw new Error(uploadResult?.error || "Image upload failed. Please try again.");
          }
          const uploadedUrl = new URL(uploadResult.imageUrl);
          if (uploadedUrl.protocol !== "https:" || uploadedUrl.hostname !== "res.cloudinary.com") {
            throw new Error("The image storage returned an invalid URL.");
          }
          imageUrl = uploadedUrl.toString();
        }
        payload.imageUrl = imageUrl;
      } else if (form.dataset.create === "customer") {
        path = "customers";
        payload.marketingOptIn = values.get("marketingOptIn") === "on";
      } else if (form.dataset.create === "retention-automation") {
        path = "retention-automation";
        payload.enabled = values.get("enabled") === "on";
        payload.inactivityDays = Number(values.get("inactivityDays"));
        payload.cooldownDays = Number(values.get("cooldownDays"));
        payload.maxRecipientsPerRun = Number(values.get("maxRecipientsPerRun"));
        payload.offerValidDays = Number(values.get("offerValidDays") || 7);
        const type = String(values.get("offerType") || "NONE");
        payload.offerType = type === "NONE" ? null : type;
        const discountValue = String(values.get("discountValue") || "").trim();
        const maxDiscountValue = String(values.get("maxDiscount") || "").trim();
        payload.discountValue = discountValue ? Number(discountValue) : null;
        payload.maxDiscount = maxDiscountValue ? Number(maxDiscountValue) : null;
        payload.messageTemplate = String(values.get("messageTemplate") || "").trim();
      } else if (form.dataset.create === "marketing-campaign") {
        path = "marketing/campaigns";
        const offerType = String(values.get("offerType") || "NONE");
        delete payload.offerType;
        delete payload.discountValue;
        delete payload.maxDiscount;
        delete payload.maxRedemptions;
        delete payload.offerValidUntil;
        if (offerType !== "NONE") {
          payload.offerType = offerType;
          payload.discountValue = Number(values.get("discountValue"));
          const maxDiscountValue = String(values.get("maxDiscount") || "").trim();
          const maxRedemptionsValue = String(values.get("maxRedemptions") || "").trim();
          const expiry = String(values.get("offerValidUntil") || "").trim();
          if (maxDiscountValue) payload.maxDiscount = Number(maxDiscountValue);
          if (maxRedemptionsValue) payload.maxRedemptions = Number(maxRedemptionsValue);
          if (expiry) payload.offerValidUntil = expiry;
        }
      } else if (form.dataset.create === "loyalty-transaction") {
        path = "loyalty/transactions";
        const points = Number(payload.points);
        payload.pointsChange = (payload.type === "REDEEM" || (payload.type === "ADJUST" && payload.direction === "SUBTRACT")) ? -points : points;
        delete payload.points;
        delete payload.direction;
      } else if (form.dataset.create === "inventory-threshold") {
        const productId = encodeURIComponent(String(values.get("productId") || ""));
        path = `inventory/${productId}/threshold`;
        const thresholdValue = String(values.get("lowStockAt") || "").trim();
        payload = { lowStockAt: thresholdValue === "" ? null : Number(thresholdValue) };
      } else if (form.dataset.create === "booking-availability") {
        path = "booking-availability";
        payload = { days: Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          openTime: String(values.get("open-" + weekday) || "09:00"),
          closeTime: String(values.get("close-" + weekday) || "17:00"),
          isClosed: values.get("closed-" + weekday) === "on",
        })) };
      } else if (form.dataset.create === "profile") {
        path = "profile";
        for (const key of ["phone","email","address"]) if (!(key in payload)) payload[key] = null;
        let logoUrl = form.dataset.currentLogoUrl || null;
        if (values.get("removeLogo") === "on") logoUrl = null;
        const logoFile = values.get("logo");
        if (logoFile && logoFile.size > 0) {
          const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
          if (!allowedTypes.includes(logoFile.type) || logoFile.size > 8 * 1024 * 1024) {
            throw new Error("Choose a JPG, PNG or WebP logo smaller than 8 MB.");
          }
          const uploadResponse = await fetch("/api/v1/businesses/" + id + "/media/upload", {
            method: "POST",
            headers: {
              Authorization: "tma " + state.initData,
              "Content-Type": logoFile.type,
              "X-SmartBiz-Media-Purpose": "logo",
            },
            body: logoFile,
          });
          let uploadResult;
          try { uploadResult = await uploadResponse.json(); }
          catch { throw new Error("Logo upload failed. Please try again."); }
          if (!uploadResponse.ok || !uploadResult?.imageUrl) {
            throw new Error(uploadResult?.error || "Logo upload failed. Please try again.");
          }
          const uploadedUrl = new URL(uploadResult.imageUrl);
          if (uploadedUrl.protocol !== "https:" || uploadedUrl.hostname !== "res.cloudinary.com") {
            throw new Error("The logo storage returned an invalid URL.");
          }
          logoUrl = uploadedUrl.toString();
        }
        payload.logoUrl = logoUrl;
      } else if (form.dataset.create === "order") {
        path = "orders";
        const productIds = values.getAll("productId");
        const quantities = values.getAll("quantity");
        payload = { items: productIds.map((productId, index) => ({ productId, quantity: Number(quantities[index]) })) };
        const customerId = String(values.get("customerId") || "").trim();
        if (customerId) payload.customerId = customerId;
        const campaignId = String(values.get("campaignId") || "").trim();
        if (campaignId) payload.campaignId = campaignId;
      } else if (form.dataset.create === "payment") {
        path = "payments";
        payload.amount = Number(payload.amount);
      } else path = "inventory/adjustments";
      if (form.dataset.create === "inventory") payload.quantityChange = Number(payload.quantityChange);
      const method = ["retention-automation", "booking-availability"].includes(form.dataset.create) ? "PUT"
        : form.dataset.create === "product" && form.dataset.productId ? "PATCH"
        : ["profile", "inventory-threshold"].includes(form.dataset.create) ? "PATCH" : "POST";
      await api(`/api/v1/businesses/${id}/${path}`, { method, body: JSON.stringify(payload) });
      if (form.dataset.create === "product") state.editingProductId = null;
      const labels = {
        product: catalogLabels().singular.charAt(0).toUpperCase() + catalogLabels().singular.slice(1) + " saved.", customer: "Customer saved.", profile: "Business profile updated.",
        order: "Order created.", inventory: "Stock adjustment saved.", "inventory-threshold": "Low-stock alert saved.",
        payment: "Payment recorded as pending.", "marketing-campaign": "Campaign draft saved.",        "retention-automation": "Retention automation settings saved.",
        "booking-availability": "Weekly booking availability updated.",
        "loyalty-transaction": "Loyalty points transaction recorded.",
      };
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
  document.querySelectorAll("#primary-nav [data-group]").forEach((button) => button.addEventListener("click", () =>
    setView(button.dataset.group === "sales" && ["SERVICE", "CLINIC"].includes(state.business?.type)
      ? "bookings" : defaultViews[button.dataset.group] || "overview")));
  $("settings-nav").addEventListener("click", () => setView("billing"));
  $("language-selector").addEventListener("change", (event) => changeLanguage(event.target.value));


  if (!state.initData) {
    show("loading");
    $("loading").textContent = "Please open SmartBiz from your Telegram bot to continue.";
  } else {
    loadBusinesses().catch((error) => { show("dashboard"); message(error.message === "unauthorized" ? "telegram_session_expired" : error.message, "error"); });
  }
})();