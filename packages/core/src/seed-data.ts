export interface ServiceSeed {
  id: string;
  nameEn: string;
  nameBn: string;
  taglineEn: string;
  taglineBn: string;
  descriptionEn: string;
  descriptionBn: string;
  icon: string;
  unitLabel: string;
  sortOrder: number;
}

export const SERVICE_SEED: ServiceSeed[] = [
  {
    id: "email_otp",
    nameEn: "Email OTP",
    nameBn: "ইমেইল ওটিপি",
    taglineEn: "Deliver secure, single-use email verification codes in seconds.",
    taglineBn: "কয়েক সেকেন্ডে নিরাপদ, একবার-ব্যবহারযোগ্য ইমেইল ভেরিফিকেশন কোড পাঠান।",
    descriptionEn:
      "Send six-digit email OTPs through your SMTP provider with hashed storage, expiry, resend cooldown, attempt limits and delivery logs. Every OTP is single-use and previous codes are invalidated on resend.",
    descriptionBn:
      "আপনার SMTP প্রোভাইডারের মাধ্যমে ছয় সংখ্যার ইমেইল ওটিপি পাঠান — হ্যাশড স্টোরেজ, মেয়াদ, রিসেন্ড কুলডাউন, অ্যাটেম্পট লিমিট ও ডেলিভারি লগসহ। প্রতিটি ওটিপি একবারই ব্যবহারযোগ্য।",
    icon: "Mail",
    unitLabel: "Email OTP credits",
    sortOrder: 1,
  },
  {
    id: "sms_otp",
    nameEn: "SMS OTP",
    nameBn: "এসএমএস ওটিপি",
    taglineEn: "Reach every mobile in Bangladesh with fast SMS verification.",
    taglineBn: "বাংলাদেশের প্রতিটি মোবাইলে দ্রুত এসএমএস ভেরিফিকেশন পাঠান।",
    descriptionEn:
      "Provider-independent SMS OTP delivery with a BulkSMSBD adapter, idempotent requests, recipient and project rate limits, masked logs and verified billing.",
    descriptionBn:
      "BulkSMSBD অ্যাডাপ্টারসহ প্রোভাইডার-স্বতন্ত্র এসএমএস ওটিপি ডেলিভারি — আইডেম্পোটেন্ট রিকোয়েস্ট, রেট লিমিট, মাস্কড লগ ও যাচাইকৃত বিলিং।",
    icon: "MessageSquareText",
    unitLabel: "SMS OTP credits",
    sortOrder: 2,
  },
  {
    id: "calling_otp",
    nameEn: "Calling OTP",
    nameBn: "কলিং ওটিপি",
    taglineEn: "Read verification codes aloud with automated voice calls.",
    taglineBn: "স্বয়ংক্রিয় ভয়েস কলে ভেরিফিকেশন কোড পড়ে শোনান।",
    descriptionEn:
      "Provider-independent voice OTP with configurable scripts, call status tracking, CDR reconciliation and duplicate-charge prevention. Live Agni Systems calling is enabled only after official API access is verified.",
    descriptionBn:
      "প্রোভাইডার-স্বতন্ত্র ভয়েস ওটিপি — কনফিগারযোগ্য স্ক্রিপ্ট, কল স্ট্যাটাস, CDR মিলান ও ডুপ্লিকেট চার্জ প্রতিরোধ। অফিসিয়াল API অ্যাক্সেস যাচাইয়ের পরেই Agni Systems লাইভ কল চালু হবে।",
    icon: "PhoneCall",
    unitLabel: "Completed call credits",
    sortOrder: 3,
  },
  {
    id: "bulk_calling",
    nameEn: "Bulk Calling",
    nameBn: "বাল্ক কলিং",
    taglineEn: "Run consent-first voice campaigns with CSV contacts and audio.",
    taglineBn: "CSV কনট্যাক্ট ও অডিওসহ সম্মতি-ভিত্তিক ভয়েস ক্যাম্পেইন চালান।",
    descriptionEn:
      "Upload CSV contact lists and audio, schedule campaigns, enforce quiet hours and suppression lists, pause or resume, and reconcile every billable call against provider CDRs.",
    descriptionBn:
      "CSV কনট্যাক্ট ও অডিও আপলোড করুন, ক্যাম্পেইন শিডিউল করুন, কোয়ায়েট আওয়ার ও সাপ্রেশন লিস্ট মানুন, বিরতি/পুনরায় শুরু করুন এবং প্রতিটি বিলযোগ্য কল CDR-এর সাথে মিলান।",
    icon: "Megaphone",
    unitLabel: "Completed call credits",
    sortOrder: 4,
  },
  {
    id: "ai_chatbot",
    nameEn: "AI Chatbot API",
    nameBn: "এআই চ্যাটবট API",
    taglineEn: "Launch a Bangla + English support chatbot on your website.",
    taglineBn: "আপনার ওয়েবসাইটে বাংলা + ইংরেজি সাপোর্ট চ্যাটবট চালু করুন।",
    descriptionEn:
      "Website widget and REST API with FAQ and document knowledge, streaming-free chat completions, token usage accounting, domain verification, human handover and support ticket escalation.",
    descriptionBn:
      "ওয়েবসাইট উইজেট ও REST API — FAQ ও ডকুমেন্ট নলেজ, টোকেন ব্যবহার হিসাব, ডোমেইন ভেরিফিকেশন, হিউম্যান হ্যান্ডওভার ও সাপোর্ট টিকেট এসকেলেশনসহ।",
    icon: "Bot",
    unitLabel: "AI chatbot credits",
    sortOrder: 5,
  },
];

