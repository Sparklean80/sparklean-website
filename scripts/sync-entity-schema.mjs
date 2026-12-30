/**
 * Injects canonical Sparklean JSON-LD into key marketing HTML pages.
 * Run: node scripts/sync-entity-schema.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
 CITY_PAGES,
 FOUNDER_ROXY_ID,
 FOUNDER_TONY_ID,
 getCanonicalOrganization,
 getWebsiteNode,
 ldJsonScript,
 LOCKED_DESCRIPTION,
 ORG_ID,
 orgRef,
 PHONE_DISPLAY,
 WEBSITE_ID,
} from "../data/sparklean-entity.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function extractJsonLdBlocks(html) {
 const blocks = [];
 const re =
 /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
 let m;
 while ((m = re.exec(html))) {
 try {
 blocks.push(JSON.parse(m[1].trim()));
 } catch {
 /* ignore broken blocks; sync replaces them */
 }
 }
 return blocks;
}

function findFaqMainEntity(blocks) {
 for (const b of blocks) {
 if (b["@type"] === "FAQPage" && Array.isArray(b.mainEntity)) {
 return b.mainEntity;
 }
 if (Array.isArray(b["@graph"])) {
 for (const n of b["@graph"]) {
 if (n["@type"] === "FAQPage" && Array.isArray(n.mainEntity)) {
 return n.mainEntity;
 }
 }
 }
 }
 return null;
}

function replaceAllLdJson(html, scriptHtml) {
 const re =
 /<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi;
 const stripped = html.replace(re, "");
 // Insert after canonical or after twitter:image:alt / before first stylesheet or style
 const markers = [
 /(<link rel="canonical"[^>]*>\s*)/i,
 /(<\/script>\s*)(?=<link href="https:\/\/fonts)/i,
 /(<link href="https:\/\/fonts\.googleapis\.com)/i,
 /(<style[\s>])/i,
 ];
 for (const marker of markers) {
 if (marker.test(stripped)) {
 return stripped.replace(marker, (m) => `${scriptHtml}\n${m}`);
 }
 }
 // Fallback: after <head>
 return stripped.replace(/<head[^>]*>/i, (m) => `${m}\n${scriptHtml}\n`);
}

// Keep in sync with the visible homepage FAQ in index.html.
function homepageFaqs() {
 return [
  ["What cleaning services does Sparklean provide?", "Sparklean provides residential cleaning, commercial janitorial services, school and facility cleaning, post-construction final cleans, vacation rental care, specialized one-time services, deep cleaning, and recurring care. Every service is scoped around the property and requested level of care."],
  ["Can I book one cleaning without committing to recurring service?", "Yes. You may begin with a personalized one-time cleaning, deep cleaning, move-in or move-out service, post-construction cleaning, or another approved service. Recurring care is available when you decide it is right for your property."],
  ["What affects the price of cleaning?", "Pricing depends on the property size, current condition, requested scope, cleaning frequency, access requirements, and any specialized areas or finishes. Sparklean provides a written personalized quote before service begins."],
  ["Does Sparklean serve areas outside Naples?", "Yes. Sparklean serves Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral. Availability may depend on the service type, project size, and scheduling requirements."],
  ["Does Sparklean bring cleaning products and equipment?", "Yes. Sparklean arrives with professional products and equipment. Tell the team about preferred products, sensitive finishes, pets, allergies, or special instructions during the quote process."],
  ["Is Sparklean insured and bonded?", "Yes. Sparklean Cleaning LLC is a registered Florida business and carries general liability insurance, bonding, and active Workers' Compensation coverage. Documentation is available when required."],
  ["What is the 24-Hour Happiness Guarantee?", "If part of the completed service does not meet the agreed standard, contact Sparklean within 24 hours so the team can review the concern and, when covered by the guarantee, return to make it right."],
  ["How does your team learn my property’s preferences?", "We document your agreed cleaning scope and property-specific instructions in Sparklean OS. Room videos and checklists give the team a reference for your spaces and priorities."],
  ["What happens if a different cleaner comes?", "Your saved instructions stay with your property. A replacement cleaner can follow that guidance without asking you to explain everything again."],
  ["Can I see updates when I’m away?", "The Sparklean App brings together available visit updates, approved photos, service history, and messages with our office."],
  ["Do I have to download an app?", "No. You can open the Sparklean App in your browser or add it to your phone’s Home Screen. Our office remains available by phone."],
 ].map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } }));
}

