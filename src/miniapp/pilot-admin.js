(() => {
  const $ = (id) => document.getElementById(id);
  let adminKey = "";
  const statusLabels = ["NEW","CONTACTED","DEMO_SCHEDULED","PILOT_ACTIVE","CONVERTED","LOST"];
  const activationFields = [
    ["workspaceCreated","Workspace created and plan selected"],
    ["catalogReady","At least 5 products/services added"],
    ["customerRecordsReady","10 customer records added or marked not applicable"],
    ["firstTransactionRecorded","First order / transaction recorded"],
    ["secondSessionCompleted","Second active session completed within 7 days"],
  ];
  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        "x-smartbiz-pilot-admin-key": adminKey,
        ...(options.headers || {}),
      },
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(data?.error || "Request failed (" + response.status + ").");
    return data;
  }
  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = String(text);
    if (className) el.className = className;
    return el;
  }
  function metric(value,label) {
    const card=element("div",undefined,"metric");
    card.append(element("b",value),element("span",label));
    return card;
  }
  function toDateTimeLocal(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }
  function renderMetrics(data) {
    const m=data.metrics, root=$("metrics"); root.replaceChildren();
    root.append(
      metric(m.total,"Total inquiries"),metric(m.new,"New"),metric(m.contacted,"Contacted"),
      metric(m.demos,"Demos scheduled"),metric(m.pilotActive,"Active pilots"),
      metric(m.activationComplete+"/"+m.activationTarget,"Activated merchants"),
      metric(m.activationInProgress,"Setup in progress"),
      metric(m.converted,"Converted · "+m.conversionRate.toFixed(1)+"%")
    );
  }
  function renderLeads(data) {
    const root=$("leads"); root.replaceChildren();
    const filter=$("filter").value;
    const leads=filter==="ALL"?data.leads:data.leads.filter(x=>x.status===filter);
    if(!leads.length){root.append(element("section","No pilot leads in this stage yet.","panel"));return;}
    leads.forEach((lead)=>{
      const card=element("article",undefined,"lead");
      card.append(element("h3",lead.businessName));
      card.append(element("p",lead.leadName+" · "+lead.businessType.replaceAll("_"," ")));
      card.append(element("p","Phone: "+lead.phone+(lead.telegramUsername?" · Telegram: "+lead.telegramUsername:"")));
      card.append(element("p",(lead.email||"No email")+(lead.province?" · "+lead.province:"")));
      card.append(element("p","Interest: "+lead.preferredPlan+" · Source: "+lead.source));
      if(lead.message)card.append(element("p","Needs: "+lead.message));
      card.append(element("p","Submitted: "+new Date(lead.createdAt).toLocaleString()));
      if (lead.assignedTo || lead.nextAction || lead.nextActionAt) {
        const due = lead.nextActionAt ? new Date(lead.nextActionAt).toLocaleString() : "No due date";
        card.append(element("p","Owner: "+(lead.assignedTo||"Unassigned")+" · Next action: "+(lead.nextAction||"Not set")+" · Due: "+due));
      }
      const activationCount=activationFields.filter(([key])=>Boolean(lead[key])).length;
      const activationPanel=element("section",undefined,"activation-panel");
      activationPanel.append(element("strong","Activation verification · "+activationCount+"/5"));
      activationPanel.append(element("p","Mark each checkpoint only after the team verifies it. Customer records may be marked ready when not applicable.","muted"));
      const activationList=element("div",undefined,"activation-list");
      const activationInputs={};
      activationFields.forEach(([key,label])=>{
        const wrapper=element("label",undefined,"activation-check");
        const checkbox=element("input");checkbox.type="checkbox";checkbox.id=key+"-"+lead.id;checkbox.checked=Boolean(lead[key]);
        wrapper.append(checkbox,element("span",label));activationList.append(wrapper);activationInputs[key]=checkbox;
      });
      activationPanel.append(activationList);
      card.append(activationPanel);
      const controls=element("div",undefined,"lead-grid");
      const statusLabel=element("label","Pipeline stage"); statusLabel.htmlFor="status-"+lead.id;
      const select=element("select");select.id="status-"+lead.id;
      statusLabels.forEach(s=>{const o=element("option",s);o.value=s;o.selected=s===lead.status;select.append(o);});
      const planLabel=element("label","Plan interest");planLabel.htmlFor="plan-"+lead.id;
      const plan=element("select");plan.id="plan-"+lead.id;
      ["UNSURE","FREE","PRO","PRO_PLUS"].forEach(p=>{const o=element("option",p);o.value=p;o.selected=p===lead.preferredPlan;plan.append(o);});
      const noteLabel=element("label","Internal notes");noteLabel.htmlFor="notes-"+lead.id;
      const notes=element("textarea");notes.id="notes-"+lead.id;notes.maxLength=1500;notes.placeholder="Last contact, objections, next action…";notes.value=lead.adminNotes||"";
      const ownerLabel=element("label","Assigned owner (required before Contacted)");ownerLabel.htmlFor="owner-"+lead.id;
      const owner=element("input");owner.id="owner-"+lead.id;owner.maxLength=120;owner.placeholder="Team member name";owner.value=lead.assignedTo||"";
      const nextActionLabel=element("label","Next action (required before Contacted)");nextActionLabel.htmlFor="next-action-"+lead.id;
      const nextAction=element("textarea");nextAction.id="next-action-"+lead.id;nextAction.maxLength=500;nextAction.placeholder="Specific follow-up action";nextAction.value=lead.nextAction||"";
      const dueLabel=element("label","Follow-up due date and time");dueLabel.htmlFor="next-action-at-"+lead.id;
      const due=element("input");due.id="next-action-at-"+lead.id;due.type="datetime-local";due.value=toDateTimeLocal(lead.nextActionAt);
      const lostLabel=element("label","Lost reason (required for Lost)");lostLabel.htmlFor="lost-"+lead.id;
      const lost=element("input");lost.id="lost-"+lead.id;lost.maxLength=500;lost.value=lead.lostReason||"";lost.placeholder="e.g. Price, timing, product fit";
      const businessLabel=element("label","SmartBiz business ID (required to mark converted)");businessLabel.htmlFor="business-"+lead.id;
      const business=element("input");business.id="business-"+lead.id;business.value=lead.merchantBusinessId||"";business.placeholder="Created after merchant onboarding";
      const save=element("button","Save lead");
      save.addEventListener("click",async()=>{
        save.disabled=true;
        try{
          const payload={
            status:select.value,
            preferredPlan:plan.value,
            adminNotes:notes.value.trim()||null,
            assignedTo:owner.value.trim()||null,
            nextAction:nextAction.value.trim()||null,
            nextActionAt:due.value?new Date(due.value).toISOString():null,
          };
          activationFields.forEach(([key])=>{payload[key]=activationInputs[key].checked;});
          if(select.value==="LOST"||lost.value.trim())payload.lostReason=lost.value.trim()||null;
          if(select.value==="CONVERTED"||business.value.trim())payload.merchantBusinessId=business.value.trim()||null;
          await api("/api/v1/platform/pilot/leads/"+encodeURIComponent(lead.id),{method:"PATCH",body:JSON.stringify(payload)});
          $("status").textContent="Lead updated.";
          await refresh();
        }catch(error){$("status").textContent=error.message;}
        finally{save.disabled=false;}
      });
      controls.append(statusLabel,select,planLabel,plan,noteLabel,notes,ownerLabel,owner,nextActionLabel,nextAction,dueLabel,due,lostLabel,lost,businessLabel,business,save);
      card.append(controls);
      (lead.activities||[]).forEach((activity)=>{
        card.append(element("p",activity.newStatus+" · "+new Date(activity.createdAt).toLocaleString()+(activity.note?" · "+activity.note:""),"muted"));
      });
      root.append(card);
    });
  }
  async function refresh(){
    $("status").textContent="Loading pilot pipeline…";
    try{
      const data=await api("/api/v1/platform/pilot/dashboard");
      renderMetrics(data);renderLeads(data);$("status").textContent=data.metrics.total+" inquiries · refreshed "+new Date().toLocaleTimeString();
    }catch(error){$("status").textContent=error.message;}
  }
  $("auth-form").addEventListener("submit",async(event)=>{
    event.preventDefault();adminKey=$("admin-key").value;
    try{
      const data=await api("/api/v1/platform/pilot/dashboard");
      $("login").hidden=true;$("workspace").hidden=false;
      renderMetrics(data);renderLeads(data);$("status").textContent="Pilot Desk unlocked.";
    }catch(error){adminKey="";$("login-message").textContent=error.message;}
  });
  $("refresh").addEventListener("click",refresh);
  $("filter").addEventListener("change",refresh);
  $("logout").addEventListener("click",()=>{adminKey="";$("admin-key").value="";$("workspace").hidden=true;$("login").hidden=false;$("login-message").textContent="Desk locked.";});
})();