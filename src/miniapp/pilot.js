(() => {
  const form = document.getElementById("pilot-form");
  const button = document.getElementById("submit");
  const result = document.getElementById("result");
  const languageToggle = document.getElementById("language-toggle");
  const copy = {
    en: {
      title:"SmartBiz — Merchant Pilot",
      eyebrow:"Cambodia merchant pilot",
      heroTitle:"Run your business with more control.",
      heroDesc:"SmartBiz brings daily operations, customer relationships, marketing, loyalty and business insights into one simple platform. We are inviting a small group of Cambodian businesses to test the product and shape what comes next.",
      tags:["Built for Cambodian businesses","Telegram-first workflow","Free plan available"],
      formTitle:"Request a SmartBiz pilot",
      formIntro:"Tell us a little about your business. A member of the SmartBiz team will contact you to understand your workflow and arrange an introduction.",
      labels:{
        leadName:"Your name",businessName:"Business name",businessType:"Business type",phone:"Phone number",
        telegramUsername:"Telegram username (optional)",email:"Email (optional)",province:"Province / city",
        preferredPlan:"Which plan are you interested in?",source:"How did you hear about SmartBiz?",
        message:"What would you most like to improve? (optional)"
      },
      businessTypes:["Restaurant / café","Online shop / seller","Clinic / service business","Other business"],
      plans:["Not sure yet","Free"],
      sources:["Facebook","Friend / referral","Event","Other"],
      provincePlaceholder:"e.g. Phnom Penh",
      messagePlaceholder:"For example: customer follow-up, order tracking, sales reporting…",
      consent:"I agree that SmartBiz may contact me about this pilot request using the contact details I provided.",
      submit:"Request pilot introduction",
      pricingTitle:"Simple, transparent pricing",
      pricingIntro:"Start free. Upgrade when your business needs more customer growth tools and automation.",
      planDescriptions:["Core business operations.","Monthly · CRM, marketing, loyalty and analytics.","Monthly · Pro plus advanced analytics and automated retention."],
      annualEarly:"Annual options: Pro $90/year and Pro+ $290/year. The first 100 eligible paying merchants can request Pro monthly at $5/month under the early-adopter terms.",
      nextTitle:"What happens next?",
      steps:["1. We review your request.","2. We contact you to understand your business.","3. We help you set up a pilot workspace.","4. We review usage and feedback with you."],
      noCommitment:"Submitting a request does not create a paid subscription or commit you to a purchase.",
      privacy:"SmartBiz · Cambodia. We use the information you submit only to respond to this pilot request and manage the pilot relationship. You can ask us to correct or remove your request.",
      switch:"ភាសាខ្មែរ",switchLabel:"Switch language",
      submitting:"Submitting your request…",success:"Thank you. Your pilot request has been received. Reference: ",
      rateLimited:"Too many attempts. Please try again later.",
      error:"We could not submit your request. Please check the details and try again."
    },
    km: {
      title:"SmartBiz — កម្មវិធីសាកល្បងអាជីវកម្ម",
      eyebrow:"កម្មវិធីសាកល្បងសម្រាប់អាជីវកម្មនៅកម្ពុជា",
      heroTitle:"គ្រប់គ្រងអាជីវកម្មរបស់អ្នកបានកាន់តែងាយស្រួល និងមានប្រសិទ្ធភាព។",
      heroDesc:"SmartBiz រួមបញ្ចូលការគ្រប់គ្រងប្រតិបត្តិការប្រចាំថ្ងៃ ទំនាក់ទំនងអតិថិជន ទីផ្សារ កម្មវិធីសមាជិក និងព័ត៌មានសម្រាប់ការសម្រេចចិត្តអាជីវកម្ម នៅក្នុងប្រព័ន្ធតែមួយ។ យើងកំពុងអញ្ជើញអាជីវកម្មមួយចំនួននៅកម្ពុជា ឱ្យសាកល្បង និងចែករំលែកមតិយោបល់។",
      tags:["បង្កើតឡើងសម្រាប់អាជីវកម្មនៅកម្ពុជា","ប្រើប្រាស់ជាមួយ Telegram","មានគម្រោងឥតគិតថ្លៃ"],
      formTitle:"ស្នើសុំចូលរួមកម្មវិធីសាកល្បង SmartBiz",
      formIntro:"សូមប្រាប់យើងបន្តិចអំពីអាជីវកម្មរបស់អ្នក។ ក្រុមការងារ SmartBiz នឹងទាក់ទងទៅអ្នក ដើម្បីស្វែងយល់ពីតម្រូវការ និងរៀបចំការណែនាំប្រើប្រាស់។",
      labels:{
        leadName:"ឈ្មោះរបស់អ្នក",businessName:"ឈ្មោះអាជីវកម្ម",businessType:"ប្រភេទអាជីវកម្ម",phone:"លេខទូរស័ព្ទ",
        telegramUsername:"ឈ្មោះអ្នកប្រើ Telegram (មិនចាំបាច់)",email:"អ៊ីមែល (មិនចាំបាច់)",province:"ខេត្ត / ក្រុង",
        preferredPlan:"តើអ្នកចាប់អារម្មណ៍លើគម្រោងមួយណា?",source:"តើអ្នកបានស្គាល់ SmartBiz តាមរយៈណា?",
        message:"តើអ្នកចង់កែលម្អផ្នែកណាជាងគេ? (មិនចាំបាច់)"
      },
      businessTypes:["ភោជនីយដ្ឋាន / ហាងកាហ្វេ","ហាងលក់ទំនិញអនឡាញ","គ្លីនិក / អាជីវកម្មផ្តល់សេវាកម្ម","អាជីវកម្មផ្សេងៗ"],
      plans:["មិនទាន់ច្បាស់នៅឡើយ","ឥតគិតថ្លៃ"],
      sources:["Facebook","មិត្តភក្តិ / អ្នកណែនាំ","កម្មវិធី / ព្រឹត្តិការណ៍","ផ្សេងៗ"],
      provincePlaceholder:"ឧ. ភ្នំពេញ",
      messagePlaceholder:"ឧទាហរណ៍៖ ការតាមដានអតិថិជន ការគ្រប់គ្រងការបញ្ជាទិញ របាយការណ៍លក់…",
      consent:"ខ្ញុំយល់ព្រមឱ្យក្រុមការងារ SmartBiz ទាក់ទងមកខ្ញុំអំពីសំណើសាកល្បងនេះ តាមព័ត៌មានទំនាក់ទំនងដែលខ្ញុំបានផ្តល់។",
      submit:"ស្នើសុំការណែនាំប្រើប្រាស់",
      pricingTitle:"តម្លៃច្បាស់លាស់ និងងាយយល់",
      pricingIntro:"ចាប់ផ្តើមដោយឥតគិតថ្លៃ។ អាចប្តូរទៅគម្រោងបង់ប្រាក់ នៅពេលអាជីវកម្មរបស់អ្នកត្រូវការឧបករណ៍បន្ថែមសម្រាប់អភិវឌ្ឍអតិថិជន និងស្វ័យប្រវត្តិកម្ម។",
      planDescriptions:[
        "មុខងារមូលដ្ឋានសម្រាប់ប្រតិបត្តិការអាជីវកម្ម។",
        "ប្រចាំខែ · CRM ទីផ្សារ សមាជិក និងការវិភាគទិន្នន័យ។",
        "ប្រចាំខែ · រួមមានមុខងារ Pro បន្ថែមការវិភាគកម្រិតខ្ពស់ និងការតាមដានអតិថិជនដោយស្វ័យប្រវត្តិ។"
      ],
      annualEarly:"ជម្រើសប្រចាំឆ្នាំ៖ Pro $90/ឆ្នាំ និង Pro+ $290/ឆ្នាំ។ អាជីវកម្ម 100 ដំបូងដែលបង់ប្រាក់ និងមានលក្ខខណ្ឌគ្រប់គ្រាន់ អាចស្នើសុំតម្លៃពិសេស Pro ប្រចាំខែ $5 តាមលក្ខខណ្ឌអ្នកចូលរួមដំបូង។",
      nextTitle:"បន្ទាប់ពីដាក់សំណើ តើមានអ្វីកើតឡើង?",
      steps:["1. យើងពិនិត្យសំណើរបស់អ្នក។","2. យើងទាក់ទងដើម្បីស្វែងយល់ពីអាជីវកម្មរបស់អ្នក។","3. យើងជួយរៀបចំគណនីសាកល្បង។","4. យើងពិនិត្យការប្រើប្រាស់ និងមតិយោបល់ជាមួយអ្នក។"],
      noCommitment:"ការដាក់សំណើនេះមិនបង្កើតការជាវបង់ប្រាក់ និងមិនតម្រូវឱ្យអ្នកទិញសេវាកម្មនោះទេ។",
      privacy:"SmartBiz · កម្ពុជា។ យើងប្រើព័ត៌មានដែលអ្នកផ្តល់ ដើម្បីឆ្លើយតបសំណើសាកល្បង និងគ្រប់គ្រងការចូលរួមរបស់អ្នកប៉ុណ្ណោះ។ អ្នកអាចស្នើសុំកែតម្រូវ ឬលុបព័ត៌មានសំណើរបស់អ្នកបាន។",
      switch:"English",switchLabel:"ប្តូរភាសា",
      submitting:"កំពុងផ្ញើសំណើរបស់អ្នក…",success:"សូមអរគុណ! យើងបានទទួលសំណើសាកល្បងរបស់អ្នកហើយ។ លេខយោង៖ ",
      rateLimited:"មានការស្នើសុំច្រើនពេក។ សូមព្យាយាមម្តងទៀតនៅពេលក្រោយ។",
      error:"មិនអាចផ្ញើសំណើបានទេ។ សូមពិនិត្យព័ត៌មាន ហើយព្យាយាមម្តងទៀត។"
    }
  };
  let language = "en";
  const setText=(selector,value)=>{const node=document.querySelector(selector);if(node)node.textContent=value;};
  const setLabel=(id,value)=>{const node=document.querySelector('label[for="'+id+'"]');if(node)node.textContent=value;};
  const setOption=(selector,value)=>{const node=document.querySelector(selector);if(node)node.textContent=value;};
  function applyLanguage(next) {
    language=next;
    const c=copy[language];
    document.documentElement.lang=language==="km"?"km":"en";
    document.title=c.title;
    setText(".eyebrow",c.eyebrow);
    setText(".hero h1",c.heroTitle);
    setText(".hero > p",c.heroDesc);
    document.querySelectorAll(".hero .tag").forEach((node,i)=>node.textContent=c.tags[i]);
    setText("#pilot-form").textContent===undefined?null:null;
    setText(".grid > section.panel h2",c.formTitle);
    setText(".grid > section.panel > p.muted",c.formIntro);
    Object.entries(c.labels).forEach(([id,value])=>setLabel(id,value));
    ["RESTAURANT","ONLINE_SELLER","CLINIC","OTHER"].forEach((v,i)=>setOption('#businessType option[value="'+v+'"]',c.businessTypes[i]));
    setOption('#preferredPlan option[value="UNSURE"]',c.plans[0]);
    setOption('#preferredPlan option[value="FREE"]',c.plans[1]);
    ["FACEBOOK","REFERRAL","EVENT","OTHER"].forEach((v,i)=>setOption('#source option[value="'+v+'"]',c.sources[i]));
    document.getElementById("province").placeholder=c.provincePlaceholder;
    document.getElementById("message").placeholder=c.messagePlaceholder;
    setText(".consent span",c.consent);
    button.textContent=c.submit;
    setText(".grid aside section:first-child h2",c.pricingTitle);
    setText(".grid aside section:first-child > p.muted",c.pricingIntro);
    document.querySelectorAll(".plans .plan small").forEach((node,i)=>node.textContent=c.planDescriptions[i]);
    setText("#annual-early",c.annualEarly);
    setText("#next-title",c.nextTitle);
    const steps=document.getElementById("pilot-steps");
    steps.innerHTML=c.steps.join("<br>");
    setText("#pilot-steps + p.muted",c.noCommitment);
    setText("#pilot-privacy",c.privacy);
    languageToggle.textContent=c.switch;
    languageToggle.setAttribute("aria-label",c.switchLabel);
    result.textContent="";
    result.className="";
  }
  languageToggle.addEventListener("click",()=>applyLanguage(language==="en"?"km":"en"));
  applyLanguage("en");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    result.className = "";
    result.textContent = copy[language].submitting;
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
      if (!response.ok) throw new Error(data.error || "request_failed");
      form.reset();
      result.className = "success";
      result.textContent = copy[language].success + (data.reference || "submitted");
    } catch (error) {
      result.className = "error";
      result.textContent = error.message === "too_many_requests"
        ? copy[language].rateLimited
        : copy[language].error;
    } finally { button.disabled = false; }
  });
})();