const CANONICAL_SHARED_IDS = new Set([
 ORG_ID,
 FOUNDER_TONY_ID,
 FOUNDER_ROXY_ID,
 WEBSITE_ID,
]);

function nodeId(n) {
 return n && typeof n["@id"] === "string" ? n["@id"] : null;
}

function typeList(n) {
 return [].concat((n && n["@type"]) || []);
}

/** Drop Organization / founder / Website nodes that sync will re-prepend. */
function stripSharedCanonicalNodes(nodes) {
 return nodes.filter((n) => {
 const id = nodeId(n);
 if (id && CANONICAL_SHARED_IDS.has(id)) return false;
 const types = typeList(n);
 if (types.includes("Organization")) return false;
 if (types.includes("WebSite")) return false;
 return true;
 });
}

/** Keep the first node for each @id. Nodes without @id are always kept. */
function dedupeGraphById(nodes) {
 const seen = new Set();
 const out = [];
 for (const n of nodes) {
 const id = nodeId(n);
 if (id) {
 if (seen.has(id)) continue;
 seen.add(id);
 }
 out.push(n);
 }
 return out;
}

function writePage(relPath, graph) {
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const unique = dedupeGraphById(graph);
 const next = replaceAllLdJson(html, ldJsonScript(unique));
 fs.writeFileSync(abs, next);
 console.log("synced", relPath);
}

function syncHomepage() {
 writePage("index.html", [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": "https://www.sparklean.co/#webpage",
 url: "https://www.sparklean.co/",
      name: "Full-Service Cleaning Company Naples FL | Sparklean",
 description: LOCKED_DESCRIPTION,
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 mainEntity: orgRef(),
 },
 {
 "@type": "FAQPage",
 "@id": "https://www.sparklean.co/#faq",
 mainEntity: homepageFaqs(),
 },
 ]);
}

function founderNodesInline() {
 return [
 {
 "@type": "Person",
 "@id": FOUNDER_TONY_ID,
 name: "Tony Giuliano",
 jobTitle: "Co-Founder",
 worksFor: orgRef(),
 url: "https://www.sparklean.co/about",
 },
 {
 "@type": "Person",
 "@id": FOUNDER_ROXY_ID,
 name: 'Roxana "Roxy" Tellez',
 alternateName: "Roxy Tellez",
 jobTitle: "Co-Founder",
 worksFor: orgRef(),
 url: "https://www.sparklean.co/about",
 },
 ];
}

function syncAbout() {
 writePage("pages/about.html", [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "AboutPage",
 "@id": "https://www.sparklean.co/about#webpage",
 url: "https://www.sparklean.co/about",
 name: "About Sparklean Cleaning",
 description: LOCKED_DESCRIPTION,
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 mainEntity: orgRef(),
 publisher: orgRef(),
 },
 ]);
}

function syncContact() {
 writePage("pages/contact.html", [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "ContactPage",
 "@id": "https://www.sparklean.co/contact#webpage",
 url: "https://www.sparklean.co/contact",
 name: "Contact Sparklean Cleaning",
 description:
 "Request a quote for professionally managed residential and commercial cleaning in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 mainEntity: orgRef(),
 publisher: orgRef(),
 },
 ]);
}

function syncServicePage({
 relPath,
 pageUrl,
 pageName,
 pageDescription,
 serviceId,
 serviceName,
 serviceDescription,
 catalogName,
 offers,
 faqFromFile = true,
 extraFaq = null,
}) {
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const blocks = extractJsonLdBlocks(html);
 const faq = extraFaq || (faqFromFile ? findFaqMainEntity(blocks) : null);

 const graph = [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": `${pageUrl}#webpage`,
 url: pageUrl,
 name: pageName,
 description: pageDescription,
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 },
 {
 "@type": "Service",
 "@id": serviceId,
 name: serviceName,
 description: serviceDescription,
 url: pageUrl,
 provider: orgRef(),
 areaServed: getCanonicalOrganization().areaServed,
 serviceType: serviceName,
 },
 ];

 if (offers?.length) {
 graph.push({
 "@type": "OfferCatalog",
 "@id": `${pageUrl}#offers`,
 name: catalogName,
 itemListElement: offers,
 });
 }

 if (faq?.length) {
 graph.push({
 "@type": "FAQPage",
 "@id": `${pageUrl}#faq`,
 mainEntity: faq,
 });
 }

 writePage(relPath, graph);
}