export const TIERS = [
  { id: "basic", nameEn: "Basic", nameBn: "বেসিক", sortOrder: 1 },
  { id: "premium", nameEn: "Premium", nameBn: "প্রিমিয়াম", sortOrder: 2 },
  { id: "advanced", nameEn: "Advanced", nameBn: "অ্যাডভান্সড", sortOrder: 3 },
] as const;

export const DURATIONS = [
  { months: 1, label: "1 Month", sortOrder: 1 },
  { months: 3, label: "3 Months", sortOrder: 2 },
  { months: 6, label: "6 Months", sortOrder: 3 },
  { months: 12, label: "1 Year", sortOrder: 4 },
] as const;

export const PACKAGE_FEATURES: Record<string, Record<string, string[]>> = {
  email_otp: {
    basic: ["6-digit email OTP API", "Hashed single-use codes", "Delivery logs & webhooks", "Email support"],
    premium: ["6-digit email OTP API", "Hashed single-use codes", "Delivery logs & webhooks", "Priority queue", "Higher configured limits"],
    advanced: ["6-digit email OTP API", "Hashed single-use codes", "Delivery logs & webhooks", "Priority queue", "Highest configured limits", "Priority support"],
  },
  sms_otp: {
    basic: ["6-digit SMS OTP API", "BulkSMSBD adapter", "Delivery logs & webhooks", "Email support"],
    premium: ["6-digit SMS OTP API", "BulkSMSBD adapter", "Delivery logs & webhooks", "Priority queue", "Higher configured limits"],
    advanced: ["6-digit SMS OTP API", "BulkSMSBD adapter", "Delivery logs & webhooks", "Priority queue", "Highest configured limits", "Priority support"],
  },
  calling_otp: {
    basic: ["Automated voice OTP", "Configurable voice script", "Call status logs", "Email support"],
    premium: ["Automated voice OTP", "Configurable voice script", "Call status logs", "CDR reconciliation", "Higher configured limits"],
    advanced: ["Automated voice OTP", "Configurable voice script", "Call status logs", "CDR reconciliation", "Highest configured limits", "Priority support"],
  },
  bulk_calling: {
    basic: ["CSV contact import", "Audio upload & preview", "Campaign scheduling", "Email support"],
    premium: ["CSV contact import", "Audio upload & preview", "Campaign scheduling", "Pause / resume", "Higher concurrency"],
    advanced: ["CSV contact import", "Audio upload & preview", "Campaign scheduling", "Pause / resume", "Highest configured concurrency", "Priority support"],
  },
  ai_chatbot: {
    basic: ["Website widget", "REST API", "FAQ knowledge base", "English & Bangla", "Email support"],
    premium: ["Website widget", "REST API", "FAQ knowledge base", "Document ingestion", "Custom branding", "Higher token limits"],
    advanced: ["Website widget", "REST API", "FAQ knowledge base", "Document ingestion", "Custom branding", "Human handover", "Highest token limits", "Priority support"],
  },
};