function syncCityPage(key) {
 const cfg = CITY_PAGES[key];
 const pageUrl = `https://www.sparklean.co/${cfg.slug}`;
 const relPath = `pages/${cfg.slug}.html`;
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const blocks = extractJsonLdBlocks(html);
 const faq = findFaqMainEntity(blocks);

 const graph = [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": `${pageUrl}#webpage`,
 url: pageUrl,
 name: cfg.name,
 description: cfg.serviceDescription,
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 breadcrumb: { "@id": `${pageUrl}#breadcrumb` },
 },
 {
 "@type": "Service",
 "@id": `${pageUrl}#service`,
 name: cfg.serviceName,
 description: cfg.serviceDescription,
 url: pageUrl,
 provider: orgRef(),
 areaServed: {
 "@type": "City",
 name: cfg.city,
 containedInPlace: { "@type": "State", name: "Florida" },
 },
 serviceType: "House Cleaning",
 },
 {
 "@type": "BreadcrumbList",
 "@id": `${pageUrl}#breadcrumb`,
 itemListElement: [
 {
 "@type": "ListItem",
 position: 1,
 name: "Home",
 item: "https://www.sparklean.co/",
 },
 {
 "@type": "ListItem",
 position: 2,
 name: cfg.name,
 item: pageUrl,
 },
 ],
 },
 ];

 if (faq?.length) {
 graph.push({
 "@type": "FAQPage",
 "@id": `${pageUrl}#faq`,
 mainEntity: faq,
 });
 }

 writePage(relPath, graph);
}

function syncBlogIndex() {
 const relPath = "pages/blog.html";
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const blocks = extractJsonLdBlocks(html);
 let blogNode = null;
 for (const b of blocks) {
 if (Array.isArray(b["@graph"])) {
 blogNode = b["@graph"].find((n) => n["@type"] === "Blog") || null;
 }
 }
 const graph = [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 ];
 if (blogNode) {
 graph.push({
 ...blogNode,
 publisher: orgRef(),
 });
 } else {
 graph.push({
 "@type": "Blog",
 "@id": "https://www.sparklean.co/blog#blog",
 name: "Sparklean Cleaning Blog",
 url: "https://www.sparklean.co/blog",
 publisher: orgRef(),
 });
 }
 writePage(relPath, graph);
}

function syncBlogArticles() {
 const blogDir = path.join(root, "pages/blog");
 for (const file of fs.readdirSync(blogDir).filter((f) => f.endsWith(".html"))) {
 const relPath = `pages/blog/${file}`;
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const blocks = extractJsonLdBlocks(html);
 let graphNodes = [];
 for (const b of blocks) {
 if (Array.isArray(b["@graph"])) graphNodes = b["@graph"];
 }
 if (!graphNodes.length) continue;

 const rest = stripSharedCanonicalNodes(graphNodes);

 const rewritten = rest.map((n) => {
 const copy = { ...n };
 if (copy.publisher) copy.publisher = orgRef();
 if (copy.author && copy.author["@type"] === "Organization") {
 copy.author = orgRef();
 }
 if (copy.provider) copy.provider = orgRef();
 return copy;
 });

 writePage(relPath, [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 ...rewritten,
 ]);
 }
}

function syncCustomerPortal() {
 const relPath = "pages/customer-portal.html";
 const abs = path.join(root, relPath);
 const html = fs.readFileSync(abs, "utf8");
 const blocks = extractJsonLdBlocks(html);
 const faq = findFaqMainEntity(blocks);
 const graph = [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": "https://www.sparklean.co/customer-portal#webpage",
 url: "https://www.sparklean.co/customer-portal",
 name: "Sparklean Client App",
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 },
 ];
 if (faq?.length) {
 graph.push({
 "@type": "FAQPage",
 "@id": "https://www.sparklean.co/customer-portal#faq",
 mainEntity: faq,
 });
 }
 writePage(relPath, graph);
}

function syncInnerCircle() {
 writePage("pages/inner-circle.html", [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": "https://www.sparklean.co/inner-circle#webpage",
 url: "https://www.sparklean.co/inner-circle",
 name: "Sparklean Inner Circle",
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 },
 ]);
}

function syncTrustWebPage({ relPath, pageUrl, pageName, pageDescription, includeServiceLink }) {
 const graph = [
 getCanonicalOrganization(),
 ...founderNodesInline(),
 getWebsiteNode(),
 {
 "@type": "WebPage",
 "@id": `${pageUrl}#webpage`,
 url: pageUrl,
 name: pageName,
 description: pageDescription,
 isPartOf: { "@id": WEBSITE_ID },
 about: orgRef(),
 publisher: orgRef(),
 inLanguage: "en-US",
 },
 {
 "@type": "BreadcrumbList",
 "@id": `${pageUrl}#breadcrumb`,
 itemListElement: [
 {
 "@type": "ListItem",
 position: 1,
 name: "Home",
 item: "https://www.sparklean.co/",
 },
 {
 "@type": "ListItem",
 position: 2,
 name: pageName,
 item: pageUrl,
 },
 ],
 },
 ];
 if (includeServiceLink) {
 graph.push({
 "@type": "Service",
 "@id": `${pageUrl}#service-relationship`,
 name: "Professionally managed residential and commercial cleaning",
 description: LOCKED_DESCRIPTION,
 provider: orgRef(),
 url: "https://www.sparklean.co/residential-cleaning",
      areaServed: getCanonicalOrganization().areaServed,
 });
 }
 writePage(relPath, graph);
}

// --- run ---
syncHomepage();
syncAbout();
syncContact();

syncServicePage({
 relPath: "pages/residential-cleaning.html",
 pageUrl: "https://www.sparklean.co/residential-cleaning",
 pageName: "Residential Cleaning | Sparklean Cleaning",
 pageDescription:
 "Professionally managed and supervised residential cleaning across Naples, Bonita Springs, Estero, Fort Myers, Cape Coral.",
 serviceId: "https://www.sparklean.co/residential-cleaning#service",
 serviceName: "Residential Cleaning",
 serviceDescription:
 "Recurring house cleaning, deep cleaning, move-in/move-out, and white-glove residential care from Sparklean Cleaning.",
 catalogName: "Residential Cleaning Services",
 offers: [
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Recurring House Cleaning",
 provider: orgRef(),
 description:
 "Weekly, bi-weekly, or monthly residential cleaning in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Deep Cleaning",
 provider: orgRef(),
 description: "Top-to-bottom deep cleaning for homes and estates.",
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Move-In / Move-Out Cleaning",
 provider: orgRef(),
 description: "Complete move-in and move-out cleaning.",
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "White Glove Cleaning",
 provider: orgRef(),
 description: "Premium white-glove cleaning for luxury residences.",
 },
 },
 ],
 faqFromFile: false,
 extraFaq: [
 {
 "@type": "Question",
 name: "How much does residential house cleaning cost?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Pricing depends on home size, service level, and cleaning frequency. Sparklean offers recurring maintenance cleaning, deep cleaning, move-in and move-out, and one-time residential service. Contact us for a free, no-obligation quote tailored to your home.",
 },
 },
 {
 "@type": "Question",
 name: "Do you bring your own cleaning supplies?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Yes. Our teams arrive fully equipped with professional cleaning products and tools — effective and suitable for families and pets. You never need to provide anything.",
 },
 },
 {
 "@type": "Question",
 name: "What areas do you serve?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Sparklean serves homes in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral. If you're unsure whether we cover your neighborhood, call (239) 888-3588.",
 },
 },
 {
 "@type": "Question",
 name: "How often should a home be professionally cleaned?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Most clients choose weekly or bi-weekly maintenance cleaning to keep their home in consistent condition. Deep cleaning or white-glove services are recommended periodically — after events, seasonal transitions, or move-ins.",
 },
 },
 {
 "@type": "Question",
 name: "Are your cleaners background checked and insured?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Every Sparklean team member is a direct employee — never a subcontractor. All staff are fully background checked, bonded, and insured.",
 },
 },
 {
 "@type": "Question",
 name: "What is the difference between recurring cleaning and deep cleaning?",
 acceptedAnswer: {
 "@type": "Answer",
 text: "Recurring cleaning maintains your home between visits — dusting, sanitizing, floors, kitchens, and bathrooms on a regular schedule. Deep cleaning is a comprehensive top-to-bottom service that reaches every corner, surface, and detail including ceiling fans, blinds, baseboards, and wall scuffs.",
 },
 },
 ],
});