export const SITE_CONTENT_SEED: {
  slug: string;
  title: string;
  content: Record<string, unknown>;
  metaTitle: string;
  metaDescription: string;
}[] = [
  {
    slug: "home.hero",
    title: "Home hero",
    content: {
      eyebrow: "Universal verification infrastructure",
      heading: "One platform for OTP, voice and AI conversations.",
      subheading:
        "AVA OTP gives developers five independent APIs — Email OTP, SMS OTP, Calling OTP, Bulk Calling and AI Chatbot — with transparent credits, secure keys and production-ready logs.",
      primaryCta: "Create developer account",
      secondaryCta: "Read API docs",
    },
    metaTitle: "AVA OTP — OTP Verification, Bulk Calling & AI Chatbot API",
    metaDescription: "Five independent verification and AI communication APIs for Bangladesh and beyond. Secure OTP, voice campaigns and bilingual AI chatbots.",
  },
  {
    slug: "contact.info",
    title: "Contact information",
    content: {
      company: "AVA IT",
      email: "support@avahost.casa",
      phone: "+880 9606 100 700",
      address: "Dhaka, Bangladesh",
      hours: "Saturday–Thursday, 10:00–18:00 (Asia/Dhaka)",
      website: "https://otp.avahost.casa",
      supportNote: "For account-specific issues, sign in and open a support ticket so our team can verify ownership.",
    },
    metaTitle: "Contact AVA OTP",
    metaDescription: "Talk to the AVA IT team about OTP, calling and AI chatbot integrations.",
  },
  {
    slug: "legal.privacy",
    title: "Privacy Policy",
    content: {
      updated: "2026-01-01",
      sections: [
        {
          heading: "Information we collect",
          body: "We collect account details (phone number, email, name), project and API configuration, masked delivery logs, usage records, billing records and security logs. Raw OTP codes are never stored in plaintext or written to logs.",
        },
        {
          heading: "How we use information",
          body: "Information is used to provide and secure the services, verify payments, prevent abuse, provide support and meet legal obligations. We do not sell personal data.",
        },
        {
          heading: "Service providers",
          body: "Messages and AI prompts are transmitted to the configured providers (SMTP, SMS, voice and AI) only to deliver the service you request. Credentials are encrypted at rest on the server side.",
        },
        {
          heading: "Data retention and rights",
          body: "We retain records while your account is active and as required for tax and security purposes. You may request access, correction or deletion of eligible data through a support ticket.",
        },
      ],
    },
    metaTitle: "Privacy Policy — AVA OTP",
    metaDescription: "How AVA OTP collects, uses and protects developer and visitor data.",
  },
  {
    slug: "legal.terms",
    title: "Terms and Conditions",
    content: {
      updated: "2026-01-01",
      sections: [
        {
          heading: "Service use",
          body: "AVA OTP provides verification, calling and chatbot APIs for lawful business use. You are responsible for obtaining consent for promotional calls and messages, honoring opt-outs and complying with applicable telecom regulations.",
        },
        {
          heading: "Accounts and API keys",
          body: "Keep API keys and session credentials confidential. Activity performed with your keys is your responsibility. Notify us immediately if a key is compromised so it can be revoked.",
        },
        {
          heading: "Credits and subscriptions",
          body: "Each service is billed independently. Package purchases are activated only after server-side payment verification. Subscriptions do not renew automatically. Failed, rejected or unanswered calls are not billed.",
        },
        {
          heading: "Acceptable use",
          body: "Abuse, phishing, spam, fraud, harassment or attempts to bypass rate limits and tenant isolation may result in suspension. AI chatbot content must not be used to provide unauthorized professional advice or illegal content.",
        },
      ],
    },
    metaTitle: "Terms and Conditions — AVA OTP",
    metaDescription: "Terms governing the use of AVA OTP verification, calling and AI chatbot services.",
  },
  {
    slug: "legal.refund",
    title: "Refund Policy",
    content: {
      updated: "2026-01-01",
      sections: [
        {
          heading: "Verified payments only",
          body: "Packages activate only after server-side verification of a successful payment. Pending, failed or cancelled payments never activate credits.",
        },
        {
          heading: "Unused credits",
          body: "Refund requests for unused, unexpired credits are reviewed by our finance team. Credits consumed by delivered OTPs, completed calls or AI usage are non-refundable. Contact support with the invoice number.",
        },
        {
          heading: "Failed delivery",
          body: "Failed, rejected, unanswered or unverified calls and failed OTP deliveries are not charged. If a duplicate charge is identified through reconciliation, it is corrected or refunded.",
        },
      ],
    },
    metaTitle: "Refund Policy — AVA OTP",
    metaDescription: "When credits can be refunded and how billing errors are corrected.",
  },
  {
    slug: "about.company",
    title: "About AVA IT",
    content: {
      heading: "We build communication infrastructure that developers can trust.",
      body: "AVA OTP is a product of AVA IT, built in Bangladesh for developers, startups, ecommerce teams and enterprises. Our focus is simple: reliable verification, transparent independent billing and secure APIs with clear operational visibility.",
      points: [
        "Five independent services with separate balances and subscriptions",
        "Bangla and English product experience",
        "Hashed OTP storage, tenant isolation and audit logging",
        "Consent-first bulk calling with suppression lists",
        "Provider adapters that are enabled only after verified configuration",
      ],
    },
    metaTitle: "About AVA OTP & AVA IT",
    metaDescription: "AVA IT builds secure verification and AI communication infrastructure for developers.",
  },
];