syncServicePage({
 relPath: "pages/commercial-cleaning.html",
 pageUrl: "https://www.sparklean.co/commercial-cleaning",
 pageName: "Commercial Cleaning | Sparklean Cleaning",
 pageDescription:
 "Professionally managed commercial and janitorial cleaning in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 serviceId: "https://www.sparklean.co/commercial-cleaning#service",
 serviceName: "Commercial and Janitorial Cleaning",
 serviceDescription:
 "Office, medical, dealership, school, and high-traffic commercial cleaning from Sparklean Cleaning.",
 catalogName: "Commercial Cleaning Services",
 offers: [
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Office Cleaning",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Medical Office Cleaning",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Automotive Dealership Cleaning",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "School Cleaning",
 provider: orgRef(),
 },
 },
 ],
});

syncServicePage({
 relPath: "pages/post-construction-cleaning.html",
 pageUrl: "https://www.sparklean.co/post-construction-cleaning",
 pageName: "Post-Construction Cleaning | Sparklean Cleaning",
 pageDescription:
 "Professionally managed post-construction and final cleaning in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 serviceId: "https://www.sparklean.co/post-construction-cleaning#service",
 serviceName: "Post-Construction Cleaning",
 serviceDescription:
 "Rough and final post-construction cleaning for new builds and remodels from Sparklean Cleaning.",
 catalogName: null,
 offers: null,
});

syncServicePage({
 relPath: "pages/specialized-cleaning.html",
 pageUrl: "https://www.sparklean.co/specialized-cleaning",
 pageName: "Specialized Cleaning | Sparklean Cleaning",
 pageDescription:
 "Specialized add-on cleaning services from a professionally managed Sparklean team.",
 serviceId: "https://www.sparklean.co/specialized-cleaning#service",
 serviceName: "Specialized Add-On Cleaning",
 serviceDescription:
 "Tile and grout, windows, kitchen detailing, and concierge extras from Sparklean Cleaning.",
 catalogName: "Add-on cleaning services",
 offers: [
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Tile and grout cleaning",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Window cleaning",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Kitchen and appliance detailing",
 provider: orgRef(),
 },
 },
 {
 "@type": "Offer",
 itemOffered: {
 "@type": "Service",
 name: "Home concierge extras",
 provider: orgRef(),
 },
 },
 ],
 faqFromFile: false,
});

syncServicePage({
 relPath: "pages/vacation-rental-cleaning.html",
 pageUrl: "https://www.sparklean.co/vacation-rental-cleaning",
 pageName: "Vacation Rental Cleaning | Sparklean Cleaning",
 pageDescription:
 "Guest-ready vacation rental and Airbnb turnover cleaning in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 serviceId: "https://www.sparklean.co/vacation-rental-cleaning#service",
 serviceName: "Vacation Rental Cleaning",
 serviceDescription:
 "Professionally managed Airbnb and vacation rental turnover cleaning with lockbox access and guest-ready finishes from Sparklean Cleaning.",
 catalogName: null,
 offers: null,
});

for (const key of Object.keys(CITY_PAGES)) {
 syncCityPage(key);
}

syncBlogIndex();
syncBlogArticles();
syncCustomerPortal();
syncInnerCircle();

syncTrustWebPage({
 relPath: "pages/why-sparklean.html",
 pageUrl: "https://www.sparklean.co/why-sparklean",
 pageName: "Why Sparklean",
 pageDescription:
 "What to verify before allowing a cleaning provider into your home, and how Sparklean remains accountable.",
 includeServiceLink: true,
});
syncTrustWebPage({
 relPath: "pages/refer.html",
 pageUrl: "https://www.sparklean.co/refer",
 pageName: "Refer Sparklean",
 pageDescription:
 "Introduce a homeowner or professional partner to Sparklean’s professionally managed cleaning standard.",
 includeServiceLink: false,
});
syncTrustWebPage({
 relPath: "pages/partners.html",
 pageUrl: "https://www.sparklean.co/partners",
 pageName: "Sparklean Referral Partners",
 pageDescription:
 "How referring Sparklean protects partner reputations with supervised, insured, Workers’ Comp–covered teams.",
 includeServiceLink: false,
});
syncTrustWebPage({
 relPath: "pages/careers.html",
 pageUrl: "https://www.sparklean.co/careers",
 pageName: "Careers at Sparklean Cleaning",
 pageDescription:
 "Apply for supervised Sparklean cleaning roles in Naples, Bonita Springs, Estero, Fort Myers, and Cape Coral.",
 includeServiceLink: false,
});

console.log("Entity schema sync complete. Canonical @id:", ORG_ID);