export const FAQ_SEED: { question: string; answer: string; category: string; sortOrder: number }[] = [
  {
    question: "What is AVA OTP?",
    answer: "AVA OTP is a universal verification and AI communication platform with five independent APIs: Email OTP, SMS OTP, Calling OTP, Bulk Calling and AI Chatbot.",
    category: "general",
    sortOrder: 1,
  },
  {
    question: "Can I use one service's credits for another service?",
    answer: "No. Every service has its own subscription, package, balance, usage history and expiry. Credits are never shared across services.",
    category: "billing",
    sortOrder: 2,
  },
  {
    question: "Do subscriptions renew automatically?",
    answer: "No. Renewal is manual. You choose when to renew, upgrade or switch a package for each service independently.",
    category: "billing",
    sortOrder: 3,
  },
  {
    question: "How do I log in without a password?",
    answer: "Developer login is passwordless. Enter your phone number (Bangladesh +880 by default), verify the one-time code, or continue with Google. Staff accounts use the same secure phone login.",
    category: "account",
    sortOrder: 4,
  },
  {
    question: "How is OTP stored and protected?",
    answer: "OTP codes are never stored in plaintext. Only a keyed verifier is stored, codes expire after 10 minutes by default, resending invalidates the previous code, and five incorrect attempts lock verification.",
    category: "security",
    sortOrder: 5,
  },
  {
    question: "When are failed calls charged?",
    answer: "Failed, rejected, unanswered or unverified calls are never charged. Only completed billable calls confirmed by the provider are settled against your calling balance.",
    category: "billing",
    sortOrder: 6,
  },
  {
    question: "Which AI providers are supported?",
    answer: "AVA OTP supports server-side adapters for OpenAI-compatible APIs, Google Gemini and Anthropic. The Super Admin configures the provider, model, encrypted key, token limits and usage budget.",
    category: "ai",
    sortOrder: 7,
  },
  {
    question: "Do I need domain verification for the chatbot widget?",
    answer: "Yes. Production widget traffic is only accepted from domains you have added and verified on the chatbot project. Public widget keys are safe to embed, while REST API secret keys must stay server-side.",
    category: "ai",
    sortOrder: 8,
  },
  {
    question: "How do payments activate my package?",
    answer: "Only a server-verified successful payment activates a package. The frontend redirect alone is never trusted, and callbacks are idempotent so a duplicate event cannot credit your account twice.",
    category: "billing",
    sortOrder: 9,
  },
  {
    question: "What is required before promotional bulk calling is enabled?",
    answer: "You must confirm that every contact has given consent, honor opt-outs and DND lists, and configure quiet hours. Promotion calls without required consent are not permitted.",
    category: "compliance",
    sortOrder: 10,
  },
];

export const ANNOUNCEMENT_SEED: {
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  category: string;
  status: string;
}[] = [
  {
    slug: "introducing-ava-otp",
    title: "Introducing AVA OTP: five independent communication APIs",
    excerpt: "Email OTP, SMS OTP, Calling OTP, Bulk Calling and AI Chatbot — each with its own subscription and balance.",
    body: "AVA OTP is now available for developers in Bangladesh and beyond. The platform brings five independent services together behind one dashboard: Email OTP, SMS OTP, Calling OTP, Bulk Calling and AI Chatbot API.\n\nEach service has its own packages, balances, usage history and expiry, so teams can adopt exactly what they need. Start with the API documentation, create a project, and generate your first key.",
    category: "announcement",
    status: "published",
  },
  {
    slug: "secure-otp-by-design",
    title: "Secure OTP by design: hashed codes, expiry and attempt limits",
    excerpt: "How AVA OTP protects verification codes and prevents duplicate billing.",
    body: "Every AVA OTP code is generated from a keyed derivation, stored only as a verifier, and expires after 10 minutes by default. A resend invalidates the previous code, and five wrong attempts lock verification.\n\nBilling follows verified events: accepted OTP deliveries and completed billable calls. Duplicate callbacks and worker retries are idempotent and cannot create duplicate charges.",
    category: "engineering",
    status: "published",
  },
];

export const ABOUT_FEATURES = [
  { title: "Independent services", description: "Five services, fifteen package tiers and sixty duration-priced options — each with isolated credits and subscriptions." },
  { title: "Passwordless security", description: "Phone OTP login with +880 defaults, optional Google sign-in, persistent sessions, role-based access and full audit logs." },
  { title: "Provider adapters", description: "SMTP, BulkSMSBD, voice, AI and UddoktaPay adapters with encrypted credentials and configuration-required safety states." },
  { title: "Consent-first calling", description: "Consent confirmation, suppression lists, opt-outs, quiet hours and CDR-based billing for bulk voice campaigns." },
];
